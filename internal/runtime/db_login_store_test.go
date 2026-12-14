package runtime

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"agentflow/internal/domain"
)

type memoryPlatformLoginStore struct {
	mu     sync.Mutex
	record domain.ExecutorLoginRecord
}

func (m *memoryPlatformLoginStore) LoadExecutorLogin(_ context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.record.UserID != userID || m.record.Provider != provider {
		return domain.ExecutorLoginRecord{}, errors.New("not found")
	}
	cp := m.record
	cp.RawPayload = append([]byte(nil), m.record.RawPayload...)
	return cp, nil
}

func (m *memoryPlatformLoginStore) CASExecutorLogin(_ context.Context, userID int64, provider string, version int64, raw []byte, expiry *time.Time) (domain.ExecutorLoginRecord, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.record.UserID != userID || m.record.Provider != provider {
		return domain.ExecutorLoginRecord{}, errors.New("not found")
	}
	if m.record.Version != version {
		return domain.ExecutorLoginRecord{}, ErrLoginVersionConflict
	}
	m.record.Version++
	m.record.RawPayload = append([]byte(nil), raw...)
	m.record.ExpiresAt = expiry
	cp := m.record
	cp.RawPayload = append([]byte(nil), m.record.RawPayload...)
	return cp, nil
}

func TestDBLoginStoreConcurrentRefreshConvergesAndHidesRefreshToken(t *testing.T) {
	initial := []byte(`{"auth_mode":"chatgpt","tokens":{"access_token":"header.eyJzdWIiOiJ1MSIsImV4cCI6MTAwfQ.sig","refresh_token":"rt-real-secret","id_token":"header.eyJzdWIiOiJ1MSJ9.sig","account_id":"acct-1"}}`)
	renewed := []byte(`{"auth_mode":"chatgpt","tokens":{"access_token":"header.eyJzdWIiOiJ1MSIsImV4cCI6OTk5OTk5OTk5OX0.sig","refresh_token":"rt-rotated-secret","id_token":"header.eyJzdWIiOiJ1MSJ9.sig","account_id":"acct-1"}}`)
	mem := &memoryPlatformLoginStore{
		record: domain.ExecutorLoginRecord{
			UserID: 42, Provider: "codex", AuthSource: domain.ExecutorAuthSourceOAuthDevice,
			Version: 1, RawPayload: initial,
		},
	}

	var exchanges atomic.Int32
	manager := &runnerLoginManager{
		stateDir: t.TempDir(),
		refresh: func(context.Context, string, []byte) ([]byte, error) {
			exchanges.Add(1)
			return renewed, nil
		},
	}
	store := NewDBLoginStore(mem, 42, "codex")
	stale, ver, err := store.Read(context.Background())
	if err != nil || ver != 1 {
		t.Fatalf("Read failed: ver=%d err=%v", ver, err)
	}

	var wg sync.WaitGroup
	results := make([]runnerLoginSnapshot, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			results[idx], _, errs[idx] = manager.renewStore(context.Background(), store, stale, ver)
		}(i)
	}
	wg.Wait()
	for i := 0; i < 2; i++ {
		if errs[i] != nil {
			t.Fatalf("goroutine %d failed: %v", i, errs[i])
		}
		if results[i].refresh != "rt-rotated-secret" {
			t.Fatalf("goroutine %d did not converge on rotated token", i)
		}
	}
	if exchanges.Load() != 1 {
		t.Fatalf("expected exactly 1 upstream OAuth exchange, got %d", exchanges.Load())
	}

	// Stage sandbox login and confirm real refresh token is never written to sandbox home.
	root := t.TempDir()
	cleanup, env, err := preparePlatformConversationLoginWithManager(context.Background(), manager, root, "codex", mem, 42, false)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cleanup() }()
	staged, err := os.ReadFile(filepath.Join(root, "home", ".codex", "auth.json"))
	if err != nil {
		t.Fatal(err)
	}
	if len(staged) == 0 || env["CODEX_REFRESH_TOKEN_URL_OVERRIDE"] == "" {
		t.Fatalf("expected staged auth.json and refresh override, got env=%v", env)
	}
	if strings.Contains(string(staged), "rt-rotated-secret") || strings.Contains(string(staged), "rt-real-secret") {
		t.Fatalf("refresh token leaked into staged sandbox file: %s", staged)
	}
}

