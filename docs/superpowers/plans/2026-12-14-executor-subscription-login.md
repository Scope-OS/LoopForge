# Browser-Based Executor Subscription Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable users to connect, manage, and execute their existing **Codex**, **Claude Code**, and **Antigravity (`agy`)** subscriptions directly from the LoopForge web UI on both local and remote/team servers without installing a local Runner.

**Architecture:** Per-user canonical subscription payloads are sealed at rest with `credcrypt` in a new `user_executor_logins` table owned by `UsersRepo`, alongside an explicit `active_mode` (`subscription` vs. `api_key`) for API key coexistence. Browser sign-in flows (`codex` device flow, `claude-code` PKCE + `setup-token`, `agy` isolated CLI paste) live in a dedicated `internal/executorlogin` package wired through `executorLoginHandlers`, while platform-hosted chat and LOOP executions reuse `runnerLoginManager`'s zero-refresh-token leases via a new `LoginStore` (`fileLoginStore` + optimistic-CAS `dbLoginStore`).

**Tech Stack:** Go 1.26, Gin, GORM (MySQL + PostgreSQL + SQLite tests), `credcrypt` (AES-256-GCM), TypeScript (`web/ts/`), React + Vitest (`chatbot/`), Node test runner (`webtest/`).

**Spec:** `docs/superpowers/specs/2026-12-14-executor-subscription-login-design.md`

## Global Constraints

- `AGENTS.md` repo rule: all `user_executor_logins` methods live on `UsersRepo` (never add domain methods to `Store`); schema changes use additive SQL in `migrations/057_user_executor_logins.sql` (compatible with MySQL and PostgreSQL) plus GORM `AutoMigrate` only, with no startup seed/migration helpers.
- `AGENTS.md` handler rule: new dedicated `executorLoginHandlers` struct mounted on `Server`, strictly scoped to the authenticated `userID`.
- Encryption: `sealed_payload` uses `credcrypt.Keyring` (`AGENTFLOW_CREDENTIAL_KEYS`) with AAD `user_executor_login:<user_id>:<provider>`, failing closed with HTTP `503 credential_key_missing` when keyring is nil.
- Supported providers: strictly `codex`, `claude-code`, and `agy`.
- Sandbox isolation: upstream refresh tokens never enter sandboxes; personal Runners keep local Account Login / API Key modes unchanged.
- Localization: all new UI copy uses `lfT(zh, en)` (`web/ts/`) and `uiText(zh, en)` (`chatbot/src/`), with zero CJK leakage in English mode.
- Security hygiene: never log or return `sealed_payload`, `sessionToken`, pasted codes, or OAuth tokens in API responses.
- Build hygiene: `web/ts/*.ts` files compile to untracked `web/*.js` via `bash scripts/build-web.sh` (never `git add` generated `.js` files); Node 25+ requires `NODE_OPTIONS=--no-experimental-webstorage` for `chatbot` Vitest runs.

---

## File Structure

- **Create**: `migrations/057_user_executor_logins.sql` — additive DDL for `user_executor_logins` (MySQL/PostgreSQL).
- **Modify**: `internal/domain/user.go` — `ExecutorLoginProvider`, `ExecutorLoginAuthSource`, `ExecutorLoginMode`, `ExecutorLoginSummary`, `ExecutorLoginRecord`, `User.ExecutorLogins`, `HasExecutorCredential`, `EffectiveExecutorAuthMode`.
- **Create**: `internal/repo/user_executor_logins.go` — GORM row `userExecutorLoginRow` and `UsersRepo` sealed CRUD + optimistic-CAS refresh (`UpsertExecutorLogin`, `ExecutorLogin`, `ExecutorLoginSecret`, `CompareAndSwapExecutorLogin`, `SetExecutorLoginMode`, `DeleteExecutorLogin`, `ExecutorLoginsForUser`).
- **Modify**: `internal/repo/models.go` — register `userExecutorLoginRow{}` in `allModels()`.
- **Modify**: `internal/repo/users.go` — populate `User.ExecutorLogins`, sync `active_mode` when saving/clearing API keys in `updateUserCredentials`.
- **Create**: `internal/repo/user_executor_logins_test.go` — tests for AAD sealing, cross-user tamper rejection, `credcrypt.ErrKeyMissing`, `active_mode` precedence, and concurrent CAS.
- **Create**: `internal/runtime/login_store.go` — `LoginStore` interface, `LoginRecord`, `ErrLoginVersionConflict`, `FileLoginStore`, `DBLoginStore`, and `LoginStoreAuth` adapter.
- **Modify**: `internal/runtime/runner_login_manager.go` — generalize `runnerLoginManager` refresh to work over `LoginStore` while preserving `fileLoginStore` host-file/`flock`/journal behavior.
- **Modify**: `internal/runtime/runner_login_lease.go` — add `newManagedLoginLease(ctx, manager, store, provider, docker)` supporting both `fileLoginStore` and `dbLoginStore`.
- **Modify**: `internal/runtime/conversation_runner_login.go` — add `PreparePlatformConversationLogin`, `PreparePlatformSandboxLogin`, and `PreparePlatformAgentCLILogin` (Codex relay, Claude `claudeLoginBridge` + `setup_token`, Antigravity write-back).
- **Create**: `internal/runtime/db_login_store_test.go` — `-race` tests for `DBLoginStore` concurrent refresh convergence and zero-refresh-token sandbox leases.
- **Create**: `internal/executorlogin/session.go` — `credcrypt`-sealed stateless `SessionToken` (`codex`, `claude-code`) and bounded in-memory `CLISessionRegistry` (`agy`, max 2 per user, 10-min reaper).
- **Create**: `internal/executorlogin/codex.go` — Codex OAuth device authorization `/usercode` + `/token` polling + `auth.json` builder & email extraction.
- **Create**: `internal/executorlogin/claude.go` — Claude PKCE authorize URL + `code#state` token exchange + `setup-token` probe + `.credentials.json` builder.
- **Create**: `internal/executorlogin/antigravity.go` — isolated `0700` temp `HOME` + `SSH_TTY=1` `agy` subprocess runner, Google URL parser, stdin code hand-off, guaranteed cleanup.
- **Create**: `internal/executorlogin/executorlogin_test.go` — mock OAuth servers + fake `agy` script fixture tests.
- **Create**: `internal/httpapi/executor_logins.go` — `executorLoginHandlers` with `/start`, `/poll`, `/complete`, `/mode`, `/test`, and `DELETE`.
- **Modify**: `internal/httpapi/server.go` — mount `executorLogins *executorLoginHandlers` and `/api/me/executor-logins/:provider/*` routes.
- **Create**: `internal/httpapi/executor_logins_test.go` — HTTP API tests (auth scoping, `503 credential_key_missing`, `409 executor_cli_missing`, `409 login_session_expired`, full flows).
- **Modify**: `internal/httpapi/assistant_engines.go`, `internal/httpapi/assistant_models.go`, `internal/httpapi/assistant_process.go`, `internal/httpapi/assistant.go`, `internal/httpapi/assistant_generation.go` — route platform (`!runnerLogin`) subscription mode through chat execution and model discovery.
- **Modify**: `internal/engine/node_execute.go`, `internal/engine/run_environment.go` — wire platform subscription `DBLoginStore` leases into LOOP native and Docker node execution.
- **Create**: `internal/httpapi/executor_login_execution_test.go` — platform chat + model catalog + LOOP execution routing tests for subscription vs. API key mode.
- **Modify**: `web/ts/types/spa-globals.d.ts`, `web/index.html`, `web/platform.css` — `ExecutorLoginSummary` types, `<script src="/app/executor-login.js">`, and Subscription tab/coexistence styles.
- **Create**: `web/ts/app/executor-login.ts` — Subscription sign-in UI module (Codex polling, Claude PKCE + `setup-token`, Antigravity paste, mode toggle, Test, Disconnect, error banners).
- **Modify**: `web/ts/app/workbench.ts` — integrate Subscription vs. API Key tabs on Codex, Claude Code, and Antigravity credential rows & wizard.
- **Create**: `webtest/ts/tests/executor-subscription-login.test.mts` — JSDOM tests for flows, mode toggle, error states, and English zero-CJK verification.
- **Modify**: `chatbot/src/engines.ts`, `chatbot/src/credentials.ts`, `chatbot/src/QuickAccessWizard.tsx` — treat `user.executorLogins[provider]?.connected` as configured executor and route to Subscription tab.
- **Create**: `chatbot/tests/executor-subscription-login.test.tsx` — Vitest tests for `engines.ts` and `QuickAccessWizard.tsx`.

