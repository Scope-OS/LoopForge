package botinteraction

import (
	"agentflow/internal/domain"
	"agentflow/internal/repo"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

const testTelegramToken = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"

func TestValidateTelegramToken(t *testing.T) {
	if got, err := ValidateTelegramToken(" " + testTelegramToken + " "); err != nil || got != testTelegramToken {
		t.Fatalf("ValidateTelegramToken = %q, %v", got, err)
	}
	for _, bad := range []string{"", "not-a-token", "12345:short", "abc:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"} {
		if _, err := ValidateTelegramToken(bad); err == nil {
			t.Fatalf("accepted invalid token %q", bad)
		}
	}
}

func TestTelegramVerifyAndLongPollingLifecycle(t *testing.T) {
	var mu sync.Mutex
	var offsets []int64
	var failOnce = true
	var sent []map[string]any
	var deletedWebhook bool

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/getMe"):
			_, _ = w.Write([]byte(`{"ok":true,"result":{"id":123456789,"is_bot":true,"username":"loopforge_test_bot"}}`))
		case strings.HasSuffix(r.URL.Path, "/deleteWebhook"):
			deletedWebhook = true
			_, _ = w.Write([]byte(`{"ok":true,"result":true}`))
		case strings.HasSuffix(r.URL.Path, "/getUpdates"):
			var req struct {
				Offset int64 `json:"offset"`
			}
			raw, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(raw, &req)
			mu.Lock()
			offsets = append(offsets, req.Offset)
			mu.Unlock()
			if req.Offset == 0 {
				_, _ = w.Write([]byte(`{"ok":true,"result":[{"update_id":101,"message":{"message_id":55,"from":{"id":777,"username":"alice"},"chat":{"id":-10042,"type":"supergroup"},"text":"@loopforge_test_bot check status","entities":[{"type":"mention","offset":0,"length":19}],"reply_to_message":{"message_id":40,"from":{"id":999}}}}]}`))
				return
			}
			select {
			case <-r.Context().Done():
			case <-time.After(150 * time.Millisecond):
				_, _ = w.Write([]byte(`{"ok":true,"result":[]}`))
			}
		case strings.HasSuffix(r.URL.Path, "/sendMessage"):
			var body map[string]any
			raw, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(raw, &body)
			mu.Lock()
			sent = append(sent, body)
			mu.Unlock()
			_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":88,"chat":{"id":-10042}}}`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()

	ch := &telegramChannel{base: srv.URL, http: srv.Client(), pollHTTP: srv.Client(), pollTimeout: 1}
	bot := domain.NotificationBot{ID: "tg-bot", Channel: ChannelTelegram, BotID: "123456789", BotUsername: "loopforge_test_bot"}
	v, err := ch.Verify(context.Background(), bot, Credential{Secret: testTelegramToken})
	if err != nil || v.BotID != "123456789" || v.BotUsername != "loopforge_test_bot" {
		t.Fatalf("Verify = %+v, err=%v", v, err)
	}

	gotEvents := make(chan InboundEvent, 4)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	conn, err := ch.Connect(ctx, bot, Credential{Secret: testTelegramToken}, func(_ context.Context, ev InboundEvent) (InboundAck, error) {
		mu.Lock()
		shouldFail := failOnce
		failOnce = false
		mu.Unlock()
		if shouldFail {
			return InboundAck{}, errors.New("transient db error")
		}
		gotEvents <- ev
		return InboundAck{Accepted: true, InteractionID: "int-1"}, nil
	})
	if err != nil {
		t.Fatalf("Connect: %v", err)
	}
	defer conn.Close()

	select {
	case ev := <-gotEvents:
		if ev.SenderID != "777" || ev.ChatID != "-10042" || ev.ChatType != "group" || !ev.Mentioned || ev.Text != "check status" || ev.ParentID != "-10042:40" || ev.MessageID != "-10042:55" {
			t.Fatalf("unexpected inbound event: %+v", ev)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for inbound event")
	}
	if !deletedWebhook {
		t.Fatal("expected deleteWebhook call on connect")
	}
	mu.Lock()
	if len(offsets) < 2 || offsets[0] != 0 || offsets[1] != 0 {
		t.Fatalf("expected offset 0 to be retried after sink failure, got %v", offsets)
	}
	mu.Unlock()

	res := conn.Reply(context.Background(), OutboundMessage{
		ChatID: "-10042",
		Text:   "All green <ok> & ready",
		Route:  ReplyRoute{MessageID: "55"},
	})
	if res.Outcome != Delivered || res.PlatformMessageID != "-10042:88" {
		t.Fatalf("Reply = %+v", res)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(sent) != 1 || sent[0]["parse_mode"] != "HTML" || !strings.Contains(sent[0]["text"].(string), "&lt;ok&gt; &amp; ready") {
		t.Fatalf("sent payload = %+v", sent)
	}
}

func TestTelegramInboundAllowlistAndLocalizedNotices(t *testing.T) {
	store, err := repo.OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	bot := domain.NotificationBot{
		ID:                 "tg-allow",
		ProjectID:          "p-1",
		OwnerID:            1,
		Name:               "TG",
		Channel:            ChannelTelegram,
		BotID:              "123456",
		Enabled:            true,
		InteractionEnabled: true,
		AllowedChatIDs:     []string{"-100777"},
	}
	if err := store.SaveNotificationBot(bot, testTelegramToken); err != nil {
		t.Fatal(err)
	}
	svc := New(store)

	// Disallowed chat is dropped without tenant gating.
	ackBlocked, err := svc.accept(context.Background(), bot, InboundEvent{
		Channel:   ChannelTelegram,
		AppID:     "123456",
		MessageID: "999:1",
		SenderID:  "999",
		ChatID:    "999",
		ChatType:  "single",
		MsgType:   "text",
		Text:      "hello",
	})
	if err != nil || ackBlocked.Ignored != "chat_not_allowed" {
		t.Fatalf("disallowed ack = %+v, err=%v", ackBlocked, err)
	}

	// Allowed group chat with unsupported message gets English notice (no tenant confirmation block).
	ackGroup, err := svc.accept(context.Background(), bot, InboundEvent{
		Channel:   ChannelTelegram,
		AppID:     "123456",
		MessageID: "-100777:2",
		SenderID:  "555",
		ChatID:    "-100777",
		ChatType:  "group",
		MsgType:   "unsupported",
		Mentioned: true,
	})
	if err != nil || !ackGroup.Accepted {
		t.Fatalf("allowed group ack = %+v, err=%v", ackGroup, err)
	}
	saved, err := store.BotInteraction(ackGroup.InteractionID)
	if err != nil || saved.Action != actionSystemNotice || !strings.Contains(saved.Content, "Only text messages") {
		t.Fatalf("expected English unsupported notice, got %+v, err=%v", saved, err)
	}
}
