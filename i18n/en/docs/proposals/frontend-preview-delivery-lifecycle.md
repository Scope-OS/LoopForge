# AgentFlow Frontend Preview and Deliverable Lifecycle Proposal

> Status: pending review  
> Baseline: `master@4ee2db5` (2026-09-19)  
> Intended readers: development agents responsible for the Engine, Runner, HTTP API, Studio and infrastructure  
> Core principle: **the Workspace is the production process; the Preview is the delivered asset.**

## 1. Background

AgentFlow currently supports browsing a run workspace through embedded VS Code in Run details, but the workspace is cleaned up immediately after a successful delivery. That behavior is reasonable for backend tasks; for frontend tasks, if the preview depends on the workspace and dev server continuing to exist, the preview disappears too after success. Conversely, keeping the workspace long-term for the sake of preview also keeps source code, `.git`, dependencies, caches, the CLI Home and the Docker writable layer, so disk cost is uncontrollable.

The right abstraction is not "frontend Runs don't clean up their workspace", but:

```text
运行中的 Workspace
      ↓ 交付收尾
提取 Preview Artifact
      ↓
销毁 Workspace / Sandbox
      ↓
保留轻量、受控、有 TTL 的 Preview
```

(Running Workspace → delivery wrap-up → extract Preview Artifact → destroy Workspace / Sandbox → keep a lightweight, controlled Preview with a TTL.)

## 2. Facts about the current master

### 2.1 Workspace and UI

- Run details already have a "工作区" ("Workspace") tab that embeds read-only VS Code via `/vscode.html?run=...`.
- VS Code reads directories, files, diffs, logs and search results through `/api/runs/:id/workspace/*`.
- The workspace may live on the control plane or on a Runner; Runner workspaces are read through the existing control channel.
- Once `workspaceCleanedAt` is set, both the UI and the API explicitly show that the workspace has been deleted.

Related code:

- `web/app.js`: `vscodeWorkbenchURL`, `workspacePaneHTML`.
- `web/vscode.js`: the read-only VS Code workbench.
- `internal/httpapi/run_workspace.go`: workspace reads and Runner forwarding.

### 2.2 Cleanup after success

- After a Run enters `succeeded` or `cancelled`, `cleanupRunWorkspace` is called immediately.
- Cleanup first sets `workspace_cleaned_at` to the current time, making the workspace inaccessible immediately.
- For local execution, the Docker container, temporary image and workspace are destroyed.
- For Runner execution, a persistent `cleanup_run` task is created, which deletes the container and `runs/<runId>` on the Runner.
- Failed Runs keep their workspace for in-place retry; the old container is reclaimed after redispatch.

Related code:

- `internal/engine/engine.go`: `finish`, `cleanupWorkspace`.
- `internal/repo/runs.go`: `TerminalWorkspaceCleanupRuns`, `ClaimRunWorkspaceCleanup`.
- `internal/runtime/sandbox_manager.go`: `DestroyRun`.
- `internal/runner/daemon.go`: `executeRunCleanup`.

### 2.3 Existing Artifacts cannot hold website build output

The existing `run_artifacts` is designed for small immutable reports such as Markdown/JSON:

- Content is stored in MySQL `LONGTEXT`.
- The Runner completion endpoint allows at most 64 files.
- A single Runner file is at most 1MB.
- `ArtifactContract` describes only a single file path.
- There is currently no blob/object storage abstraction, no directory packaging upload and no binary download channel.

So `dist/` cannot simply be stuffed into the existing `run_artifacts.content`.

## 3. Goals

1. Successful Runs still delete the workspace and dev sandbox promptly.
2. After delivery, pure static frontends can be previewed long-term or according to a TTL.
3. Preview content is isolated from the AgentFlow main site and cannot read platform cookies or LocalStorage or call platform APIs.
4. Local execution and Runner execution use the same Preview metadata and storage protocol.
5. By default a preview generation failure does not change the business delivery result, but it must be visible; workflows can explicitly configure it as required.
6. Previews have size, file count, TTL, idle stop, per-project quotas and auditing.
7. Keep an evolution path for SSR, service-type frontends and complex full-stack environments, but the MVP does not keep workspaces permanently for them.

