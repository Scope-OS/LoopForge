package repo

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
)

func testExecutorLoginKeyring(t *testing.T) *credcrypt.Keyring {
	t.Helper()
	kr, err := credcrypt.Parse("k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	return kr
}

func openExecutorLoginTestStore(t *testing.T) *Store {
	t.Helper()
	store, err := OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	return store
}

func mustCreateTestUser(t *testing.T, store *Store, login string) domain.User {
	t.Helper()
	if err := store.PutUser(domain.User{LoginName: login}); err != nil {
		t.Fatal(err)
	}
	user, ok := store.UserByLoginName(login)
	if !ok {
		t.Fatalf("user %q not found after PutUser", login)
	}
	return user
}

func TestUserExecutorLoginsSealingAndPrecedence(t *testing.T) {
	store := openExecutorLoginTestStore(t)
	ctx := context.Background()
	user := mustCreateTestUser(t, store, "alice")

	// Fails closed when keyring is nil.
	store.SetCredentialKeyring(nil)
	if _, err := store.UpsertExecutorLogin(ctx, user.ID, "codex", domain.ExecutorAuthSourceOAuthDevice, "alice@example.com", nil, []byte(`{"tokens":{"access_token":"a","refresh_token":"r"}}`)); !errors.Is(err, credcrypt.ErrKeyMissing) {
		t.Fatalf("expected credcrypt.ErrKeyMissing without keyring, got %v", err)
	}

	store.SetCredentialKeyring(testExecutorLoginKeyring(t))
	exp := time.Now().UTC().Add(time.Hour).Truncate(time.Second)
	summary, err := store.UpsertExecutorLogin(ctx, user.ID, "codex", domain.ExecutorAuthSourceOAuthDevice, "alice@example.com", &exp, []byte(`{"tokens":{"access_token":"a1","refresh_token":"r1"}}`))
	if err != nil {
		t.Fatal(err)
	}
	if !summary.Connected || summary.ActiveMode != domain.ExecutorLoginModeSubscription || summary.AccountLabel != "alice@example.com" {
		t.Fatalf("unexpected summary: %+v", summary)
	}

	loaded, ok := store.User(user.ID)
	if !ok || !loaded.HasExecutorCredential("codex") || loaded.EffectiveExecutorAuthMode("codex") != domain.ExecutorLoginModeSubscription {
		t.Fatalf("expected subscription mode on loaded user, got %+v", loaded.ExecutorLogins)
	}
	pub := domain.PublicUser(loaded)
	if !pub.ExecutorLogins["codex"].Connected {
		t.Fatalf("expected public user summary to report connected: %+v", pub.ExecutorLogins)
	}

	// Saving an API key afterward switches active_mode to api_key (most recently connected).
	updated, err := store.UpdateUserCredentials(user.ID, UserCredentialUpdate{CodexAPIKey: "sk-codex-test"})
	if err != nil {
		t.Fatal(err)
	}
	if updated.EffectiveExecutorAuthMode("codex") != domain.ExecutorLoginModeAPIKey {
		t.Fatalf("expected api_key precedence after saving API key, got %q", updated.EffectiveExecutorAuthMode("codex"))
	}

	// Explicit mode toggle restores subscription without clearing API key.
	summary, err = store.SetExecutorLoginMode(ctx, user.ID, "codex", domain.ExecutorLoginModeSubscription)
	if err != nil || summary.ActiveMode != domain.ExecutorLoginModeSubscription {
		t.Fatalf("SetExecutorLoginMode failed: summary=%+v err=%v", summary, err)
	}

	// Clearing the API key keeps subscription active even if api_key was active.
	_, err = store.SetExecutorLoginMode(ctx, user.ID, "codex", domain.ExecutorLoginModeAPIKey)
	if err != nil {
		t.Fatal(err)
	}
	cleared, err := store.UpdateUserCredentials(user.ID, UserCredentialUpdate{CodexAPIKeyClear: true})
	if err != nil {
		t.Fatal(err)
	}
	if cleared.EffectiveExecutorAuthMode("codex") != domain.ExecutorLoginModeSubscription {
		t.Fatalf("expected subscription mode restored on API key clear, got %q", cleared.EffectiveExecutorAuthMode("codex"))
	}

	// Cross-user AAD tamper rejection.
	bob := mustCreateTestUser(t, store, "bob")
	var row userExecutorLoginRow
	if err := store.DB.Where("user_id = ? AND provider = ?", user.ID, "codex").Take(&row).Error; err != nil {
		t.Fatal(err)
	}
	row.UserID = bob.ID
	if err := store.DB.Create(&row).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := store.ExecutorLoginSecret(ctx, bob.ID, "codex"); !errors.Is(err, credcrypt.ErrDecrypt) {
		t.Fatalf("expected credcrypt.ErrDecrypt on cross-user AAD tamper, got %v", err)
	}
}

func TestUserExecutorLoginsConcurrentCAS(t *testing.T) {
	store := openExecutorLoginTestStore(t)
	store.SetCredentialKeyring(testExecutorLoginKeyring(t))
	ctx := context.Background()
	user := mustCreateTestUser(t, store, "cas-user")
	if _, err := store.UpsertExecutorLogin(ctx, user.ID, "claude-code", domain.ExecutorAuthSourceOAuthPKCE, "cas@example.com", nil, []byte(`{"claudeAiOauth":{"accessToken":"a0","refreshToken":"r0","expiresAt":9999999999999}}`)); err != nil {
		t.Fatal(err)
	}
	initial, err := store.ExecutorLoginSecret(ctx, user.ID, "claude-code")
	if err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	wins := 0
	conflicts := 0
	var mu sync.Mutex
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			payload := []byte(`{"claudeAiOauth":{"accessToken":"next","refreshToken":"r-next","expiresAt":9999999999999}}`)
			_, casErr := store.CompareAndSwapExecutorLogin(ctx, user.ID, "claude-code", initial.Version, payload, nil)
			mu.Lock()
			defer mu.Unlock()
			if casErr == nil {
				wins++
			} else if errors.Is(casErr, ErrExecutorLoginVersionConflict) {
				conflicts++
			} else {
				t.Errorf("unexpected CAS error: %v", casErr)
			}
		}()
	}
	wg.Wait()
	if wins != 1 || conflicts != 3 {
		t.Fatalf("expected 1 CAS winner and 3 conflicts, got wins=%d conflicts=%d", wins, conflicts)
	}
}
