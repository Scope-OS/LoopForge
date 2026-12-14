package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const discordEmbedDescLimit = 4096

var (
	discordSnowflakePattern = regexp.MustCompile(`^[0-9]{15,25}$`)
	discordTokenPattern     = regexp.MustCompile(`^[A-Za-z0-9._-]{16,128}$`)
	errDiscordWebhookURL    = errors.New("enter a valid Discord Webhook URL (https://discord.com/api/webhooks/<id>/<token>)")
)

// DiscordWebhookURL validates and normalizes a Discord webhook URL.
func DiscordWebhookURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	u, err := url.Parse(trimmed)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" {
		return "", errDiscordWebhookURL
	}
	host := strings.ToLower(u.Host)
	if host == "discordapp.com" {
		host = "discord.com"
	}
	if host != "discord.com" {
		return "", errDiscordWebhookURL
	}
	trimmedPath := strings.Trim(u.Path, "/")
	parts := strings.Split(trimmedPath, "/")
	if len(parts) != 4 || parts[0] != "api" || parts[1] != "webhooks" {
		return "", errDiscordWebhookURL
	}
	if !discordSnowflakePattern.MatchString(parts[2]) || !discordTokenPattern.MatchString(parts[3]) {
		return "", errDiscordWebhookURL
	}
	return "https://discord.com/api/webhooks/" + parts[2] + "/" + parts[3], nil
}

type discordWebhookChannel struct {
	http             *http.Client
	overrideEndpoint string // tests only
}

func newDiscordWebhookChannel() *discordWebhookChannel {
	return &discordWebhookChannel{
		http: &http.Client{
			Timeout: 15 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (d *discordWebhookChannel) Kind() string { return ChannelDiscordWebhook }

func (d *discordWebhookChannel) Verify(_ context.Context, _ domain.NotificationBot, cred Credential) (Verification, error) {
	_, err := DiscordWebhookURL(cred.Secret)
	return Verification{}, err
}

func (d *discordWebhookChannel) Connect(context.Context, domain.NotificationBot, Credential, InboundSink) (Conn, error) {
	return nil, ErrChannelNotReady
}

func discordEmbedColor(meta *WebhookMeta) int {
	if meta == nil {
		return 0x3B82F6
	}
	switch meta.Event {
	case "succeeded":
		return 0x22C55E
	case "failed":
		return 0xEF4444
	case "waiting", "waiting_reminder":
		return 0xF59E0B
	default:
		return 0x3B82F6
	}
}

func (d *discordWebhookChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	target, err := DiscordWebhookURL(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Discord webhook URL"}
	}
	if d.overrideEndpoint != "" {
		target = d.overrideEndpoint
	}
	desc := strings.TrimSpace(msg.Markdown)
	if desc == "" {
		desc = msg.Text
	}
	embed := map[string]any{
		"description": truncateUTF8(desc, discordEmbedDescLimit),
		"color":       discordEmbedColor(msg.WebhookMeta),
	}
	title := bot.Name
	if msg.WebhookMeta != nil {
		if strings.TrimSpace(msg.WebhookMeta.Title) != "" {
			title = msg.WebhookMeta.Title
		}
		if strings.TrimSpace(msg.WebhookMeta.DetailsURL) != "" {
			embed["url"] = msg.WebhookMeta.DetailsURL
		}
	}
	if strings.TrimSpace(title) != "" {
		embed["title"] = truncateUTF8(title, 256)
	}
	var mentions []string
	for _, id := range msg.Mentions.UserIDs {
		mentions = append(mentions, "<@"+id+">")
	}
	parse := []string{}
	if msg.Mentions.All {
		mentions = append(mentions, "@everyone")
		parse = append(parse, "everyone")
	}
	users := append([]string{}, msg.Mentions.UserIDs...)
	payload := map[string]any{
		"embeds": []map[string]any{embed},
		"allowed_mentions": map[string]any{
			"parse": parse,
			"users": users,
		},
	}
	if len(mentions) > 0 {
		payload["content"] = strings.Join(mentions, " ")
	}
	raw, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target+"?wait=true", bytes.NewReader(raw))
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "request", SafeDetail: "Failed to build Discord webhook request"}
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := d.http.Do(req)
	if err != nil {
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Discord"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Discord webhook did not return a response; delivery status unknown"}
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 16384))
	switch {
	case resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNoContent:
		var out struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(data, &out)
		return SendResult{Outcome: Delivered, PlatformMessageID: out.ID}
	case resp.StatusCode == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Discord rate limit exceeded; will retry"}
	case resp.StatusCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Discord returned a server error; delivery status unknown"}
	default:
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Discord rejected the webhook request (HTTP " + strconv.Itoa(resp.StatusCode) + ")"}
	}
}