func TestDBLoginStoreClaudeSetupTokenAndAntigravityCleanup(t *testing.T) {
	memClaude := &memoryPlatformLoginStore{
		record: domain.ExecutorLoginRecord{
			UserID: 7, Provider: "claude-code", AuthSource: domain.ExecutorAuthSourceSetupToken,
			Version: 1, RawPayload: []byte("sk-ant-oat01-setup-secret"),
		},
	}
	root := t.TempDir()
	cleanup, env, err := PreparePlatformConversationLogin(context.Background(), root, "claude-code", memClaude, 7, false)
	if err != nil {
		t.Fatal(err)
	}
	if env["CLAUDE_CODE_OAUTH_TOKEN"] != "sk-ant-oat01-setup-secret" {
		t.Fatalf("expected CLAUDE_CODE_OAUTH_TOKEN env, got %v", env)
	}
	if cleanup != nil {
		_ = cleanup()
	}

	// Antigravity stages token, writes back refreshed token on cleanup, and deletes staged copy.
	userinfoSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"sub": "g-sub-1", "email": "u@google.test", "email_verified": true})
	}))
	defer userinfoSrv.Close()
	prevClient := antigravityIdentityClient
	antigravityIdentityClient = &http.Client{Transport: roundTripRewriteHost{base: userinfoSrv.URL, inner: userinfoSrv.Client().Transport}}
	defer func() { antigravityIdentityClient = prevClient }()

	initialAgy := []byte(`{"auth_method":"oauth","id_token_email":"u@google.test","token":{"access_token":"ya29.old","refresh_token":"1//agy","token_type":"Bearer","expiry":"2099-01-01T00:00:00Z"}}`)
	memAgy := &memoryPlatformLoginStore{
		record: domain.ExecutorLoginRecord{
			UserID: 7, Provider: "agy", AuthSource: domain.ExecutorAuthSourceCLIOAuth,
			AccountLabel: "u@google.test", Version: 1, RawPayload: initialAgy,
		},
	}
	agyRoot := t.TempDir()
	agyCleanup, agyEnv, err := PreparePlatformConversationLogin(context.Background(), agyRoot, "agy", memAgy, 7, false)
	if err != nil {
		t.Fatal(err)
	}
	if agyEnv["SSH_CONNECTION"] == "" {
		t.Fatalf("expected remote-session SSH_CONNECTION env for agy, got %v", agyEnv)
	}
	tokenPath := filepath.Join(agyRoot, "home", ".gemini", "antigravity-cli", "antigravity-oauth-token")
	refreshedAgy := []byte(`{"auth_method":"oauth","id_token_email":"u@google.test","token":{"access_token":"ya29.new","refresh_token":"1//agy","token_type":"Bearer","expiry":"2099-02-01T00:00:00Z"}}`)
	if err := os.WriteFile(tokenPath, refreshedAgy, 0600); err != nil {
		t.Fatal(err)
	}
	if err := agyCleanup(); err != nil {
		t.Fatal(err)
	}
	if _, statErr := os.Stat(tokenPath); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("expected staged agy token file removed on cleanup")
	}
	updated, err := memAgy.LoadExecutorLogin(context.Background(), 7, "agy")
	if err != nil || !strings.Contains(string(updated.RawPayload), "ya29.new") || updated.Version != 2 {
		t.Fatalf("expected refreshed agy access token persisted, got version=%d err=%v payload=%s", updated.Version, err, updated.RawPayload)
	}
}

type roundTripRewriteHost struct {
	base  string
	inner http.RoundTripper
}

func (rt roundTripRewriteHost) RoundTrip(r *http.Request) (*http.Response, error) {
	clone := r.Clone(r.Context())
	req, _ := http.NewRequestWithContext(r.Context(), r.Method, rt.base+r.URL.RequestURI(), r.Body)
	req.Header = clone.Header
	return rt.inner.RoundTrip(req)
}