## 4. Non-goals

- The MVP does not automatically guess the build command for arbitrary projects.
- The MVP does not scan listening ports and pick "the largest port".
- The MVP does not package the full workspace as a preview.
- The MVP does not expose container IPs directly to the browser.
- The MVP does not execute untrusted HTML under a same-origin path of the AgentFlow main site.
- The MVP does not support permanently running preview containers.
- The MVP does not treat a local Docker image as a long-term, cross-machine delivery asset.

## 5. Tiered lifecycle

```text
Hot：Run 正在执行
- 完整 workspace
- Sandbox / Docker container
- VS Code
- 可选开发服务器
- 生命周期跟随 Run

Warm：Run 已交付，可交互预览
- workspace 已删除
- static bundle 或 OCI image
- screenshot
- preview metadata
- TTL / quota / idle stop

Cold：预览已过期
- Git commit / MR / patch
- Run logs / telemetry
- 普通不可变 artifacts
- screenshot（可选长期保留）
- Preview bundle/image 已删除
```

(Hot: the Run is executing — full workspace, Sandbox / Docker container, VS Code, optional dev server, lifecycle follows the Run. Warm: the Run has been delivered and can be previewed interactively — workspace deleted, static bundle or OCI image, screenshot, preview metadata, TTL / quota / idle stop. Cold: the preview has expired — Git commit / MR / patch, Run logs / telemetry, ordinary immutable artifacts, screenshot (optionally kept long-term), Preview bundle/image deleted.)

Suggested default policy:

| Type | Warm asset | Default TTL | Runtime resources |
|---|---|---:|---|
| Backend task | None | 0 | Cleaned up immediately after success |
| Static SPA | Compressed static bundle + screenshot | 30 days (hard cap) | No resident container |
| SSR/Node service | OCI image + screenshot | 3 days | Started on demand, stopped after 10 minutes idle |
| Complex full stack | Preview Environment bundle | 24 hours | Explicit start, strict quota |
| Pinned | Kept per project policy | At most 30 days or admin policy | Still subject to size caps |

All defaults must be configurable and should not be hard-coded in the frontend.

## 6. Overall architecture

```text
WorkflowSnapshot.preview
        |
        v
Run 完成节点执行
        |
        v
Preview Finalizer
  |-- 校验 PreviewContract
  |-- 本地或 Runner 打包
  |-- 上传 PreviewStore
  |-- 可选截图
  |-- 写 run_previews
        |
        v
Preview 状态进入 ready / failed
        |
        v
释放 cleanup hold
        |
        v
现有 workspace/sandbox 清理
        |
        v
Studio 获取短期 Preview Session
        |
        v
独立 preview origin 提供静态内容或反向代理
```

(Flow: WorkflowSnapshot.preview → the Run finishes executing its nodes → Preview Finalizer (validate PreviewContract, package locally or on the Runner, upload to PreviewStore, optional screenshot, write run_previews) → Preview status becomes ready / failed → release the cleanup hold → existing workspace/sandbox cleanup → Studio obtains a short-lived Preview Session → a separate preview origin serves static content or acts as a reverse proxy.)

Core new components:

1. `PreviewContract`: the delivery contract frozen with the WorkflowSnapshot.
2. `PreviewFinalizer`: the wrap-up stage between Run success and workspace cleanup.
3. `PreviewStore`: the storage interface for binary/directory deliverables.
4. `run_previews`: preview metadata and status.
5. `Preview Gateway`: the access entry point on a separate origin.
6. `Preview GC`: TTL, capacity and orphaned-resource cleanup.
7. The Runner's built-in preview archive/upload action.

## 7. PreviewContract

Suggest adding a Run-level preview contract to `domain.WorkflowDefinition`, frozen with the `WorkflowSnapshot`:

```go
type PreviewContract struct {
    Enabled      bool   `json:"enabled"`
    Kind         string `json:"kind"`          // static; later service/environment
    SourcePath   string `json:"sourcePath"`    // path relative to the run workspace
    IndexFile    string `json:"indexFile"`     // defaults to index.html
    SPAFallback  bool   `json:"spaFallback"`
    Required     bool   `json:"required"`
    CaptureShot  bool   `json:"captureScreenshot"`
    RetentionSec int64  `json:"retentionSec,omitempty"`
}
```

