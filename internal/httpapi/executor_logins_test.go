package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/engine"
	"agentflow/internal/executorlogin"
	"agentflow/internal/repo"
	"agentflow/internal/runtime"
)

func TestExecutorLoginsHTTPFlowAndErrors(t *testing.T) {
	t.Setenv("AGENTFLOW_SESSION_SECRET", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
	store, err := repo.OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	if err := store.PutUser(domain.User{LoginName: "alice"}); err != nil {
		t.Fatal(err)
	}
	user, ok := store.UserByLoginName("alice")
	if !ok {
		t.Fatal("alice not found")
	}

	plaintext := "afp_executor_login_test_token"
	sum := sha256.Sum256([]byte(plaintext))
	if err := store.PutAPIToken(domain.APIToken{
		ID:        "tok-exec-login",
		UserID:    user.ID,
		Name:      "test",
		Prefix:    plaintext[:8],
		TokenHash: hex.EncodeToString(sum[:]),
		CreatedAt: time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}

	// Unauthenticated requests get 401.
	t.Setenv("AGENTFLOW_AUTH_REQUIRED", "true")
	eng := engine.New(store, runtime.NewManager(t.TempDir()))
	routerNoKey := New(store, eng, nil, "", "")
	reqUnauth := httptest.NewRequest(http.MethodPost, "/api/me/executor-logins/codex/start", nil)
	wUnauth := httptest.NewRecorder()
	routerNoKey.ServeHTTP(wUnauth, reqUnauth)
	if wUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when unauthenticated, got %d: %s", wUnauth.Code, wUnauth.Body.String())
	}

	// Verify 503 credential_key_missing when keyring is nil.
	store.SetCredentialKeyring(nil)
	reqNoKey := httptest.NewRequest(http.MethodPost, "/api/me/executor-logins/codex/start", nil)
	reqNoKey.Header.Set("Authorization", "Bearer "+plaintext)
	wNoKey := httptest.NewRecorder()
	routerNoKey.ServeHTTP(wNoKey, reqNoKey)
	if wNoKey.Code != http.StatusServiceUnavailable || !strings.Contains(wNoKey.Body.String(), "credential_key_missing") {
		t.Fatalf("expected 503 credential_key_missing, got %d: %s", wNoKey.Code, wNoKey.Body.String())
	}

	kr, err := credcrypt.Parse("k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	store.SetCredentialKeyring(kr)

	oauthSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token":  "oat-1",
			"refresh_token": "ort-1",
			"expires_in":    3600,
			"account":       map[string]any{"email_address": "alice@anthropic.test"},
		})
	}))
	defer oauthSrv.Close()
	t.Setenv("LOOPFORGE_EXECUTOR_LOGIN_CLAUDE_TOKEN_URL", oauthSrv.URL)
	t.Setenv("LOOPFORGE_EXECUTOR_LOGIN_AGY_BIN", filepath.Join(t.TempDir(), "missing-agy"))

	router := New(store, eng, nil, "", "")
	authDo := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+plaintext)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}

	// Claude PKCE start + complete.
	wStart := authDo(http.MethodPost, "/api/me/executor-logins/claude-code/start", nil)
	if wStart.Code != http.StatusOK {
		t.Fatalf("start failed %d: %s", wStart.Code, wStart.Body.String())
	}
	var started executorlogin.StartResult
	_ = json.Unmarshal(wStart.Body.Bytes(), &started)
	_, afterState, _ := strings.Cut(started.AuthorizeURL, "state=")
	stateVal, _, _ := strings.Cut(afterState, "&")

	wComplete := authDo(http.MethodPost, "/api/me/executor-logins/claude-code/complete", map[string]string{
		"sessionToken": started.SessionToken,
		"code":         "code-ok#" + stateVal,
	})
	if wComplete.Code != http.StatusOK || strings.Contains(wComplete.Body.String(), "ort-1") || strings.Contains(wComplete.Body.String(), "oat-1") {
		t.Fatalf("complete failed or leaked token %d: %s", wComplete.Code, wComplete.Body.String())
	}
	if !strings.Contains(wComplete.Body.String(), `"accountLabel":"alice@anthropic.test"`) {
		t.Fatalf("expected accountLabel in complete response, got %s", wComplete.Body.String())
	}

	// Mode toggle.
	wMode := authDo(http.MethodPatch, "/api/me/executor-logins/claude-code/mode", map[string]string{"mode": domain.ExecutorLoginModeAPIKey})
	if wMode.Code != http.StatusOK || !strings.Contains(wMode.Body.String(), `"activeMode":"api_key"`) {
		t.Fatalf("mode switch failed %d: %s", wMode.Code, wMode.Body.String())
	}

	// Test probe endpoint.
	wTest := authDo(http.MethodPost, "/api/me/executor-logins/claude-code/test", nil)
	if wTest.Code != http.StatusOK || !strings.Contains(wTest.Body.String(), `"ok":true`) {
		t.Fatalf("test endpoint failed %d: %s", wTest.Code, wTest.Body.String())
	}

	// Delete subscription login.
	wDel := authDo(http.MethodDelete, "/api/me/executor-logins/claude-code", nil)
	if wDel.Code != http.StatusOK {
		t.Fatalf("delete failed %d: %s", wDel.Code, wDel.Body.String())
	}
	reloaded, _ := store.User(user.ID)
	if reloaded.HasSubscriptionLogin("claude-code") {
		t.Fatalf("expected subscription login deleted")
	}

	// Missing Antigravity CLI returns 409 executor_cli_missing.
	wAgy := authDo(http.MethodPost, "/api/me/executor-logins/agy/start", nil)
	if wAgy.Code != http.StatusConflict || !strings.Contains(wAgy.Body.String(), "executor_cli_missing") {
		t.Fatalf("expected 409 executor_cli_missing, got %d: %s", wAgy.Code, wAgy.Body.String())
	}
}
