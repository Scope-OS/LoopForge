package domain

import (
	"reflect"
	"testing"
)

func TestWebhookCredentialEncodeMergeAndSanitize(t *testing.T) {
	headers, err := ValidateWebhookHeaders(map[string]string{
		"Authorization": "Bearer top-secret",
		"X-Team":        "platform",
	})
	if err != nil {
		t.Fatalf("ValidateWebhookHeaders: %v", err)
	}
	orig := WebhookCredential{
		URL:           "https://hooks.example.com/ingest?token=secret-query",
		SigningSecret: "hmac-secret-1",
		Headers:       headers,
	}
	encoded, err := EncodeWebhookCredential(orig)
	if err != nil {
		t.Fatalf("EncodeWebhookCredential: %v", err)
	}
	decoded, err := DecodeWebhookCredential(encoded)
	if err != nil || !reflect.DeepEqual(decoded, orig) {
		t.Fatalf("roundtrip = %+v, err=%v", decoded, err)
	}

	// Partial edit preserves URL, signing secret, and existing header values.
	merged := MergeWebhookCredential(orig, WebhookCredential{
		Headers: map[string]string{"Authorization": "", "X-New": "123"},
	}, false, false)
	if merged.URL != orig.URL || merged.SigningSecret != "hmac-secret-1" || merged.Headers["Authorization"] != "Bearer top-secret" || merged.Headers["X-New"] != "123" {
		t.Fatalf("merged = %+v", merged)
	}

	cleared := MergeWebhookCredential(orig, WebhookCredential{}, true, true)
	if cleared.SigningSecret != "" || len(cleared.Headers) != 0 || cleared.URL != orig.URL {
		t.Fatalf("cleared = %+v", cleared)
	}

	settings := SanitizeWebhookSettings(orig, `{"msg": {{toJson .Text}}}`)
	if settings.DisplayHost != "https://hooks.example.com/ingest" {
		t.Fatalf("DisplayHost leaked query or wrong: %q", settings.DisplayHost)
	}
	if !settings.SigningSecretConfigured || !reflect.DeepEqual(settings.HeaderNames, []string{"Authorization", "X-Team"}) {
		t.Fatalf("settings = %+v", settings)
	}

	for _, bad := range []map[string]string{
		{"Host": "evil.com"},
		{"X-LoopForge-Signature": "spoof"},
		{"X-Good": "line1\r\nEvil: 1"},
	} {
		if _, err := ValidateWebhookHeaders(bad); err == nil {
			t.Fatalf("expected error for invalid header %v", bad)
		}
	}
}
