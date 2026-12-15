package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	telegramDefaultAPI   = "https://api.telegram.org"
	telegramTextLimit    = 4096
	telegramMaxResponse  = 256 << 10
	telegramDefaultPollS = 25
)

var (
	telegramTokenPattern = regexp.MustCompile(`^[0-9]{5,20}:[A-Za-z0-9_-]{20,128}$`)
	errTelegramToken     = errors.New("enter a valid Telegram Bot Token from @BotFather")
)

func ValidateTelegramToken(raw string) (string, error) {
	token := strings.TrimSpace(raw)
	if !telegramTokenPattern.MatchString(token) {
		return "", errTelegramToken
	}
	return token, nil
}

type telegramChannel struct {
	svc         *Service
	base        string
	http        *http.Client
	pollHTTP    *http.Client
	pollTimeout int
}

func newTelegramChannel(svc *Service) *telegramChannel {
	noRedirect := func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &telegramChannel{
		svc:         svc,
		base:        telegramDefaultAPI,
		http:        &http.Client{Timeout: sendTimeout, CheckRedirect: noRedirect},
		pollHTTP:    &http.Client{Timeout: 35 * time.Second, CheckRedirect: noRedirect},
		pollTimeout: telegramDefaultPollS,
	}
}

func (t *telegramChannel) Kind() string { return ChannelTelegram }

func (t *telegramChannel) call(ctx context.Context, client *http.Client, token, method string, payload any) (int, []byte, error) {
	var body io.Reader
	httpMethod := http.MethodGet
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return 0, nil, err
		}
		body = bytes.NewReader(raw)
		httpMethod = http.MethodPost
	}
	target := strings.TrimRight(t.base, "/") + "/bot" + token + "/" + method
	req, err := http.NewRequestWithContext(ctx, httpMethod, target, body)
	if err != nil {
		return 0, nil, err
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, telegramMaxResponse))
	return resp.StatusCode, data, err
}

func (t *telegramChannel) Verify(ctx context.Context, _ domain.NotificationBot, cred Credential) (Verification, error) {
	token, err := ValidateTelegramToken(cred.Secret)
	if err != nil {
		return Verification{}, err
	}
	status, data, err := t.call(ctx, t.http, token, "getMe", nil)
	if err != nil {
		return Verification{}, errors.New("Telegram Bot API is unreachable; please try again")
	}
	var out struct {
		OK          bool   `json:"ok"`
		ErrorCode   int    `json:"error_code"`
		Description string `json:"description"`
		Result      struct {
			ID       int64  `json:"id"`
			Username string `json:"username"`
		} `json:"result"`
	}
	if json.Unmarshal(data, &out) != nil || status != http.StatusOK || !out.OK || out.Result.ID == 0 {
		return Verification{}, errors.New("Telegram rejected the Bot Token")
	}
	return Verification{
		BotID:       strconv.FormatInt(out.Result.ID, 10),
		BotUsername: out.Result.Username,
	}, nil
}

type telegramConn struct {
	ch     *telegramChannel
	bot    domain.NotificationBot
	token  string
	cancel context.CancelFunc
	done   chan struct{}
	once   sync.Once
}

func (c *telegramConn) Done() <-chan struct{} { return c.done }
func (c *telegramConn) Close() error {
	c.cancel()
	c.once.Do(func() { close(c.done) })
	return nil
}

