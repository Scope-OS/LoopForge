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
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"text/template"
	"time"
)

const (
	genericWebhookMaxTemplateBytes = 8192
	genericWebhookMaxBodyBytes     = 65536
)

type webhookEnvelope struct {
	Event      string                 `json:"event"`
	DeliveryID string                 `json:"deliveryId"`
	Timestamp  string                 `json:"timestamp"`
	Bot        webhookBotPayload      `json:"bot"`
	Project    webhookProjectPayload  `json:"project"`
	Run        webhookRunPayload      `json:"run"`
	Text       string                 `json:"text"`
	Markdown   string                 `json:"markdown"`
	DetailsURL string                 `json:"detailsUrl"`
	Mentions   webhookMentionsPayload `json:"mentions"`
}

type webhookBotPayload struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type webhookProjectPayload struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type webhookRunPayload struct {
	ID         string `json:"id"`
	SourceType string `json:"sourceType"`
	SourceName string `json:"sourceName"`
}

type webhookMentionsPayload struct {
	UserIDs []string `json:"userIds"`
	All     bool     `json:"all"`
}

var webhookTemplateFuncs = template.FuncMap{
	"toJson": func(v any) (string, error) {
		b, err := json.Marshal(v)
		if err != nil {
			return "", err
		}
		return string(b), nil
	},
	"truncate": func(n int, s string) string {
		if n <= 0 {
			return ""
		}
		return truncateUTF8(s, n)
	},
	"join": func(sep string, items []string) string {
		return strings.Join(items, sep)
	},
	"default": func(fallback, val string) string {
		if strings.TrimSpace(val) == "" {
			return fallback
		}
		return val
	},
	"upper": strings.ToUpper,
	"lower": strings.ToLower,
}

func parseWebhookTemplate(src string) (*template.Template, error) {
	if len(src) > genericWebhookMaxTemplateBytes {
		return nil, fmt.Errorf("body template exceeds %d bytes", genericWebhookMaxTemplateBytes)
	}
	return template.New("webhook").Funcs(webhookTemplateFuncs).Option("missingkey=zero").Parse(src)
}

// ValidateGenericWebhookTemplate ensures a user-provided template parses and produces valid JSON <= 64 KB.
func ValidateGenericWebhookTemplate(src string) error {
	if strings.TrimSpace(src) == "" {
		return nil
	}
	tpl, err := parseWebhookTemplate(src)
	if err != nil {
		return fmt.Errorf("invalid body template: %w", err)
	}
	sample := webhookEnvelope{
		Event:      "succeeded",
		DeliveryID: "deliv-sample",
		Timestamp:  "2026-12-14T00:00:00Z",
		Bot:        webhookBotPayload{ID: "bot-sample", Name: "Sample Bot"},
		Project:    webhookProjectPayload{ID: "proj-sample", Name: "Sample Project"},
		Run:        webhookRunPayload{ID: "run-sample", SourceType: "run", SourceName: "Sample LOOP"},
		Text:       "Sample notification body",
		Markdown:   "### Sample notification body",
		DetailsURL: "https://loopforge.example/#/runs/run-sample",
		Mentions:   webhookMentionsPayload{UserIDs: []string{"alice"}, All: false},
	}
	var buf bytes.Buffer
	if err := tpl.Execute(&buf, sample); err != nil {
		return fmt.Errorf("body template execution failed: %w", err)
	}
	if buf.Len() > genericWebhookMaxBodyBytes {
		return fmt.Errorf("rendered body exceeds %d bytes", genericWebhookMaxBodyBytes)
	}
	if !json.Valid(buf.Bytes()) {
		return errors.New("rendered body template must produce valid JSON")
	}
	return nil
}

type genericWebhookChannel struct {
	allowlist string
	http      *http.Client
}

func newGenericWebhookChannel() *genericWebhookChannel {
	return newGenericWebhookChannelWithAllowlist(envWebhookAllowlist())
}

func newGenericWebhookChannelWithAllowlist(allowlist string) *genericWebhookChannel {
	return &genericWebhookChannel{
		allowlist: allowlist,
		http:      newSSRFProtectedClient(15*time.Second, allowlist),
	}
}

func (g *genericWebhookChannel) Kind() string { return ChannelWebhook }

func (g *genericWebhookChannel) Verify(_ context.Context, bot domain.NotificationBot, cred Credential) (Verification, error) {
	parsed, err := domain.DecodeWebhookCredential(cred.Secret)
	if err != nil {
		return Verification{}, err
	}
	if _, err := ValidateGenericWebhookURL(parsed.URL, g.allowlist); err != nil {
		return Verification{}, err
	}
	if _, err := domain.ValidateWebhookHeaders(parsed.Headers); err != nil {
		return Verification{}, err
	}
	if bot.Webhook != nil {
		if err := ValidateGenericWebhookTemplate(bot.Webhook.BodyTemplate); err != nil {
			return Verification{}, err
		}
	}
	return Verification{}, nil
}

