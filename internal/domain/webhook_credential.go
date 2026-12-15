package domain

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strings"
)

// WebhookCredential is the sealed secret bundle for generic outbound webhooks.
type WebhookCredential struct {
	URL           string            `json:"url"`
	SigningSecret string            `json:"signingSecret,omitempty"`
	Headers       map[string]string `json:"headers,omitempty"`
}

const maxWebhookCustomHeaders = 10

func EncodeWebhookCredential(c WebhookCredential) (string, error) {
	raw, err := json.Marshal(c)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func DecodeWebhookCredential(raw string) (WebhookCredential, error) {
	var c WebhookCredential
	if err := json.Unmarshal([]byte(raw), &c); err != nil {
		return WebhookCredential{}, err
	}
	if strings.TrimSpace(c.URL) == "" {
		return WebhookCredential{}, errors.New("webhook url is missing")
	}
	return c, nil
}

// MergeWebhookCredential merges an edit request onto an existing decrypted bundle
// without wiping omitted secret fields unless explicitly cleared.
func MergeWebhookCredential(existing, patch WebhookCredential, clearSigningSecret, clearHeaders bool) WebhookCredential {
	out := WebhookCredential{
		URL:           strings.TrimSpace(patch.URL),
		SigningSecret: strings.TrimSpace(patch.SigningSecret),
	}
	if out.URL == "" {
		out.URL = existing.URL
	}
	switch {
	case clearSigningSecret:
		out.SigningSecret = ""
	case out.SigningSecret == "":
		out.SigningSecret = existing.SigningSecret
	}
	out.Headers = mergeHeaders(existing.Headers, patch.Headers, clearHeaders)
	return out
}

func mergeHeaders(existing, patch map[string]string, clear bool) map[string]string {
	switch {
	case clear:
		return nil
	case patch == nil:
		if len(existing) == 0 {
			return nil
		}
		out := make(map[string]string, len(existing))
		for k, v := range existing {
			out[k] = v
		}
		return out
	default:
		out := make(map[string]string, len(patch))
		for k, v := range patch {
			key := strings.TrimSpace(k)
			if key == "" {
				continue
			}
			if v == "" {
				if prev, ok := lookupHeaderCaseInsensitive(existing, key); ok {
					out[key] = prev
					continue
				}
			}
			out[key] = v
		}
		return out
	}
}

func lookupHeaderCaseInsensitive(m map[string]string, target string) (string, bool) {
	for k, v := range m {
		if strings.EqualFold(k, target) {
			return v, true
		}
	}
	return "", false
}

// ValidateWebhookHeaders checks custom header names and values for safety.
func ValidateWebhookHeaders(headers map[string]string) (map[string]string, error) {
	if len(headers) == 0 {
		return nil, nil
	}
	if len(headers) > maxWebhookCustomHeaders {
		return nil, fmt.Errorf("at most %d custom headers are allowed", maxWebhookCustomHeaders)
	}
	out := make(map[string]string, len(headers))
	seen := make(map[string]bool, len(headers))
	for rawKey, val := range headers {
		key := strings.TrimSpace(rawKey)
		if key == "" || len(key) > 64 || !validHTTPToken(key) {
			return nil, fmt.Errorf("invalid header name %q", rawKey)
		}
		lower := strings.ToLower(key)
		if seen[lower] {
			return nil, fmt.Errorf("duplicate header name %q", key)
		}
		seen[lower] = true
		if isReservedWebhookHeader(lower) {
			return nil, fmt.Errorf("header %q cannot be overridden", key)
		}
		if strings.ContainsAny(val, "\r\n\x00") || len(val) > 1024 {
			return nil, fmt.Errorf("invalid value for header %q", key)
		}
		out[key] = val
	}
	return out, nil
}

func isReservedWebhookHeader(lower string) bool {
	switch lower {
	case "host", "content-length", "transfer-encoding", "connection", "user-agent", "content-type":
		return true
	}
	return strings.HasPrefix(lower, "x-loopforge-")
}

func validHTTPToken(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') {
			continue
		}
		switch c {
		case '!', '#', '$', '%', '&', '\'', '*', '+', '-', '.', '^', '_', '`', '|', '~':
			continue
		default:
			return false
		}
	}
	return true
}

// SanitizeWebhookSettings extracts non-secret display metadata for storage in NotificationBot.Payload.
func SanitizeWebhookSettings(cred WebhookCredential, bodyTemplate string) *WebhookSettings {
	names := make([]string, 0, len(cred.Headers))
	for k := range cred.Headers {
		names = append(names, k)
	}
	sort.Strings(names)
	return &WebhookSettings{
		DisplayHost:             SanitizedWebhookDisplayHost(cred.URL),
		SigningSecretConfigured: strings.TrimSpace(cred.SigningSecret) != "",
		HeaderNames:             names,
		BodyTemplate:            bodyTemplate,
	}
}

func SanitizedWebhookDisplayHost(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host + u.EscapedPath()
}
