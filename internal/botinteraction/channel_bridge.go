package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const bridgeMaxSkew = 5 * time.Minute

// SignBridgePayload signs "<unix_ts>.<raw_body>" with HMAC-SHA256.
func SignBridgePayload(secret, timestamp string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp + "."))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

// VerifyBridgeSignature validates timestamp freshness and HMAC-SHA256 signature.
func VerifyBridgeSignature(secret, timestamp string, body []byte, signature string, now time.Time) error {
	if strings.TrimSpace(secret) == "" {
		return errors.New("bridge inbound secret is not configured")
	}
	tsStr := strings.TrimSpace(timestamp)
	tsSec, err := strconv.ParseInt(tsStr, 10, 64)
	if err != nil {
		return errors.New("missing or invalid X-LoopForge-Timestamp")
	}
	diff := now.UTC().Sub(time.Unix(tsSec, 0).UTC())
	if diff < 0 {
		diff = -diff
	}
	if diff > bridgeMaxSkew {
		return errors.New("bridge timestamp is outside the allowed 5-minute window")
	}
	sig := strings.TrimSpace(signature)
	if sig == "" {
		return errors.New("missing X-LoopForge-Signature")
	}
	expected := SignBridgePayload(secret, tsStr, body)
	if !hmac.Equal([]byte(expected), []byte(sig)) {
		return errors.New("invalid bridge signature")
	}
	return nil
}

type BridgeCardSelect struct {
	Key         string           `json:"key"`
	Label       string           `json:"label,omitempty"`
	Placeholder string           `json:"placeholder,omitempty"`
	Initial     string           `json:"initial,omitempty"`
	Options     []PushCardOption `json:"options,omitempty"`
}

type BridgeCardAction struct {
	Key    string `json:"key"`
	Text   string `json:"text"`
	Danger bool   `json:"danger,omitempty"`
	Ref    string `json:"ref,omitempty"`
}

type BridgeCardPayload struct {
	DeliveryID    string             `json:"deliveryId,omitempty"`
	DraftID       string             `json:"draftId,omitempty"`
	ClarifyID     string             `json:"clarifyId,omitempty"`
	Tag           string             `json:"tag,omitempty"`
	Title         string             `json:"title,omitempty"`
	Body          string             `json:"body,omitempty"`
	Reason        string             `json:"reason,omitempty"`
	Required      string             `json:"required,omitempty"`
	RequiredLabel string             `json:"requiredLabel,omitempty"`
	Hint          string             `json:"hint,omitempty"`
	Rows          [][2]string        `json:"rows,omitempty"`
	Actions       []BridgeCardAction `json:"actions,omitempty"`
	Selects       []BridgeCardSelect `json:"selects,omitempty"`
	DetailsURL    string             `json:"detailsUrl,omitempty"`
	Status        string             `json:"status,omitempty"`
}

func bridgeCardFromPush(c *PushCard) *BridgeCardPayload {
	if c == nil {
		return nil
	}
	out := &BridgeCardPayload{
		DeliveryID:    c.DeliveryID,
		DraftID:       c.DraftID,
		ClarifyID:     c.ClarifyID,
		Tag:           c.Tag,
		Title:         c.Title,
		Body:          c.Body,
		Reason:        c.Reason,
		Required:      c.Required,
		RequiredLabel: c.RequiredLabel,
		Hint:          c.Hint,
		Rows:          c.Rows,
		DetailsURL:    c.DetailsURL,
		Status:        c.Status,
	}
	for _, a := range c.Actions {
		out.Actions = append(out.Actions, BridgeCardAction{
			Key:    a.Key,
			Text:   a.Text,
			Danger: a.Danger,
			Ref:    a.Ref,
		})
	}
	for _, s := range c.Selects {
		out.Selects = append(out.Selects, BridgeCardSelect{
			Key:         s.Key,
			Label:       s.Label,
			Placeholder: s.Placeholder,
			Initial:     s.Initial,
			Options:     s.Options,
		})
	}
	return out
}

