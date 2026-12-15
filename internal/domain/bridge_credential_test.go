package domain

import (
	"slices"
	"testing"
)

func TestBridgeCredentialMergeAndSanitize(t *testing.T) {
	orig := BridgeCredential{
		OutboundURL:    "https://bridge.example.com/outbound?token=secret",
		OutboundSecret: "out-secret-1",
		InboundSecret:  "in-secret-1",
		Headers:        map[string]string{"X-Api-Key": "k1", "Authorization": "Bearer abc"},
	}
	raw, err := EncodeBridgeCredential(orig)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := DecodeBridgeCredential(raw)
	if err != nil || decoded.OutboundURL != orig.OutboundURL || decoded.InboundSecret != "in-secret-1" {
		t.Fatalf("decoded = %+v, err=%v", decoded, err)
	}

	// Empty header value preserves prior value case-insensitively; omitted secrets stay intact.
	merged := MergeBridgeCredential(orig, BridgeCredential{
		Headers: map[string]string{"x-api-key": "", "X-Extra": "v2"},
	}, false, false)
	if merged.OutboundURL != orig.OutboundURL || merged.OutboundSecret != "out-secret-1" || merged.InboundSecret != "in-secret-1" {
		t.Fatalf("merged secrets = %+v", merged)
	}
	if merged.Headers["x-api-key"] != "k1" || merged.Headers["X-Extra"] != "v2" {
		t.Fatalf("merged headers = %+v", merged.Headers)
	}

	cleared := MergeBridgeCredential(merged, BridgeCredential{}, true, true)
	if cleared.OutboundSecret != "" || cleared.Headers != nil || cleared.InboundSecret != "in-secret-1" {
		t.Fatalf("cleared = %+v", cleared)
	}

	meta := SanitizeBridgeSettings("bot-123", merged)
	if meta.OutboundHost != "https://bridge.example.com/outbound" || !meta.OutboundSecretConfigured || !meta.InboundSecretConfigured || meta.InboundPath != "/api/bot-bridges/bot-123/inbound" {
		t.Fatalf("meta = %+v", meta)
	}
	if !slices.Equal(meta.HeaderNames, []string{"X-Extra", "x-api-key"}) {
		t.Fatalf("headerNames = %+v", meta.HeaderNames)
	}
}