---

### Task 1: Domain Types, SQL Migration & `UsersRepo` Persistence

**Files:**
- Create: `migrations/057_user_executor_logins.sql`
- Modify: `internal/domain/user.go:11-56,116-133,320-355`
- Modify: `internal/repo/models.go:895-922`
- Create: `internal/repo/user_executor_logins.go`
- Modify: `internal/repo/users.go:52-119,365-415`
- Test: `internal/repo/user_executor_logins_test.go`

**Interfaces:**
- Produces in `internal/domain`:
  - `ExecutorLoginSummary`, `ExecutorLoginRecord`, `ExecutorLoginModeSubscription`, `ExecutorLoginModeAPIKey`, `IsExecutorSubscriptionProvider(provider string) bool`, `User.HasSubscriptionLogin(kind string) bool`, `User.EffectiveExecutorAuthMode(provider string) string`
- Produces on `repo.UsersRepo`:
  - `UpsertExecutorLogin(ctx context.Context, userID int64, provider, authSource, accountLabel string, expiresAt *time.Time, rawPayload []byte) (domain.ExecutorLoginSummary, error)`
  - `ExecutorLoginSecret(ctx context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error)`
  - `CompareAndSwapExecutorLogin(ctx context.Context, userID int64, provider string, expectedVersion int64, rawPayload []byte, expiresAt *time.Time) (domain.ExecutorLoginRecord, error)`
  - `SetExecutorLoginMode(ctx context.Context, userID int64, provider, mode string) (domain.ExecutorLoginSummary, error)`
  - `DeleteExecutorLogin(ctx context.Context, userID int64, provider string) error`

- [ ] **Step 1: Write the failing test**

Create `internal/repo/user_executor_logins_test.go`:

```go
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

func TestUserExecutorLoginsSealingAndPrecedence(t *testing.T) {
	store := OpenTest(t)
	ctx := context.Background()
	user, err := store.EnsureUser(domain.User{LoginName: "alice"})
	if err != nil {
		t.Fatal(err)
	}
	// Fails closed when keyring is nil.
	if _, err := store.UpsertExecutorLogin(ctx, user.ID, "codex", "oauth_device", "alice@example.com", nil, []byte(`{"tokens":{"access_token":"a","refresh_token":"r"}}`)); !errors.Is(err, credcrypt.ErrKeyMissing) {
		t.Fatalf("expected credcrypt.ErrKeyMissing without keyring, got %v", err)
	}

	store.SetCredentialKeyring(testExecutorLoginKeyring(t))
	exp := time.Now().UTC().Add(time.Hour).Truncate(time.Second)
	summary, err := store.UpsertExecutorLogin(ctx, user.ID, "codex", "oauth_device", "alice@example.com", &exp, []byte(`{"tokens":{"access_token":"a1","refresh_token":"r1"}}`))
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

	// Cross-user AAD tamper rejection.
	bob, err := store.EnsureUser(domain.User{LoginName: "bob"})
	if err != nil {
		t.Fatal(err)
	}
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
	store := OpenTest(t)
	store.SetCredentialKeyring(testExecutorLoginKeyring(t))
	ctx := context.Background()
	user, err := store.EnsureUser(domain.User{LoginName: "cas-user"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.UpsertExecutorLogin(ctx, user.ID, "claude-code", "oauth_pkce", "cas@example.com", nil, []byte(`{"claudeAiOauth":{"accessToken":"a0","refreshToken":"r0","expiresAt":9999999999999}}`)); err != nil {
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
		go func(idx int) {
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
		}(i)
	}
	wg.Wait()
	if wins != 1 || conflicts != 3 {
		t.Fatalf("expected 1 CAS winner and 3 conflicts, got wins=%d conflicts=%d", wins, conflicts)
	}
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test ./internal/repo -run TestUserExecutorLogins -v`
Expected: FAIL with compilation errors (`UpsertExecutorLogin`, `ExecutorLoginModeSubscription`, etc. undefined).

- [ ] **Step 3: Write minimal implementation**

Create `migrations/057_user_executor_logins.sql`:

```sql
CREATE TABLE IF NOT EXISTS user_executor_logins (
  user_id BIGINT NOT NULL,
  provider VARCHAR(32) NOT NULL,
  sealed_payload TEXT NOT NULL,
  account_label VARCHAR(255) NOT NULL DEFAULT '',
  auth_source VARCHAR(32) NOT NULL,
  active_mode VARCHAR(16) NOT NULL DEFAULT 'subscription',
  expires_at DATETIME NULL,
  last_refreshed_at DATETIME NULL,
  version BIGINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (user_id, provider)
);
```

Modify `internal/domain/user.go` to add the subscription login types, `ExecutorLogins` on `User`, `PublicUser` pass-through, `HasExecutorCredential` update, and `EffectiveExecutorAuthMode`:

```go
const (
	ExecutorLoginModeSubscription = "subscription"
	ExecutorLoginModeAPIKey       = "api_key"

	ExecutorAuthSourceOAuthDevice = "oauth_device"
	ExecutorAuthSourceOAuthPKCE   = "oauth_pkce"
	ExecutorAuthSourceSetupToken  = "setup_token"
	ExecutorAuthSourceCLIOAuth    = "cli_oauth"
)

// IsExecutorSubscriptionProvider reports whether provider supports browser-based subscription login.
func IsExecutorSubscriptionProvider(provider string) bool {
	switch provider {
	case "codex", "claude-code", "agy":
		return true
	default:
		return false
	}
}

// ExecutorLoginSummary is the non-secret public metadata of a user's connected subscription login.
type ExecutorLoginSummary struct {
	Connected    bool       `json:"connected"`
	AccountLabel string     `json:"accountLabel,omitempty"`
	AuthSource   string     `json:"authSource,omitempty"`
	ActiveMode   string     `json:"activeMode,omitempty"`
	ExpiresAt    *time.Time `json:"expiresAt,omitempty"`
}

// ExecutorLoginRecord holds the unsealed canonical payload and CAS version for runtime execution.
type ExecutorLoginRecord struct {
	UserID       int64
	Provider     string
	AuthSource   string
	AccountLabel string
	ActiveMode   string
	ExpiresAt    *time.Time
	Version      int64
	RawPayload   []byte
}
```

Add `ExecutorLogins map[string]ExecutorLoginSummary \`json:"executorLogins,omitempty"\`` to `domain.User`, preserve a shallow copy of `ExecutorLogins` in `domain.PublicUser`, and update `HasExecutorCredential` + add `EffectiveExecutorAuthMode`:

```go
func (u User) HasSubscriptionLogin(kind string) bool {
	return IsExecutorSubscriptionProvider(kind) && u.ExecutorLogins[kind].Connected
}

// EffectiveExecutorAuthMode returns "subscription" when platform execution should
// use the user's connected subscription login, or "api_key" otherwise.
func (u User) EffectiveExecutorAuthMode(kind string) string {
	if !u.HasSubscriptionLogin(kind) {
		return ExecutorLoginModeAPIKey
	}
	if u.ExecutorLogins[kind].ActiveMode == ExecutorLoginModeAPIKey {
		return ExecutorLoginModeAPIKey
	}
	return ExecutorLoginModeSubscription
}
```

In `User.HasExecutorCredential(kind string) bool`, return `strings.TrimSpace(key) != "" || u.HasSubscriptionLogin(kind)`.

Create `internal/repo/user_executor_logins.go`:

