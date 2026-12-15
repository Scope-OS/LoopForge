package domain

import (
	"encoding/json"
	"errors"
	"strings"
)

// SlackCredential holds the sealed dual-token bundle for Slack Socket Mode bots.
type SlackCredential struct {
	BotToken string `json:"botToken"`
	AppToken string `json:"appToken"`
}

func EncodeSlackCredential(c SlackCredential) (string, error) {
	raw, err := json.Marshal(c)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func DecodeSlackCredential(raw string) (SlackCredential, error) {
	var c SlackCredential
	if err := json.Unmarshal([]byte(raw), &c); err != nil {
		return SlackCredential{}, err
	}
	return ValidateSlackCredential(c)
}

// ValidateSlackCredential checks that both Slack Bot and App-Level Socket Mode tokens have valid formats.
func ValidateSlackCredential(c SlackCredential) (SlackCredential, error) {
	out := SlackCredential{
		BotToken: strings.TrimSpace(c.BotToken),
		AppToken: strings.TrimSpace(c.AppToken),
	}
	if len(out.BotToken) < 20 || len(out.BotToken) > 256 || strings.ContainsAny(out.BotToken, " \t\r\n") || !strings.HasPrefix(out.BotToken, "xoxb-") {
		return SlackCredential{}, errors.New("enter a valid Slack Bot Token starting with xoxb-")
	}
	if len(out.AppToken) < 20 || len(out.AppToken) > 256 || strings.ContainsAny(out.AppToken, " \t\r\n") || !strings.HasPrefix(out.AppToken, "xapp-") {
		return SlackCredential{}, errors.New("enter a valid Slack App-Level Token starting with xapp-")
	}
	return out, nil
}

// MergeSlackCredential preserves omitted tokens when updating an existing Slack bot configuration.
func MergeSlackCredential(existing, patch SlackCredential) SlackCredential {
	out := SlackCredential{
		BotToken: strings.TrimSpace(patch.BotToken),
		AppToken: strings.TrimSpace(patch.AppToken),
	}
	if out.BotToken == "" {
		out.BotToken = strings.TrimSpace(existing.BotToken)
	}
	if out.AppToken == "" {
		out.AppToken = strings.TrimSpace(existing.AppToken)
	}
	return out
}