type BridgeOutboundPayload struct {
	ProtocolVersion  string              `json:"protocolVersion"`
	Type             string              `json:"type"` // "verify", "reply", "push"
	BotID            string              `json:"botId"`
	BotName          string              `json:"botName"`
	DeliveryID       string              `json:"deliveryId,omitempty"`
	SendKey          string              `json:"sendKey,omitempty"`
	ChatID           string              `json:"chatId,omitempty"`
	ChatType         string              `json:"chatType,omitempty"`
	ReplyToMessageID string              `json:"replyToMessageId,omitempty"`
	Text             string              `json:"text,omitempty"`
	Markdown         string              `json:"markdown,omitempty"`
	Card             *BridgeCardPayload  `json:"card,omitempty"`
	Mentions         *domain.BotMentions `json:"mentions,omitempty"`
}

type BridgeInboundPayload struct {
	EventID    string            `json:"eventId"`
	MessageID  string            `json:"messageId"`
	SenderID   string            `json:"senderId"`
	SenderName string            `json:"senderName"`
	ChatID     string            `json:"chatId"`
	ChatType   string            `json:"chatType"` // "single" or "group"
	MsgType    string            `json:"msgType"`
	Text       string            `json:"text"`
	Quote      string            `json:"quote"`
	Mentioned  bool              `json:"mentioned"`
	ParentID   string            `json:"parentId"`
	Action     string            `json:"action"`
	DeliveryID string            `json:"deliveryId"`
	Option     string            `json:"option"`
	Selections map[string]string `json:"selections"`
}

type BridgeInboundResult struct {
	Accepted      bool               `json:"accepted"`
	InteractionID string             `json:"interactionId,omitempty"`
	Ignored       string             `json:"ignored,omitempty"`
	Toast         string             `json:"toast,omitempty"`
	Card          *BridgeCardPayload `json:"card,omitempty"`
}

type bridgeChannel struct {
	svc        *Service
	http       *http.Client
	allowHosts func() string
}

func newBridgeChannel(svc *Service) *bridgeChannel {
	return &bridgeChannel{
		svc:        svc,
		allowHosts: envWebhookAllowlist,
	}
}

func (b *bridgeChannel) client(allowlist string) *http.Client {
	if b.http != nil {
		return b.http
	}
	return newSSRFProtectedClient(sendTimeout, allowlist)
}

func (b *bridgeChannel) currentAllowlist() string {
	if b.allowHosts != nil {
		return b.allowHosts()
	}
	return envWebhookAllowlist()
}

func (b *bridgeChannel) Kind() string { return ChannelCustomBridge }

func (b *bridgeChannel) Verify(ctx context.Context, bot domain.NotificationBot, cred Credential) (Verification, error) {
	bc, err := domain.DecodeBridgeCredential(cred.Secret)
	if err != nil {
		return Verification{}, err
	}
	allowlist := b.currentAllowlist()
	if _, err := ValidateGenericWebhookURL(bc.OutboundURL, allowlist); err != nil {
		return Verification{}, err
	}
	if len(strings.TrimSpace(bc.InboundSecret)) < 16 {
		return Verification{}, errors.New("bridge inbound signing secret must be at least 16 characters")
	}
	if _, err := domain.ValidateWebhookHeaders(bc.Headers); err != nil {
		return Verification{}, err
	}
	res := b.send(ctx, bot, bc, "verify", OutboundMessage{
		InteractionID: "verify-" + randomID()[:8],
		Text:          "LoopForge bridge connection verification",
	})
	if res.Outcome != Delivered {
		if res.SafeDetail != "" {
			return Verification{}, errors.New(res.SafeDetail)
		}
		return Verification{}, errors.New("bridge verification failed")
	}
	return Verification{}, nil
}

