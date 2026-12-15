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

	// 4. Create interactive Slack bot with dual-token bundle and update one token without wiping the other.
	nh.service.Interactions.RegisterChannel(&fakeGlobalChannel{
		kind: domain.BotChannelSlack,
		verify: botinteraction.Verification{
			TenantKey:   "T_ACME_1",
			TenantName:  "Acme",
			BotID:       "U_SLACK_BOT",
			BotUsername: "loopforge_slack",
		},
	})
	slackBotTok := "xoxb-" + "1234567890-" + "222222222222-" + "abcdefghijklmnopqrstuv"
	slackAppTok := "xapp-" + "1-A1234567890-" + "333333333333-" + "uvwxyz0123456789abcdef"
	recSlackBot := cvBDirectHandlerRequest(t, f, http.MethodPost, "/api/notification-bots", map[string]any{
		"projectId":          "platform",
		"name":               "Slack Bot",
		"channel":            "slack",
		"enabled":            true,
		"interactionEnabled": true,
		"slack": map[string]any{
			"botToken": slackBotTok,
			"appToken": slackAppTok,
		},
	}, nh.bots, nil, true)
	if recSlackBot.Code != 200 {
		t.Fatalf("create slack bot status=%d body=%s", recSlackBot.Code, recSlackBot.Body.String())
	}
	var createdSlack domain.NotificationBot
	if err := json.Unmarshal(recSlackBot.Body.Bytes(), &createdSlack); err != nil {
		t.Fatal(err)
	}
	if createdSlack.BotID != "U_SLACK_BOT" || createdSlack.BotUsername != "loopforge_slack" || createdSlack.TenantName != "Acme" {
		t.Fatalf("created slack bot = %+v", createdSlack)
	}
	if strings.Contains(recSlackBot.Body.String(), "xoxb-") || strings.Contains(recSlackBot.Body.String(), "xapp-") {
		t.Fatalf("slack response leaked secret: %s", recSlackBot.Body.String())
	}
	// Update only appToken while omitting botToken.
	newAppTok := "xapp-" + "1-A9999999999-" + "444444444444-" + "fedcba9876543210zyxwvu"
	recSlackUpd := cvBDirectHandlerRequest(t, f, http.MethodPut, "/api/notification-bots/"+createdSlack.ID, map[string]any{
		"projectId":          "platform",
		"name":               "Slack Bot Renamed",
		"channel":            "slack",
		"botId":              createdSlack.BotID,
		"enabled":            true,
		"interactionEnabled": true,
		"configVersion":      createdSlack.ConfigVersion,
		"slack": map[string]any{
			"appToken": newAppTok,
		},
	}, nh.bot, map[string]string{"id": createdSlack.ID}, true)
	if recSlackUpd.Code != 200 {
		t.Fatalf("update slack bot status=%d body=%s", recSlackUpd.Code, recSlackUpd.Body.String())
	}
	rawSlackCred, err := f.s.BotCredential(createdSlack.ID)
	if err != nil {
		t.Fatal(err)
	}
	mergedSlack, err := domain.DecodeSlackCredential(rawSlackCred)
	if err != nil || mergedSlack.BotToken != slackBotTok || mergedSlack.AppToken != newAppTok {
		t.Fatalf("merged slack cred = %+v, err=%v", mergedSlack, err)
	}

	// 5. Create interactive Discord bot with optional Guild ID and verify secret isolation.
	nh.service.Interactions.RegisterChannel(&fakeGlobalChannel{
		kind: domain.BotChannelDiscord,
		verify: botinteraction.Verification{
			BotID:       "111222333444555666",
			BotUsername: "loopforge_dc",
		},
	})
	dcTok := "MTIzNDU2Nzg5MDEyMzQ1Njc4." + "AbCdEf." + "GhIjKlMnOpQrStUvWxYz0123456789"
	recDC := cvBDirectHandlerRequest(t, f, http.MethodPost, "/api/notification-bots", map[string]any{
		"projectId":          "platform",
		"name":               "Discord Bot",
		"channel":            "discord",
		"secret":             dcTok,
		"tenantKey":          "999000111222333444",
		"enabled":            true,
		"interactionEnabled": true,
	}, nh.bots, nil, true)
	if recDC.Code != 200 {
		t.Fatalf("create discord bot status=%d body=%s", recDC.Code, recDC.Body.String())
	}
	var createdDC domain.NotificationBot
	if err := json.Unmarshal(recDC.Body.Bytes(), &createdDC); err != nil {
		t.Fatal(err)
	}
	if createdDC.BotID != "111222333444555666" || createdDC.BotUsername != "loopforge_dc" || createdDC.TenantExpected != "999000111222333444" {
		t.Fatalf("created discord = %+v", createdDC)
	}
	if strings.Contains(recDC.Body.String(), "GhIjKlMnOpQrStUvWxYz0123456789") {
		t.Fatalf("discord response leaked token: %s", recDC.Body.String())
	}
}
