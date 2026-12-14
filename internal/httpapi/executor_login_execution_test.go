package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/engine"
	"agentflow/internal/repo"
	"agentflow/internal/runtime"
)

func TestAssistantSubscriptionModelsAndTurnRouting(t *testing.T) {
	t.Setenv("AGENTFLOW_SESSION_SECRET", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
	store, err := repo.OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	kr, err := credcrypt.Parse("k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	store.SetCredentialKeyring(kr)

	if err := store.PutUser(domain.User{LoginName: "sub-user"}); err != nil {
		t.Fatal(err)
	}
	user, ok := store.UserByLoginName("sub-user")
	if !ok {
		t.Fatal("sub-user not found")
	}
	if _, err := store.UpsertExecutorLogin(
		context.Background(),
		user.ID,
		"codex",
		domain.ExecutorAuthSourceOAuthDevice,
		"sub@openai.test",
		nil,
		[]byte(`{"tokens":{"access_token":"a","refresh_token":"r"}}`),
	); err != nil {
		t.Fatal(err)
	}
	loaded, _ := store.User(user.ID)
	asst := &assistantHandlers{deps: &deps{repo: store}}

	// Subscription login satisfies assistantTurnUser without an API key or runnerLogin.
	_, model, refusal := asst.assistantTurnUser(loaded, "codex:gpt-5.4", false)
	if refusal != "" || model != "codex:gpt-5.4" {
		t.Fatalf("expected subscription login to authorize codex turn, got model=%q refusal=%q", model, refusal)
	}

	// GET /api/assistant/models exposes codex built-in models and marks codex configured.
	plaintext := "afp_sub_models_test_token"
	sum := sha256.Sum256([]byte(plaintext))
	if err := store.PutAPIToken(domain.APIToken{
		ID:        "tok-sub-models",
		UserID:    user.ID,
		Name:      "models",
		Prefix:    plaintext[:8],
		TokenHash: hex.EncodeToString(sum[:]),
		CreatedAt: time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}
	eng := engine.New(store, runtime.NewManager(t.TempDir()))
	router := New(store, eng, nil, "", "")
	req := httptest.NewRequest(http.MethodGet, "/api/assistant/models", nil)
	req.Header.Set("Authorization", "Bearer "+plaintext)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("GET /api/assistant/models failed %d: %s", w.Code, w.Body.String())
	}
	body := w.Body.String()
	if !strings.Contains(body, `"codex:`) || !strings.Contains(body, `"id":"codex"`) {
		t.Fatalf("expected codex models in catalog for subscription user, got %s", body)
	}

	// Switching active mode to api_key without an API key disables subscription fallback.
	if _, err := store.SetExecutorLoginMode(context.Background(), user.ID, "codex", domain.ExecutorLoginModeAPIKey); err != nil {
		t.Fatal(err)
	}
	switched, _ := store.User(user.ID)
	if _, _, refusal := asst.assistantTurnUser(switched, "codex:gpt-5.4", false); refusal == "" {
		t.Fatalf("expected refusal when active_mode is api_key and no API key is configured")
	}
}
