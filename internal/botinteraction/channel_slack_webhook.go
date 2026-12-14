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

const slackWebhookTextLimit = 38000

var (
	slackSegmentPattern = regexp.MustCompile(`^[A-Za-z0-9]{6,64}$`)
	errSlackWebhookURL  = errors.New("enter a valid Slack Incoming Webhook URL (https://hooks.slack.com/services/...)")
)

// SlackWebhookURL validates and normalizes a Slack Incoming Webhook URL.
func SlackWebhookURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	u, err := url.Parse(trimmed)
	if err != nil || u.Scheme != "https" || u.Host != "hooks.slack.com" || u.RawQuery != "" || u.User != nil || u.Fragment != "" {
		return "", errSlackWebhookURL
	}
	parts := strings.Split(strings.TrimPrefix(u.Path, "/"), "/")
	if len(parts) != 4 || parts[0] != "services" {
		return "", errSlackWebhookURL
	}
	for _, seg := range parts[1:] {
		if !slackSegmentPattern.MatchString(seg) {
			return "", errSlackWebhookURL
		}
	}
	return "https://hooks.slack.com" + u.Path, nil
}

type slackWebhookChannel struct {
	http             *http.Client
	overrideEndpoint string // tests only
}

func newSlackWebhookChannel() *slackWebhookChannel {
	return &slackWebhookChannel{
		http: &http.Client{
			Timeout: 15 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (s *slackWebhookChannel) Kind() string { return ChannelSlackWebhook }

func (s *slackWebhookChannel) Verify(_ context.Context, _ domain.NotificationBot, cred Credential) (Verification, error) {
	_, err := SlackWebhookURL(cred.Secret)
	return Verification{}, err
}

func (s *slackWebhookChannel) Connect(context.Context, domain.NotificationBot, Credential, InboundSink) (Conn, error) {
	return nil, ErrChannelNotReady
}

func (s *slackWebhookChannel) Push(ctx context.Context, _ domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	target, err := SlackWebhookURL(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Slack webhook URL"}
	}
	if s.overrideEndpoint != "" {
		target = s.overrideEndpoint
	}
	text := strings.TrimSpace(msg.Markdown)
	if text == "" {
		text = msg.Text
	}
	var mentions []string
	for _, id := range msg.Mentions.UserIDs {
		mentions = append(mentions, "<@"+id+">")
	}
	if msg.Mentions.All {
		mentions = append(mentions, "<!channel>")
	}
	if len(mentions) > 0 {
		suffix := strings.Join(mentions, " ")
		text = truncateUTF8(text, slackWebhookTextLimit-len(suffix)-1) + "\n" + suffix
	} else {
		text = truncateUTF8(text, slackWebhookTextLimit)
	}
	raw, _ := json.Marshal(map[string]string{"text": text})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(raw))
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "request", SafeDetail: "Failed to build Slack webhook request"}
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.http.Do(req)
	if err != nil {
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Slack"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Slack webhook did not return a response; delivery status unknown"}
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	switch {
	case resp.StatusCode == http.StatusOK:
		return SendResult{Outcome: Delivered}
	case resp.StatusCode == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Slack rate limit exceeded; will retry"}
	case resp.StatusCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Slack returned a server error; delivery status unknown"}
	default:
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Slack rejected the webhook request (HTTP " + strconv.Itoa(resp.StatusCode) + ")"}
	}
}
