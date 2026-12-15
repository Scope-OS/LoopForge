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
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const (
	slackDefaultAPIBase = "https://slack.com/api"
	slackTextLimit      = 39000
	slackMaxResponse    = 256 << 10
)

type slackChannel struct {
	svc        *Service
	apiBase    string
	http       *http.Client
	dialer     *websocket.Dialer
	dmMu       sync.Mutex
	dmChannels map[string]string // botID|userID -> IM channel ID
}

func newSlackChannel(svc *Service) *slackChannel {
	noRedirect := func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &slackChannel{
		svc:        svc,
		apiBase:    slackDefaultAPIBase,
		http:       &http.Client{Timeout: sendTimeout, CheckRedirect: noRedirect},
		dialer:     websocket.DefaultDialer,
		dmChannels: map[string]string{},
	}
}

func (s *slackChannel) Kind() string { return ChannelSlack }

func (s *slackChannel) apiCall(ctx context.Context, token, method string, payload any) (int, []byte, error) {
	var body io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return 0, nil, err
		}
		body = bytes.NewReader(raw)
	}
	target := strings.TrimRight(s.apiBase, "/") + "/" + method
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, body)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if payload != nil {
		req.Header.Set("Content-Type", "application/json; charset=utf-8")
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, slackMaxResponse))
	return resp.StatusCode, data, err
}

func (s *slackChannel) Verify(ctx context.Context, _ domain.NotificationBot, cred Credential) (Verification, error) {
	sc, err := domain.DecodeSlackCredential(cred.Secret)
	if err != nil {
		return Verification{}, err
	}
	status, data, err := s.apiCall(ctx, sc.BotToken, "auth.test", map[string]any{})
	if err != nil {
		return Verification{}, errors.New("Slack Web API is unreachable; please try again")
	}
	var authOut struct {
		OK     bool   `json:"ok"`
		Error  string `json:"error"`
		UserID string `json:"user_id"`
		BotID  string `json:"bot_id"`
		User   string `json:"user"`
		TeamID string `json:"team_id"`
		Team   string `json:"team"`
	}
	if json.Unmarshal(data, &authOut) != nil || status != http.StatusOK || !authOut.OK {
		if authOut.Error != "" {
			return Verification{}, fmt.Errorf("Slack rejected the Bot Token (%s)", authOut.Error)
		}
		return Verification{}, errors.New("Slack rejected the Bot Token")
	}
	appStatus, appData, err := s.apiCall(ctx, sc.AppToken, "apps.connections.open", map[string]any{})
	if err != nil {
		return Verification{}, errors.New("Slack Socket Mode API is unreachable; please try again")
	}
	var openOut struct {
		OK    bool   `json:"ok"`
		Error string `json:"error"`
		URL   string `json:"url"`
	}
	if json.Unmarshal(appData, &openOut) != nil || appStatus != http.StatusOK || !openOut.OK || strings.TrimSpace(openOut.URL) == "" {
		if openOut.Error != "" {
			return Verification{}, fmt.Errorf("Slack rejected the App-Level Token (%s)", openOut.Error)
		}
		return Verification{}, errors.New("Slack rejected the App-Level Token")
	}
	botID := strings.TrimSpace(authOut.UserID)
	if botID == "" {
		botID = strings.TrimSpace(authOut.BotID)
	}
	return Verification{
		TenantKey:   strings.TrimSpace(authOut.TeamID),
		TenantName:  strings.TrimSpace(authOut.Team),
		BotID:       botID,
		BotUsername: strings.TrimSpace(authOut.User),
	}, nil
}

type slackConn struct {
	ch      *slackChannel
	bot     domain.NotificationBot
	cred    domain.SlackCredential
	ws      *websocket.Conn
	writeMu sync.Mutex
	cancel  context.CancelFunc
	done    chan struct{}
	once    sync.Once
}

func (c *slackConn) Done() <-chan struct{} { return c.done }

func (c *slackConn) Close() error {
	c.cancel()
	if c.ws != nil {
		_ = c.ws.Close()
	}
	c.once.Do(func() { close(c.done) })
	return nil
}