type bridgeConn struct {
	ch   *bridgeChannel
	bot  domain.NotificationBot
	cred domain.BridgeCredential
	done chan struct{}
	once sync.Once
}

func (c *bridgeConn) Done() <-chan struct{} { return c.done }

func (c *bridgeConn) Close() error {
	c.once.Do(func() { close(c.done) })
	return nil
}

func (c *bridgeConn) Reply(ctx context.Context, msg OutboundMessage) SendResult {
	return c.ch.send(ctx, c.bot, c.cred, "reply", msg)
}

func (b *bridgeChannel) Connect(ctx context.Context, bot domain.NotificationBot, cred Credential, _ InboundSink) (Conn, error) {
	bc, err := domain.DecodeBridgeCredential(cred.Secret)
	if err != nil {
		return nil, err
	}
	if _, err := ValidateGenericWebhookURL(bc.OutboundURL, b.currentAllowlist()); err != nil {
		return nil, err
	}
	conn := &bridgeConn{
		ch:   b,
		bot:  bot,
		cred: bc,
		done: make(chan struct{}),
	}
	go func() {
		<-ctx.Done()
		_ = conn.Close()
	}()
	return conn, nil
}

func (b *bridgeChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	bc, err := domain.DecodeBridgeCredential(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid bridge credentials"}
	}
	return b.send(ctx, bot, bc, "push", msg)
}

func (b *bridgeChannel) send(ctx context.Context, bot domain.NotificationBot, bc domain.BridgeCredential, kind string, msg OutboundMessage) SendResult {
	allowlist := b.currentAllowlist()
	target, err := ValidateGenericWebhookURL(bc.OutboundURL, allowlist)
	if err != nil {
		code := "credential_invalid"
		if errors.Is(err, ErrSSRFBlocked) {
			code = "ssrf_blocked"
		}
		return SendResult{Outcome: Rejected, Code: code, SafeDetail: err.Error()}
	}
	var mentions *domain.BotMentions
	if !msg.Mentions.Empty() {
		m := msg.Mentions
		mentions = &m
	}
	payload := BridgeOutboundPayload{
		ProtocolVersion:  "1",
		Type:             kind,
		BotID:            firstNonEmpty(bot.ID, bot.BotID),
		BotName:          bot.Name,
		DeliveryID:       msg.InteractionID,
		SendKey:          msg.SendKey,
		ChatID:           msg.ChatID,
		ChatType:         msg.ChatType,
		ReplyToMessageID: msg.Route.MessageID,
		Text:             msg.Text,
		Markdown:         msg.Markdown,
		Card:             bridgeCardFromPush(msg.Card),
		Mentions:         mentions,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "marshal", SafeDetail: "Failed to encode bridge payload"}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(body))
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "request", SafeDetail: "Failed to build bridge request"}
	}
	for k, v := range bc.Headers {
		req.Header.Set(k, v)
	}
	ts := strconv.FormatInt(time.Now().UTC().Unix(), 10)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "LoopForge-Bridge/1.0")
	req.Header.Set("X-LoopForge-Event", kind)
	req.Header.Set("X-LoopForge-Delivery", msg.InteractionID)
	req.Header.Set("X-LoopForge-Timestamp", ts)
	if strings.TrimSpace(bc.OutboundSecret) != "" {
		req.Header.Set("X-LoopForge-Signature", SignBridgePayload(bc.OutboundSecret, ts, body))
	}
	resp, err := b.client(allowlist).Do(req)
	if err != nil {
		if errors.Is(err, ErrSSRFBlocked) {
			return SendResult{Outcome: Rejected, Code: "ssrf_blocked", SafeDetail: ErrSSRFBlocked.Error()}
		}
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to bridge endpoint"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Bridge endpoint did not confirm delivery"}
	}
	defer resp.Body.Close()
	respData, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		var ack struct {
			MessageID string `json:"messageId"`
		}
		_ = json.Unmarshal(respData, &ack)
		return SendResult{Outcome: Delivered, PlatformMessageID: strings.TrimSpace(ack.MessageID)}
	case resp.StatusCode == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Bridge endpoint returned HTTP 429; will retry"}
	case resp.StatusCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Bridge endpoint returned HTTP " + strconv.Itoa(resp.StatusCode)}
	default:
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Bridge endpoint rejected the request (HTTP " + strconv.Itoa(resp.StatusCode) + ")"}
	}
}