```go
package repo

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrExecutorLoginVersionConflict = errors.New("executor login version conflict")

type userExecutorLoginRow struct {
	UserID          int64      `gorm:"column:user_id;primaryKey"`
	Provider        string     `gorm:"column:provider;type:varchar(32);primaryKey"`
	SealedPayload   string     `gorm:"column:sealed_payload;type:text;not null"`
	AccountLabel    string     `gorm:"column:account_label;type:varchar(255);not null;default:''"`
	AuthSource      string     `gorm:"column:auth_source;type:varchar(32);not null"`
	ActiveMode      string     `gorm:"column:active_mode;type:varchar(16);not null;default:'subscription'"`
	ExpiresAt       *time.Time `gorm:"column:expires_at"`
	LastRefreshedAt *time.Time `gorm:"column:last_refreshed_at"`
	Version         int64      `gorm:"column:version;not null;default:1"`
	CreatedAt       time.Time  `gorm:"column:created_at;not null"`
	UpdatedAt       time.Time  `gorm:"column:updated_at;not null"`
}

func (userExecutorLoginRow) TableName() string { return "user_executor_logins" }

func executorLoginAAD(userID int64, provider string) string {
	return fmt.Sprintf("user_executor_login:%d:%s", userID, provider)
}

func (r userExecutorLoginRow) summary() domain.ExecutorLoginSummary {
	mode := r.ActiveMode
	if mode != domain.ExecutorLoginModeAPIKey {
		mode = domain.ExecutorLoginModeSubscription
	}
	return domain.ExecutorLoginSummary{
		Connected:    true,
		AccountLabel: r.AccountLabel,
		AuthSource:   r.AuthSource,
		ActiveMode:   mode,
		ExpiresAt:    r.ExpiresAt,
	}
}

func (r *UsersRepo) executorLoginsForUser(userID int64) map[string]domain.ExecutorLoginSummary {
	var rows []userExecutorLoginRow
	if err := r.DB.Where("user_id = ?", userID).Find(&rows).Error; err != nil || len(rows) == 0 {
		return nil
	}
	out := make(map[string]domain.ExecutorLoginSummary, len(rows))
	for _, row := range rows {
		if domain.IsExecutorSubscriptionProvider(row.Provider) {
			out[row.Provider] = row.summary()
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func (r *UsersRepo) UpsertExecutorLogin(_ context.Context, userID int64, provider, authSource, accountLabel string, expiresAt *time.Time, rawPayload []byte) (domain.ExecutorLoginSummary, error) {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return domain.ExecutorLoginSummary{}, fmt.Errorf("unsupported executor login provider %q", provider)
	}
	kr := r.CredentialKeyring()
	if kr == nil || kr.CurrentKID() == "" {
		return domain.ExecutorLoginSummary{}, credcrypt.ErrKeyMissing
	}
	sealed, err := kr.Seal(string(rawPayload), executorLoginAAD(userID, provider))
	if err != nil {
		return domain.ExecutorLoginSummary{}, err
	}
	now := time.Now().UTC()
	var out domain.ExecutorLoginSummary
	err = r.DB.Transaction(func(tx *gorm.DB) error {
		var existing userExecutorLoginRow
		findErr := r.locking(tx).Where("user_id = ? AND provider = ?", userID, provider).Take(&existing).Error
		if findErr != nil && !errors.Is(findErr, gorm.ErrRecordNotFound) {
			return findErr
		}
		row := userExecutorLoginRow{
			UserID:        userID,
			Provider:      provider,
			SealedPayload: sealed,
			AccountLabel:  strings.TrimSpace(accountLabel),
			AuthSource:    authSource,
			ActiveMode:    domain.ExecutorLoginModeSubscription,
			ExpiresAt:     expiresAt,
			Version:       1,
			CreatedAt:     now,
			UpdatedAt:     now,
		}
		if findErr == nil {
			row.Version = existing.Version + 1
			row.CreatedAt = existing.CreatedAt
		}
		if err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "user_id"}, {Name: "provider"}},
			DoUpdates: clause.AssignmentColumns([]string{"sealed_payload", "account_label", "auth_source", "active_mode", "expires_at", "version", "updated_at"}),
		}).Create(&row).Error; err != nil {
			return err
		}
		out = row.summary()
		return nil
	})
	return out, err
}

func (r *UsersRepo) ExecutorLoginSecret(_ context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error) {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return domain.ExecutorLoginRecord{}, fmt.Errorf("unsupported executor login provider %q", provider)
	}
	var row userExecutorLoginRow
	if err := r.DB.Where("user_id = ? AND provider = ?", userID, provider).Take(&row).Error; err != nil {
		return domain.ExecutorLoginRecord{}, err
	}
	kr := r.CredentialKeyring()
	if kr == nil {
		return domain.ExecutorLoginRecord{}, credcrypt.ErrKeyMissing
	}
	plain, err := kr.Open(row.SealedPayload, executorLoginAAD(userID, provider))
	if err != nil {
		return domain.ExecutorLoginRecord{}, err
	}
	return domain.ExecutorLoginRecord{
		UserID:       row.UserID,
		Provider:     row.Provider,
		AuthSource:   row.AuthSource,
		AccountLabel: row.AccountLabel,
		ActiveMode:   row.summary().ActiveMode,
		ExpiresAt:    row.ExpiresAt,
		Version:      row.Version,
		RawPayload:   []byte(plain),
	}, nil
}

func (r *UsersRepo) CompareAndSwapExecutorLogin(ctx context.Context, userID int64, provider string, expectedVersion int64, rawPayload []byte, expiresAt *time.Time) (domain.ExecutorLoginRecord, error) {
	kr := r.CredentialKeyring()
	if kr == nil || kr.CurrentKID() == "" {
		return domain.ExecutorLoginRecord{}, credcrypt.ErrKeyMissing
	}
	sealed, err := kr.Seal(string(rawPayload), executorLoginAAD(userID, provider))
	if err != nil {
		return domain.ExecutorLoginRecord{}, err
	}
	now := time.Now().UTC()
	res := r.DB.Model(&userExecutorLoginRow{}).
		Where("user_id = ? AND provider = ? AND version = ?", userID, provider, expectedVersion).
		Updates(map[string]any{
			"sealed_payload":    sealed,
			"expires_at":        expiresAt,
			"last_refreshed_at": now,
			"version":           expectedVersion + 1,
			"updated_at":        now,
		})
	if res.Error != nil {
		return domain.ExecutorLoginRecord{}, res.Error
	}
	if res.RowsAffected == 0 {
		return domain.ExecutorLoginRecord{}, ErrExecutorLoginVersionConflict
	}
	return r.ExecutorLoginSecret(ctx, userID, provider)
}

func (r *UsersRepo) SetExecutorLoginMode(_ context.Context, userID int64, provider, mode string) (domain.ExecutorLoginSummary, error) {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return domain.ExecutorLoginSummary{}, fmt.Errorf("unsupported executor login provider %q", provider)
	}
	if mode != domain.ExecutorLoginModeSubscription && mode != domain.ExecutorLoginModeAPIKey {
		return domain.ExecutorLoginSummary{}, fmt.Errorf("invalid active mode %q", mode)
	}
	now := time.Now().UTC()
	res := r.DB.Model(&userExecutorLoginRow{}).
		Where("user_id = ? AND provider = ?", userID, provider).
		Updates(map[string]any{"active_mode": mode, "updated_at": now})
	if res.Error != nil {
		return domain.ExecutorLoginSummary{}, res.Error
	}
	if res.RowsAffected == 0 {
		return domain.ExecutorLoginSummary{}, gorm.ErrRecordNotFound
	}
	var row userExecutorLoginRow
	if err := r.DB.Where("user_id = ? AND provider = ?", userID, provider).Take(&row).Error; err != nil {
		return domain.ExecutorLoginSummary{}, err
	}
	return row.summary(), nil
}

func (r *UsersRepo) DeleteExecutorLogin(_ context.Context, userID int64, provider string) error {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return fmt.Errorf("unsupported executor login provider %q", provider)
	}
	return r.DB.Where("user_id = ? AND provider = ?", userID, provider).Delete(&userExecutorLoginRow{}).Error
}
```

