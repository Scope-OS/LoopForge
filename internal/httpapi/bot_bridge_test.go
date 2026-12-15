package httpapi

import (
	"agentflow/internal/botinteraction"
	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestCustomBridgeSaveAndInboundHTTPAuth(t *testing.T) {
	bridgeSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"messageId":"ext-verify-1"}`))
	}))
	defer bridgeSrv.Close()

	t.Setenv("AGENTFLOW_WEBHOOK_ALLOWED_HOSTS", "127.0.0.1")
	t.Setenv("AGENTFLOW_AUTH_REQUIRED", "true")
	if !protectedAccessPath("/api/notification-bots") {
		t.Fatal("expected /api/notification-bots to require auth")
	}
	if protectedAccessPath("/api/bot-bridges/bot-1/inbound") {
		t.Fatal("expected bridge inbound callback path to bypass cookie auth (uses HMAC)")
	}

	f := cvBNewHTTPFixture(t)
	k, _ := credcrypt.Parse("k1:" + base64.StdEncoding.EncodeToString([]byte(strings.Repeat("b", 32))))
	f.s.SetCredentialKeyring(k)

	createReq := map[string]any{
		"projectId":          "platform",
		"name":               "Matrix Bridge",
		"channel":            "custom_bridge",
		"enabled":            true,
		"interactionEnabled": true,
		"bridge": map[string]any{
			"outboundUrl":    bridgeSrv.URL,
			"outboundSecret": "out-secret-012345",
			"inboundSecret":  "in-secret-0123456789",
			"headers":        map[string]string{"X-Bridge-Token": "hdr-secret-1"},
		},
	}
	rec := cvBRequest(t, f, http.MethodPost, "/api/notification-bots", createReq, true)
	if rec.Code != 200 {
		t.Fatalf("create custom_bridge status=%d body=%s", rec.Code, rec.Body.String())
	}
	bodyStr := rec.Body.String()
	if strings.Contains(bodyStr, "out-secret-012345") || strings.Contains(bodyStr, "in-secret-0123456789") || strings.Contains(bodyStr, "hdr-secret-1") {
		t.Fatalf("bridge response leaked secret: %s", bodyStr)
	}
	var created domain.NotificationBot
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.Bridge == nil || !created.Bridge.OutboundSecretConfigured || !created.Bridge.InboundSecretConfigured || created.Bridge.InboundPath != "/api/bot-bridges/"+created.ID+"/inbound" {
		t.Fatalf("bridge settings = %+v", created.Bridge)
	}

	// Partial edit preserves secrets without wiping inboundSecret or header value.
	editReq := map[string]any{
		"projectId":          "platform",
		"name":               "Matrix Bridge v2",
		"channel":            "custom_bridge",
		"botId":              created.BotID,
		"enabled":            true,
		"interactionEnabled": true,
		"configVersion":      created.ConfigVersion,
		"bridge": map[string]any{
			"outboundUrl": bridgeSrv.URL,
		},
	}
	recUpd := cvBRequest(t, f, http.MethodPut, "/api/notification-bots/"+created.ID, editReq, true)
	if recUpd.Code != 200 {
		t.Fatalf("update custom_bridge status=%d body=%s", recUpd.Code, recUpd.Body.String())
	}
	rawCred, err := f.s.BotCredential(created.ID)
	if err != nil {
		t.Fatal(err)
	}
	bc, err := domain.DecodeBridgeCredential(rawCred)
	if err != nil || bc.InboundSecret != "in-secret-0123456789" || bc.OutboundSecret != "out-secret-012345" || bc.Headers["X-Bridge-Token"] != "hdr-secret-1" {
		t.Fatalf("preserved bridge cred = %+v, err=%v", bc, err)
	}

	// Unsigned inbound callback is rejected with 401 even without platform login cookie.
	inBody := []byte(`{"eventId":"ev-10","messageId":"m-10","senderId":"@bob:matrix.org","senderName":"Bob","chatId":"!room:matrix.org","chatType":"group","mentioned":true,"text":"status"}`)
	badIn := httptest.NewRequest(http.MethodPost, "/api/bot-bridges/"+created.ID+"/inbound", bytes.NewReader(inBody))
	badIn.Header.Set("Content-Type", "application/json")
	badRec := httptest.NewRecorder()
	f.h.ServeHTTP(badRec, badIn)
	if badRec.Code != http.StatusUnauthorized {
		t.Fatalf("unsigned inbound status=%d body=%s, want 401", badRec.Code, badRec.Body.String())
	}

	// Properly HMAC-signed inbound callback is accepted without cookies (200 accepted=true).
	ts := strconv.FormatInt(time.Now().UTC().Unix(), 10)
	sig := botinteraction.SignBridgePayload("in-secret-0123456789", ts, inBody)
	goodIn := httptest.NewRequest(http.MethodPost, "/api/bot-bridges/"+created.ID+"/inbound", bytes.NewReader(inBody))
	goodIn.Header.Set("Content-Type", "application/json")
	goodIn.Header.Set("X-LoopForge-Timestamp", ts)
	goodIn.Header.Set("X-LoopForge-Signature", sig)
	goodRec := httptest.NewRecorder()
	f.h.ServeHTTP(goodRec, goodIn)
	if goodRec.Code != http.StatusOK {
		t.Fatalf("signed inbound status=%d body=%s", goodRec.Code, goodRec.Body.String())
	}
	var inRes botinteraction.BridgeInboundResult
	if err := json.Unmarshal(goodRec.Body.Bytes(), &inRes); err != nil || !inRes.Accepted || inRes.InteractionID == "" {
		t.Fatalf("inbound result = %+v, err=%v", inRes, err)
	}
}
