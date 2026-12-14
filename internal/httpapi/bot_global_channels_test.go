package httpapi

import (
	"agentflow/internal/botinteraction"
	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/notification"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

type fakeGlobalChannel struct {
	kind   string
	verify botinteraction.Verification
	push   botinteraction.SendResult
}

func (f *fakeGlobalChannel) Kind() string { return f.kind }
func (f *fakeGlobalChannel) Verify(context.Context, domain.NotificationBot, botinteraction.Credential) (botinteraction.Verification, error) {
	return f.verify, nil
}
func (f *fakeGlobalChannel) Connect(context.Context, domain.NotificationBot, botinteraction.Credential, botinteraction.InboundSink) (botinteraction.Conn, error) {
	return nil, botinteraction.ErrChannelNotReady
}
func (f *fakeGlobalChannel) Push(context.Context, domain.NotificationBot, botinteraction.Credential, botinteraction.OutboundMessage) botinteraction.SendResult {
	if f.push.Outcome != "" {
		return f.push
	}
	return botinteraction.SendResult{Outcome: botinteraction.Delivered, PlatformMessageID: "-10099:1"}
}

func TestGlobalChannelsSaveMergeAndSecretIsolation(t *testing.T) {
	f := cvBNewHTTPFixture(t)
	k, _ := credcrypt.Parse("k1:" + base64.StdEncoding.EncodeToString([]byte(strings.Repeat("k", 32))))
	f.s.SetCredentialKeyring(k)
	nh := &notificationHandlers{deps: &deps{repo: f.s, engine: f.e}, service: notification.New(f.s)}
	nh.service.Interactions.RegisterChannel(&fakeGlobalChannel{
		kind:   domain.BotChannelTelegram,
		verify: botinteraction.Verification{BotID: "987654", BotUsername: "loop_tg_bot"},
	})

	// 1. Create Telegram bot with token only (no botId required) + verify manual group target.
	tgReq := map[string]any{
		"projectId":          "platform",
		"name":               "TG Alerts",
		"channel":            "telegram",
		"secret":             "987654:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
		"enabled":            true,
		"interactionEnabled": true,
		"allowedChatIds":     []string{"-10099", " 12345 ", "-10099"},
	}
	rec := cvBDirectHandlerRequest(t, f, http.MethodPost, "/api/notification-bots", tgReq, nh.bots, nil, true)
	if rec.Code != 200 {
		t.Fatalf("create telegram status=%d body=%s", rec.Code, rec.Body.String())
	}
	var created domain.NotificationBot
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	if created.BotID != "987654" || created.BotUsername != "loop_tg_bot" || len(created.AllowedChatIDs) != 2 {
		t.Fatalf("created telegram = %+v", created)
	}

	// Verify manual Telegram group target via PUT.
	tgPut := map[string]any{
		"projectId":          "platform",
		"name":               "TG Alerts",
		"channel":            "telegram",
		"botId":              "987654",
		"enabled":            true,
		"interactionEnabled": true,
		"targetId":           "-10099",
		"targetType":         "group",
		"targetName":         "Release Room",
		"configVersion":      created.ConfigVersion,
	}
	recGroup := cvBDirectHandlerRequest(t, f, http.MethodPut, "/api/notification-bots/"+created.ID, tgPut, nh.bot, map[string]string{"id": created.ID}, true)
	if recGroup.Code != 200 {
		t.Fatalf("verify group status=%d body=%s", recGroup.Code, recGroup.Body.String())
	}
	var updatedTG domain.NotificationBot
	_ = json.Unmarshal(recGroup.Body.Bytes(), &updatedTG)
	if updatedTG.Target == nil || updatedTG.Target.ID != "-10099" || updatedTG.Target.Type != "group" || updatedTG.Target.Name != "Release Room" {
		t.Fatalf("updated telegram target = %+v", updatedTG.Target)
	}

	// 2. Create Generic Webhook with secret query URL + signingSecret + custom header; verify secrets never leak.
	whReq := map[string]any{
		"projectId": "platform",
		"name":      "n8n Relay",
		"channel":   "webhook",
		"enabled":   true,
		"webhook": map[string]any{
			"url":           "https://hooks.example.com/ingest?apiKey=secret123",
			"signingSecret": "hmac-1",
			"headers":       map[string]string{"Authorization": "Bearer tok-1"},
			"bodyTemplate":  `{"msg": {{toJson .Text}}}`,
		},
	}
	recWH := cvBDirectHandlerRequest(t, f, http.MethodPost, "/api/notification-bots", whReq, nh.bots, nil, true)
	if recWH.Code != 200 {
		t.Fatalf("create webhook status=%d body=%s", recWH.Code, recWH.Body.String())
	}
	if strings.Contains(recWH.Body.String(), "secret123") || strings.Contains(recWH.Body.String(), "hmac-1") || strings.Contains(recWH.Body.String(), "tok-1") {
		t.Fatalf("secret leaked in response: %s", recWH.Body.String())
	}
	var whBot domain.NotificationBot
	_ = json.Unmarshal(recWH.Body.Bytes(), &whBot)
	if whBot.Webhook == nil || whBot.Webhook.DisplayHost != "https://hooks.example.com/ingest" || !whBot.Webhook.SigningSecretConfigured {
		t.Fatalf("webhook settings = %+v", whBot.Webhook)
	}

	// Partial edit preserves URL, signingSecret, and existing header secret.
	whEdit := map[string]any{
		"projectId":     "platform",
		"name":          "n8n Relay v2",
		"channel":       "webhook",
		"enabled":       true,
		"configVersion": whBot.ConfigVersion,
		"webhook": map[string]any{
			"bodyTemplate": `{"v2": {{toJson .Text}}}`,
		},
	}
	recWHEdit := cvBDirectHandlerRequest(t, f, http.MethodPut, "/api/notification-bots/"+whBot.ID, whEdit, nh.bot, map[string]string{"id": whBot.ID}, true)
	if recWHEdit.Code != 200 {
		t.Fatalf("edit webhook status=%d body=%s", recWHEdit.Code, recWHEdit.Body.String())
	}
	rawCred, err := f.s.BotCredential(whBot.ID)
	if err != nil {
		t.Fatal(err)
	}
	cred, err := domain.DecodeWebhookCredential(rawCred)
	if err != nil || cred.URL != "https://hooks.example.com/ingest?apiKey=secret123" || cred.SigningSecret != "hmac-1" || cred.Headers["Authorization"] != "Bearer tok-1" {
		t.Fatalf("merged webhook secret = %+v, err=%v", cred, err)
	}

	// 3. Create Slack Webhook.
	slackReq := map[string]any{
		"projectId": "platform",
		"name":      "Slack Alerts",
		"channel":   "slack_webhook",
		"secret":    "https://hooks.slack.com/services/" + "T00000001/" + "B00000002/" + "XXXXXXXXXXXXXXXXXXXXXXXX",
		"enabled":   true,
	}
	recSlack := cvBDirectHandlerRequest(t, f, http.MethodPost, "/api/notification-bots", slackReq, nh.bots, nil, true)
	if recSlack.Code != 200 {
		t.Fatalf("create slack webhook status=%d body=%s", recSlack.Code, recSlack.Body.String())
	}
}
