package botinteraction

import (
	"agentflow/internal/domain"
	"agentflow/internal/locale"
	"agentflow/internal/repo"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestTelegramCardEncodingRespects64ByteLimit(t *testing.T) {
	card := &PushCard{
		DeliveryID: "deliv-1234567890abcdef",
		Tag:        "Approval Required",
		Title:      "Deploy <prod> & verify",
		Reason:     "Waiting on gate",
		Required:   "Owner approval",
		Rows:       [][2]string{{"LOOP", "Release v2"}},
		Actions: []PushCardAction{
			{Key: "approve", Text: "Approve"},
			{Key: "reject", Text: "Reject", Danger: true},
		},
		DetailsURL: "https://loopforge.example/#/runs/r1",
	}
	text := telegramCardHTML(card, locale.English)
	if !strings.Contains(text, "<b>[Approval Required] Deploy &lt;prod&gt; &amp; verify</b>") {
		t.Fatalf("escaped HTML = %q", text)
	}
	kb := telegramCardKeyboard(card, "")
	if len(kb) < 2 {
		t.Fatalf("keyboard rows = %+v", kb)
	}
	for _, row := range kb {
		for _, btn := range row {
			if len(btn.CallbackData) > 64 {
				t.Fatalf("callback_data %q exceeds 64 bytes (%d)", btn.CallbackData, len(btn.CallbackData))
			}
		}
	}
	ev, picker, ok := decodeTelegramCallback(kb[0][0].CallbackData)
	if !ok || picker != "" || ev.Action != "approve" || ev.DeliveryID != card.DeliveryID {
		t.Fatalf("decoded = %+v, picker=%q, ok=%v", ev, picker, ok)
	}

	// Draft card with selects renders summary toggle buttons and picker sub-views.
	draftCard := &PushCard{
		DraftID: "draft-9988776655443322",
		Title:   "Confirm write operation",
		Selects: []*PushCardSelect{
			{Key: DraftActionRepo, Label: "Repository", Initial: "api", Options: []PushCardOption{{Value: "api", Text: "api"}, {Value: "web", Text: "web"}}},
			{Key: DraftActionSOP, Label: "LOOP", Initial: "bugfix", Options: []PushCardOption{{Value: "bugfix", Text: "bugfix"}}},
		},
		Actions: []PushCardAction{
			{Key: DraftActionConfirm, Text: "Confirm"},
			{Key: DraftActionCancel, Text: "Cancel", Danger: true},
		},
	}
	mainKB := telegramCardKeyboard(draftCard, "")
	if mainKB[0][0].CallbackData != "d|sr|draft-9988776655443322" {
		t.Fatalf("expected repo picker toggle button, got %+v", mainKB[0][0])
	}
	repoKB := telegramCardKeyboard(draftCard, DraftActionRepo)
	if repoKB[0][0].CallbackData != "d|pr|draft-9988776655443322|0" || repoKB[len(repoKB)-1][0].CallbackData != "d|bk|draft-9988776655443322" {
		t.Fatalf("repo picker kb = %+v", repoKB)
	}
	evPick, _, ok := decodeTelegramCallback("d|pr|draft-9988776655443322|1")
	if !ok || evPick.Action != DraftActionRepo || evPick.Option != "#1" || evPick.DeliveryID != "draft-9988776655443322" {
		t.Fatalf("decoded pick = %+v, ok=%v", evPick, ok)
	}
}

func TestTelegramCallbackAnswersAndEditsMessageInPlace(t *testing.T) {
	var answeredToast string
	var editedText string
	var editedMarkup any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		switch {
		case strings.HasSuffix(r.URL.Path, "/answerCallbackQuery"):
			answeredToast = body["text"].(string)
			_, _ = w.Write([]byte(`{"ok":true,"result":true}`))
		case strings.HasSuffix(r.URL.Path, "/editMessageText"):
			editedText = body["text"].(string)
			editedMarkup = body["reply_markup"]
			_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":77}}`))
		}
	}))
	defer srv.Close()

	ch := &telegramChannel{base: srv.URL, http: srv.Client(), pollHTTP: srv.Client()}
	conn := &telegramConn{ch: ch, bot: domain.NotificationBot{ID: "tg-1", Channel: ChannelTelegram, BotID: "123"}, token: testTelegramToken}
	err := conn.handleCallback(context.Background(), &telegramCallbackQuery{
		ID:      "cb-1",
		From:    telegramUser{ID: 777, Username: "alice"},
		Message: &telegramMessage{MessageID: 77, Chat: telegramChat{ID: -10042, Type: "supergroup"}},
		Data:    "n|ap|deliv-1",
	}, func(_ context.Context, ev InboundEvent) (InboundAck, error) {
		if ev.Action != "approve" || ev.DeliveryID != "deliv-1" || ev.CardChatID != "-10042" {
			t.Fatalf("unexpected callback event: %+v", ev)
		}
		return InboundAck{
			Accepted: true,
			Toast:    "Approved",
			Card:     &PushCard{DeliveryID: "deliv-1", Title: "Deploy", Status: "Approved by Alice"},
		}, nil
	})
	if err != nil {
		t.Fatalf("handleCallback: %v", err)
	}
	if answeredToast != "Approved" || !strings.Contains(editedText, "Approved by Alice") || editedMarkup != nil {
		t.Fatalf("toast=%q text=%q markup=%v", answeredToast, editedText, editedMarkup)
	}
}