type telegramUser struct {
	ID        int64  `json:"id"`
	IsBot     bool   `json:"is_bot"`
	Username  string `json:"username"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
}

type telegramChat struct {
	ID    int64  `json:"id"`
	Type  string `json:"type"`
	Title string `json:"title"`
}

type telegramEntity struct {
	Type   string `json:"type"`
	Offset int    `json:"offset"`
	Length int    `json:"length"`
}

type telegramMessage struct {
	MessageID       int64            `json:"message_id"`
	From            *telegramUser    `json:"from"`
	Chat            telegramChat     `json:"chat"`
	Text            string           `json:"text"`
	Caption         string           `json:"caption"`
	Entities        []telegramEntity `json:"entities"`
	CaptionEntities []telegramEntity `json:"caption_entities"`
	ReplyToMessage  *telegramMessage `json:"reply_to_message"`
}

type telegramCallbackQuery struct {
	ID      string           `json:"id"`
	From    telegramUser     `json:"from"`
	Message *telegramMessage `json:"message"`
	Data    string           `json:"data"`
}

type telegramUpdate struct {
	UpdateID      int64                  `json:"update_id"`
	Message       *telegramMessage       `json:"message"`
	CallbackQuery *telegramCallbackQuery `json:"callback_query"`
}

func (t *telegramChannel) Connect(ctx context.Context, bot domain.NotificationBot, cred Credential, sink InboundSink) (Conn, error) {
	token, err := ValidateTelegramToken(cred.Secret)
	if err != nil {
		return nil, err
	}
	connCtx, cancel := context.WithCancel(ctx)
	conn := &telegramConn{ch: t, bot: bot, token: token, cancel: cancel, done: make(chan struct{})}
	_, _, _ = t.call(connCtx, t.http, token, "deleteWebhook", map[string]any{"drop_pending_updates": false})
	go conn.pollLoop(connCtx, sink)
	return conn, nil
}

func (c *telegramConn) pollLoop(ctx context.Context, sink InboundSink) {
	defer c.once.Do(func() { close(c.done) })
	var offset int64
	for ctx.Err() == nil {
		status, data, err := c.ch.call(ctx, c.ch.pollHTTP, c.token, "getUpdates", map[string]any{
			"offset":          offset,
			"timeout":         c.ch.pollTimeout,
			"allowed_updates": []string{"message", "callback_query"},
		})
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(2 * time.Second):
				continue
			}
		}
		if status == http.StatusConflict || status == http.StatusUnauthorized {
			return
		}
		var rsp struct {
			OK     bool             `json:"ok"`
			Result []telegramUpdate `json:"result"`
		}
		if json.Unmarshal(data, &rsp) != nil || !rsp.OK {
			select {
			case <-ctx.Done():
				return
			case <-time.After(2 * time.Second):
				continue
			}
		}
		for _, upd := range rsp.Result {
			if upd.CallbackQuery != nil {
				if err := c.handleCallback(ctx, upd.CallbackQuery, sink); err != nil {
					goto retrySleep
				}
				offset = upd.UpdateID + 1
				continue
			}
			if upd.Message != nil {
				if ev, ok := telegramMessageEvent(c.bot, upd.UpdateID, upd.Message); ok {
					if _, err := sink(ctx, ev); err != nil {
						goto retrySleep
					}
				}
			}
			offset = upd.UpdateID + 1
		}
		continue
	retrySleep:
		select {
		case <-ctx.Done():
			return
		case <-time.After(1 * time.Second):
		}
	}
}

func telegramDisplayName(u *telegramUser) string {
	if u == nil {
		return ""
	}
	if strings.TrimSpace(u.Username) != "" {
		return "@" + strings.TrimSpace(u.Username)
	}
	return truncate(strings.TrimSpace(strings.TrimSpace(u.FirstName)+" "+strings.TrimSpace(u.LastName)), 191)
}

func telegramMessageEvent(bot domain.NotificationBot, updateID int64, msg *telegramMessage) (InboundEvent, bool) {
	if msg == nil || msg.From == nil || msg.From.IsBot {
		return InboundEvent{}, false
	}
	chatType := ""
	switch msg.Chat.Type {
	case "private":
		chatType = "single"
	case "group", "supergroup":
		chatType = "group"
	default:
		return InboundEvent{}, false
	}
	chatID := strconv.FormatInt(msg.Chat.ID, 10)
	msgID := strconv.FormatInt(msg.MessageID, 10)
	text := msg.Text
	msgType := "text"
	if strings.TrimSpace(text) == "" {
		msgType = "unsupported"
	}
	mentioned := chatType == "single"
	if chatType == "group" {
		if msg.ReplyToMessage != nil && msg.ReplyToMessage.From != nil && strconv.FormatInt(msg.ReplyToMessage.From.ID, 10) == bot.BotID {
			mentioned = true
		}
		if bot.BotUsername != "" && msg.Text != "" {
			target := "@" + strings.ToLower(bot.BotUsername)
			for _, ent := range msg.Entities {
				if ent.Type != "mention" && ent.Type != "bot_command" {
					continue
				}
				sub := telegramUTF16Slice(msg.Text, ent.Offset, ent.Length)
				if strings.EqualFold(sub, target) || strings.HasSuffix(strings.ToLower(sub), target) {
					mentioned = true
					if ent.Type == "mention" {
						text = strings.TrimSpace(strings.Replace(text, sub, "", 1))
					} else {
						text = strings.TrimSpace(strings.Replace(text, target, "", 1))
					}
					break
				}
			}
		}
	}
	parentID := ""
	if msg.ReplyToMessage != nil && msg.ReplyToMessage.MessageID != 0 {
		parentID = chatID + ":" + strconv.FormatInt(msg.ReplyToMessage.MessageID, 10)
	}
	return InboundEvent{
		Channel:    ChannelTelegram,
		AppID:      bot.BotID,
		EventID:    strconv.FormatInt(updateID, 10),
		MessageID:  chatID + ":" + msgID,
		SenderID:   strconv.FormatInt(msg.From.ID, 10),
		SenderName: telegramDisplayName(msg.From),
		ChatID:     chatID,
		ChatType:   chatType,
		MsgType:    msgType,
		Text:       text,
		Mentioned:  mentioned,
		ParentID:   parentID,
		Route:      ReplyRoute{MessageID: msgID},
	}, true
}

func telegramUTF16Slice(s string, offset, length int) string {
	if offset < 0 || length <= 0 {
		return ""
	}
	var pos, start, end int
	start, end = -1, -1
	for idx, r := range s {
		if pos == offset {
			start = idx
		}
		step := 1
		if r >= 0x10000 {
			step = 2
		}
		pos += step
		if start >= 0 && pos >= offset+length {
			end = idx + utf8.RuneLen(r)
			break
		}
	}
	if start < 0 {
		return ""
	}
	if end < 0 {
		end = len(s)
	}
	return s[start:end]
}

func (c *telegramConn) Reply(ctx context.Context, msg OutboundMessage) SendResult {
	return c.ch.sendMessage(ctx, c.bot, c.token, msg)
}

func (t *telegramChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	token, err := ValidateTelegramToken(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Telegram Bot Token"}
	}
	return t.sendMessage(ctx, bot, token, msg)
}

func (t *telegramChannel) sendMessage(ctx context.Context, bot domain.NotificationBot, token string, msg OutboundMessage) SendResult {
	if strings.TrimSpace(msg.ChatID) == "" {
		return SendResult{Outcome: Rejected, Code: "target_missing", SafeDetail: "Missing Telegram chat ID"}
	}
	if msg.Card != nil {
		return t.sendCardMessage(ctx, bot, token, msg)
	}
	chunks := splitTelegramText(msg.Text, telegramTextLimit)
	var lastMsgID string
	for i, chunk := range chunks {
		body := map[string]any{
			"chat_id":    msg.ChatID,
			"text":       html.EscapeString(chunk),
			"parse_mode": "HTML",
		}
		if i == 0 {
			if replyID, err := strconv.ParseInt(strings.TrimSpace(msg.Route.MessageID), 10, 64); err == nil && replyID > 0 {
				body["reply_to_message_id"] = replyID
				body["allow_sending_without_reply"] = true
			}
		}
		res := t.postSendMessage(ctx, token, body, chunk)
		if res.Outcome != Delivered {
			return res
		}
		lastMsgID = res.PlatformMessageID
	}
	return SendResult{Outcome: Delivered, PlatformMessageID: lastMsgID}
}

func (t *telegramChannel) postSendMessage(ctx context.Context, token string, body map[string]any, plainFallback string) SendResult {
	status, data, err := t.call(ctx, t.http, token, "sendMessage", body)
	if err == nil && status == http.StatusBadRequest && strings.Contains(string(data), "parse entities") && plainFallback != "" {
		delete(body, "parse_mode")
		body["text"] = plainFallback
		status, data, err = t.call(ctx, t.http, token, "sendMessage", body)
	}
	return classifyTelegramSend(status, data, err, fmt.Sprint(body["chat_id"]))
}

func classifyTelegramSend(status int, data []byte, err error, chatID string) SendResult {
	if err != nil {
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Telegram API"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Telegram send did not confirm delivery"}
	}
	var out struct {
		OK          bool   `json:"ok"`
		ErrorCode   int    `json:"error_code"`
		Description string `json:"description"`
		Parameters  *struct {
			RetryAfter int `json:"retry_after"`
		} `json:"parameters"`
		Result *struct {
			MessageID int64 `json:"message_id"`
			Chat      struct {
				ID int64 `json:"id"`
			} `json:"chat"`
		} `json:"result"`
	}
	_ = json.Unmarshal(data, &out)
	switch {
	case status == http.StatusOK && out.OK:
		msgID := ""
		if out.Result != nil && out.Result.MessageID != 0 {
			cid := chatID
			if out.Result.Chat.ID != 0 {
				cid = strconv.FormatInt(out.Result.Chat.ID, 10)
			}
			msgID = cid + ":" + strconv.FormatInt(out.Result.MessageID, 10)
		}
		return SendResult{Outcome: Delivered, PlatformMessageID: msgID}
	case status == http.StatusTooManyRequests || out.ErrorCode == 429:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Telegram rate limit exceeded; will retry"}
	case status >= 500 || out.ErrorCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(max(status, out.ErrorCode)), SafeDetail: "Telegram server error; delivery unknown"}
	case status == http.StatusUnauthorized || out.ErrorCode == 401:
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Telegram Bot Token was rejected"}
	default:
		detail := strings.TrimSpace(out.Description)
		if detail == "" {
			detail = fmt.Sprintf("Telegram rejected the message (HTTP %d)", status)
		}
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(max(status, out.ErrorCode)), SafeDetail: detail}
	}
}

func splitTelegramText(s string, maxRunes int) []string {
	if utf8.RuneCountInString(s) <= maxRunes {
		return []string{s}
	}
	var parts []string
	rem := s
	for len(rem) > 0 {
		if utf8.RuneCountInString(rem) <= maxRunes {
			parts = append(parts, rem)
			break
		}
		count, cut := 0, len(rem)
		lastNewline := -1
		for idx, r := range rem {
			if r == '\n' {
				lastNewline = idx
			}
			count++
			if count >= maxRunes {
				cut = idx
				break
			}
		}
		if lastNewline > cut/2 {
			cut = lastNewline + 1
		}
		parts = append(parts, strings.TrimSpace(rem[:cut]))
		rem = strings.TrimSpace(rem[cut:])
	}
	return parts
}
