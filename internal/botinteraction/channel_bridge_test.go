package botinteraction

import (
	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/repo"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestBridgeSignatureVerification(t *testing.T) {
	now := time.Unix(1700000000, 0).UTC()
	ts := strconv.FormatInt(now.Unix(), 10)
	body := []byte(`{"messageId":"m-1"}`)
	secret := "bridge-inbound-secret-012345"
	sig := SignBridgePayload(secret, ts, body)

	if err := VerifyBridgeSignature(secret, ts, body, sig, now); err != nil {
		t.Fatalf("valid signature rejected: %v", err)
	}
	if err := VerifyBridgeSignature(secret, ts, []byte(`{"messageId":"m-2"}`), sig, now); err == nil {
		t.Fatal("tampered body accepted")
	}
	if err := VerifyBridgeSignature("wrong-secret-01234567", ts, body, sig, now); err == nil {
		t.Fatal("wrong secret accepted")
	}
	stale := strconv.FormatInt(now.Add(-6*time.Minute).Unix(), 10)
	if err := VerifyBridgeSignature(secret, stale, body, SignBridgePayload(secret, stale, body), now); err == nil {
		t.Fatal("stale timestamp accepted")
	}
}

func TestBridgeVerifyPushReplySSRFAndInbound(t *testing.T) {
	var mu sync.Mutex
	var received []BridgeOutboundPayload
	var statusMode int

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		sig := r.Header.Get("X-LoopForge-Signature")
		ts := r.Header.Get("X-LoopForge-Timestamp")
		if err := VerifyBridgeSignature("outbound-hmac-secret", ts, raw, sig, time.Now().UTC()); err != nil {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Header.Get("X-Bridge-Key") != "secret-hdr" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		mu.Lock()
		mode := statusMode
		mu.Unlock()
		if mode != 0 {
			w.WriteHeader(mode)
			return
		}
		var payload BridgeOutboundPayload
		_ = json.Unmarshal(raw, &payload)
		mu.Lock()
		received = append(received, payload)
		mu.Unlock()
		_ = json.NewEncoder(w).Encode(map[string]any{"messageId": "ext-msg-1"})
	}))
	defer srv.Close()

	// Blocked without localhost allowlist.
	chBlocked := newBridgeChannel(nil)
	rawCred, _ := domain.EncodeBridgeCredential(domain.BridgeCredential{
		OutboundURL:    srv.URL,
		OutboundSecret: "outbound-hmac-secret",
		InboundSecret:  "inbound-hmac-secret-123456",
		Headers:        map[string]string{"X-Bridge-Key": "secret-hdr"},
	})
	bot := domain.NotificationBot{
		ID:                 "bot-bridge-1",
		ProjectID:          "proj-1",
		Name:               "Matrix Bridge",
		Channel:            domain.BotChannelCustomBridge,
		BotID:              "bridge-abc",
		Enabled:            true,
		InteractionEnabled: true,
	}
	if _, err := chBlocked.Verify(context.Background(), bot, Credential{Secret: rawCred}); err == nil {
		t.Fatal("expected HTTP/loopback bridge URL without allowlist to fail Verify")
	}

	// Succeeds with loopback in allowlist.
	ch := &bridgeChannel{allowHosts: func() string { return "127.0.0.1" }}
	if _, err := ch.Verify(context.Background(), bot, Credential{Secret: rawCred}); err != nil {
		t.Fatalf("Verify failed: %v", err)
	}

	pushRes := ch.Push(context.Background(), bot, Credential{Secret: rawCred}, OutboundMessage{
		InteractionID: "deliv-1",
		SendKey:       "sk-1",
		ChatID:        "!room:matrix.org",
		ChatType:      "group",
		Text:          "Build succeeded",
		Card:          &PushCard{DeliveryID: "deliv-1", Title: "Gate", Actions: []PushCardAction{{Key: "approve", Text: "Approve"}}},
	})
	if pushRes.Outcome != Delivered || pushRes.PlatformMessageID != "ext-msg-1" {
		t.Fatalf("Push = %+v", pushRes)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	conn, err := ch.Connect(ctx, bot, Credential{Secret: rawCred}, nil)
	if err != nil {
		t.Fatalf("Connect failed: %v", err)
	}
	defer conn.Close()
	replyRes := conn.Reply(context.Background(), OutboundMessage{
		InteractionID: "int-1",
		ChatID:        "@alice:matrix.org",
		ChatType:      "single",
		Text:          "Done",
		Route:         ReplyRoute{MessageID: "ext-in-1"},
	})
	if replyRes.Outcome != Delivered {
		t.Fatalf("Reply = %+v", replyRes)
	}

	mu.Lock()
	if len(received) != 3 || received[0].Type != "verify" || received[1].Type != "push" || received[1].Card == nil || received[2].Type != "reply" || received[2].ReplyToMessageID != "ext-in-1" {
		t.Fatalf("received = %+v", received)
	}
	statusMode = http.StatusTooManyRequests
	mu.Unlock()
	if res := ch.Push(context.Background(), bot, Credential{Secret: rawCred}, OutboundMessage{ChatID: "c", Text: "x"}); res.Outcome != NotDelivered || !res.Retryable {
		t.Fatalf("429 = %+v", res)
	}
	mu.Lock()
	statusMode = http.StatusInternalServerError
	mu.Unlock()
	if res := ch.Push(context.Background(), bot, Credential{Secret: rawCred}, OutboundMessage{ChatID: "c", Text: "x"}); res.Outcome != Unknown {
		t.Fatalf("500 = %+v", res)
	}
	mu.Lock()
	statusMode = http.StatusBadRequest
	mu.Unlock()
	if res := ch.Push(context.Background(), bot, Credential{Secret: rawCred}, OutboundMessage{ChatID: "c", Text: "x"}); res.Outcome != Rejected {
		t.Fatalf("400 = %+v", res)
	}

	// Test Service.HandleBridgeInbound end-to-end with SQLite store.
	store, err := repo.OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	keyring, err := credcrypt.Parse("k1:" + base64.StdEncoding.EncodeToString([]byte(strings.Repeat("b", 32))))
	if err != nil {
		t.Fatal(err)
	}
	store.SetCredentialKeyring(keyring)
	if err := store.SaveNotificationBot(bot, rawCred); err != nil {
		t.Fatal(err)
	}
	svc := New(store)
	inBody := []byte(`{"eventId":"ev-1","messageId":"m-in-1","senderId":"@alice:matrix.org","senderName":"Alice","chatId":"@alice:matrix.org","chatType":"single","text":"hello loopforge"}`)
	ts := strconv.FormatInt(time.Now().UTC().Unix(), 10)
	if _, status, err := svc.HandleBridgeInbound(context.Background(), bot.ID, inBody, ts, "sha256=bad"); status != http.StatusUnauthorized || err == nil {
		t.Fatalf("bad sig status=%d err=%v", status, err)
	}
	sig := SignBridgePayload("inbound-hmac-secret-123456", ts, inBody)
	res, status, err := svc.HandleBridgeInbound(context.Background(), bot.ID, inBody, ts, sig)
	if err != nil || status != http.StatusOK || !res.Accepted || res.InteractionID == "" {
		t.Fatalf("inbound = %+v status=%d err=%v", res, status, err)
	}
	// Duplicate messageId returns 200 with accepted=false.
	dupRes, status, err := svc.HandleBridgeInbound(context.Background(), bot.ID, inBody, ts, sig)
	if err != nil || status != http.StatusOK || dupRes.Accepted {
		t.Fatalf("duplicate inbound = %+v status=%d err=%v", dupRes, status, err)
	}
}
