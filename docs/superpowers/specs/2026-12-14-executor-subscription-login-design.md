# Browser-based executor subscription login — design

Date: 2026-12-14
Status: draft, awaiting spec review

## Intent

LoopForge currently supports two ways to authenticate **Claude Code**, **Codex**, and **Antigravity (`agy`)**:

1. **API Key mode** (Personal Settings -> Credentials): runs on the platform server or any Runner, but requires creating and paying for separate API keys instead of using an existing user subscription.
2. **Account Login mode** (Settings -> Runners): reuses local CLI credentials (`~/.codex/auth.json`, `~/.claude/.credentials.json`, or Antigravity's credential store), but requires installing and pairing a personal `agentflow-runner` on the user's host and working around macOS Keychain-only logins.

This design adds **browser-based subscription sign-in** for **Claude Code**, **Codex**, and **Antigravity** directly in the LoopForge web UI. It works on both local single-user setups and remote/team servers, stores each user's subscription credentials encrypted on the platform, and runs immediately in platform-hosted conversations and LOOPs without installing a local Runner.

## Goals

- Allow any authenticated user to connect, test, switch, and disconnect their **Codex**, **Claude Code**, and **Antigravity** subscriptions purely from the browser.
- Store per-user subscription payloads encrypted at rest using `credcrypt` (`AGENTFLOW_CREDENTIAL_KEYS`), with strict per-user/per-provider AAD binding and fail-closed behavior when encryption keys are unconfigured.
- Execute platform-hosted AI Workbench chats and LOOP nodes (native and Docker sandboxes) with connected subscriptions immediately—no local `agentflow-runner` required.
- Preserve full coexistence with API Keys and existing personal Runner local Account Login, with explicit per-provider active method selection (`subscription` vs. `api_key`).
- Reuse LoopForge's existing zero-refresh-token sandbox isolation and automatic OAuth token refresh across multi-instance deployments using optimistic CAS versioning.
- Provide complete English and Chinese UI copy via `lfT` / `uiText` with zero CJK leakage in English mode.

## Non-goals

- Forwarding platform OAuth refresh tokens to remote personal Runners (personal Runners keep using their own local Account Login or API Key).
- Removing or replacing API Key mode.
- Adding browser OAuth flows for CLIs other than `codex`, `claude-code`, and `agy`.
- Embedding or reverse-engineering Google OAuth client secrets for Antigravity (`agy` continues to own its Google OAuth client).

---

## 1. Storage, Security & Auth Precedence

### Database schema (`migrations/057_user_executor_logins.sql`)

Add a dedicated table `user_executor_logins` owned by `UsersRepo` (per `AGENTS.md`), defined via an additive SQL migration compatible with both MySQL and PostgreSQL plus a matching GORM model for `AutoMigrate`:

| Column | Type | Purpose |
|---|---|---|
| `user_id` | `BIGINT` (PK, part 1) | Authenticated owner user ID |
| `provider` | `VARCHAR(32)` (PK, part 2) | One of `codex`, `claude-code`, `agy` |
| `sealed_payload` | `TEXT` | Canonical CLI login JSON (`auth.json`, `.credentials.json`, or `antigravity-oauth-token`) encrypted with `credcrypt.Keyring` |
| `account_label` | `VARCHAR(255)` | Non-secret display label (email/account name extracted during sign-in) |
| `auth_source` | `VARCHAR(32)` | `oauth_device`, `oauth_pkce`, `setup_token`, or `cli_oauth` |
| `active_mode` | `VARCHAR(16)` | Per-provider active method for platform execution: `subscription` or `api_key` |
| `expires_at` | `DATETIME` / `TIMESTAMPTZ` (nullable) | Access token expiry timestamp when available |
| `last_refreshed_at` | `DATETIME` / `TIMESTAMPTZ` (nullable) | Timestamp of last successful OAuth refresh |
| `version` | `BIGINT` | Monotonic integer incremented on each CAS write during token refresh |
| `created_at` | `DATETIME` / `TIMESTAMPTZ` | Creation timestamp |
| `updated_at` | `DATETIME` / `TIMESTAMPTZ` | Last update timestamp |

- **Encryption & AAD**: `sealed_payload` is sealed with `credcrypt.Keyring` using AAD `user_executor_login:<user_id>:<provider>`, preventing ciphertexts from being replayed across users or providers.
- **Fail-closed key check**: Any write to `user_executor_logins` without a configured `AGENTFLOW_CREDENTIAL_KEYS` keyring fails closed with HTTP `503` (`credential_key_missing`), matching Bot credential behavior.

### Public `domain.User` projection

- Add `ExecutorLogins map[string]ExecutorLoginSummary` to `domain.User`, where `ExecutorLoginSummary` contains only non-secret metadata:
  - `connected` (`bool`)
  - `accountLabel` (`string`, optional)
  - `authSource` (`string`)
  - `activeMode` (`"subscription" | "api_key"`)
  - `expiresAt` (`*time.Time`, optional)
- `sealed_payload` is never included in `domain.User`, `/api/me`, `/api/bootstrap`, or logs.
- `user.HasExecutorCredential(engine)` returns `true` if either an API key **or** a connected subscription login exists for that provider.

### Coexistence & auth precedence

Storing `active_mode` directly on `user_executor_logins` allows a user to keep both a Subscription login and an API Key for the same provider without adding columns to `users`:

- When a subscription is connected, its row is saved with `active_mode = "subscription"`.
- When a user saves an API key for a provider that already has a `user_executor_logins` row, `UsersRepo` updates that row's `active_mode` to `"api_key"` (defaulting to whichever credential was most recently connected).
- Users can explicitly switch `active_mode` between `"subscription"` and `"api_key"` via `PATCH /api/me/executor-logins/:provider/mode`.
- Deleting the subscription row removes `user_executor_logins` for `(user_id, provider)` and leaves any saved API key intact; deleting the API key updates `active_mode` back to `"subscription"` if a subscription row exists.
- **Platform (cloud) execution**: checks `active_mode`. `"subscription"` uses the sealed DB login; `"api_key"` uses the personal API key.
- **Personal Runner execution**: unchanged. A Runner configured for local **Account login** uses its own host credentials; a Runner in **API Key** mode uses the user's personal API key.

---

## 2. Browser Sign-In Flows & HTTP API

All endpoints live in a new dedicated handler struct `executorLoginHandlers` (mounted on `Server` per `AGENTS.md`), authenticated and strictly scoped to the current user (`c.GetInt64("userID")`):

- `POST /api/me/executor-logins/:provider/start` — initiates sign-in for `codex`, `claude-code`, or `agy`.
- `POST /api/me/executor-logins/:provider/poll` — polls completion for `codex` device authorization.
- `POST /api/me/executor-logins/:provider/complete` — finishes `claude-code` or `agy` sign-in from pasted code/callback URL (or `claude setup-token`).
- `PATCH /api/me/executor-logins/:provider/mode` — switches `active_mode` between `subscription` and `api_key`.
- `POST /api/me/executor-logins/:provider/test` — sends a short platform probe to verify the saved subscription works.
- `DELETE /api/me/executor-logins/:provider` — disconnects and deletes the sealed subscription row.

### Per-provider flow mechanics

1. **Codex (`flow: "device_code"`)**
   - `/start` calls OpenAI's device authorization endpoint (`https://auth.openai.com/api/accounts/deviceauth/usercode`) with Codex's public OAuth client ID (`app_EMoamEEZ73f0CkXaXp7hrann`, already defined in `internal/runtime/runner_login_manager.go`) and returns `{flow: "device_code", userCode, verificationUrl, pollIntervalSeconds, expiresAt, sessionToken}`.
   - The UI displays the 8-character user code with a copy button and an **Open OpenAI** link while polling `/poll` at `pollIntervalSeconds`.
   - `/poll` queries OpenAI's device token endpoint. While pending, it returns `{status: "pending"}`. Once approved, it exchanges/parses the token response into canonical `auth.json` format, extracts the email/account label from `id_token`, seals and saves it in `user_executor_logins` (`auth_source: "oauth_device"`, `active_mode: "subscription"`), and returns `{status: "connected", login}`.

2. **Claude Code (`flow: "pkce_paste"`)**
   - `/start` generates a cryptographically random 32-byte PKCE `code_verifier`, its S256 `code_challenge`, and random `state`, returning `{flow: "pkce_paste", authorizeUrl, expiresAt, sessionToken}` pointing to `https://claude.ai/oauth/authorize` (`client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e`, `redirect_uri=https://console.anthropic.com/oauth/code/callback`).
   - The user signs in on `claude.ai`, copies the `code#state` value shown on Anthropic's callback page, and pastes it into LoopForge.
   - `/complete` accepts either:
     - `{sessionToken, code}`: decrypts `sessionToken`, verifies `userId`, `provider`, expiry, and `state`, exchanges the authorization code at `https://platform.claude.com/v1/oauth/token`, builds canonical `.credentials.json` (`claudeAiOauth`), extracts account metadata when available, and seals it (`auth_source: "oauth_pkce"`, `active_mode: "subscription"`).
     - `{setupToken}`: accepts a long-lived `sk-ant-oat01-...` token generated via `claude setup-token`, runs a lightweight validation probe, and seals it (`auth_source: "setup_token"`, `active_mode: "subscription"`).

3. **Antigravity (`flow: "cli_paste"`)**
   - `/start` spawns the official `agy` binary inside an isolated `0700` temporary `HOME` directory with `SSH_TTY=1` (forcing `antigravityUsesFileStorage()` and non-browser URL output), reads the Google OAuth authorize URL from stdout, and returns `{flow: "cli_paste", authorizeUrl, expiresAt, sessionId}`.
   - If `agy` is missing on the platform host, `/start` returns a structured `409 executor_cli_missing` error so the UI can surface clear guidance and offer a one-click switch to the **API Key** tab.
   - `/complete` accepts `{sessionId, code}`, writes the pasted callback code or full redirect URL to `agy`'s stdin, waits up to 20 seconds for `~/.gemini/antigravity-cli/antigravity-oauth-token` to be written, validates it with existing `parseAntigravityLogin`, extracts `id_token_email` / `id_token` email claim, seals it (`auth_source: "cli_oauth"`, `active_mode: "subscription"`), and unconditionally kills the child process and removes the temp directory.

### Multi-instance & cleanup safety

- **Codex & Claude Code**: `/start` seals `{userId, provider, flow, verifierOrDeviceCode, state, expiresAt}` into an opaque `credcrypt`-encrypted `sessionToken` (10-minute TTL, AAD `executor_login_session:<user_id>:<provider>`). Both `/poll` and `/complete` validate and decrypt this token statelessly, requiring no sticky sessions and no temporary DB table.
- **Antigravity**: active `agy` subprocesses are held in a bounded in-memory session registry (max 2 concurrent login sessions per user, 10-minute idle reaper that kills expired processes and deletes temp `HOME` directories). If a `/complete` request hits a replica that does not hold `sessionId`, it returns `409 login_session_expired` prompting the user to restart sign-in.

---

## 3. Runtime Execution, Token Refresh & Sandbox Isolation

### `LoginStore` abstraction in `internal/runtime`

Generalize `runnerLoginManager` in `internal/runtime/runner_login_manager.go` behind a minimal `LoginStore` interface:

- `Read(ctx) (loginRecord, error)` — returns raw canonical payload bytes, account identity anchor, and current version token.
- `CompareAndSwap(ctx, expectedVersion, updatedRaw, updatedMeta) (loginRecord, error)` — atomically updates the stored payload only if the underlying version matches.

Two implementations:

1. **`fileLoginStore`**: wraps the existing host file + `flock` + `.pending`/`.receipt` journal logic unchanged, keeping existing Runner local Account Login behavior identical.
2. **`dbLoginStore`**: backed by `UsersRepo` and `credcrypt.Keyring`, keyed by `(userID, provider)` with optimistic SQL `WHERE version = ?` CAS and an in-process `(userID, provider)` mutex. If two concurrent AI chats or LOOP nodes (on the same or different API/worker instances) refresh an expiring token at the same time, the winner commits `version + 1`; the loser observes a CAS mismatch, re-reads the updated row from DB, and reuses the fresh access token instead of double-redeeming a rotated refresh token.

### Zero-refresh-token sandbox isolation

Every platform-hosted execution path (AI Workbench native/Docker conversation workspaces and LOOP native/Docker node sandboxes) reuses LoopForge's existing login leases so upstream refresh tokens never enter sandboxes:

- **Codex**: stages a private `auth.json` containing only the current access token and a random per-task handle, with `CODEX_REFRESH_TOKEN_URL_OVERRIDE` pointing to a temporary platform HTTP relay that triggers `dbLoginStore` renewal on demand.
- **Claude Code**:
  - `oauth_pkce`: attaches the existing `claudeLoginBridge` (`stream-json` `oauth_token_refresh` control channel over stdin/stdout) backed by `dbLoginStore`. The sandboxed `.credentials.json` never contains a refresh token.
  - `setup_token`: injects `CLAUDE_CODE_OAUTH_TOKEN` directly into the isolated sandbox environment without writing host files.
- **Antigravity**: stages a private copy of `antigravity-oauth-token` inside the sandbox's isolated `HOME`, cleans it up on finish/cancellation, and writes back any refreshed access token via `canonicalAntigravityRefresh` + `dbLoginStore.CompareAndSwap` after verifying account email match.

### Execution routing & model catalog

- **Turn & node resolution**: `assistantTurnUser`, `assistantModelsForEngine`, and LOOP execution check whether platform execution (`!runnerLogin`) has an active `"subscription"` login for `codex`, `claude-code`, or `agy`.
- When `"subscription"` is active:
  - Platform native and Docker sandboxes attach the `dbLoginStore` lease/bridge instead of an API key or Base URL.
  - Model catalog resolution (`GET /api/assistant/models`) uses the subscription-authenticated catalog path (matching existing Runner Account Login behavior) so users immediately see usable models without entering a Base URL.
- **Missing platform CLI**: if the required CLI binary (`claude`, `codex`, `agy`) is not yet installed on the platform host, existing managed CLI installation / missing-binary notices handle installation or clear user reporting.

---

## 4. Web UI/UX, Error Handling & Testing Strategy

### Web UI (`web/ts/app/workbench.ts`, `chatbot/src/QuickAccessWizard.tsx`, `chatbot/src/engines.ts`)

- **Credential Wizard & Settings Cards**: on the **Claude Code**, **Codex**, and **Antigravity** cards, render a two-tab auth selector:
  - **Subscription (Sign in)** (default)
  - **API Key** (existing API key + Base URL + protocol/authMode form preserved intact)
- **Provider sign-in UX**:
  - **Codex**: **Sign in with Codex** button -> displays 8-character code with copy button, **Open OpenAI** link, and live *"Waiting for approval…"* polling indicator -> transitions to `Connected · <email>` with **Test** and **Disconnect** actions.
  - **Claude Code**: **Sign in with Claude** button -> opens `claude.ai` authorize URL in a new tab and focuses a single input to paste `code#state`, with a secondary collapsible *"Or paste `claude setup-token`"* input.
  - **Antigravity**: **Sign in with Google** button -> opens Google authorize URL in a new tab and focuses a single input to paste the callback code or full redirect URL.
- **Coexistence switcher**: whenever both a Subscription login and an API Key exist for a provider, display an **Active method** toggle (`Subscription` / `API Key`) wired to `PATCH /api/me/executor-logins/:provider/mode`.
- **Quick Access Wizard (`chatbot/`)**: `personalEngineConfigured` and `QuickAccessWizard` recognize `user.executorLogins[provider]?.connected` as a ready executor and link straight to the provider's Subscription tab when unconfigured.
- **Localization**: all new copy uses `lfT(zh, en)` in `web/ts/` and `uiText(zh, en)` in `chatbot/src/`, keeping English mode free of CJK characters.

### Error handling & security hygiene

- `503 credential_key_missing`: inline banner explaining that platform credential encryption (`AGENTFLOW_CREDENTIAL_KEYS`) must be configured before saving subscriptions.
- Expired device code, invalid `code#state`, or expired `sessionToken` / `sessionId`: inline error message with a one-click **Try again** reset.
- `409 executor_cli_missing` for Antigravity: clear notice that `agy` is not installed on the platform host, with a one-click button to switch to the **API Key** tab.
- Mid-run refresh rejection (revoked/expired subscription): clear user-facing error instructing the user to reconnect their `<Provider>` subscription in Personal Settings instead of surfacing raw OAuth HTTP errors.
- Pasted codes, `sessionToken`, and decrypted payloads are never written to server logs or returned in JSON responses.

### Testing strategy

- **Go (`internal/repo`, `internal/httpapi`, `internal/runtime`)**:
  - `UsersRepo` tests for `user_executor_logins` sealing, cross-user/cross-provider AAD tamper rejection, `503 credential_key_missing` fail-closed behavior, `active_mode` precedence updates, and optimistic `version` CAS under `-race`.
  - `executorLoginHandlers` tests using mock OAuth HTTP servers for Codex (pending -> connected, expired, invalid state) and Claude Code (PKCE exchange success, state mismatch, `setup-token` validation), plus a fake `agy` executable script verifying stdout URL extraction, stdin hand-off, and guaranteed temp-directory cleanup on success, timeout, and error.
  - `internal/runtime` tests for `dbLoginStore` concurrent refresh convergence and zero-refresh-token sandbox isolation across Codex relay, Claude `claudeLoginBridge`, and Antigravity write-back.
- **Frontend (`webtest`, `chatbot`)**:
  - `webtest` tests covering Subscription/API Key tab switching, Codex device polling, Claude PKCE + `setup-token` completion, Antigravity paste flow, coexistence active-method toggle, error banners, and English i18n zero-CJK assertions.
  - `chatbot` Vitest tests verifying `engines.ts` and `QuickAccessWizard.tsx` recognize `user.executorLogins` as configured executors and route to the Subscription flow.