Register `userExecutorLoginRow{}` in `allModels()` in `internal/repo/models.go`, populate `u.ExecutorLogins = r.executorLoginsForUser(id)` in `UsersRepo.User` and `UsersRepo.Users`, and in `UsersRepo.updateUserCredentials` update `active_mode` on `user_executor_logins` to `api_key` when saving a new API key for `codex`, `claude-code`, or `agy` (and back to `subscription` when clearing that API key if a subscription row exists). Note that `UsersRepo.UpdateUserCredentials` constructs `credentials := &UsersRepo{deps: &deps{DB: tx}}`, so propagate `keyring: r.CredentialKeyring()` when creating `credentials`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test -race ./internal/repo -run TestUserExecutorLogins -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add migrations/057_user_executor_logins.sql internal/domain/user.go internal/repo/models.go internal/repo/user_executor_logins.go internal/repo/users.go internal/repo/user_executor_logins_test.go
git commit -m "feat(repo): add encrypted user_executor_logins table and precedence"
```

---

### Task 2: Runtime `LoginStore` Abstraction & DB-Backed Refresh/Lease Support

**Files:**
- Create: `internal/runtime/login_store.go`
- Modify: `internal/runtime/runner_login_manager.go:22-56,186-245,409-477`
- Modify: `internal/runtime/runner_login_lease.go:46-95`
- Modify: `internal/runtime/conversation_runner_login.go:39-175`
- Test: `internal/runtime/db_login_store_test.go`

**Interfaces:**
- Consumes: `domain.ExecutorLoginRecord`, `repo.ErrExecutorLoginVersionConflict`
- Produces in `internal/runtime`:
  - `LoginStore` interface (`Read(ctx context.Context) (runnerLoginSnapshot, int64, error)`, `CompareAndSwap(ctx context.Context, version int64, updated []byte, expiry *time.Time) (runnerLoginSnapshot, int64, error)`, `Key() string`)
  - `PlatformLoginStore` interface (`LoadExecutorLogin(ctx context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error)`, `CASExecutorLogin(ctx context.Context, userID int64, provider string, version int64, raw []byte, expiry *time.Time) (domain.ExecutorLoginRecord, error)`)
  - `NewDBLoginStore(store PlatformLoginStore, userID int64, provider string) *DBLoginStore`
  - `PreparePlatformConversationLogin(ctx context.Context, root, provider string, store PlatformLoginStore, userID int64, docker bool) (func() error, map[string]string, error)`
  - `preparePlatformConversationLoginWithManager(ctx context.Context, manager *runnerLoginManager, root, provider string, store PlatformLoginStore, userID int64, docker bool) (func() error, map[string]string, error)`
  - `PreparePlatformSandboxLogin(ctx context.Context, sandbox Sandbox, provider, runID, nodeID string, store PlatformLoginStore, userID int64) (map[string]string, func() error, error)`

- [ ] **Step 1: Write the failing test**

Create `internal/runtime/db_login_store_test.go`:

```go
package runtime

import (
	"context"
	"errors"
	"os"
	"path/filepath"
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

	// Simulate two concurrent instances attempting to renew the same version=1 snapshot.
	var wg sync.WaitGroup
	results := make([]runnerLoginSnapshot, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			results[idx], errs[idx] = manager.renewStore(context.Background(), store, stale, ver)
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
	if containsString(string(staged), "rt-rotated-secret") || containsString(string(staged), "rt-real-secret") {
		t.Fatalf("refresh token leaked into staged sandbox file: %s", staged)
	}
}

func containsString(haystack, needle string) bool {
	return len(needle) > 0 && len(haystack) >= len(needle) && (func() bool {
		for i := 0; i <= len(haystack)-len(needle); i++ {
			if haystack[i:i+len(needle)] == needle {
				return true
			}
		}
		return false
	})()
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test ./internal/runtime -run TestDBLoginStore -v`
Expected: FAIL with `NewDBLoginStore`, `ErrLoginVersionConflict`, and `renewStore` undefined.

- [ ] **Step 3: Write minimal implementation**

Create `internal/runtime/login_store.go`:

```go
package runtime

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"agentflow/internal/domain"
)

var ErrLoginVersionConflict = errors.New("login version conflict")

type PlatformLoginStore interface {
	LoadExecutorLogin(ctx context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error)
	CASExecutorLogin(ctx context.Context, userID int64, provider string, version int64, raw []byte, expiry *time.Time) (domain.ExecutorLoginRecord, error)
}

type LoginStore interface {
	Provider() string
	Key() string
	Read(ctx context.Context) (runnerLoginSnapshot, int64, error)
	CompareAndSwap(ctx context.Context, expectedVersion int64, updated []byte, expiry *time.Time) (runnerLoginSnapshot, int64, error)
}

type DBLoginStore struct {
	store    PlatformLoginStore
	userID   int64
	provider string
	mu       sync.Mutex
}

func NewDBLoginStore(store PlatformLoginStore, userID int64, provider string) *DBLoginStore {
	return &DBLoginStore{store: store, userID: userID, provider: provider}
}

func (s *DBLoginStore) Provider() string { return s.provider }
func (s *DBLoginStore) Key() string {
	return fmt.Sprintf("db:%d:%s", s.userID, s.provider)
}

func (s *DBLoginStore) Read(ctx context.Context) (runnerLoginSnapshot, int64, error) {
	rec, err := s.store.LoadExecutorLogin(ctx, s.userID, s.provider)
	if err != nil {
		return runnerLoginSnapshot{}, 0, err
	}
	if s.provider == AgentCLIAntigravity {
		parsed, err := parseAntigravityLogin(rec.RawPayload)
		if err != nil {
			return runnerLoginSnapshot{}, 0, err
		}
		return runnerLoginSnapshot{
			raw:      append([]byte(nil), rec.RawPayload...),
			identity: parsed.Email,
			access:   parsed.Token.Access,
			refresh:  parsed.Token.Refresh,
		}, rec.Version, nil
	}
	if rec.AuthSource == domain.ExecutorAuthSourceSetupToken {
		return runnerLoginSnapshot{
			raw:     append([]byte(nil), rec.RawPayload...),
			access:  string(rec.RawPayload),
			refresh: "",
		}, rec.Version, nil
	}
	snap, err := parseRunnerOAuth(s.provider, rec.RawPayload)
	if err != nil {
		return runnerLoginSnapshot{}, 0, err
	}
	snap.identity = rec.AccountLabel
	return snap, rec.Version, nil
}

func (s *DBLoginStore) CompareAndSwap(ctx context.Context, expectedVersion int64, updated []byte, expiry *time.Time) (runnerLoginSnapshot, int64, error) {
	rec, err := s.store.CASExecutorLogin(ctx, s.userID, s.provider, expectedVersion, updated, expiry)
	if err != nil {
		return runnerLoginSnapshot{}, 0, err
	}
	snap, err := parseRunnerOAuth(s.provider, rec.RawPayload)
	if err != nil {
		return runnerLoginSnapshot{}, 0, err
	}
	snap.identity = rec.AccountLabel
	return snap, rec.Version, nil
}
```

In `internal/runtime/runner_login_manager.go`, add `renewStore(ctx context.Context, store *DBLoginStore, stale runnerLoginSnapshot, staleVersion int64) (runnerLoginSnapshot, error)` that acquires `store.mu`, re-reads `store.Read(ctx)` (if `ver != staleVersion` or `!bytes.Equal(current.raw, stale.raw)` returns `current, nil`), calls `m.refresh`/`m.refreshOAuth` with a detached 30s context, and saves via `store.CompareAndSwap`; if `errors.Is(err, ErrLoginVersionConflict)`, re-reads `store.Read(ctx)` and returns the winning snapshot cleanly.

In `internal/runtime/runner_login_lease.go`, add `newStoreLoginLease(ctx context.Context, manager *runnerLoginManager, store *DBLoginStore, docker bool) (*runnerLoginLease, error)` sharing the exact same Codex local HTTP relay + `claudeLoginBridge` (`CLAUDE_CODE_OAUTH_TOKEN` + `CLAUDE_CODE_ENTRYPOINT=local-agent` + `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST=1`) isolation logic while refreshing via `manager.renewStore`.

In `internal/runtime/conversation_runner_login.go`, add `PreparePlatformConversationLogin` and `PreparePlatformSandboxLogin`:
- For `codex` and `claude-code` (`oauth_pkce`): stage via `newStoreLoginLease` + `target.WriteFile(login.file, credential, 0600)` so refresh tokens never enter the sandbox.
- For `claude-code` with `AuthSource == domain.ExecutorAuthSourceSetupToken`: pass `CLAUDE_CODE_OAUTH_TOKEN` directly into the isolated env without staging a refreshable file.
- For `agy`: stage `antigravity-oauth-token` into the isolated `HOME` (`0600`), and on cleanup read back the file, validate via `sameAntigravityLogin` and `canonicalAntigravityRefresh`, and persist any refreshed access token with `store.CASExecutorLogin` before removing the file.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test -race ./internal/runtime -run 'TestDBLoginStore|TestRunnerLogin' -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add internal/runtime/login_store.go internal/runtime/runner_login_manager.go internal/runtime/runner_login_lease.go internal/runtime/conversation_runner_login.go internal/runtime/db_login_store_test.go
git commit -m "feat(runtime): add LoginStore abstraction and DB-backed sandbox leases"
```

---

### Task 3: Provider OAuth & CLI Login Drivers (`internal/executorlogin`)

**Files:**
- Create: `internal/executorlogin/session.go`
- Create: `internal/executorlogin/codex.go`
- Create: `internal/executorlogin/claude.go`
- Create: `internal/executorlogin/antigravity.go`
- Test: `internal/executorlogin/executorlogin_test.go`

**Interfaces:**
- Consumes: `credcrypt.Keyring`, `domain.ExecutorAuthSource*`
- Produces in `internal/executorlogin`:
  - `ErrCLIMissing`, `ErrSessionExpired`, `ErrInvalidCode`, `ErrPending`
  - `StartResult` (`Flow`, `SessionToken`, `SessionID`, `UserCode`, `VerificationURL`, `AuthorizeURL`, `PollIntervalSeconds`, `ExpiresAt`)
  - `CompletedLogin` (`Provider`, `AuthSource`, `AccountLabel`, `ExpiresAt`, `RawPayload`)
  - `Service` with `Start(ctx, userID, provider)`, `Poll(ctx, userID, provider, sessionToken)`, `Complete(ctx, userID, provider, sessionTokenOrID, code, setupToken)`

- [ ] **Step 1: Write the failing test**

Create `internal/executorlogin/executorlogin_test.go`:

```go
package executorlogin

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
)

func fakeJWT(claims map[string]any) string {
	hdr := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none"}`))
	raw, _ := json.Marshal(claims)
	body := base64.RawURLEncoding.EncodeToString(raw)
	return hdr + "." + body + ".sig"
}

