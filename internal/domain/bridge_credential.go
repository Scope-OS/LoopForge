package domain

import (
	"encoding/json"
	"errors"
	"sort"
	"strings"
)

// BridgeCredential holds the sealed outbound and inbound HTTP secrets for custom bridge bots.
type BridgeCredential struct {
	OutboundURL    string            `json:"outboundUrl"`
	OutboundSecret string            `json:"outboundSecret,omitempty"`
	InboundSecret  string            `json:"inboundSecret,omitempty"`
	Headers        map[string]string `json:"headers,omitempty"`
}

func EncodeBridgeCredential(c BridgeCredential) (string, error) {
	raw, err := json.Marshal(c)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func DecodeBridgeCredential(raw string) (BridgeCredential, error) {
	var c BridgeCredential
	if err := json.Unmarshal([]byte(raw), &c); err != nil {
		return BridgeCredential{}, err
	}
	if strings.TrimSpace(c.OutboundURL) == "" {
		return BridgeCredential{}, errors.New("bridge outbound url is missing")
	}
	return c, nil
}

// MergeBridgeCredential merges updated fields onto an existing bridge bundle while
// keeping omitted secrets intact unless explicitly cleared.
func MergeBridgeCredential(existing, patch BridgeCredential, clearOutboundSecret, clearHeaders bool) BridgeCredential {
	out := BridgeCredential{
		OutboundURL:    strings.TrimSpace(patch.OutboundURL),
		OutboundSecret: strings.TrimSpace(patch.OutboundSecret),
		InboundSecret:  strings.TrimSpace(patch.InboundSecret),
	}
	if out.OutboundURL == "" {
		out.OutboundURL = existing.OutboundURL
	}
	switch {
	case clearOutboundSecret:
		out.OutboundSecret = ""
	case out.OutboundSecret == "":
		out.OutboundSecret = existing.OutboundSecret
	}
	if out.InboundSecret == "" {
		out.InboundSecret = existing.InboundSecret
	}
	out.Headers = mergeHeaders(existing.Headers, patch.Headers, clearHeaders)
	return out
}

// SanitizeBridgeSettings extracts non-secret bridge configuration for storage in NotificationBot.Payload.
func SanitizeBridgeSettings(botID string, cred BridgeCredential) *BridgeSettings {
	names := make([]string, 0, len(cred.Headers))
	for k := range cred.Headers {
		names = append(names, k)
	}
	sort.Strings(names)
	path := ""
	if strings.TrimSpace(botID) != "" {
		path = "/api/bot-bridges/" + strings.TrimSpace(botID) + "/inbound"
	}
	return &BridgeSettings{
		OutboundHost:             SanitizedWebhookDisplayHost(cred.OutboundURL),
		OutboundSecretConfigured: strings.TrimSpace(cred.OutboundSecret) != "",
		InboundSecretConfigured:  strings.TrimSpace(cred.InboundSecret) != "",
		HeaderNames:              names,
		InboundPath:              path,
	}
}