// HandleBridgeInbound verifies an inbound HMAC-signed HTTP callback for a custom_bridge bot
// and routes the event through Service.accept.
func (s *Service) HandleBridgeInbound(ctx context.Context, botID string, rawBody []byte, timestamp, signature string) (BridgeInboundResult, int, error) {
	if s == nil || s.Store == nil {
		return BridgeInboundResult{}, http.StatusServiceUnavailable, errors.New("interaction service unavailable")
	}
	bot, err := s.Store.NotificationBot(strings.TrimSpace(botID))
	if err != nil || bot.ChannelKind() != ChannelCustomBridge {
		return BridgeInboundResult{}, http.StatusNotFound, errors.New("bridge bot not found")
	}
	if !bot.Enabled || !bot.InteractionEnabled {
		return BridgeInboundResult{}, http.StatusConflict, errors.New("bridge bot is disabled or chat is off")
	}
	rawCred, err := s.Store.BotCredential(bot.ID)
	if err != nil || rawCred == "" {
		return BridgeInboundResult{}, http.StatusConflict, errors.New("bridge credentials unavailable")
	}
	bc, err := domain.DecodeBridgeCredential(rawCred)
	if err != nil {
		return BridgeInboundResult{}, http.StatusConflict, err
	}
	if err := VerifyBridgeSignature(bc.InboundSecret, timestamp, rawBody, signature, time.Now().UTC()); err != nil {
		return BridgeInboundResult{}, http.StatusUnauthorized, err
	}
	var payload BridgeInboundPayload
	if err := json.Unmarshal(rawBody, &payload); err != nil {
		return BridgeInboundResult{}, http.StatusBadRequest, errors.New("invalid JSON payload")
	}
	msgType := strings.TrimSpace(payload.MsgType)
	if msgType == "" && strings.TrimSpace(payload.Action) == "" {
		msgType = "text"
	}
	ev := InboundEvent{
		Channel:    ChannelCustomBridge,
		AppID:      bot.BotID,
		EventID:    strings.TrimSpace(payload.EventID),
		MessageID:  strings.TrimSpace(payload.MessageID),
		SenderID:   strings.TrimSpace(payload.SenderID),
		SenderName: strings.TrimSpace(payload.SenderName),
		ChatID:     strings.TrimSpace(payload.ChatID),
		ChatType:   strings.TrimSpace(payload.ChatType),
		MsgType:    msgType,
		Text:       payload.Text,
		Quote:      payload.Quote,
		Mentioned:  payload.Mentioned,
		ParentID:   strings.TrimSpace(payload.ParentID),
		Action:     strings.TrimSpace(payload.Action),
		DeliveryID: strings.TrimSpace(payload.DeliveryID),
		Option:     strings.TrimSpace(payload.Option),
		CardChatID: strings.TrimSpace(payload.ChatID),
		Selections: payload.Selections,
		Route:      ReplyRoute{MessageID: strings.TrimSpace(payload.MessageID)},
	}
	ack, err := s.accept(ctx, bot, ev)
	if err != nil {
		return BridgeInboundResult{}, http.StatusInternalServerError, errors.New("failed to accept inbound event")
	}
	return BridgeInboundResult{
		Accepted:      ack.Accepted,
		InteractionID: ack.InteractionID,
		Ignored:       ack.Ignored,
		Toast:         ack.Toast,
		Card:          bridgeCardFromPush(ack.Card),
	}, http.StatusOK, nil
}