The MVP only accepts `kind=static`.

### 7.1 Why the Finalizer does not run npm build automatically

Building is workflow behavior and should be done by an observable, retryable script/agent node. The Preview Finalizer is only responsible for validating and archiving the declared directory; it does not execute arbitrary model-generated commands.

Recommended LOOP:

```text
实现节点
  ↓
测试节点
  ↓
前端构建节点：npm ci && npm run build
  ↓
Preview Finalizer：归档 repo/dist
  ↓
工作区清理
```

(Implementation node → test node → frontend build node: npm ci && npm run build → Preview Finalizer: archive repo/dist → workspace cleanup.)

This way build logs and failure reasons enter the normal Run trace, build failures can use the existing retry/onFailure, and the Finalizer does not need Git, npm or business secrets re-injected.

### 7.2 Path rules

- `SourcePath` must be a relative path inside the run workspace.
- Multi-repository tasks must specify the directory explicitly, for example `frontend/dist`.
- Absolute paths, `..`, empty paths and symlinks escaping the root are forbidden.
- Archiving rejects symlinks, hardlinks, devices, sockets and FIFOs.
- `IndexFile` must exist.
- Defaults: at most 20,000 files, a 100MB archive and 500MB expanded; configurable but bound by platform hard caps.

## 8. Data model

Add a separate table rather than reusing `run_artifacts.content`:

```sql
CREATE TABLE run_previews (
  id VARCHAR(64) PRIMARY KEY,
  run_id VARCHAR(64) NOT NULL,
  project_id VARCHAR(64) NOT NULL DEFAULT '',
  kind VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL,
  source_path VARCHAR(1024) NOT NULL DEFAULT '',
  storage_key VARCHAR(1024) NOT NULL DEFAULT '',
  content_sha256 CHAR(64) NOT NULL DEFAULT '',
  compressed_size BIGINT NOT NULL DEFAULT 0,
  expanded_size BIGINT NOT NULL DEFAULT 0,
  file_count INT NOT NULL DEFAULT 0,
  entry_file VARCHAR(512) NOT NULL DEFAULT 'index.html',
  spa_fallback TINYINT(1) NOT NULL DEFAULT 0,
  owner_runner_id VARCHAR(64) NOT NULL DEFAULT '',
  screenshot_key VARCHAR(1024) NOT NULL DEFAULT '',
  error_text TEXT,
  last_accessed_at DATETIME(3) NULL,
  expires_at DATETIME(3) NULL,
  created_at DATETIME(3) NULL,
  updated_at DATETIME(3) NULL,
  UNIQUE KEY uq_run_previews_run (run_id),
  KEY idx_run_previews_status_expiry (status, expires_at),
  KEY idx_run_previews_project (project_id, created_at)
);
```

Suggested states:

```text
pending -> archiving -> ready -> expired -> deleting -> deleted
pending/archiving -> failed
pending -> skipped   # the workspace has no frontend project; does not fail the main flow
```

Service-type previews later add `starting -> running -> stopped`. Do not treat container IDs or dynamic ports as long-term source of truth; they belong to the short-lived Preview Session.

## 9. PreviewStore

Define a separate interface:

```go
type PreviewStore interface {
    Put(ctx context.Context, key string, src io.Reader, size int64, sha256 string) error
    Open(ctx context.Context, key string) (io.ReadSeekCloser, PreviewObject, error)
    Delete(ctx context.Context, key string) error
}
```

Implementation order:

1. `DBPreviewStore`
   - tar.zst stored in MySQL `preview_blobs`, deduplicated by SHA-256.
   - Any API instance fetches members from the database per request, without depending on a local directory or `AGENTFLOW_PREVIEW_ROOT`.
2. COS/S3 PreviewStore
   - Optional later for production.
   - Supports multipart upload, server-side encryption and lifecycle rules.
   - The database stores metadata, not large object bodies.

Identical content can be deduplicated by SHA-256, but deletion needs reference counting or confirmation in GC that no other ready preview references it.

## 10. Successful wrap-up and the workspace cleanup hold

Currently `finish(succeeded)` calls cleanup immediately. The Preview Finalizer needs to be introduced at that point to avoid a race between archiving and deletion.