func TestTelegramCardIndexDraftSelectionAndClarifyPrefix(t *testing.T) {
	store, err := repo.OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	bot := domain.NotificationBot{
		ID:                 "tg-card",
		ProjectID:          "p-1",
		OwnerID:            1,
		Name:               "TG",
		Channel:            ChannelTelegram,
		BotID:              "123",
		Enabled:            true,
		InteractionEnabled: true,
	}
	if err := store.SaveNotificationBot(bot, testTelegramToken); err != nil {
		t.Fatal(err)
	}
	if err := store.PutProject(domain.Project{ID: "p-1", Name: "Core", OwnerID: 1}); err != nil {
		t.Fatal(err)
	}
	// Seed draft with repository & workflow choices.
	_, err = store.EnqueueBotInteraction(domain.BotInteraction{ID: "int-draft", BotID: "tg-card", ProjectID: "p-1", SenderID: "777", Content: "create"}, "single", "777")
	if err != nil {
		t.Fatal(err)
	}
	sop := &domain.BotDraftSOP{
		Index:        0,
		DefaultName:  "Default LOOP",
		Repositories: []domain.BotDraftSOPOption{{ID: "repo-api", Name: "api"}, {ID: "repo-web", Name: "web"}},
		Workflows:    []domain.BotDraftSOPOption{{ID: "wf-bug", Name: "Bugfix"}},
	}
	draft, err := store.CreateBotPendingDraft(domain.BotPendingDraft{
		ConfigID:      "tg-card",
		IdentityScope: bot.IdentityScope(),
		SenderID:      "777",
		ProjectID:     "p-1",
		UserID:        1,
		InteractionID: "int-draft",
		Summary:       "Create issue",
		Drafts:        `[{"kind":"create_issue"}]`,
		SOP:           sop,
	}, time.Now().UTC())
	if err != nil {
		t.Fatal(err)
	}
	svc := New(store)

	// Index #2 picks repo-web (index 0 = default, 1 = repo-api, 2 = repo-web).
	ackRepo, err := svc.accept(context.Background(), bot, InboundEvent{
		Channel:    ChannelTelegram,
		AppID:      "123",
		MessageID:  "cb:pick-repo",
		SenderID:   "777",
		ChatID:     "777",
		ChatType:   "single",
		Action:     DraftActionRepo,
		DeliveryID: draft.ID,
		Option:     "#2",
	})
	if err != nil || ackRepo.Ignored != "" || ackRepo.Card == nil {
		t.Fatalf("ackRepo = %+v, err=%v", ackRepo, err)
	}
	updated, err := store.BotPendingDraft(draft.ID, time.Now().UTC())
	if err != nil || updated.RepoChoice != "repo-web" {
		t.Fatalf("RepoChoice = %q, err=%v", updated.RepoChoice, err)
	}
}
