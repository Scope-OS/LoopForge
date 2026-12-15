package botinteraction

import (
	"agentflow/internal/domain"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func testDiscordToken() string {
	return "MTIzNDU2Nzg5MDEyMzQ1Njc4." + "AbCdEf." + "GhIjKlMnOpQrStUvWxYz0123456789"
}

func TestDiscordVerifyGatewayPushAndInteractions(t *testing.T) {
	var mu sync.Mutex
	var openDMCalls int
	var cbPayloads []map[string]any
	var identified bool
	var heartbeatCount int
	upgrader := websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	wsReady := make(chan *websocket.Conn, 1)

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/gw":
			ws, err := upgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			_ = ws.WriteJSON(map[string]any{"op": 10, "d": map[string]any{"heartbeat_interval": 40}})
			wsReady <- ws
			for {
				var frame struct {
					Op int             `json:"op"`
					D  json.RawMessage `json:"d"`
				}
				if err := ws.ReadJSON(&frame); err != nil {
					return
				}
				mu.Lock()
				if frame.Op == 2 {
					identified = true
				} else if frame.Op == 1 {
					heartbeatCount++
					_ = ws.WriteJSON(map[string]any{"op": 11})
				}
				mu.Unlock()
			}
		case r.URL.Path == "/users/@me":
			if r.Header.Get("Authorization") != "Bot "+testDiscordToken() {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "111222333444555666", "username": "loopforge_discord"})
		case r.URL.Path == "/gateway/bot":
			_ = json.NewEncoder(w).Encode(map[string]any{"url": "ws" + strings.TrimPrefix(srv.URL, "http") + "/gw"})
		case r.URL.Path == "/guilds/999000111222333444":
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "999000111222333444", "name": "Dev Guild"})
		case r.URL.Path == "/guilds/999000111222333444/members/U_MEMBER":
			_ = json.NewEncoder(w).Encode(map[string]any{"user": map[string]any{"id": "U_MEMBER"}})
		case r.URL.Path == "/guilds/999000111222333444/members/U_OUTSIDER":
			w.WriteHeader(http.StatusNotFound)
		case r.URL.Path == "/users/@me/channels":
			mu.Lock()
			openDMCalls++
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "DM_CHAN_77"})
		case r.URL.Path == "/channels/DM_CHAN_77/messages":
			w.WriteHeader(http.StatusOK)
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "MSG_1"})
		case r.URL.Path == "/interactions/inter-1/tok-1/callback":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			mu.Lock()
			cbPayloads = append(cbPayloads, body)
			mu.Unlock()
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	ch := newDiscordChannel(nil)
	ch.apiBase = srv.URL
	cred := Credential{Secret: testDiscordToken()}
	bot := domain.NotificationBot{
		ID:        "bot-discord-1",
		Channel:   domain.BotChannelDiscord,
		BotID:     "111222333444555666",
		TenantKey: "999000111222333444",
	}

	ver, err := ch.Verify(context.Background(), bot, cred)
	if err != nil {
		t.Fatalf("Verify failed: %v", err)
	}
	if ver.BotID != "111222333444555666" || ver.BotUsername != "loopforge_discord" || ver.TenantName != "Dev Guild" {
		t.Fatalf("Verify = %+v", ver)
	}
	if _, err := ValidateDiscordToken("bad-token"); err == nil {
		t.Fatal("accepted invalid discord token")
	}

	// Push to DM user opens DM once and caches it.
	for i := 0; i < 2; i++ {
		res := ch.Push(context.Background(), bot, cred, OutboundMessage{ChatID: "U_MEMBER", ChatType: "single", Text: "hi"})
		if res.Outcome != Delivered || res.PlatformMessageID != "DM_CHAN_77:MSG_1" {
			t.Fatalf("Push #%d = %+v", i, res)
		}
	}
	if openDMCalls != 1 {
		t.Fatalf("DM open calls = %d, want 1", openDMCalls)
	}

	// Gateway connection + events + heartbeat.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var events []InboundEvent
	var evMu sync.Mutex
	conn, err := ch.Connect(ctx, bot, cred, func(_ context.Context, ev InboundEvent) (InboundAck, error) {
		evMu.Lock()
		events = append(events, ev)
		evMu.Unlock()
		return InboundAck{Accepted: true, Card: &PushCard{DeliveryID: ev.DeliveryID, Title: "Done", Status: "Approved"}}, nil
	})
	if err != nil {
		t.Fatalf("Connect failed: %v", err)
	}
	defer conn.Close()

	ws := <-wsReady
	seq := int64(1)
	// Guild @mention with reply reference.
	_ = ws.WriteJSON(map[string]any{
		"op": 0, "s": seq, "t": "MESSAGE_CREATE",
		"d": map[string]any{
			"id": "m-1", "channel_id": "chan-g1", "guild_id": "999000111222333444",
			"content": "<@!111222333444555666> run tests",
			"author":  map[string]any{"id": "U_MEMBER", "username": "alice"},
			"mentions": []map[string]any{{"id": "111222333444555666"}},
			"message_reference": map[string]any{"message_id": "m-0"},
		},
	})
	// DM from guild member vs non-member (non-member gets empty TenantKey).
	seq++
	_ = ws.WriteJSON(map[string]any{
		"op": 0, "s": seq, "t": "MESSAGE_CREATE",
		"d": map[string]any{
			"id": "m-2", "channel_id": "DM_MEMBER", "content": "hello",
			"author": map[string]any{"id": "U_MEMBER", "global_name": "Alice"},
		},
	})
	seq++
	_ = ws.WriteJSON(map[string]any{
		"op": 0, "s": seq, "t": "MESSAGE_CREATE",
		"d": map[string]any{
			"id": "m-3", "channel_id": "DM_OUT", "content": "intruder",
			"author": map[string]any{"id": "U_OUTSIDER", "username": "mallory"},
		},
	})
	// Bot's own message ignored.
	seq++
	_ = ws.WriteJSON(map[string]any{
		"op": 0, "s": seq, "t": "MESSAGE_CREATE",
		"d": map[string]any{
			"id": "m-bot", "channel_id": "chan-g1", "guild_id": "999000111222333444",
			"content": "echo", "author": map[string]any{"id": "111222333444555666", "bot": true},
		},
	})
	// Component interaction callback.
	seq++
	_ = ws.WriteJSON(map[string]any{
		"op": 0, "s": seq, "t": "INTERACTION_CREATE",
		"d": map[string]any{
			"id": "inter-1", "token": "tok-1", "type": 3, "guild_id": "999000111222333444", "channel_id": "chan-g1",
			"message": map[string]any{"id": "m-card-1"},
			"member":  map[string]any{"user": map[string]any{"id": "U_MEMBER", "global_name": "Alice"}},
			"data":    map[string]any{"custom_id": "n|deliv-5|approve"},
		},
	})

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		evMu.Lock()
		n := len(events)
		evMu.Unlock()
		mu.Lock()
		hb := heartbeatCount
		id := identified
		cbs := len(cbPayloads)
		mu.Unlock()
		if n == 4 && hb >= 1 && id && cbs == 1 {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}

	evMu.Lock()
	defer evMu.Unlock()
	if len(events) != 4 {
		t.Fatalf("events = %d, want 4: %+v", len(events), events)
	}
	if events[0].Text != "run tests" || !events[0].Mentioned || events[0].ParentID != "m-0" || events[0].TenantKey != "999000111222333444" {
		t.Fatalf("guild event = %+v", events[0])
	}
	if events[1].ChatType != "single" || events[1].TenantKey != "999000111222333444" {
		t.Fatalf("member DM event = %+v", events[1])
	}
	if events[2].TenantKey != "" {
		t.Fatalf("outsider DM event should have empty TenantKey, got %+v", events[2])
	}
	if events[3].Action != "approve" || events[3].DeliveryID != "deliv-5" {
		t.Fatalf("interaction event = %+v", events[3])
	}

	mu.Lock()
	if len(cbPayloads) != 1 || cbPayloads[0]["type"] != float64(7) {
		t.Fatalf("interaction callback = %+v", cbPayloads)
	}
	mu.Unlock()

	if res := classifyDiscordHTTP(429, "slow down"); res.Outcome != NotDelivered || !res.Retryable {
		t.Fatalf("429 = %+v", res)
	}
	if res := classifyDiscordHTTP(502, "bad gw"); res.Outcome != Unknown {
		t.Fatalf("502 = %+v", res)
	}
	if res := classifyDiscordHTTP(403, "missing access"); res.Outcome != Rejected {
		t.Fatalf("403 = %+v", res)
	}
}