func testKeyring(t *testing.T) *credcrypt.Keyring {
	t.Helper()
	kr, err := credcrypt.Parse("k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	return kr
}

func TestCodexDeviceFlow(t *testing.T) {
	pollCalls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/accounts/deviceauth/usercode":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"device_auth_id": "dev-123",
				"user_code":      "ABCD-EFGH",
				"interval":       1,
			})
		case "/api/accounts/deviceauth/token":
			pollCalls++
			if pollCalls == 1 {
				w.WriteHeader(http.StatusForbidden)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "authorization_pending"})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"authorization_code": "auth-code-1",
				"code_verifier":      "verifier-1",
			})
		case "/oauth/token":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token":  fakeJWT(map[string]any{"sub": "u-1", "exp": time.Now().Add(time.Hour).Unix()}),
				"refresh_token": "rt-codex-1",
				"id_token":      fakeJWT(map[string]any{"sub": "u-1", "email": "dev@openai.test", "https://api.openai.com/auth": map[string]any{"chatgpt_account_id": "acct-1"}}),
				"expires_in":    3600,
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	svc := NewService(testKeyring(t), Options{CodexIssuerURL: srv.URL, HTTPClient: srv.Client()})
	start, err := svc.Start(context.Background(), 7, "codex")
	if err != nil {
		t.Fatal(err)
	}
	if start.Flow != FlowDeviceCode || start.UserCode != "ABCD-EFGH" || start.SessionToken == "" {
		t.Fatalf("unexpected start result: %+v", start)
	}
	if _, err := svc.Poll(context.Background(), 7, "codex", start.SessionToken); !errors.Is(err, ErrPending) {
		t.Fatalf("expected ErrPending on first poll, got %v", err)
	}
	done, err := svc.Poll(context.Background(), 7, "codex", start.SessionToken)
	if err != nil {
		t.Fatal(err)
	}
	if done.AccountLabel != "dev@openai.test" || done.AuthSource != domain.ExecutorAuthSourceOAuthDevice {
		t.Fatalf("unexpected completed login: %+v", done)
	}
	if !strings.Contains(string(done.RawPayload), `"refresh_token":"rt-codex-1"`) {
		t.Fatalf("canonical auth.json missing refresh token: %s", done.RawPayload)
	}
}

func TestClaudePKCEFlowAndSetupToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/oauth/token" {
			http.NotFound(w, r)
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body["code"] != "code-xyz" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token":  "sk-ant-oat-access",
			"refresh_token": "sk-ant-ort-refresh",
			"expires_in":    3600,
			"scope":         "user:inference user:profile",
			"account":       map[string]any{"email_address": "claude@anthropic.test"},
		})
	}))
	defer srv.Close()

	svc := NewService(testKeyring(t), Options{ClaudeTokenURL: srv.URL + "/v1/oauth/token", HTTPClient: srv.Client()})
	start, err := svc.Start(context.Background(), 9, "claude-code")
	if err != nil {
		t.Fatal(err)
	}
	// Extract state from authorizeUrl so we can pass code#state like Anthropic's callback page.
	_, afterState, ok := strings.Cut(start.AuthorizeURL, "state=")
	if !ok {
		t.Fatalf("missing state in authorizeUrl: %s", start.AuthorizeURL)
	}
	stateVal, _, _ := strings.Cut(afterState, "&")

	if _, err := svc.Complete(context.Background(), 9, "claude-code", start.SessionToken, "code-xyz#wrong-state", ""); !errors.Is(err, ErrInvalidCode) {
		t.Fatalf("expected ErrInvalidCode on state mismatch, got %v", err)
	}
	done, err := svc.Complete(context.Background(), 9, "claude-code", start.SessionToken, "code-xyz#"+stateVal, "")
	if err != nil {
		t.Fatal(err)
	}
	if done.AccountLabel != "claude@anthropic.test" || done.AuthSource != domain.ExecutorAuthSourceOAuthPKCE {
		t.Fatalf("unexpected claude login: %+v", done)
	}

	// setup-token path
	setupDone, err := svc.Complete(context.Background(), 9, "claude-code", "", "", "sk-ant-oat01-valid-long-lived-token")
	if err != nil {
		t.Fatal(err)
	}
	if setupDone.AuthSource != domain.ExecutorAuthSourceSetupToken {
		t.Fatalf("expected setup_token source, got %q", setupDone.AuthSource)
	}
}