### 10.1 No PreviewContract

Keep the current behavior: `succeeded -> immediate cleanup`.

### 10.2 With a static PreviewContract

```text
Run 标记 succeeded
  -> 创建 run_preview(status=pending)
  -> 建立 preview cleanup hold
  -> 异步/任务化归档
  -> ready 或 failed
  -> 释放 hold
  -> 调用现有 cleanupRunWorkspace
```

(Run marked succeeded → create run_preview(status=pending) → establish the preview cleanup hold → asynchronous/task-based archiving → ready or failed → release the hold → call the existing cleanupRunWorkspace.)

Do not add a new long-lived Run business state; the Run can already be `succeeded` while the preview separately shows "生成中" ("Generating"). But the workspace cleanup query must recognize the hold.

Suggest adding a generic field `runs.workspace_cleanup_not_before`, and having `cleanupWorkspace` check before claiming:

- Whether there is a `pending/archiving` preview.
- Whether the preview finalization deadline has been exceeded.
- Whether a cleanup task is already running.

The suggested default finalization timeout is 15 minutes. After the timeout:

- `Required=false`: the preview is marked failed, cleanup continues, and the Run stays succeeded.
- `Required=true`: this should fail via an explicit build/validation node before the Run succeeds; reversing the state after it has already succeeded is not recommended.

To avoid leaks after a service restart, startup/sweep must recover pending previews, timed-out holds, and workspace cleanups missed after ready/failed.

## 11. Archiving for local execution

Control-plane local sandbox:

1. Locate the workspace via `Manager.RunWorkspace(runID)`.
2. Read `SourcePath` in a restricted walker.
3. Validate file count, types and expanded size.
4. Package as `tar.zst` in a deterministic order, normalizing mtime/uid/gid so that the hash of identical content is stable.
5. Stream into `PreviewStore` without reading the whole bundle into memory.
6. Update the preview metadata to ready.
7. Clean up the workspace/container.

The archiving code must not call shell `tar` to handle untrusted paths; prefer Go `archive/tar` and a controlled compression library.

## 12. Archiving for Runner execution

The existing Runner artifact completion endpoint supports only JSON strings and 1MB single files, so it cannot be reused.

Add a built-in Runner action: `archive_preview`.

The task carries:

```go
type RunnerPreviewArchiveSpec struct {
    PreviewID   string
    RunID       string
    SourcePath  string
    IndexFile   string
    MaxFiles    int
    MaxBytes    int64
    UploadURL   string
    UploadToken string
}
```

Flow:

1. After the run succeeds, the Engine creates an `archive_preview` task on the original Runner.
2. The Runner safely resolves SourcePath under `runs/<runId>`.
3. The Runner streams a normalized `tar.zst`.
4. The Runner uploads it to a dedicated control-plane endpoint using a one-time upload token.
5. The control plane computes the hash while receiving, limits the compressed size, and writes to PreviewStore.
6. When done, the preview becomes ready and the Engine then queues the existing `cleanup_run`.
7. Failures can be retried; the task ID must be deterministic and idempotent.

Suggested endpoints:

```text
PUT  /runners/previews/:previewId/content
POST /runners/previews/:previewId/complete
```

Requirements:

- Use the dual constraint of Runner session + preview upload token.
- The token is bound to previewId, runId, runnerId, maximum bytes and expiry time.
- Do not put large files into the runner_tasks JSON payload.
- An interrupted upload must not leave a visible ready object.
- Commit atomically to PreviewStore first, then update the database.

When the Runner is offline, the preview shows "等待执行机器上线" ("Waiting for the execution machine to come online"). After the finalization timeout, it is handled as a non-required failure and the cleanup hold is released; the Runner workspace must never be kept indefinitely for the sake of a preview.

## 13. Preview Gateway and security boundaries

### 13.1 Path hosting, not a separate origin

Deployments without wildcard DNS cannot use `https://<token>.preview.example.com/`. The current MVP uses a same-host path:

```text
https://loopforge.example.com/preview/<session-token>/
```