func (g *genericWebhookChannel) Connect(context.Context, domain.NotificationBot, Credential, InboundSink) (Conn, error) {
	return nil, ErrChannelNotReady
}

func buildGenericWebhookBody(bot domain.NotificationBot, msg OutboundMessage, now time.Time) ([]byte, string, error) {
	meta := WebhookMeta{}
	if msg.WebhookMeta != nil {
		meta = *msg.WebhookMeta
	}
	if meta.Event == "" {
		meta.Event = "notification"
	}
	if meta.BotID == "" {
		meta.BotID = bot.ID
	}
	if meta.BotName == "" {
		meta.BotName = bot.Name
	}
	if meta.ProjectID == "" {
		meta.ProjectID = bot.ProjectID
	}
	users := msg.Mentions.UserIDs
	if users == nil {
		users = []string{}
	}
	md := msg.Markdown
	if md == "" {
		md = msg.Text
	}
	env := webhookEnvelope{
		Event:      meta.Event,
		DeliveryID: msg.InteractionID,
		Timestamp:  now.UTC().Format(time.RFC3339),
		Bot:        webhookBotPayload{ID: meta.BotID, Name: meta.BotName},
		Project:    webhookProjectPayload{ID: meta.ProjectID, Name: meta.ProjectName},
		Run:        webhookRunPayload{ID: meta.RunID, SourceType: meta.SourceType, SourceName: meta.SourceName},
		Text:       msg.Text,
		Markdown:   md,
		DetailsURL: meta.DetailsURL,
		Mentions:   webhookMentionsPayload{UserIDs: users, All: msg.Mentions.All},
	}
	if bot.Webhook == nil || strings.TrimSpace(bot.Webhook.BodyTemplate) == "" {
		raw, err := json.Marshal(env)
		return raw, meta.Event, err
	}
	tpl, err := parseWebhookTemplate(bot.Webhook.BodyTemplate)
	if err != nil {
		return nil, meta.Event, err
	}
	var buf bytes.Buffer
	if err := tpl.Execute(&buf, env); err != nil {
		return nil, meta.Event, err
	}
	if buf.Len() > genericWebhookMaxBodyBytes || !json.Valid(buf.Bytes()) {
		return nil, meta.Event, errors.New("rendered webhook body is invalid or exceeds 64 KB")
	}
	return buf.Bytes(), meta.Event, nil
}

func (g *genericWebhookChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	parsed, err := domain.DecodeWebhookCredential(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid webhook credentials"}
	}
	target, err := ValidateGenericWebhookURL(parsed.URL, g.allowlist)
	if err != nil {
		code := "credential_invalid"
		if errors.Is(err, ErrSSRFBlocked) {
			code = "ssrf_blocked"
		}
		return SendResult{Outcome: Rejected, Code: code, SafeDetail: err.Error()}
	}
	now := time.Now().UTC()
	body, eventName, err := buildGenericWebhookBody(bot, msg, now)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "template_error", SafeDetail: err.Error()}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(body))
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "request", SafeDetail: "Failed to build webhook request"}
	}
	for k, v := range parsed.Headers {
		req.Header.Set(k, v)
	}
	ts := strconv.FormatInt(now.Unix(), 10)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "LoopForge-Webhook/1.0")
	req.Header.Set("X-LoopForge-Event", eventName)
	req.Header.Set("X-LoopForge-Delivery", msg.InteractionID)
	req.Header.Set("X-LoopForge-Timestamp", ts)
	if strings.TrimSpace(parsed.SigningSecret) != "" {
		mac := hmac.New(sha256.New, []byte(parsed.SigningSecret))
		mac.Write([]byte(ts + "."))
		mac.Write(body)
		req.Header.Set("X-LoopForge-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	}
	resp, err := g.http.Do(req)
	if err != nil {
		if errors.Is(err, ErrSSRFBlocked) {
			return SendResult{Outcome: Rejected, Code: "ssrf_blocked", SafeDetail: ErrSSRFBlocked.Error()}
		}
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to webhook endpoint"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Webhook request did not return a response; delivery status unknown"}
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		return SendResult{Outcome: Delivered}
	case resp.StatusCode == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Webhook endpoint returned HTTP 429; will retry"}
	case resp.StatusCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Webhook endpoint returned HTTP " + strconv.Itoa(resp.StatusCode)}
	default:
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Webhook endpoint rejected the request (HTTP " + strconv.Itoa(resp.StatusCode) + ")"}
	}
}