func TestAntigravityCLIProcessAndCleanup(t *testing.T) {
	binDir := t.TempDir()
	fakeAgy := filepath.Join(binDir, "agy")
	script := `#!/bin/sh
echo "Open this URL in your browser: https://accounts.google.com/o/oauth2/v2/auth?client_id=test"
read -r code
mkdir -p "$HOME/.gemini/antigravity-cli"
cat > "$HOME/.gemini/antigravity-cli/antigravity-oauth-token" <<EOF
{"auth_method":"oauth","id_token_email":"agy@google.test","token":{"access_token":"ya29.test","refresh_token":"1//test","token_type":"Bearer"}}
EOF
`
	if err := os.WriteFile(fakeAgy, []byte(script), 0755); err != nil {
		t.Fatal(err)
	}
	svc := NewService(testKeyring(t), Options{AgyBinary: fakeAgy})
	start, err := svc.Start(context.Background(), 12, "agy")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(start.AuthorizeURL, "https://accounts.google.com/") || start.SessionID == "" {
		t.Fatalf("unexpected agy start: %+v", start)
	}
	sess := svc.cliSessions.peek(start.SessionID)
	tempHome := sess.homeDir
	done, err := svc.Complete(context.Background(), 12, "agy", start.SessionID, "http://localhost/?code=4/0test", "")
	if err != nil {
		t.Fatal(err)
	}
	if done.AccountLabel != "agy@google.test" || done.AuthSource != domain.ExecutorAuthSourceCLIOAuth {
		t.Fatalf("unexpected agy login: %+v", done)
	}
	if _, statErr := os.Stat(tempHome); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("expected temp HOME %s to be deleted after completion", tempHome)
	}
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test ./internal/executorlogin -v`
Expected: FAIL (`package agentflow/internal/executorlogin is not in std`).

- [ ] **Step 3: Write minimal implementation**

Create `internal/executorlogin/session.go`, `internal/executorlogin/codex.go`, `internal/executorlogin/claude.go`, and `internal/executorlogin/antigravity.go`:
- `session.go`: defines `Options`, `Service`, `StartResult`, `CompletedLogin`, `FlowDeviceCode` (`"device_code"`), `FlowPKCEPaste` (`"pkce_paste"`), `FlowCLIPaste` (`"cli_paste"`), sentinel errors (`ErrCLIMissing`, `ErrSessionExpired`, `ErrInvalidCode`, `ErrPending`, `ErrKeyMissing`), stateless `credcrypt`-sealed `sessionPayload` (`executor_login_session:<user_id>:<provider>`, 10-minute TTL), and `cliSessionRegistry` (max 2 sessions per user, 10-minute idle reaper killing processes and calling `os.RemoveAll(homeDir)`).
- `codex.go`: `startCodex` hits `<issuer>/api/accounts/deviceauth/usercode` with `client_id=app_EMoamEEZ73f0CkXaXp7hrann` and returns `userCode`, `verificationUrl` (`https://auth.openai.com/codex/device`), `pollIntervalSeconds`, `sessionToken`; `pollCodex` posts to `<issuer>/api/accounts/deviceauth/token`, handles `403`/`authorization_pending` as `ErrPending`, exchanges the returned authorization code + verifier at `<issuer>/oauth/token`, extracts email + `chatgpt_account_id` from `id_token` JWT, and builds canonical `auth.json`.
- `claude.go`: `startClaude` generates 32-byte base64url PKCE `code_verifier`, SHA-256 `code_challenge`, and 24-byte `state` targeting `https://claude.ai/oauth/authorize` (`client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e`, `redirect_uri=https://console.anthropic.com/oauth/code/callback`, `scope=org:create_api_key user:profile user:inference`); `completeClaude` accepts `code#state` (validating state against decrypted `sessionToken`, exchanging at `https://platform.claude.com/v1/oauth/token`, building canonical `{"claudeAiOauth":{...}}`) or a direct `sk-ant-oat01-...` `setupToken`.
- `antigravity.go`: `startAntigravity` checks `exec.LookPath(agyBin)` (returning `ErrCLIMissing` if absent), creates `0700` `os.MkdirTemp("", "loopforge-agy-login-*")`, spawns `agy` with `HOME=<tempHome>` and `SSH_TTY=1` (avoiding browser launch and forcing file storage), reads stdout until an `https://accounts.google.com/...` URL appears (bounded 15s startup wait), registers in `cliSessionRegistry`, and returns `authorizeUrl` + `sessionId`. `completeAntigravity` writes the pasted callback URL/code to `agy`'s stdin, polls for `<tempHome>/.gemini/antigravity-cli/antigravity-oauth-token` up to 20s, validates `token.refresh_token` and email, and unconditionally kills the process and removes `<tempHome>` via `defer`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test -race ./internal/executorlogin -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add internal/executorlogin/
git commit -m "feat(executorlogin): add Codex, Claude Code, and Antigravity browser login drivers"
```

---

### Task 4: Dedicated HTTP API Handler `executorLoginHandlers` & Route Wiring

**Files:**
- Create: `internal/httpapi/executor_logins.go`
- Modify: `internal/httpapi/server.go:74-106,167-198,335-345`
- Test: `internal/httpapi/executor_logins_test.go`

**Interfaces:**
- Consumes: `executorlogin.Service`, `repo.UsersRepo`
- Produces HTTP endpoints on `Server`:
  - `POST /api/me/executor-logins/:provider/start`
  - `POST /api/me/executor-logins/:provider/poll`
  - `POST /api/me/executor-logins/:provider/complete`
  - `PATCH /api/me/executor-logins/:provider/mode`
  - `POST /api/me/executor-logins/:provider/test`
  - `DELETE /api/me/executor-logins/:provider`

- [ ] **Step 1: Write the failing test**

Create `internal/httpapi/executor_logins_test.go`:

```go
package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/executorlogin"
	"agentflow/internal/repo"
)