Do not introduce `AGENTFLOW_PREVIEW_ENABLED`, `AGENTFLOW_PREVIEW_ROOT` or `AGENTFLOW_PREVIEW_BASE_DOMAIN` again. Preview is on by default; static bundles go into MySQL; `AGENTFLOW_PREVIEW_PUBLIC_URL` only overrides the external origin (for example `https://loopforge.example.com` behind a reverse proxy).

Preview HTML is still untrusted content. Short-lived tokens, CSP `sandbox` + `connect-src`, and runtime interception of fetch/XHR are used to constrain which backends it can reach. The main site API is not under the preview token path.

### 13.2 Access sessions

Studio calls `POST /api/runs/:id/preview/session`. After verifying that the user has read permission on the Run, the server creates a short-lived random session and returns the full preview URL.

Suggestions:

- The token is at least a 128-bit random value; the database stores only its hash.
- Expires after 30 minutes by default; can be renewed while the iframe is active.
- The token is bound to previewId and carries no user information.
- Set `Referrer-Policy: same-origin`: the preview address carrying the token is only ever sent as a Referer to this site, so third parties and `backendUrl` never receive it. Based on this, the gateway 303-redirects full-page navigations that the preview page sends to the root path and that the history shim did not catch (links opened in a new tab, POST forms, `location.href` in browsers without the Navigation API) back under `/preview/<token>/`; any `<meta name="referrer">` the page carries is rewritten to `same-origin`.
- Access logs record only a prefix of the token hash, never the full URL.
- A session can carry a `backendUrl`; the gateway injects a shim and intercepts cross-site/`/api` requests, redirecting them to that origin.

### 13.3 iframe

```html
<iframe
  src="/preview/<token>/"
  sandbox="allow-scripts allow-forms allow-modals allow-downloads allow-same-origin"
  referrerpolicy="no-referrer"
></iframe>
```

Under path hosting `allow-same-origin` must be enabled, otherwise Vite ESM cannot load. Do not add `allow-top-navigation`. Clipboard, camera, microphone and geolocation are not granted by default.

The cost is that the preview is same-origin with the platform: preview scripts can manipulate the outer Studio page (read/write the DOM, use `parent.fetch` to call platform APIs as the currently signed-in user); CSP `connect-src` only constrains the preview document itself.

### 13.4 Static responses

- Directory listings are forbidden.
- Exact MIME types, with `X-Content-Type-Options: nosniff` set.
- HTML allows only the configured AgentFlow main site in `frame-ancestors`.
- Static hashed assets can use immutable caching; HTML uses no-cache.
- With `SPAFallback=true`, fall back to index only when no file matches and Accept includes HTML.
- Inject a history shim before `</head>`: addresses that the SPA router writes relative to `/` are pulled back under `/preview/<token>/`. The gateway scans the preview bundle, and only bundles that use `pushState`/`replaceState` temporarily switch the address to the prefix-stripped path at startup, until the router first writes history or registers a `popstate` listener (with a fallback of 10 seconds after load); on back/forward the prefix is stripped only while the event is being dispatched. Bundles without a router always keep the prefix in the address.
- The shim rewrites full-page navigations to same-origin paths outside the prefix to go under the prefix directly: left-clicking a link (all browsers), and `location.href`/`replace`/`reload()` and GET forms (Navigation API). Before leaving, the current history entry is first restored to the prefixed address, so going back does not return to the platform.
- Reject encoded traversal, double encoding, NUL and symlinks.
- Preview content is not allowed to set cookies via response headers.
- screenshot/preview fetches do not carry platform credentials.

Under path hosting `location.pathname` has only one value: the app wants `/about`, while the address bar, refresh and Referer want `/preview/<token>/about`. The shim can only pick one of the two for a period of time. Known limitations:

- Business code that reads `location.pathname` directly after startup reads the prefixed path.
- For bundles with a router, before the router starts, the address bar of a standalone window shows the prefix-stripped address; refreshing the browser or copying the address at that point lands on the platform; a router that has still not started 10 seconds after load reads the prefixed path.
- During startup, opening links in a new tab, submitting POST forms, and script navigations in browsers without the Navigation API still land on the platform.

A separate preview host naturally solves the problems of absolute `/assets/*`, frontend routing and service worker base paths, and is more compatible than a path-based proxy.

