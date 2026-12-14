package notification

import (
	"agentflow/internal/botinteraction"
	"agentflow/internal/domain"
	"agentflow/internal/repo"
	"context"
	"testing"
)

type stubPushChannel struct {
	kind    string
	lastMsg botinteraction.OutboundMessage
	result  botinteraction.SendResult
}

func (s *stubPushChannel) Kind() string { return s.kind }
func (s *stubPushChannel) Verify(context.Context, domain.NotificationBot, botinteraction.Credential) (botinteraction.Verification, error) {
	return botinteraction.Verification{}, nil
}
func (s *stubPushChannel) Connect(context.Context, domain.NotificationBot, botinteraction.Credential, botinteraction.InboundSink) (botinteraction.Conn, error) {
	return nil, botinteraction.ErrChannelNotReady
}
func (s *stubPushChannel) Push(_ context.Context, _ domain.NotificationBot, _ botinteraction.Credential, msg botinteraction.OutboundMessage) botinteraction.SendResult {
	s.lastMsg = msg
	return s.result
}

func TestVerifyTelegramGroupTargetAndWebhookMeta(t *testing.T) {
	store, err := repo.OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := New(store)

	tgStub := &stubPushChannel{kind: domain.BotChannelTelegram, result: botinteraction.SendResult{Outcome: botinteraction.Delivered, PlatformMessageID: "-100123:9"}}
	svc.Interactions.RegisterChannel(tgStub)
	tgBot := domain.NotificationBot{ID: "tg-1", ProjectID: "p-1", Name: "TG", Channel: domain.BotChannelTelegram, BotID: "123", Enabled: true}
	_ = store.PutProject(domain.Project{ID: "p-1", Name: "Core API", OwnerID: 1})
	if err := store.SaveNotificationBot(tgBot, "123:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"); err != nil {
		t.Fatal(err)
	}
	target, err := svc.VerifyGroupPushTarget(context.Background(), tgBot, "-100123", "Release Chat")
	if err != nil || target.ID != "-100123" || target.Type != "group" || target.VerifiedAt == nil {
		t.Fatalf("VerifyGroupPushTarget = %+v, err=%v", target, err)
	}
	if tgStub.lastMsg.ChatType != "group" || tgStub.lastMsg.Text == "" {
		t.Fatalf("trial msg = %+v", tgStub.lastMsg)
	}

	whStub := &stubPushChannel{kind: domain.BotChannelWebhook, result: botinteraction.SendResult{Outcome: botinteraction.Delivered}}
	svc.Interactions.RegisterChannel(whStub)
	whBot := domain.NotificationBot{ID: "wh-1", ProjectID: "p-1", Name: "Relay", Channel: domain.BotChannelWebhook, BotID: "wh-1", Enabled: true}
	if err := store.SaveNotificationBot(whBot, `{"url":"https://example.com/hook"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SendWebhookTest(context.Background(), whBot); err != nil {
		t.Fatalf("SendWebhookTest: %v", err)
	}
	if whStub.lastMsg.WebhookMeta == nil || whStub.lastMsg.WebhookMeta.Event != "test" || whStub.lastMsg.WebhookMeta.ProjectName != "Core API" {
		t.Fatalf("WebhookMeta = %+v", whStub.lastMsg.WebhookMeta)
	}
}
