# Runner local login and automatic renewal

Conversation workspaces and LOOP's native and Docker sandboxes share the same login preparation logic.
API Key mode keeps using personal settings and does not go through the local OAuth refresh manager.

## Codex / Claude Code

The Runner keeps the host machine's original credentials. A task only gets the current access token and the refresh capability for that task,
never the upstream refresh token. If a task switches accounts, forges identity fields or replaces the refresh token inside its own HOME,
cleanup never writes those files back to the host.

- **Codex**: the refresh token in the private `auth.json` is a random task handle, and
  `CODEX_REFRESH_TOKEN_URL_OVERRIDE` points to a temporary Runner endpoint. The official CLI decides on its own when it needs to refresh;
  the Runner applies to the OAuth service with the host's original credentials and, after saving successfully, returns the access token and the next temporary handle.
  Retries with the same old handle reuse the original response and do not refresh upstream again.
- **Claude Code**: it calls back to the Runner through the stream-json `oauth_token_refresh` control channel,
  and stdin returns the access token. The task credential file contains no refresh token; host credentials close to expiry are renewed before startup.
  A single LOOP closes its input after receiving the final result; a conversation keeps the original input channel through which further messages can be sent.

Ordinary Docker LOOPs use the network specified by `AGENTFLOW_DOCKER_NETWORK`. Conversation workspaces and Docker LOOPs that contain a Codex account login node
use the relay network configuration to reach the callback on the execution machine. A LOOP's preparation script, terminal and execution nodes share the same container.

Claude Code's callback has been tested to work with the official client at **2.1.326**, but it is an internal protocol restricted by entrypoint,
not a publicly stable SDK type contract. It is currently bound to the `local-agent` entrypoint, and the built-in installed version is 2.1.326.
Known older versions or initialization failures prompt an update; it never falls back to sending the real refresh token into the sandbox.
It has not been accepted with a real Claude subscription; the tests use the official binary, fictitious credentials and local mock auth/model services.

## Concurrency, persistence and account switching

The same credential source uses an in-process lock plus a cross-process file lock. When two LOOPs refresh at the same time, the first completes the upstream exchange,
and subsequent requests reuse the credentials the host has already updated. Host processes already connected to the same manager also honor this lock.

Before refreshing, the exchange state is recorded; after the response arrives, the complete new credentials are first saved to a private journal, then the host file is atomically replaced and synced to disk.
In the end only a hash receipt containing no token is kept, so that another Runner process can recognize the update; the journal is deleted after normal completion.
On process restart, already-received new credentials are restored first, to avoid reusing an old refresh token that has already been rotated.
Cancelling a task does not cancel an exchange that has already started; it waits at most a separate 30-second deadline to save the result.

If the request was sent but the response was lost or unparseable, the old access token and the host file are kept;
the same refresh token is never automatically redeemed again. Renewal can then continue only after the host login source is logged in again or updated by another official process.
The client cannot recover a new token it never received. An explicit HTTP 4xx rejection (except 408) allows retrying later.

A host logout is not resurrected by the journal; when the host switches accounts, existing tasks do not attach to the new account.
When the credential source is a symlink, the original path is checked as well; once the link is deleted or re-pointed, the old target is no longer used, and nothing is written back to the old target even mid-refresh.
For Codex, the user identity and the workspace together serve as the anchor; Claude uses the account/organization data from the trusted host `.claude.json`.
When account data is missing, only updates for which the manager itself holds a receipt are accepted; other changes require restarting the task.

The default private state directory is `LoopForge/runner-auth` under the system user cache directory; you can
specify a persistent directory with `AGENTFLOW_RUNNER_AUTH_DIR`, which must be outside the task workspace. Directory permissions are `0700`, files `0600`.
Native managed tasks mask the original credentials and the refresh directory; Docker only gets a private copy in the workspace.
When a task ends, the refresh endpoint is closed and the temporary credentials are removed; refresh control messages are not written to the task log.

**Official CLIs on the host machine that are started independently and not connected to the manager are not bound by this lock.**
The Runner tries its best to recognize and preserve host updates, but re-checking file contents is not equivalent to a transaction in which all applications participate.

## Antigravity

The official CLI keeps refreshing on its own in the sandbox's private files. Current Google login testing shows that concurrent reuse of the same refresh token is allowed;
a normal refresh changes the access token while the refresh token stays the same.

Cleanup requires the refresh token to match the host original, and verifies through Google OIDC userinfo that the new access token
belongs to the original account. Write-back is skipped when the access token has not changed. Before write-back, it checks that expiry is a timestamp that has not yet passed,
and an explicitly provided token type must be Bearer. The host's original account data and refresh token are preserved.
If the host has changed, verification fails, or only the refresh token was replaced, the host record is kept as is.
This does not implement access-only hot updates for long tasks, nor does it treat a possible future Google refresh-token rotation as verified behavior.

## Verification

Ordinary tests do not read the real local login. The following tests can be enabled explicitly:

```sh
# Official Codex / Claude Code: local fictitious auth service only; macOS sandbox-exec blocks external network and real credential access
LOOPFORGE_PROBE_CODEX_BIN=/absolute/path/to/codex \
LOOPFORGE_PROBE_CLAUDE_BIN=/absolute/path/to/claude \
go test ./internal/runtime -run 'TestManagedLoginOfficial' -race -count=1

# Real native + Docker, conversations and LOOPs; uses a Python CLI fixture and fictitious tokens
# Requires python:3.13-alpine to be available in advance; on macOS put the workspace in a user cache directory already shared with Docker
LOOPFORGE_PROBE_AUTH_SANDBOXES=1 \
go test ./internal/runtime -run TestManagedLoginRuntimePaths -race -count=1
```

Antigravity's real Google refresh experiment is a separate opt-in; for the commands and boundaries see the
[verification record](proposals/runner-login-writeback-verification.md). It does not share a process with the fictitious auth proxy.