func (c *slackConn) ackEnvelope(envelopeID string) error {
	if envelopeID == "" {
		return nil
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_ = c.ws.SetWriteDeadline(time.Now().Add(5 * time.Second))
	return c.ws.WriteJSON(map[string]string{"envelope_id": envelopeID})
}

func (s *slackChannel) Connect(ctx context.Context, bot domain.NotificationBot, cred Credential, sink InboundSink) (Conn, error) {
	sc, err := domain.DecodeSlackCredential(cred.Secret)
	if err != nil {
		return nil, err
	}
	status, data, err := s.apiCall(ctx, sc.AppToken, "apps.connections.open", map[string]any{})
	if err != nil {
		return nil, fmt.Errorf("slack apps.connections.open: %w", err)
	}
	var openOut struct {
		OK    bool   `json:"ok"`
		Error string `json:"error"`
		URL   string `json:"url"`
	}
	if json.Unmarshal(data, &openOut) != nil || status != http.StatusOK || !openOut.OK || strings.TrimSpace(openOut.URL) == "" {
		return nil, fmt.Errorf("slack apps.connections.open rejected: %s", openOut.Error)
	}
	ws, _, err := s.dialer.DialContext(ctx, openOut.URL, nil)
	if err != nil {
		return nil, err
	}
	child, cancel := context.WithCancel(ctx)
	conn := &slackConn{
		ch:     s,
		bot:    bot,
		cred:   sc,
		ws:     ws,
		cancel: cancel,
		done:   make(chan struct{}),
	}
	go func() {
		<-child.Done()
		_ = ws.Close()
	}()
	go conn.readLoop(child, sink)
	return conn, nil
}

type slackSocketEnvelope struct {
	EnvelopeID             string          `json:"envelope_id"`
	Type                   string          `json:"type"`
	AcceptsResponsePayload bool            `json:"accepts_response_payload"`
	Payload                json.RawMessage `json:"payload"`
}

func (c *slackConn) readLoop(ctx context.Context, sink InboundSink) {
	defer c.Close()
	for {
		if ctx.Err() != nil {
			return
		}
		_, raw, err := c.ws.ReadMessage()
		if err != nil {
			return
		}
		var env slackSocketEnvelope
		if json.Unmarshal(raw, &env) != nil {
			continue
		}
		switch env.Type {
		case "hello":
			continue
		case "disconnect":
			return
		case "events_api":
			if err := c.handleEvent(ctx, env, sink); err != nil {
				log.Printf("slack event sink error: %v", err)
				continue
			}
			_ = c.ackEnvelope(env.EnvelopeID)
		case "interactive":
			if err := c.handleInteractive(ctx, env, sink); err != nil {
				log.Printf("slack interactive sink error: %v", err)
				continue
			}
			_ = c.ackEnvelope(env.EnvelopeID)
		default:
			_ = c.ackEnvelope(env.EnvelopeID)
		}
	}
}

func (c *slackConn) handleEvent(ctx context.Context, env slackSocketEnvelope, sink InboundSink) error {
	var payload struct {
		TeamID  string `json:"team_id"`
		EventID string `json:"event_id"`
		Event   struct {
			Type        string `json:"type"`
			Subtype     string `json:"subtype"`
			User        string `json:"user"`
			BotID       string `json:"bot_id"`
			Channel     string `json:"channel"`
			ChannelType string `json:"channel_type"`
			Text        string `json:"text"`
			TS          string `json:"ts"`
			ThreadTS    string `json:"thread_ts"`
		} `json:"event"`
	}
	if json.Unmarshal(env.Payload, &payload) != nil {
		return nil
	}
	ev := payload.Event
	if ev.Type != "message" && ev.Type != "app_mention" {
		return nil
	}
	if ev.BotID != "" || ev.User == "" || (c.bot.BotID != "" && ev.User == c.bot.BotID) {
		return nil
	}
	if ev.Subtype != "" && ev.Subtype != "thread_broadcast" {
		return nil
	}
	chatType := "group"
	if ev.ChannelType == "im" || strings.HasPrefix(ev.Channel, "D") {
		chatType = "single"
	}
	mentioned := ev.Type == "app_mention"
	if !mentioned && c.bot.BotID != "" && strings.Contains(ev.Text, "<@"+c.bot.BotID+">") {
		mentioned = true
	}
	text := ev.Text
	if c.bot.BotID != "" {
		text = strings.TrimSpace(strings.ReplaceAll(text, "<@"+c.bot.BotID+">", ""))
	}
	parentID := ""
	if ev.ThreadTS != "" && ev.ThreadTS != ev.TS {
		parentID = ev.ThreadTS
	}
	routeTS := ev.ThreadTS
	if routeTS == "" && chatType == "group" {
		routeTS = ev.TS
	}
	if ev.Channel != "" && ev.User != "" && chatType == "single" {
		c.ch.cacheDMChannel(c.bot.ID, ev.User, ev.Channel)
	}
	inbound := InboundEvent{
		Channel:    ChannelSlack,
		AppID:      c.bot.BotID,
		TenantKey:  payload.TeamID,
		EventID:    firstNonEmpty(payload.EventID, env.EnvelopeID),
		MessageID:  ev.Channel + ":" + ev.TS,
		SenderID:   ev.User,
		ChatID:     ev.Channel,
		ChatType:   chatType,
		MsgType:    "text",
		Text:       strings.TrimSpace(text),
		Mentioned:  mentioned,
		ParentID:   parentID,
		Route:      ReplyRoute{MessageID: routeTS},
	}
	_, err := sink(ctx, inbound)
	return err
}

func (c *slackConn) handleInteractive(ctx context.Context, env slackSocketEnvelope, sink InboundSink) error {
	var payload struct {
		Type string `json:"type"`
		Team struct {
			ID string `json:"id"`
		} `json:"team"`
		User struct {
			ID       string `json:"id"`
			Username string `json:"username"`
			Name     string `json:"name"`
		} `json:"user"`
		Channel struct {
			ID string `json:"id"`
		} `json:"channel"`
		Message struct {
			TS       string `json:"ts"`
			ThreadTS string `json:"thread_ts"`
		} `json:"message"`
		Actions []struct {
			ActionID       string `json:"action_id"`
			Value          string `json:"value"`
			SelectedOption *struct {
				Value string `json:"value"`
			} `json:"selected_option"`
		} `json:"actions"`
	}
	if json.Unmarshal(env.Payload, &payload) != nil || payload.Type != "block_actions" || len(payload.Actions) == 0 {
		return nil
	}
	act := payload.Actions[0]
	selectedVal := ""
	if act.SelectedOption != nil {
		selectedVal = act.SelectedOption.Value
	}
	actionKey, targetID, option, ok := decodeSlackCardAction(act.ActionID, act.Value, selectedVal)
	if !ok {
		return nil
	}
	chatType := "group"
	if strings.HasPrefix(payload.Channel.ID, "D") {
		chatType = "single"
		if payload.User.ID != "" && payload.Channel.ID != "" {
			c.ch.cacheDMChannel(c.bot.ID, payload.User.ID, payload.Channel.ID)
		}
	}
	routeTS := payload.Message.ThreadTS
	if routeTS == "" && chatType == "group" {
		routeTS = payload.Message.TS
	}
	inbound := InboundEvent{
		Channel:    ChannelSlack,
		AppID:      c.bot.BotID,
		TenantKey:  payload.Team.ID,
		EventID:    env.EnvelopeID,
		MessageID:  "cb:" + env.EnvelopeID,
		SenderID:   payload.User.ID,
		SenderName: firstNonEmpty(payload.User.Name, payload.User.Username),
		ChatID:     payload.Channel.ID,
		ChatType:   chatType,
		CardChatID: payload.Channel.ID,
		Action:     actionKey,
		DeliveryID: targetID,
		Option:     option,
		Route:      ReplyRoute{MessageID: routeTS},
	}
	ack, err := sink(ctx, inbound)
	if err != nil {
		return err
	}
	if ack.Card != nil && payload.Channel.ID != "" && payload.Message.TS != "" {
		lang := c.bot.EffectiveLocale("")
		_, _, _ = c.ch.apiCall(ctx, c.cred.BotToken, "chat.update", map[string]any{
			"channel": payload.Channel.ID,
			"ts":      payload.Message.TS,
			"text":    slackCardFallbackText(ack.Card, lang),
			"blocks":  slackCardBlocks(ack.Card, lang),
		})
	} else if ack.Toast != "" && payload.Channel.ID != "" && payload.User.ID != "" && chatType == "group" {
		_, _, _ = c.ch.apiCall(ctx, c.cred.BotToken, "chat.postEphemeral", map[string]any{
			"channel": payload.Channel.ID,
			"user":    payload.User.ID,
			"text":    ack.Toast,
		})
	}
	return nil
}

func (c *slackConn) Reply(ctx context.Context, msg OutboundMessage) SendResult {
	return c.ch.sendMessage(ctx, c.bot, c.cred.BotToken, msg)
}

func (s *slackChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	sc, err := domain.DecodeSlackCredential(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Slack credentials"}
	}
	return s.sendMessage(ctx, bot, sc.BotToken, msg)
}

func (s *slackChannel) cacheDMChannel(botID, userID, channelID string) {
	if botID == "" || userID == "" || channelID == "" {
		return
	}
	s.dmMu.Lock()
	defer s.dmMu.Unlock()
	s.dmChannels[botID+"|"+userID] = channelID
}

func (s *slackChannel) resolveDMChannel(ctx context.Context, bot domain.NotificationBot, botToken, userOrChanID string) (string, *SendResult) {
	id := strings.TrimSpace(userOrChanID)
	if id == "" {
		res := SendResult{Outcome: Rejected, Code: "target_missing", SafeDetail: "Missing Slack chat or user ID"}
		return "", &res
	}
	// Already a channel/DM ID (C/G/D prefix).
	if strings.HasPrefix(id, "D") || strings.HasPrefix(id, "C") || strings.HasPrefix(id, "G") {
		return id, nil
	}
	key := bot.ID + "|" + id
	s.dmMu.Lock()
	cached := s.dmChannels[key]
	s.dmMu.Unlock()
	if cached != "" {
		return cached, nil
	}
	status, data, err := s.apiCall(ctx, botToken, "conversations.open", map[string]any{"users": id})
	if err != nil {
		res := classifySlackTransport(err)
		return "", &res
	}
	var out struct {
		OK      bool   `json:"ok"`
		Error   string `json:"error"`
		Channel struct {
			ID string `json:"id"`
		} `json:"channel"`
	}
	_ = json.Unmarshal(data, &out)
	if status != http.StatusOK || !out.OK || strings.TrimSpace(out.Channel.ID) == "" {
		res := classifySlackAPIError(status, out.Error)
		return "", &res
	}
	s.cacheDMChannel(bot.ID, id, out.Channel.ID)
	return out.Channel.ID, nil
}

func (s *slackChannel) sendMessage(ctx context.Context, bot domain.NotificationBot, botToken string, msg OutboundMessage) SendResult {
	target := strings.TrimSpace(msg.ChatID)
	if msg.ChatType == "single" {
		resolved, failRes := s.resolveDMChannel(ctx, bot, botToken, target)
		if failRes != nil {
			return *failRes
		}
		target = resolved
	}
	if target == "" {
		return SendResult{Outcome: Rejected, Code: "target_missing", SafeDetail: "Missing Slack channel or user ID"}
	}
	lang := bot.EffectiveLocale(msg.Text)
	body := map[string]any{
		"channel": target,
	}
	if msg.Card != nil {
		body["text"] = slackCardFallbackText(msg.Card, lang)
		body["blocks"] = slackCardBlocks(msg.Card, lang)
	} else {
		body["text"] = truncateUTF8(msg.Text, slackTextLimit)
	}
	if msg.ChatType == "group" && strings.TrimSpace(msg.Route.MessageID) != "" {
		body["thread_ts"] = strings.TrimSpace(msg.Route.MessageID)
	}
	status, data, err := s.apiCall(ctx, botToken, "chat.postMessage", body)
	if err != nil {
		return classifySlackTransport(err)
	}
	var out struct {
		OK      bool   `json:"ok"`
		Error   string `json:"error"`
		Channel string `json:"channel"`
		TS      string `json:"ts"`
	}
	_ = json.Unmarshal(data, &out)
	if status == http.StatusOK && out.OK {
		msgID := out.TS
		if out.Channel != "" && out.TS != "" {
			msgID = out.Channel + ":" + out.TS
		}
		return SendResult{Outcome: Delivered, PlatformMessageID: msgID}
	}
	return classifySlackAPIError(status, out.Error)
}

func classifySlackTransport(err error) SendResult {
	var op *net.OpError
	var dns *net.DNSError
	if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
		return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Slack API"}
	}
	return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Slack request did not confirm delivery"}
}

func classifySlackAPIError(status int, apiErr string) SendResult {
	switch {
	case status == http.StatusTooManyRequests || apiErr == "ratelimited":
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Slack rate limit exceeded; will retry"}
	case status >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(status), SafeDetail: "Slack returned a server error; delivery unknown"}
	case apiErr == "invalid_auth" || apiErr == "not_authed" || apiErr == "account_inactive" || status == http.StatusUnauthorized:
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Slack Bot Token was rejected"}
	default:
		detail := "Slack rejected the message"
		if apiErr != "" {
			detail += ": " + apiErr
		}
		return SendResult{Outcome: Rejected, Code: firstNonEmpty(apiErr, strconv.Itoa(status)), SafeDetail: detail}
	}
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
