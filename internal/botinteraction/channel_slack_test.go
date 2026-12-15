package botinteraction

import (
	"agentflow/internal/domain"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func testSlackCredSecret() string {
	raw, _ := domain.EncodeSlackCredential(domain.SlackCredential{
		BotToken: "xoxb-" + "1234567890-" + "222222222222-" + "abcdefghijklmnopqrstuv",
		AppToken: "xapp-" + "1-A1234567890-" + "333333333333-" + "uvwxyz0123456789abcdef",
	})
	return raw
}

func TestSlackVerifyConnectPushAndInteractive(t *testing.T) {
	var mu sync.Mutex
	var calls []string
	var openDMCalls int
	var acks []string
	upgrader := websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	wsReady := make(chan *websocket.Conn, 1)

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ws":
			ws, err := upgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			_ = ws.WriteJSON(map[string]any{"type": "hello"})
			wsReady <- ws
			for {
				var ack struct {
					EnvelopeID string `json:"envelope_id"`
				}
				if err := ws.ReadJSON(&ack); err != nil {
					return
				}
				mu.Lock()
				acks = append(acks, ack.EnvelopeID)
				mu.Unlock()
			}
		case "/auth.test":
			if !strings.Contains(r.Header.Get("Authorization"), "xoxb-") {
				_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "invalid_auth"})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":      true,
				"user_id": "U_BOT_1",
				"bot_id":  "B_BOT_1",
				"user":    "loopforge",
				"team_id": "T_WORKSPACE_1",
				"team":    "Acme Corp",
			})
		case "/apps.connections.open":
			if !strings.Contains(r.Header.Get("Authorization"), "xapp-") {
				_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "invalid_auth"})
				return
			}
			wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws"
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "url": wsURL})
		case "/conversations.open":
			mu.Lock()
			openDMCalls++
			calls = append(calls, r.URL.Path)
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":      true,
				"channel": map[string]any{"id": "D_OPENED_1"},
			})
		case "/chat.postMessage":
			mu.Lock()
			calls = append(calls, r.URL.Path)
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":      true,
				"channel": "D_OPENED_1",
				"ts":      "1700000000.000100",
			})
		case "/chat.update":
			mu.Lock()
			calls = append(calls, r.URL.Path)
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	ch := newSlackChannel(nil)
	ch.apiBase = srv.URL
	cred := Credential{Secret: testSlackCredSecret()}
	bot := domain.NotificationBot{ID: "bot-slack-1", Channel: domain.BotChannelSlack, BotID: "U_BOT_1"}

	ver, err := ch.Verify(context.Background(), bot, cred)
	if err != nil {
		t.Fatalf("Verify failed: %v", err)
	}
	if ver.BotID != "U_BOT_1" || ver.TenantKey != "T_WORKSPACE_1" || ver.TenantName != "Acme Corp" || ver.BotUsername != "loopforge" {
		t.Fatalf("Verify = %+v", ver)
	}
	if _, err := ch.Verify(context.Background(), bot, Credential{Secret: `{"botToken":"bad","appToken":"bad"}`}); err == nil {
		t.Fatal("expected invalid slack cred to fail Verify")
	}

	// Push to a user ID should open DM once and reuse cached DM channel.
	for i := 0; i < 2; i++ {
		res := ch.Push(context.Background(), bot, cred, OutboundMessage{ChatID: "U_ALICE", ChatType: "single", Text: "hello"})
		if res.Outcome != Delivered || res.PlatformMessageID != "D_OPENED_1:1700000000.000100" {
			t.Fatalf("Push #%d = %+v", i, res)
		}
	}
	if openDMCalls != 1 {
		t.Fatalf("conversations.open called %d times, want 1 (cached)", openDMCalls)
	}

	// Connect and test inbound DM, group @mention, bot ignore, error non-ack, and interactive update.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var events []InboundEvent
	var evMu sync.Mutex
	failNext := false
	conn, err := ch.Connect(ctx, bot, cred, func(_ context.Context, ev InboundEvent) (InboundAck, error) {
		evMu.Lock()
		defer evMu.Unlock()
		if failNext {
			failNext = false
			return InboundAck{}, errors.New("db error")
		}
		events = append(events, ev)
		card := &PushCard{DeliveryID: ev.DeliveryID, Title: "Approval", Status: "Approved by Alice"}
		return InboundAck{Accepted: true, Card: card, Toast: "Approved"}, nil
	})
	if err != nil {
		t.Fatalf("Connect failed: %v", err)
	}
	defer conn.Close()

	ws := <-wsReady
	// 1) Failed sink must NOT ack envelope.
	evMu.Lock()
	failNext = true
	evMu.Unlock()
	_ = ws.WriteJSON(map[string]any{
		"envelope_id": "env-fail",
		"type":        "events_api",
		"payload": map[string]any{
			"team_id": "T_WORKSPACE_1",
			"event": map[string]any{
				"type": "message", "user": "U_ALICE", "channel": "D123", "channel_type": "im", "text": "retry me", "ts": "1.1",
			},
		},
	})
	// 2) Bot's own message should be ignored (acked cleanly without entering sink).
	_ = ws.WriteJSON(map[string]any{
		"envelope_id": "env-self",
		"type":        "events_api",
		"payload": map[string]any{
			"team_id": "T_WORKSPACE_1",
			"event": map[string]any{
				"type": "message", "user": "U_BOT_1", "bot_id": "B_BOT_1", "channel": "C123", "channel_type": "channel", "text": "self", "ts": "1.2",
			},
		},
	})
	// 3) Channel @mention in thread.
	_ = ws.WriteJSON(map[string]any{
		"envelope_id": "env-mention",
		"type":        "events_api",
		"payload": map[string]any{
			"team_id": "T_WORKSPACE_1",
			"event": map[string]any{
				"type": "app_mention", "user": "U_BOB", "channel": "C999", "channel_type": "channel",
				"text": "<@U_BOT_1> check PR", "ts": "2.2", "thread_ts": "2.1",
			},
		},
	})
	// 4) Interactive block_actions click.
	_ = ws.WriteJSON(map[string]any{
		"envelope_id": "env-click",
		"type":        "interactive",
		"payload": map[string]any{
			"type":    "block_actions",
			"team":    map[string]any{"id": "T_WORKSPACE_1"},
			"user":    map[string]any{"id": "U_BOB", "name": "Bob"},
			"channel": map[string]any{"id": "C999"},
			"message": map[string]any{"ts": "3.0"},
			"actions": []map[string]any{{"action_id": "n|deliv-77|approve", "value": "approve"}},
		},
	})

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		evMu.Lock()
		n := len(events)
		evMu.Unlock()
		mu.Lock()
		hasUpdate := len(calls) > 0 && calls[len(calls)-1] == "/chat.update"
		mu.Unlock()
		if n == 2 && hasUpdate {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	evMu.Lock()
	if len(events) != 2 {
		t.Fatalf("events len = %d, want 2: %+v", len(events), events)
	}
	mentionEv := events[0]
	if mentionEv.ChatType != "group" || !mentionEv.Mentioned || mentionEv.Text != "check PR" || mentionEv.ParentID != "2.1" || mentionEv.TenantKey != "T_WORKSPACE_1" {
		t.Fatalf("mentionEv = %+v", mentionEv)
	}
	clickEv := events[1]
	if clickEv.Action != "approve" || clickEv.DeliveryID != "deliv-77" || clickEv.SenderName != "Bob" {
		t.Fatalf("clickEv = %+v", clickEv)
	}
	evMu.Unlock()

	mu.Lock()
	for _, a := range acks {
		if a == "env-fail" {
			t.Fatalf("env-fail should NOT have been acknowledged on sink error; acks=%v", acks)
		}
	}
	mu.Unlock()
}

func TestSlackErrorClassification(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Header.Get("X-Mode") {
		case "429":
			w.WriteHeader(http.StatusTooManyRequests)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "ratelimited"})
		case "500":
			w.WriteHeader(http.StatusInternalServerError)
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "not_in_channel"})
		}
	}))
	defer srv.Close()

	res429 := classifySlackAPIError(http.StatusTooManyRequests, "ratelimited")
	if res429.Outcome != NotDelivered || !res429.Retryable {
		t.Fatalf("429 = %+v", res429)
	}
	res500 := classifySlackAPIError(http.StatusInternalServerError, "")
	if res500.Outcome != Unknown {
		t.Fatalf("500 = %+v", res500)
	}
	resRej := classifySlackAPIError(http.StatusOK, "not_in_channel")
	if resRej.Outcome != Rejected {
		t.Fatalf("rejected = %+v", resRej)
	}
	_ = srv
}