## 14. Studio interaction

Run detail tabs:

```text
[概览] [实时轨迹] [Worker日志] [工作区] [前端预览] [智能评测]
```

([Overview] [Live trace] [Worker logs] [Workspace] [Frontend preview] [Smart evaluation])

States:

- Not configured: don't show the tab, or show "该 LOOP 未声明前端预览" ("This LOOP does not declare a frontend preview").
- `pending/archiving`: show generation progress and the source path.
- `ready`: show the iframe, standalone window, refresh and copy-preview-address.
- `failed`: show a redacted error; does not affect viewing ordinary deliverables.
- `expired`: show the screenshot, the expiry time and a "重新构建" ("Rebuild") entry (a later capability).
- Runner offline: show the reason it is unavailable and the final timeout time.

Workspace and preview must be clearly distinguished:

- "工作区" ("Workspace"): the running process, read-only code, follows the workspace lifecycle.
- "前端预览" ("Frontend preview"): the delivered result, an independent asset, follows the Preview TTL.

The frontend must not guess whether a preview exists from the Run state; always read `GET /api/runs/:id/preview`.

## 15. Screenshot

The screenshot is the degraded display of the preview and should not depend on the workspace existing long-term. Suggest that after the preview is ready a separate screenshot worker:

1. Opens the Preview Gateway URL with Playwright.
2. Waits for network idle or at most 15 seconds.
3. Uses a fixed viewport (e.g. 1440×900).
4. Saves PNG/WebP to PreviewStore.
5. Writes `screenshot_key`.

A screenshot failure does not affect preview ready. Even after the bundle expires, the screenshot can be kept with the Run for longer. Do not install a browser inside the Agent run container to take screenshots; that would grow the sandbox image and writable layer.

## 16. Service-type previews: Phase 2

Support Next.js SSR, Nuxt SSR and Node services only after static previews are stable.

### 16.1 Deliverable

Do not keep the original sandbox container. Build and push an OCI image instead:

```text
workspace
  -> docker/buildkit build
  -> push preview registry
  -> record immutable image digest
  -> delete workspace and build container
```

A dedicated registry must be configured; keeping only a Runner-local image is not enough, otherwise the preview cannot be recovered after the Runner is uninstalled, replaced or has its disk cleaned up.

Could add:

```go
type ServicePreviewContract struct {
    DockerfilePath string
    BuildContext   string
    ContainerPort  int
    HealthPath     string
    StartupTimeout int
    IdleTimeout    int
}
```

### 16.2 On-demand start

When a user opens the preview:

1. Create a `PreviewRuntimeSession`.
2. Choose the original Runner or a dedicated preview runner.
3. Pull the pinned digest.
4. Start a credential-free, read-only-rootfs, resource-limited container.
5. Wait for the health check.
6. The Preview Gateway proxies HTTP/WebSocket.
7. Stop the container after 10 minutes without access.

### 16.3 Runner tunnel

A remote Runner's container IP is unreachable from the browser. Extend the existing Runner WebSocket control channel with a multiplexed preview tunnel:

```text
Browser
 -> Preview Gateway
 -> runner control websocket
 -> Runner local reverse proxy
 -> preview container:port
```

The protocol needs request/session IDs, HTTP headers/body streams, WebSocket binary streams, backpressure, cancellation and rate limiting. Do not stuff a complete HTTP body into a single JSON control message.

Local control-plane execution can use `httputil.ReverseProxy`; both paths should share the same authorization and header-sanitization policy.

### 16.4 Proxy requirements

- Support WebSocket Upgrade.
- Sanitize hop-by-hop headers, `Set-Cookie`, `Location` and external redirects.
- Limit request/response bodies, connection count, bandwidth and maximum connection time.
- Disable outbound networking by default, or use a preview-specific egress policy.
- Do not inject the Run's Git, CodeBuddy or MCP credentials.
- Containers use a separate network, non-root, drop capabilities, no-new-privileges.

## 17. Full-stack Preview Environment: Phase 3

Frontend + backend + MySQL/Redis is already an ephemeral deployment, not an ordinary frontend preview, and must be explicitly opted into:

- A separate Preview Environment definition.
- Use synthetic test data or declarative seeds; copying production databases is forbidden.
- Default TTL of 24 hours.
- Project-level concurrency and total capacity limits.
- On expiry, forcibly destroy compute, volumes, DB and caches.
- Keep only screenshots, metadata, logs and build summaries.

This stage should use Kubernetes/OpenSandbox rather than keep extending single-machine Docker special cases.

## 18. Suggested API

```text
GET    /api/runs/:id/preview
POST   /api/runs/:id/preview/session
POST   /api/runs/:id/preview/rebuild       # later
DELETE /api/runs/:id/preview/session/:sid
DELETE /api/runs/:id/preview               # admin/owner
```

Example response:

```json
{
  "id": "preview-run-123",
  "runId": "run-123",
  "kind": "static",
  "status": "ready",
  "entryFile": "index.html",
  "fileCount": 142,
  "compressedSize": 5242880,
  "expandedSize": 18350080,
  "screenshotUrl": "/api/runs/run-123/preview/screenshot",
  "expiresAt": "2026-09-26T10:00:00Z",
  "lastAccessedAt": "2026-09-19T10:00:00Z"
}
```

Preview content does not go through `/api`; a separate preview host resolves it from the session token.

## 19. GC, quotas and idempotency

A periodic background task handles:

- ready/failed previews with `expires_at <= now`.
- PreviewStore objects with no database references.
- uploading temporary files.
- runtime containers that are stopped but not deleted.
- preview images in the registry with no references.
- timed-out workspace cleanup holds.

Deletion order: `标记 deleting -> 停止 runtime -> 删除 blob/image/screenshot -> 标记 deleted` (mark deleting → stop runtime → delete blob/image/screenshot → mark deleted). Every step must be idempotent and able to continue after a process restart.

Provide at least:

- Compressed/expanded size per preview.
- Total preview bytes per project.
- Concurrent archives per user.
- Running service previews per project.
- Runner upload rate.
- Preview Gateway concurrent connections and bandwidth.
- Maximum TTL and Pin permission.

When a quota is exceeded the preview fails, but by default an already successful business Run is not rolled back.

## 20. Observability

Run timeline events:

```text
preview.archive.queued
preview.archive.started
preview.archive.uploading
preview.archive.ready
preview.archive.failed
preview.session.started
preview.session.stopped
preview.expired
preview.deleted
```

Metrics:

- Preview generation success rate and duration P50/P95.
- Bundle compressed/expanded size.
- Storage usage per project.
- Session start duration, active sessions, idle-stop count.
- Gateway HTTP 5xx / WebSocket disconnects.
- How long preview holds delay workspace cleanup.

Logs must not contain full access tokens, sensitive headers or preview page bodies.

## 21. Phased implementation

### Phase 0: contract and storage foundation

- Add `PreviewContract`, `run_previews`, `preview_blobs`, Repo CRUD.
- Implement the MySQL `PreviewStore`; no local directory switch.
- Preview is on by default; do not add `AGENTFLOW_PREVIEW_ENABLED`.
- Without a contract, do not change the current cleanup behavior.

### Phase 1: static preview MVP

- Support only `kind=static`.
- Implement the local Preview Finalizer.
- Implement Runner `archive_preview` and streaming upload.
- Add the cleanup hold, timeout and startup recovery.
- Implement static serving at path `/preview/{token}/`, without a separate origin.
- Add the "前端预览" ("Frontend preview") tab in Studio.
- No screenshots or runtime containers yet.

### Phase 1.5: screenshots and GC

- screenshot worker.
- TTL and quota GC.
- Show the screenshot in the Run overview.
- Still show the screenshot after the preview expires.

### Phase 2: service-type previews

- OCI registry delivery.
- Preview runtime session.
- HTTP/WebSocket proxy.
- Runner multiplex tunnel.
- idle stop and resource limits.

### Phase 3: complex environments

- Declarative dependency services and seeds.
- Kubernetes/OpenSandbox scheduling.
- volume/DB lifecycle and cost governance.

## 22. Suggested code split

New:

```text
internal/domain/preview.go
internal/repo/previews.go
internal/preview/store.go
internal/preview/store_local.go
internal/preview/archive.go
internal/preview/service.go
internal/httpapi/run_preview.go
internal/httpapi/preview_gateway.go
internal/runner/preview_archive.go
```