func TestExecutorLoginsHTTPFlowAndErrors(t *testing.T) {
	t.Setenv("AGENTFLOW_SESSION_SECRET", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
	store := repo.OpenTest(t)
	user, err := store.EnsureUser(domain.User{LoginName: "alice"})
	if err != nil {
		t.Fatal(err)
	}
	token, err := store.CreateAPIToken(user.ID, "test", nil)
	if err != nil {
		t.Fatal(err)
	}
	// First verify 503 credential_key_missing without keyring.
	routerNoKey := New(store, nil, nil, "", "")
	reqNoKey := httptest.NewRequest(http.MethodPost, "/api/me/executor-logins/codex/start", nil)
	reqNoKey.Header.Set("Authorization", "Bearer "+token.Plaintext)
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
	// Mock Claude OAuth endpoint via test server and wire router.
	oauthSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token": "oat-1", "refresh_token": "ort-1", "expires_in": 3600,
			"account": map[string]any{"email_address": "alice@anthropic.test"},
		})
	}))
	defer oauthSrv.Close()
	t.Setenv("LOOPFORGE_EXECUTOR_LOGIN_CLAUDE_TOKEN_URL", oauthSrv.URL)

	router := New(store, nil, nil, "", "")
	authDo := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+token.Plaintext)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}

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

	// Toggle active mode and delete.
	wMode := authDo(http.MethodPatch, "/api/me/executor-logins/claude-code/mode", map[string]string{"mode": domain.ExecutorLoginModeAPIKey})
	if wMode.Code != http.StatusOK || !strings.Contains(wMode.Body.String(), `"activeMode":"api_key"`) {
		t.Fatalf("mode switch failed %d: %s", wMode.Code, wMode.Body.String())
	}
	wDel := authDo(http.MethodDelete, "/api/me/executor-logins/claude-code", nil)
	if wDel.Code != http.StatusOK {
		t.Fatalf("delete failed %d: %s", wDel.Code, wDel.Body.String())
	}
	reloaded, _ := store.User(user.ID)
	if reloaded.HasSubscriptionLogin("claude-code") {
		t.Fatalf("expected subscription login deleted")
	}
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test ./internal/httpapi -run TestExecutorLoginsHTTPFlowAndErrors -v`
Expected: FAIL (404 Not Found on `/api/me/executor-logins/...`).

- [ ] **Step 3: Write minimal implementation**

Create `internal/httpapi/executor_logins.go`:
- Struct `executorLoginHandlers` holding `*deps`, `mu sync.Mutex`, and `svc *executorlogin.Service` (lazily built from `h.repo.CredentialKeyring()` and optional test env overrides `LOOPFORGE_EXECUTOR_LOGIN_CODEX_ISSUER`, `LOOPFORGE_EXECUTOR_LOGIN_CLAUDE_TOKEN_URL`, `LOOPFORGE_EXECUTOR_LOGIN_AGY_BIN`).
- Handlers `start`, `poll`, `complete`, `setMode`, `test`, `remove`:
  - Authenticate via `h.requestUser(c.Request, false)` (401 if unauthenticated), validate `domain.IsExecutorSubscriptionProvider(provider)` (400 otherwise).
  - Return `503 {"code":"credential_key_missing","error":...}` whenever `credcrypt.ErrKeyMissing` is returned.
  - Return `409 {"code":"executor_cli_missing","error":...}` on `executorlogin.ErrCLIMissing`.
  - Return `409 {"code":"login_session_expired","error":...}` on `executorlogin.ErrSessionExpired`.
  - On `poll` / `complete`, persist via `h.repo.UpsertExecutorLogin` and return `{status:"connected", login: summary, user: domain.PublicUser(updated)}`.
  - On `test`, load `h.repo.ExecutorLoginSecret`, run a quick platform probe (via `h.assistant.testPlatformSubscription(ctx, rec)` or lightweight provider probe), and return `{ok: true}` or actionable error.

Mount `executorLogins *executorLoginHandlers` on `Server` in `internal/httpapi/server.go` and register the 6 `/api/me/executor-logins/:provider/*` routes.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test -race ./internal/httpapi -run TestExecutorLoginsHTTPFlowAndErrors -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add internal/httpapi/executor_logins.go internal/httpapi/server.go internal/httpapi/executor_logins_test.go
git commit -m "feat(httpapi): add /api/me/executor-logins endpoints"
```

---

### Task 5: Platform Execution Routing & Model Catalog Integration

**Files:**
- Modify: `internal/httpapi/assistant_engines.go:267-450`
- Modify: `internal/httpapi/assistant_models.go:310-355`
- Modify: `internal/httpapi/assistant_process.go:340-375,550-720`
- Modify: `internal/httpapi/assistant.go:195-265`
- Modify: `internal/httpapi/assistant_generation.go:90-145,620-655`
- Modify: `internal/engine/run_environment.go:244-271`
- Modify: `internal/engine/node_execute.go:1196-1237`
- Test: `internal/httpapi/executor_login_execution_test.go`

**Interfaces:**
- Consumes: `domain.User.EffectiveExecutorAuthMode`, `runtime.PreparePlatformConversationLogin`, `runtime.PreparePlatformSandboxLogin`
- Produces:
  - `assistantPlatformSubscription(user domain.User, engine string) bool`
  - `userPlatformLoginStore` adapter implementing `runtime.PlatformLoginStore` via `*repo.Store`

- [ ] **Step 1: Write the failing test**

Create `internal/httpapi/executor_login_execution_test.go`:

```go
package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/repo"
)

func TestAssistantSubscriptionModelsAndTurnRouting(t *testing.T) {
	t.Setenv("AGENTFLOW_SESSION_SECRET", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
	store := repo.OpenTest(t)
	kr, err := credcrypt.Parse("k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	store.SetCredentialKeyring(kr)
	user, err := store.EnsureUser(domain.User{LoginName: "sub-user"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.UpsertExecutorLogin(context.Background(), user.ID, "codex", domain.ExecutorAuthSourceOAuthDevice, "sub@openai.test", nil, []byte(`{"tokens":{"access_token":"a","refresh_token":"r"}}`)); err != nil {
		t.Fatal(err)
	}
	loaded, _ := store.User(user.ID)
	asst := &assistantHandlers{deps: &deps{repo: store}}

	// Subscription login satisfies assistantTurnUser without an API key or runnerLogin.
	_, model, refusal := asst.assistantTurnUser(loaded, "codex:gpt-5", false)
	if refusal != "" || model != "codex:gpt-5" {
		t.Fatalf("expected subscription login to authorize codex turn, got model=%q refusal=%q", model, refusal)
	}

	// GET /api/assistant/models exposes codex builtin models when subscription is connected.
	token, err := store.CreateAPIToken(user.ID, "models", nil)
	if err != nil {
		t.Fatal(err)
	}
	router := New(store, nil, nil, "", "")
	req := httptest.NewRequest(http.MethodGet, "/api/assistant/models", nil)
	req.Header.Set("Authorization", "Bearer "+token.Plaintext)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("GET /api/assistant/models failed %d: %s", w.Code, w.Body.String())
	}
	if body := w.Body.String(); body == "" || !containsSubstring(body, `"codex:`) {
		t.Fatalf("expected codex models in catalog for subscription user, got %s", body)
	}
}

func containsSubstring(s, sub string) bool {
	return len(sub) == 0 || (len(s) >= len(sub) && func() bool {
		for i := 0; i <= len(s)-len(sub); i++ {
			if s[i:i+len(sub)] == sub {
				return true
			}
		}
		return false
	}())
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test ./internal/httpapi -run TestAssistantSubscriptionModelsAndTurnRouting -v`
Expected: FAIL (`assistantTurnUser` refuses because no Codex API key is configured).

- [ ] **Step 3: Write minimal implementation**

1. In `internal/httpapi/assistant_engines.go`:
   - Add `func assistantPlatformSubscription(user domain.User, engine string) bool { return user.EffectiveExecutorAuthMode(engine) == domain.ExecutorLoginModeSubscription && user.HasSubscriptionLogin(engine) }`.
   - In `assistantTurnUser`, `assistantAllowedUserModel`, `assistantModelsForEngine`, and `assistantEngineModels`: treat `platformSub := !runnerLogin && assistantPlatformSubscription(stored, engine)` alongside `runnerLogin` so subscription-authenticated platform users pass key checks, preserve custom saved models or fall back to built-in CLI models (`assistantEngineBuiltinModels`), and never expose API key missing errors.
   - In `assistantEngineOptions`: mark `Configured: true` when `user.HasExecutorCredential(engine)`.
2. In `internal/httpapi/assistant.go`, `assistant_generation.go`, and `assistant_process.go`:
   - For platform-hosted execution (`s.ExecutionRunnerID == ""` and `assistantPlatformSubscription(user, engine)`), stage the sandbox login via `runtime.PreparePlatformConversationLogin(ctx, root, engine, h.platformLoginStore(), s.UserID, docker)` and strip the API-key binding (`login.binding`) so only the leased token enters the sandbox.
   - Wrap refresh/revocation errors with an actionable user message: `"Your <Provider> subscription session expired or was revoked. Reconnect it in Personal Settings."` (`"你的 <Provider> 订阅登录已失效，请到个人配置重新登录。"`).
3. In `internal/engine/run_environment.go` and `internal/engine/node_execute.go`:
   - When `execMachine == ""` (platform execution) and `user.EffectiveExecutorAuthMode(ex.Kind) == domain.ExecutorLoginModeSubscription`, pass `runtime.PreparePlatformSandboxLogin` credentials/env into the node invocation on native/Docker sandboxes and clear the API key binding for that provider; if refresh fails, fail the node with the actionable reconnect message.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test -race ./internal/httpapi ./internal/engine -run 'TestAssistantSubscriptionModelsAndTurnRouting|TestAssistant|TestExecutorCredentials' -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add internal/httpapi/assistant_engines.go internal/httpapi/assistant_models.go internal/httpapi/assistant_process.go internal/httpapi/assistant.go internal/httpapi/assistant_generation.go internal/engine/run_environment.go internal/engine/node_execute.go internal/httpapi/executor_login_execution_test.go
git commit -m "feat(exec): route platform chat and LOOP execution through user subscription logins"
```

---

### Task 6: Personal Settings & Credential Wizard Subscription UI (`web/`)

**Files:**
- Modify: `web/ts/types/spa-globals.d.ts:724-744`
- Create: `web/ts/app/executor-login.ts`
- Modify: `web/ts/app/workbench.ts:830-1010,1640-1760`
- Modify: `web/index.html:1545-1555`
- Modify: `web/platform.css`
- Test: `webtest/ts/tests/executor-subscription-login.test.mts`

**Interfaces:**
- Consumes: `/api/me/executor-logins/:provider/{start,poll,complete,mode,test}` and `DELETE /api/me/executor-logins/:provider`
- Produces on `window`:
  - `ExecutorSubscriptionUI.providerForCredentialKey(key: string): string`
  - `ExecutorSubscriptionUI.renderAuthTabs(kindKey: string, user: UserRecord): string`
  - `ExecutorSubscriptionUI.renderSubscriptionPane(kindKey: string, user: UserRecord): string`
  - `ExecutorSubscriptionUI.bindPane(container: HTMLElement, user: UserRecord, onChange: (u: UserRecord) => void): void`

- [ ] **Step 1: Write the failing test**

Create `webtest/ts/tests/executor-subscription-login.test.mts`:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

const HAN = /[\u3400-\u9fff]/;

test('English subscription login UI supports Codex polling, Claude PKCE, Antigravity paste, and mode switching without CJK', async (t) => {
  const app = await loadApp({ lang: 'en' });
  t.after(app.close);

  let pollCount = 0;
  app.router.post('/api/me/executor-logins/codex/start', () => ({
    flow: 'device_code',
    userCode: 'WXYZ-1234',
    verificationUrl: 'https://auth.openai.com/codex/device',
    pollIntervalSeconds: 0.01,
    sessionToken: 'tok-codex',
  }));
  app.router.post('/api/me/executor-logins/codex/poll', () => {
    pollCount++;
    if (pollCount === 1) return { status: 'pending' };
    return {
      status: 'connected',
      login: { connected: true, accountLabel: 'dev@openai.test', authSource: 'oauth_device', activeMode: 'subscription' },
      user: {
        ...app.evaluate('state.currentUser'),
        executorLogins: { codex: { connected: true, accountLabel: 'dev@openai.test', authSource: 'oauth_device', activeMode: 'subscription' } },
      },
    };
  });
  app.router.patch('/api/me/executor-logins/codex/mode', () => ({
    connected: true, accountLabel: 'dev@openai.test', authSource: 'oauth_device', activeMode: 'api_key',
  }));

  app.evaluate(`
    state.currentUser = { id: 1, loginName: 'alice', codexApiKeyConfigured: true, executorLogins: {} };
    switchView('settings');
    openCredentialWizard('codexApiKey');
  `);
  await settle(3);

  const dialog = app.document.querySelector('#credentialWizard')!;
  assert.ok(dialog.querySelector('[data-sub-tab="subscription"][aria-selected="true"]'), 'Subscription tab should be default');
  assert.doesNotMatch(dialog.textContent ?? '', HAN, 'Subscription wizard must have zero CJK in English mode');

  dialog.querySelector<HTMLButtonElement>('[data-sub-action="start-codex"]')!.click();
  await settle(6);
  assert.match(dialog.textContent ?? '', /dev@openai\.test/, 'Codex polling should transition to Connected state');
  assert.ok(app.router.calls.some((c) => c.path === '/api/me/executor-logins/codex/poll'));

  // Active mode toggle appears when both API Key and Subscription exist.
  const toggle = app.document.querySelector<HTMLButtonElement>('[data-credential-row="codexApiKey"] [data-sub-mode="api_key"]');
  assert.ok(toggle, 'Coexistence mode switcher should render');
  toggle!.click();
  await settle(3);
  assert.ok(app.router.calls.some((c) => c.path === '/api/me/executor-logins/codex/mode' && (c.body as { mode?: string })?.mode === 'api_key'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && npm --prefix webtest test -- tests/executor-subscription-login.test.mjs`
Expected: FAIL (`[data-sub-tab="subscription"]` not found).

- [ ] **Step 3: Write minimal implementation**

1. Update `web/ts/types/spa-globals.d.ts` to add `ExecutorLoginSummary` and `executorLogins?: Record<string, ExecutorLoginSummary>` on `UserRecord`.
2. Create `web/ts/app/executor-login.ts`:
   - Maps `codexApiKey -> 'codex'`, `claudeCodeApiKey -> 'claude-code'`, `'agentCli.agy' -> 'agy'`.
   - Renders the **Subscription (Sign in)** vs **API Key** two-tab selector, provider-specific sign-in widgets:
     - Codex: **Sign in with Codex** (`data-sub-action="start-codex"`), displays `userCode`, copy button, **Open OpenAI** link, polling loop (`setTimeout`, cancelled cleanly when modal/row closes), connected card with `accountLabel`, **Test**, **Disconnect**.
     - Claude Code: **Sign in with Claude** (`data-sub-action="start-claude"`), opens `authorizeUrl`, single `code#state` paste input (`data-sub-action="complete-claude"`), plus `<details>` collapsible *"Or paste `claude setup-token`"*.
     - Antigravity: **Sign in with Google** (`data-sub-action="start-agy"`), opens `authorizeUrl`, single callback code/URL paste input (`data-sub-action="complete-agy"`).
   - Handles `503 credential_key_missing`, `409 executor_cli_missing` (with one-click jump to **API Key** tab), and `409 login_session_expired` (with **Try again** reset).
   - Renders coexistence active-method buttons (`data-sub-mode="subscription"` / `data-sub-mode="api_key"`) when both Subscription and API Key are configured.
   - All text wrapped in `lfT(zh, en)`.
3. Integrate `ExecutorSubscriptionUI` into `web/ts/app/workbench.ts` (credential summary count, `credentialConfigured`, `credentialSubline`, `credentialRowHTML`, `openCredentialWizard`, and replace the old `#/runners`-only subscription banner note so users know they can sign in right here or on a Runner).
4. Add `<script src="/app/executor-login.js"></script>` before `<script src="/app/workbench.js...">` in `web/index.html`, and add clean styles for `.executor-sub-tabs`, `.executor-sub-code`, and `.executor-sub-mode` in `web/platform.css`.
5. Build `web/` JS outputs: `bash scripts/build-web.sh`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && bash scripts/build-web.sh && npm --prefix webtest test -- tests/executor-subscription-login.test.mjs tests/i18n-english-surface.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add web/ts/types/spa-globals.d.ts web/ts/app/executor-login.ts web/ts/app/workbench.ts web/index.html web/platform.css webtest/ts/tests/executor-subscription-login.test.mts
git commit -m "feat(web): add browser subscription sign-in UI for Codex, Claude Code, and Antigravity"
```

---

### Task 7: Native Chat & Quick Access Wizard Integration (`chatbot/`)

**Files:**
- Modify: `chatbot/src/engines.ts:10-16,38-72,108-114`
- Modify: `chatbot/src/credentials.ts:29-62`
- Modify: `chatbot/src/QuickAccessWizard.tsx:30-42,1975-1995`
- Test: `chatbot/tests/executor-subscription-login.test.tsx`

**Interfaces:**
- Consumes: `UserRecord.executorLogins` from `/api/auth/current` & `/api/bootstrap`
- Produces:
  - Updated `EngineUserLike` (`executorLogins?: Record<string, { connected?: boolean; accountLabel?: string; activeMode?: string }>`)
  - Updated `personalEngineConfigured(user, engine)` returning `true` when `user?.executorLogins?.[engine]?.connected` is true

- [ ] **Step 1: Write the failing test**

Create `chatbot/tests/executor-subscription-login.test.tsx`:

```tsx
import { describe, expect, it } from "vitest";
import { personalEngineConfigured, EXECUTORS } from "../src/engines";

describe("subscription executor configuration", () => {
  it("treats connected subscription logins as configured personal executors", () => {
    const user = {
      executorLogins: {
        codex: { connected: true, accountLabel: "dev@openai.test", activeMode: "subscription" },
        "claude-code": { connected: true, accountLabel: "dev@anthropic.test", activeMode: "subscription" },
        agy: { connected: true, accountLabel: "dev@google.test", activeMode: "subscription" },
      },
    };
    expect(personalEngineConfigured(user, "codex")).toBe(true);
    expect(personalEngineConfigured(user, "claude-code")).toBe(true);
    expect(personalEngineConfigured(user, "agy")).toBe(true);
    expect(personalEngineConfigured(user, "opencode")).toBe(false);
    expect(EXECUTORS.find((e) => e.id === "codex")?.detail).not.toBe("");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && NODE_OPTIONS=--no-experimental-webstorage npm --prefix chatbot test -- tests/executor-subscription-login.test.tsx`
Expected: FAIL (`personalEngineConfigured(user, "codex")` returns `false`).

- [ ] **Step 3: Write minimal implementation**

1. Update `EngineUserLike` in `chatbot/src/engines.ts` and `WizardUser` in `chatbot/src/QuickAccessWizard.tsx` to include `executorLogins?: Record<string, { connected?: boolean; accountLabel?: string; activeMode?: string }>`.
2. Update `personalEngineConfigured(user, engine)` in `chatbot/src/engines.ts`:

```ts
export function personalEngineConfigured(
  user?: EngineUserLike | null,
  engine = "",
): boolean {
  if (user?.executorLogins?.[engine]?.connected) return true;
  switch (engine) {
    case "codebuddy": return Boolean(user?.codeBuddyApiKeyConfigured);
    case "codex": return Boolean(user?.codexApiKeyConfigured);
    case "claude-code": return Boolean(user?.claudeCodeApiKeyConfigured);
    default: return Boolean(user?.agentCliCredentials?.[engine]?.apiKeyConfigured);
  }
}
```

3. Update `engineMissingKeyMessage` in `chatbot/src/engines.ts` and `QuickAccessWizard.tsx` ready-CLI wording via `uiText(zh, en)` to note subscription login or API Key in Personal settings, and allow `openCredentialSettings` in `chatbot/src/credentials.ts` to focus the provider card directly on its Subscription tab when opened from chat.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && NODE_OPTIONS=--no-experimental-webstorage npm --prefix chatbot test -- tests/executor-subscription-login.test.tsx tests/quick-access-wizard.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add chatbot/src/engines.ts chatbot/src/credentials.ts chatbot/src/QuickAccessWizard.tsx chatbot/tests/executor-subscription-login.test.tsx
git commit -m "feat(chatbot): recognize connected executor subscriptions in chat and QuickAccessWizard"
```

---

### Task 8: Full Build & Verification Gate

**Files:**
- Verify all modified/created packages and bundles together (no code changes expected unless fixing a verification failure).

- [ ] **Step 1: Rebuild web and chatbot production bundles**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && make build-chatbot`
Expected: TypeScript compilation, Vite build, and chatbot Vitest suite succeed (exit 0). Note: if running on Node 25+, run `bash scripts/build-web.sh && npm --prefix chatbot run typecheck && NODE_OPTIONS=--no-experimental-webstorage npm --prefix chatbot test && npm --prefix chatbot run build`.

- [ ] **Step 2: Run full Go test suites with race detector**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && GOCACHE=/tmp/agentflow-gocache go test -race ./internal/domain ./internal/repo ./internal/runtime ./internal/executorlogin ./internal/httpapi ./internal/engine ./web/... -count=1`
Expected: All packages PASS with zero data races.

- [ ] **Step 3: Run full `webtest` suite**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && npm --prefix webtest test`
Expected: All tests PASS with 0 failures.

- [ ] **Step 4: Verify git cleanliness**

Run: `cd /Users/hamidrezakk/scopeos/LoopForge && git status -s`
Expected: No tracked generated `web/*.js` files added alongside `web/ts/*.ts`; only intended source and migration files committed.
