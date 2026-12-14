package botinteraction

import (
	"agentflow/internal/domain"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSlackWebhookURLAndPush(t *testing.T) {
	valid := "https://hooks.slack.com/services/" + "T00000001/" + "B00000002/" + "XXXXXXXXXXXXXXXXXXXXXXXX"
	if got, err := SlackWebhookURL(" " + valid + " "); err != nil || got != valid {
		t.Fatalf("SlackWebhookURL = %q, %v", got, err)
	}
	for _, bad := range []string{
		"",
		"http://hooks.slack.com/services/" + "T00000001/" + "B00000002/" + "XXXXXXXXXXXXXXXXXXXXXXXX",
		"https://evil.example/services/T00000001/B00000002/XXXXXXXXXXXXXXXXXXXXXXXX",
		"https://hooks.slack.com/services/T1/B2/short?x=1",
	} {
		if _, err := SlackWebhookURL(bad); err == nil {
			t.Fatalf("accepted invalid slack URL %q", bad)
		}
	}

	var status int
	var respBody string
	var gotPayload map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &gotPayload)
		w.WriteHeader(status)
		_, _ = w.Write([]byte(respBody))
	}))
	defer srv.Close()

	ch := &slackWebhookChannel{http: srv.Client(), overrideEndpoint: srv.URL}
	status, respBody = 200, "ok"
	res := ch.Push(context.Background(), domain.NotificationBot{Channel: ChannelSlackWebhook}, Credential{Secret: valid}, OutboundMessage{
		Text:     "Build passed",
		Mentions: domain.BotMentions{UserIDs: []string{"U123456"}, All: true},
	})
	if res.Outcome != Delivered {
		t.Fatalf("res = %+v", res)
	}
	if !strings.Contains(gotPayload["text"].(string), "<@U123456>") || !strings.Contains(gotPayload["text"].(string), "<!channel>") {
		t.Fatalf("slack payload = %+v", gotPayload)
	}

	for _, tc := range []struct {
		code    int
		body    string
		outcome SendOutcome
	}{
		{429, "rate_limited", NotDelivered},
		{404, "no_service", Rejected},
		{502, "bad gateway", Unknown},
	} {
		status, respBody = tc.code, tc.body
		out := ch.Push(context.Background(), domain.NotificationBot{Channel: ChannelSlackWebhook}, Credential{Secret: valid}, OutboundMessage{Text: "hi"})
		if out.Outcome != tc.outcome {
			t.Fatalf("status %d -> %+v, want %s", tc.code, out, tc.outcome)
		}
	}
}

func TestDiscordWebhookURLAndPush(t *testing.T) {
	raw := "https://discordapp.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz/"
	want := "https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz"
	if got, err := DiscordWebhookURL(raw); err != nil || got != want {
		t.Fatalf("DiscordWebhookURL = %q, %v", got, err)
	}

	var gotQuery string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotQuery = r.URL.RawQuery
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &gotBody)
		w.WriteHeader(200)
		_, _ = w.Write([]byte(`{"id":"99887766"}`))
	}))
	defer srv.Close()

	ch := &discordWebhookChannel{http: srv.Client(), overrideEndpoint: srv.URL}
	res := ch.Push(context.Background(), domain.NotificationBot{Channel: ChannelDiscordWebhook}, Credential{Secret: want}, OutboundMessage{
		Text:        "Deploy failed",
		Mentions:    domain.BotMentions{UserIDs: []string{"111222333444555666"}},
		WebhookMeta: &WebhookMeta{Event: "failed", Title: "Deploy"},
	})
	if res.Outcome != Delivered || res.PlatformMessageID != "99887766" || gotQuery != "wait=true" {
		t.Fatalf("discord res = %+v, query=%q", res, gotQuery)
	}
	if !strings.Contains(gotBody["content"].(string), "<@111222333444555666>") {
		t.Fatalf("discord body = %+v", gotBody)
	}
}

func TestGenericWebhookSSRFTemplateAndHMAC(t *testing.T) {
	if err := ValidateGenericWebhookTemplate(`{"msg": {{toJson .Text}}}`); err != nil {
		t.Fatalf("valid template rejected: %v", err)
	}
	if err := ValidateGenericWebhookTemplate(`not json {{.Text}}`); err == nil {
		t.Fatal("non-JSON template accepted")
	}

	var gotSig, gotTS, gotEvent string
	var gotBody []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotSig = r.Header.Get("X-LoopForge-Signature")
		gotTS = r.Header.Get("X-LoopForge-Timestamp")
		gotEvent = r.Header.Get("X-LoopForge-Event")
		gotBody, _ = io.ReadAll(r.Body)
		w.WriteHeader(204)
	}))
	defer srv.Close()

	cred := domain.WebhookCredential{
		URL:           srv.URL + "/hook",
		SigningSecret: "super-secret",
		Headers:       map[string]string{"X-Custom": "alpha"},
	}
	rawCred, _ := domain.EncodeWebhookCredential(cred)

	// Blocked without allowlist because httptest binds to 127.0.0.1.
	blockedCh := newGenericWebhookChannelWithAllowlist("")
	if _, err := ValidateGenericWebhookURL(cred.URL, ""); err == nil {
		t.Fatal("expected http loopback URL to be rejected without allowlist")
	}
	resBlocked := blockedCh.Push(context.Background(), domain.NotificationBot{Channel: ChannelWebhook}, Credential{Secret: rawCred}, OutboundMessage{Text: "hi"})
	if resBlocked.Outcome != Rejected {
		t.Fatalf("expected SSRF block -> Rejected, got %+v", resBlocked)
	}

	// Permitted with explicit allowlist.
	allowedCh := newGenericWebhookChannelWithAllowlist("127.0.0.0/8")
	res := allowedCh.Push(context.Background(), domain.NotificationBot{
		ID:      "bot-wh",
		Name:    "Relay",
		Channel: ChannelWebhook,
		Webhook: &domain.WebhookSettings{BodyTemplate: `{"event": {{toJson .Event}}, "text": {{toJson .Text}}}`},
	}, Credential{Secret: rawCred}, OutboundMessage{
		InteractionID: "deliv-1",
		Text:          "Hello \"World\"",
		WebhookMeta:   &WebhookMeta{Event: "succeeded"},
	})
	if res.Outcome != Delivered || gotEvent != "succeeded" {
		t.Fatalf("allowed push = %+v, event=%q", res, gotEvent)
	}
	mac := hmac.New(sha256.New, []byte("super-secret"))
	mac.Write([]byte(gotTS + "."))
	mac.Write(gotBody)
	wantSig := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	if gotSig != wantSig {
		t.Fatalf("signature = %q, want %q", gotSig, wantSig)
	}
	var parsed map[string]any
	if err := json.Unmarshal(gotBody, &parsed); err != nil || parsed["text"] != `Hello "World"` {
		t.Fatalf("body = %s, err=%v", gotBody, err)
	}
}
