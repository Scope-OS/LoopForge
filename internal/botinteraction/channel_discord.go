package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const (
	discordDefaultAPIBase = "https://discord.com/api/v10"
	discordTextLimit      = 2000
	discordMaxResponse    = 256 << 10
	discordGatewayIntents = 37377 // GUILDS (1) | GUILD_MESSAGES (512) | DIRECT_MESSAGES (4096) | MESSAGE_CONTENT (32768)
	discordMemberCacheTTL = 5 * time.Minute
)

var (
	discordBotTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{18,40}\.[A-Za-z0-9_-]{4,12}\.[A-Za-z0-9_-]{20,64}$`)
	errDiscordBotToken     = errors.New("enter a valid Discord Bot Token")
)

func ValidateDiscordToken(raw string) (string, error) {
	token := strings.TrimSpace(strings.TrimPrefix(raw, "Bot "))
	if !discordBotTokenPattern.MatchString(token) {
		return "", errDiscordBotToken
	}
	return token, nil
}

type discordMemberEntry struct {
	ok        bool
	expiresAt time.Time
}

type discordChannel struct {
	svc          *Service
	apiBase      string
	http         *http.Client
	dialer       *websocket.Dialer
	mu           sync.Mutex
	dmChannels   map[string]string
	knownDMChans map[string]bool
	memberCache  map[string]discordMemberEntry
}

func newDiscordChannel(svc *Service) *discordChannel {
	noRedirect := func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &discordChannel{
		svc:          svc,
		apiBase:      discordDefaultAPIBase,
		http:         &http.Client{Timeout: sendTimeout, CheckRedirect: noRedirect},
		dialer:       websocket.DefaultDialer,
		dmChannels:   map[string]string{},
		knownDMChans: map[string]bool{},
		memberCache:  map[string]discordMemberEntry{},
	}
}

func (d *discordChannel) Kind() string { return ChannelDiscord }

func (d *discordChannel) call(ctx context.Context, token, method, path string, payload any) (int, []byte, error) {
	var body io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return 0, nil, err
		}
		body = bytes.NewReader(raw)
	}
	target := strings.TrimRight(d.apiBase, "/") + "/" + strings.TrimPrefix(path, "/")
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Authorization", "Bot "+token)
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := d.http.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, discordMaxResponse))
	return resp.StatusCode, data, err
}

func (d *discordChannel) Verify(ctx context.Context, bot domain.NotificationBot, cred Credential) (Verification, error) {
	token, err := ValidateDiscordToken(cred.Secret)
	if err != nil {
		return Verification{}, err
	}
	status, data, err := d.call(ctx, token, http.MethodGet, "/users/@me", nil)
	if err != nil {
		return Verification{}, errors.New("Discord API is unreachable; please try again")
	}
	var me struct {
		ID       string `json:"id"`
		Username string `json:"username"`
	}
	if status != http.StatusOK || json.Unmarshal(data, &me) != nil || strings.TrimSpace(me.ID) == "" {
		return Verification{}, errors.New("Discord rejected the Bot Token")
	}
	gwStatus, gwData, err := d.call(ctx, token, http.MethodGet, "/gateway/bot", nil)
	if err != nil {
		return Verification{}, errors.New("Discord Gateway API is unreachable; please try again")
	}
	var gw struct {
		URL string `json:"url"`
	}
	if gwStatus != http.StatusOK || json.Unmarshal(gwData, &gw) != nil || strings.TrimSpace(gw.URL) == "" {
		return Verification{}, errors.New("Discord Bot Token does not have Gateway access")
	}
	ver := Verification{
		BotID:       strings.TrimSpace(me.ID),
		BotUsername: strings.TrimSpace(me.Username),
	}
	guildID := firstNonEmpty(bot.TenantKey, bot.TenantExpected)
	if guildID != "" {
		if gs, gd, gerr := d.call(ctx, token, http.MethodGet, "/guilds/"+guildID, nil); gerr == nil && gs == http.StatusOK {
			var g struct {
				ID   string `json:"id"`
				Name string `json:"name"`
			}
			if json.Unmarshal(gd, &g) == nil && g.ID != "" {
				ver.TenantKey = g.ID
				ver.TenantName = g.Name
			}
		}
	}
	return ver, nil
}

type discordConn struct {
	ch        *discordChannel
	bot       domain.NotificationBot
	token     string
	ws        *websocket.Conn
	writeMu   sync.Mutex
	stateMu   sync.Mutex
	lastSeq   *int64
	hbAcked   bool
	botUserID string
	cancel    context.CancelFunc
	done      chan struct{}
	once      sync.Once
}

func (c *discordConn) Done() <-chan struct{} { return c.done }

func (c *discordConn) Close() error {
	c.cancel()
	if c.ws != nil {
		_ = c.ws.Close()
	}
	c.once.Do(func() { close(c.done) })
	return nil
}

func (c *discordConn) writeJSON(v any) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_ = c.ws.SetWriteDeadline(time.Now().Add(5 * time.Second))
	return c.ws.WriteJSON(v)
}

func (c *discordConn) sendHeartbeat() error {
	c.stateMu.Lock()
	seq := c.lastSeq
	c.hbAcked = false
	c.stateMu.Unlock()
	return c.writeJSON(map[string]any{"op": 1, "d": seq})
}

func (d *discordChannel) Connect(ctx context.Context, bot domain.NotificationBot, cred Credential, sink InboundSink) (Conn, error) {
	token, err := ValidateDiscordToken(cred.Secret)
	if err != nil {
		return nil, err
	}
	status, data, err := d.call(ctx, token, http.MethodGet, "/gateway/bot", nil)
	if err != nil {
		return nil, fmt.Errorf("discord gateway/bot: %w", err)
	}
	var gw struct {
		URL string `json:"url"`
	}
	if status != http.StatusOK || json.Unmarshal(data, &gw) != nil || strings.TrimSpace(gw.URL) == "" {
		return nil, fmt.Errorf("discord gateway/bot rejected (HTTP %d)", status)
	}
	wsURL := strings.TrimSpace(gw.URL)
	if parsed, perr := url.Parse(wsURL); perr == nil {
		if parsed.Path == "" {
			parsed.Path = "/"
		}
		if parsed.RawQuery == "" {
			parsed.RawQuery = "v=10&encoding=json"
		}
		wsURL = parsed.String()
	}
	ws, _, err := d.dialer.DialContext(ctx, wsURL, nil)
	if err != nil {
		return nil, err
	}
	child, cancel := context.WithCancel(ctx)
	conn := &discordConn{
		ch:        d,
		bot:       bot,
		token:     token,
		ws:        ws,
		hbAcked:   true,
		botUserID: bot.BotID,
		cancel:    cancel,
		done:      make(chan struct{}),
	}
	go func() {
		<-child.Done()
		_ = ws.Close()
	}()
	go conn.readLoop(child, sink)
	return conn, nil
}

type discordGatewayPayload struct {
	Op int             `json:"op"`
	D  json.RawMessage `json:"d"`
	S  *int64          `json:"s"`
	T  string          `json:"t"`
}

func (c *discordConn) readLoop(ctx context.Context, sink InboundSink) {
	defer c.Close()
	var hbOnce sync.Once
	for {
		if ctx.Err() != nil {
			return
		}
		_, raw, err := c.ws.ReadMessage()
		if err != nil {
			return
		}
		var frame discordGatewayPayload
		if json.Unmarshal(raw, &frame) != nil {
			continue
		}
		if frame.S != nil {
			c.stateMu.Lock()
			s := *frame.S
			c.lastSeq = &s
			c.stateMu.Unlock()
		}
		switch frame.Op {
		case 10: // Hello
			var hello struct {
				HeartbeatInterval int `json:"heartbeat_interval"`
			}
			_ = json.Unmarshal(frame.D, &hello)
			hbMs := hello.HeartbeatInterval
			if hbMs <= 0 {
				hbMs = 45000
			}
			hbOnce.Do(func() {
				go c.heartbeatLoop(ctx, time.Duration(hbMs)*time.Millisecond)
			})
			_ = c.writeJSON(map[string]any{
				"op": 2,
				"d": map[string]any{
					"token":   c.token,
					"intents": discordGatewayIntents,
					"properties": map[string]string{
						"os":      "linux",
						"browser": "loopforge",
						"device":  "loopforge",
					},
				},
			})
		case 1: // Heartbeat request
			_ = c.sendHeartbeat()
		case 11: // Heartbeat ACK
			c.stateMu.Lock()
			c.hbAcked = true
			c.stateMu.Unlock()
		case 7, 9: // Reconnect / Invalid Session
			return
		case 0: // Dispatch
			c.handleDispatch(ctx, frame.T, frame.D, sink)
		}
	}
}

func (c *discordConn) heartbeatLoop(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			c.stateMu.Lock()
			acked := c.hbAcked
			c.stateMu.Unlock()
			if !acked {
				_ = c.Close()
				return
			}
			if err := c.sendHeartbeat(); err != nil {
				_ = c.Close()
				return
			}
		}
	}
}

func (c *discordConn) currentBotUserID() string {
	c.stateMu.Lock()
	defer c.stateMu.Unlock()
	if c.botUserID != "" {
		return c.botUserID
	}
	return c.bot.BotID
}

func (c *discordConn) handleDispatch(ctx context.Context, eventType string, raw json.RawMessage, sink InboundSink) {
	switch eventType {
	case "READY":
		var ready struct {
			User struct {
				ID string `json:"id"`
			} `json:"user"`
		}
		if json.Unmarshal(raw, &ready) == nil && ready.User.ID != "" {
			c.stateMu.Lock()
			if c.botUserID == "" {
				c.botUserID = ready.User.ID
			}
			c.stateMu.Unlock()
		}
	case "MESSAGE_CREATE":
		c.handleMessageCreate(ctx, raw, sink)
	case "INTERACTION_CREATE":
		c.handleInteractionCreate(ctx, raw, sink)
	}
}

func (c *discordConn) handleMessageCreate(ctx context.Context, raw json.RawMessage, sink InboundSink) {
	var msg struct {
		ID        string `json:"id"`
		ChannelID string `json:"channel_id"`
		GuildID   string `json:"guild_id"`
		Content   string `json:"content"`
		Author    struct {
			ID         string `json:"id"`
			Username   string `json:"username"`
			GlobalName string `json:"global_name"`
			Bot        bool   `json:"bot"`
		} `json:"author"`
		Mentions []struct {
			ID string `json:"id"`
		} `json:"mentions"`
		MessageReference *struct {
			MessageID string `json:"message_id"`
		} `json:"message_reference"`
	}
	if json.Unmarshal(raw, &msg) != nil || msg.Author.Bot || msg.Author.ID == "" {
		return
	}
	selfID := c.currentBotUserID()
	if selfID != "" && msg.Author.ID == selfID {
		return
	}
	chatType := "group"
	tenantKey := msg.GuildID
	if msg.GuildID == "" {
		chatType = "single"
		c.ch.rememberDMChannel(c.bot.ID, msg.Author.ID, msg.ChannelID)
		tenantKey = c.ch.resolveDMGuild(ctx, c.bot, c.token, msg.Author.ID)
	}
	mentioned := false
	for _, m := range msg.Mentions {
		if selfID != "" && m.ID == selfID {
			mentioned = true
			break
		}
	}
	text := msg.Content
	if selfID != "" {
		if strings.Contains(text, "<@"+selfID+">") || strings.Contains(text, "<@!"+selfID+">") {
			mentioned = true
		}
		text = strings.ReplaceAll(text, "<@!"+selfID+">", "")
		text = strings.ReplaceAll(text, "<@"+selfID+">", "")
	}
	parentID := ""
	if msg.MessageReference != nil {
		parentID = msg.MessageReference.MessageID
	}
	routeID := ""
	if chatType == "group" {
		routeID = msg.ID
	}
	ev := InboundEvent{
		Channel:    ChannelDiscord,
		AppID:      c.bot.BotID,
		TenantKey:  tenantKey,
		EventID:    msg.ID,
		MessageID:  msg.ChannelID + ":" + msg.ID,
		SenderID:   msg.Author.ID,
		SenderName: firstNonEmpty(msg.Author.GlobalName, msg.Author.Username),
		ChatID:     msg.ChannelID,
		ChatType:   chatType,
		MsgType:    "text",
		Text:       strings.TrimSpace(text),
		Mentioned:  mentioned,
		ParentID:   parentID,
		Route:      ReplyRoute{MessageID: routeID},
	}
	if _, err := sink(ctx, ev); err != nil {
		log.Printf("discord message sink error: %v", err)
	}
}

func (c *discordConn) handleInteractionCreate(ctx context.Context, raw json.RawMessage, sink InboundSink) {
	var inter struct {
		ID        string `json:"id"`
		Token     string `json:"token"`
		Type      int    `json:"type"`
		GuildID   string `json:"guild_id"`
		ChannelID string `json:"channel_id"`
		Message   *struct {
			ID string `json:"id"`
		} `json:"message"`
		Member *struct {
			User struct {
				ID         string `json:"id"`
				Username   string `json:"username"`
				GlobalName string `json:"global_name"`
			} `json:"user"`
		} `json:"member"`
		User *struct {
			ID         string `json:"id"`
			Username   string `json:"username"`
			GlobalName string `json:"global_name"`
		} `json:"user"`
		Data struct {
			CustomID string   `json:"custom_id"`
			Values   []string `json:"values"`
		} `json:"data"`
	}
	if json.Unmarshal(raw, &inter) != nil || inter.Type != 3 || inter.ID == "" || inter.Token == "" {
		return
	}
	actionKey, targetID, option, ok := decodeDiscordCustomID(inter.Data.CustomID, inter.Data.Values)
	if !ok {
		return
	}
	var senderID, senderName string
	if inter.Member != nil && inter.Member.User.ID != "" {
		senderID = inter.Member.User.ID
		senderName = firstNonEmpty(inter.Member.User.GlobalName, inter.Member.User.Username)
	} else if inter.User != nil {
		senderID = inter.User.ID
		senderName = firstNonEmpty(inter.User.GlobalName, inter.User.Username)
	}
	chatType := "group"
	tenantKey := inter.GuildID
	if inter.GuildID == "" {
		chatType = "single"
		c.ch.rememberDMChannel(c.bot.ID, senderID, inter.ChannelID)
		tenantKey = c.ch.resolveDMGuild(ctx, c.bot, c.token, senderID)
	}
	msgID := ""
	if inter.Message != nil {
		msgID = inter.Message.ID
	}
	ev := InboundEvent{
		Channel:    ChannelDiscord,
		AppID:      c.bot.BotID,
		TenantKey:  tenantKey,
		EventID:    inter.ID,
		MessageID:  "cb:" + inter.ID,
		SenderID:   senderID,
		SenderName: senderName,
		ChatID:     inter.ChannelID,
		ChatType:   chatType,
		CardChatID: inter.ChannelID,
		Action:     actionKey,
		DeliveryID: targetID,
		Option:     option,
		Route:      ReplyRoute{MessageID: msgID},
	}
	lang := c.bot.EffectiveLocale("")
	cbPath := fmt.Sprintf("/interactions/%s/%s/callback", inter.ID, inter.Token)
	ack, err := sink(ctx, ev)
	if err != nil {
		_, _, _ = c.ch.call(ctx, c.token, http.MethodPost, cbPath, map[string]any{
			"type": 4,
			"data": map[string]any{"content": lang.Text("暂时无法处理，请稍后重试", "Temporarily unavailable; please try again"), "flags": 64},
		})
		return
	}
	if ack.Card != nil {
		embeds, components := discordCardPayload(ack.Card, lang)
		_, _, _ = c.ch.call(ctx, c.token, http.MethodPost, cbPath, map[string]any{
			"type": 7,
			"data": map[string]any{"embeds": embeds, "components": components},
		})
		return
	}
	if ack.Toast != "" {
		_, _, _ = c.ch.call(ctx, c.token, http.MethodPost, cbPath, map[string]any{
			"type": 4,
			"data": map[string]any{"content": ack.Toast, "flags": 64},
		})
		return
	}
	_, _, _ = c.ch.call(ctx, c.token, http.MethodPost, cbPath, map[string]any{"type": 6})
}

func (d *discordChannel) rememberDMChannel(botID, userID, channelID string) {
	if botID == "" || channelID == "" {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.knownDMChans[botID+"|"+channelID] = true
	if userID != "" {
		d.dmChannels[botID+"|"+userID] = channelID
	}
}

func (d *discordChannel) resolveDMGuild(ctx context.Context, bot domain.NotificationBot, token, userID string) string {
	if userID == "" {
		return ""
	}
	cur := bot
	if d.svc != nil && d.svc.Store != nil {
		if latest, err := d.svc.Store.NotificationBot(bot.ID); err == nil {
			cur = latest
		}
	}
	guildID := firstNonEmpty(cur.TenantKey, cur.TenantExpected)
	if guildID == "" {
		return ""
	}
	cacheKey := guildID + "|" + userID
	d.mu.Lock()
	entry, hit := d.memberCache[cacheKey]
	d.mu.Unlock()
	if hit && time.Now().Before(entry.expiresAt) {
		if entry.ok {
			return guildID
		}
		return ""
	}
	status, _, err := d.call(ctx, token, http.MethodGet, "/guilds/"+guildID+"/members/"+userID, nil)
	ok := err == nil && status == http.StatusOK
	d.mu.Lock()
	d.memberCache[cacheKey] = discordMemberEntry{ok: ok, expiresAt: time.Now().Add(discordMemberCacheTTL)}
	d.mu.Unlock()
	if ok {
		return guildID
	}
	return ""
}

func (d *discordChannel) resolveTargetChannel(ctx context.Context, bot domain.NotificationBot, token string, msg OutboundMessage) (string, *SendResult) {
	id := strings.TrimSpace(msg.ChatID)
	if id == "" {
		res := SendResult{Outcome: Rejected, Code: "target_missing", SafeDetail: "Missing Discord channel or user ID"}
		return "", &res
	}
	if msg.ChatType != "single" {
		return id, nil
	}
	d.mu.Lock()
	isKnownChan := d.knownDMChans[bot.ID+"|"+id]
	cached := d.dmChannels[bot.ID+"|"+id]
	d.mu.Unlock()
	if isKnownChan {
		return id, nil
	}
	if cached != "" {
		return cached, nil
	}
	status, data, err := d.call(ctx, token, http.MethodPost, "/users/@me/channels", map[string]string{"recipient_id": id})
	if err != nil {
		res := classifyDiscordTransport(err)
		return "", &res
	}
	var ch struct {
		ID      string `json:"id"`
		Message string `json:"message"`
	}
	_ = json.Unmarshal(data, &ch)
	if (status != http.StatusOK && status != http.StatusCreated) || strings.TrimSpace(ch.ID) == "" {
		res := classifyDiscordHTTP(status, ch.Message)
		return "", &res
	}
	d.rememberDMChannel(bot.ID, id, ch.ID)
	return ch.ID, nil
}

func (c *discordConn) Reply(ctx context.Context, msg OutboundMessage) SendResult {
	return c.ch.sendMessage(ctx, c.bot, c.token, msg)
}

func (d *discordChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	token, err := ValidateDiscordToken(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Discord Bot Token"}
	}
	return d.sendMessage(ctx, bot, token, msg)
}

func (d *discordChannel) sendMessage(ctx context.Context, bot domain.NotificationBot, token string, msg OutboundMessage) SendResult {
	channelID, failRes := d.resolveTargetChannel(ctx, bot, token, msg)
	if failRes != nil {
		return *failRes
	}
	lang := bot.EffectiveLocale(msg.Text)
	if msg.Card != nil {
		embeds, components := discordCardPayload(msg.Card, lang)
		body := map[string]any{
			"embeds":     embeds,
			"components": components,
		}
		if msg.ChatType == "group" && strings.TrimSpace(msg.Route.MessageID) != "" {
			body["message_reference"] = map[string]any{
				"message_id":         strings.TrimSpace(msg.Route.MessageID),
				"fail_if_not_exists": false,
			}
		}
		return d.postChannelMessage(ctx, token, channelID, body)
	}
	chunks := splitTelegramText(msg.Text, discordTextLimit)
	var lastID string
	for i, chunk := range chunks {
		body := map[string]any{"content": chunk}
		if i == 0 && msg.ChatType == "group" && strings.TrimSpace(msg.Route.MessageID) != "" {
			body["message_reference"] = map[string]any{
				"message_id":         strings.TrimSpace(msg.Route.MessageID),
				"fail_if_not_exists": false,
			}
		}
		res := d.postChannelMessage(ctx, token, channelID, body)
		if res.Outcome != Delivered {
			return res
		}
		lastID = res.PlatformMessageID
	}
	return SendResult{Outcome: Delivered, PlatformMessageID: lastID}
}

func (d *discordChannel) postChannelMessage(ctx context.Context, token, channelID string, body map[string]any) SendResult {
	status, data, err := d.call(ctx, token, http.MethodPost, "/channels/"+channelID+"/messages", body)
	if err != nil {
		return classifyDiscordTransport(err)
	}
	var out struct {
		ID      string `json:"id"`
		Message string `json:"message"`
	}
	_ = json.Unmarshal(data, &out)
	if status == http.StatusOK || status == http.StatusCreated {
		msgID := out.ID
		if channelID != "" && out.ID != "" {
			msgID = channelID + ":" + out.ID
		}
		return SendResult{Outcome: Delivered, PlatformMessageID: msgID}
	}
	return classifyDiscordHTTP(status, out.Message)
}

func classifyDiscordTransport(err error) SendResult {
	var op *net.OpError
	var dns *net.DNSError
	if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
		return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Discord API"}
	}
	return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Discord send did not confirm delivery"}
}

func classifyDiscordHTTP(status int, detail string) SendResult {
	switch {
	case status == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Discord rate limit exceeded; will retry"}
	case status >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(status), SafeDetail: "Discord returned a server error; delivery unknown"}
	case status == http.StatusUnauthorized:
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Discord Bot Token was rejected"}
	default:
		msg := strings.TrimSpace(detail)
		if msg == "" {
			msg = fmt.Sprintf("Discord rejected the message (HTTP %d)", status)
		}
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(status), SafeDetail: msg}
	}
}