Modified:

- `internal/domain/workflow.go`: add `PreviewContract`.
- `internal/domain/run.go`: may add a lightweight preview summary.
- `migrations/schema.sql`, `internal/repo/models.go`, `internal/repo/automigrate.go`: table structure.
- `internal/engine/engine.go`: successful wrap-up first creates preview finalization, then cleans up according to the hold.
- `internal/repo/runs.go`: cleanup eligibility/hold queries.
- `internal/engine/runner_dispatch.go`: create the preview archive task.
- `internal/domain/runner.go`: add a new action/spec; do not reuse the text artifact map.
- `internal/runner/daemon.go`: perform safe directory archiving and streaming upload.
- `internal/httpapi/server.go`: management API, Runner upload, preview host routes.
- `web/app.js`, `web/platform.css`: preview tab and status UI.
- `docs/architecture.md`, `README.md`: lifecycle and deployment requirements.

## 23. Test matrix

### 23.1 Archive safety

- Normal Vite/React `dist/`.
- SPA history fallback.
- Empty directory, missing index, oversized files, too many files.
- symlink/hardlink/pipe/device.
- `../`, absolute paths, URL-encoded traversal, double encoding.
- Workspace modified or deleted during packaging.
- Identical content produces an identical hash.
- The archive contains no `.git`, files outside the directory, or credentials.

### 23.2 Lifecycle

- Successful Runs without a preview keep immediate cleanup.
- The workspace is cleaned up only after the preview is ready.
- The hold is released after preview failed/timeout.
- Cancelled Runs generate no preview and are cleaned up immediately.
- Failed Runs keep the existing retry workspace.
- Service restart recovers pending archives and cleanup.
- Repeated finalizer, Runner completion and GC are all idempotent.

### 23.3 Runner

- The archive task can only access `runs/<runId>`.
- Mismatched Runner/Run/Preview/token is rejected.
- Upload interruption and retry.
- The server aborts reading when limits are exceeded.
- After the Runner goes offline, the workspace is released on timeout.
- `cleanup_run` is dispatched only after the preview succeeds.

### 23.4 Gateway security

- Preview and main site have different origins.
- Preview scripts cannot call the AgentFlow API.
- Session token expiry, revocation and failed guessing.
- No directory listing, no symlink escape.
- MIME, nosniff, CSP, frame-ancestors, Referrer-Policy.
- Main site cookies are not sent to the preview host.
- Users from other projects cannot create access sessions.

### 23.5 UI

- building/ready/failed/expired states.
- iframe and standalone window.
- Workspace cleaned up but preview still available.
- Preview expired but screenshot visible.
- Old iframe/session destroyed when switching Runs.

## 24. Acceptance criteria

Before the static MVP is turned on by default, it must satisfy:

1. The workspace and Docker sandbox of successful frontend Runs are still deleted per the existing policy.
2. `dist/` can still be previewed after the workspace is deleted.
3. Both local and Runner Runs can generate the same type of preview.
4. Preview pages are strictly cross-origin with the main site and cannot read or use main site identity.
5. Absolute `/assets/*`, SPA routing and common static frameworks work normally.
6. Archive failures do not block workspace cleanup indefinitely.
7. Large files, path traversal, symlinks and compression bombs are rejected.
8. Blobs are reclaimed on TTL expiry, and the database state is auditable.
9. Turning off the feature flag fully restores the current behavior.
10. Preview binaries are never written into MySQL `run_artifacts.content`.

## 25. Execution order for the implementing agent

1. First implement `PreviewContract`, `run_previews` and `PreviewStore`; do not start with the iframe.
2. Write failing tests for the current `finish -> cleanup`: the workspace must not be deleted while a preview is pending.
3. Complete local static archive, and verify that ready triggers the existing cleanup.
4. Implement the separate preview origin and security tests, then wire up the Studio tab.
5. Implement Runner streaming archive/upload; going through the existing 1MB artifact JSON is forbidden.
6. Add GC, quotas and restart recovery.
7. Only after the static pipeline is stable, design the service preview tunnel; do not mix dynamic port scanning and Docker runtime proxying into the MVP.
