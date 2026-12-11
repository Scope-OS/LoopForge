# Orchestration, runs and scheduling API

For authentication and common status codes, see [README](README.md).

## LOOP (Workflow)

Main `WorkflowDefinition` fields:

```json
{
  "id":"wf-dev",
  "name":"研发 LOOP",
  "version":1,
  "revision":0,
  "status":"draft",
  "owner":"platform",
  "tags":["研发"],
  "description":"...",
  "sandboxProfileId":"sandbox-go",
  "nodes":[{"id":"implement","name":"实现","type":"agent","agentId":"agent-dev","maxAttempts":2,"maxReworks":1,"position":{"x":0,"y":0}}],
  "edges":[{"id":"e1","source":"implement","target":"review","when":"success"}]
}
```

Node types are `agent|script|approval`. Script nodes are configured with `scriptLanguage` (`shell|python`) and `script`. Agent nodes only reference a role definition; the task description lives in the role's `prompt` (a piece of free text), and at runtime the engine wraps it into the node's task brief using the role name, artifact contract, gates and retry policy. Nodes can configure an artifact contract, failure/retry policy and canvas position. A role's CLI matches the built-in catalog of `GET /api/executors`. Old `command` nodes are migrated to shell script nodes on save.

### `GET /api/workflows`

Returns all `WorkflowDefinition[]`, `200`, without pagination.

The result contains two kinds of LOOPs: LOOPs stored in projects, and **generic templates** from the `generic_templates` table (payload has `generic: true`, and `projectId` is empty). Generic templates are project-independent and visible to every project; ordinary users can only read them and must copy one into a project to edit it. At runtime their nodes and roles are resolved through the same process as custom LOOPs. Generic templates declare runtime dependencies through `requirements` (for example `gongfeng-git-token`, `gongfeng-mcp`, `tapd-mcp`), and Studio runs a dependency pre-check before copying. If human gatekeeping is needed, you can add approval nodes yourself after copying.

### `PUT /api/workflows`

Saves by `id`. For a fixed environment, fill in `sandboxProfileId`. To let the Agent choose, set `autoSelectSandbox: true`; the sandbox is then decided each time a run starts, and the actual ID is stored in `workflowSnapshot.sandboxProfileId`. A `version=0` is changed to `1`. Success returns `200` with the saved LOOP; a revision conflict returns `409`; other validation/storage errors return `400`. If `id` matches a generic template, `409` is returned (generic templates are read-only).

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X PUT \
  -H 'Content-Type: application/json' \
  -d '{"id":"wf-dev","name":"研发 LOOP","version":1,"status":"draft","sandboxProfileId":"sandbox-go","nodes":[],"edges":[]}' \
  "$AGENTFLOW_URL/api/workflows"
```

### `GET /api/workflows/{id}`

Success returns `200` with the full LOOP (including generic templates); `404` if it does not exist.

### `DELETE /api/workflows/{id}`

Success `204`, no response body. Returns `409` if there are `running|waiting` runs or it is still bound to an unclosed Issue; `404` if it does not exist; other delete errors `400`. Generic templates return `409` (read-only).

### revision

- `GET /api/workflows/{id}/revisions`: `200 DefinitionRevision[]`.
- `GET /api/workflows/{id}/revisions/{revisionId}`: `200 DefinitionRevision`; `404` if the revision does not exist or does not belong to the LOOP.
- `POST /api/workflows/{id}/revisions/{revisionId}/restore`: restores and returns the LOOP with `200`; failures usually `400`.

All of the above return `404` first when the LOOP itself does not exist.

### `POST /api/workflows/{id}/publish`

No request body. Sets `status=published` and increments `version`; success returns `200` with the LOOP; `404` if it does not exist; save failure `400`.

### `POST /api/workflows/{id}/clone`

Request:

```json
{"id":"wf-dev-copy","name":"研发 LOOP 副本","owner":"u-1","projectId":"alpha"}
```

`id` and `name` are required. The copy is always `draft`, `version=1`, `revision=0`; success `201`; field/storage errors `400`; source LOOP missing `404`.

`sandboxProfileId` can assign a fixed sandbox to the copy, or `autoSelectSandbox: true` lets the Agent choose. If both are omitted, the source LOOP's setting is inherited.

When the source LOOP is a generic template, copying also creates the roles referenced by the template in the project given by `projectId` (existing roles with the same name are reused) and rewrites the nodes' `agentId` to the roles in this project, so the copied LOOP can run directly; in this case `projectId` is required and a missing one returns `400`. The `requirements` declared by the template are kept on the copy, and Studio keeps using them to prompt for dependencies (for example, an MR-creating node needs a Gongfeng Git token / Gongfeng MCP).

## Runs

Conversation workspaces use `kind=workspace`; they serve only as sandbox and file lifecycle records, do not execute LOOP nodes, and do not consume LOOP quota. The environment is the one the user chose in advanced settings, otherwise it is chosen by the Main Bot when it opens the workspace (default `generic-docker`), and it is frozen after creation; see [Conversation workspaces](../conversation-workspaces.md). The old role collaboration write entry has been removed; historical records can still be viewed.

Run status is usually `running|waiting|succeeded|failed|cancelled`. `nodes` in the response is a map from node id to `NodeRun`; the response also contains usage, toolCalls, artifact metadata, times and revision.

`ownerInstanceId`, `leaseUntil`, `executionGeneration`, `workspaceHost`, `workspaceRoot` and `sandboxId` are internal lease/execution location information. Clients can ignore these fields and should not use them to implement instance takeover or sandbox lifecycle operations.

### `GET /api/runs`

Returns an array of all run summaries, `200`, without pagination. Summaries omit artifact contents, telemetry, logs, events and the workflow snapshot, truncate input/errors, and omit large outputs of completed nodes.

`projectId` can be passed to limit to a project; `responsible=me` returns only tasks that the currently signed-in user is responsible for executing or whose associated requirement assignee is the current user; `responsible=me` without being signed in returns `401`. The two filters can be combined.

### `POST /api/runs`

Starts a LOOP directly:

```json
{"workflowId":"wf-dev","input":"实现审计日志","projectId":"platform"}
```

`projectId` is optional, but must exist if given. Success returns `201` with the new run; execution disabled `403`; workflow/parameter/engine errors usually `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' \
  -d '{"workflowId":"wf-dev","input":"实现审计日志","projectId":"platform"}' \
  "$AGENTFLOW_URL/api/runs"
```

This endpoint only starts the long-running job and does not wait for completion. Work saved as an Issue should preferably use Issue dispatch, to establish the task/issue association.

### `GET /api/runs/{runId}`

Success returns `200` with run details; `404` if it does not exist. In the details:

- artifacts return only metadata, not `content`;
- telemetry/logs are not embedded; use the separate endpoints;
- the workflow snapshot has node scripts removed (and the compatibility field command);
- events return at most the latest 80; some output text is truncated.

### `DELETE /api/runs/{runId}`

Success `200 {"status":"deleted"}`; nonexistent or undeletable usually `400`. The handler itself does not additionally check the run status; constraints are decided by the storage layer.

### `GET /api/runs/{runId}/preview/download`

Downloads the archived complete static site, returning `200 application/zip` with file name `preview-{runId}.zip`. The ZIP root is the contents of the build output directory, keeping HTML, JS, CSS, images and other files with their relative paths; it does not include the session script or backend address injected by the online preview. It can still be downloaded after the workspace is cleaned up, and nothing is rebuilt.

It follows the run API's authentication requirements and needs no preview session. A nonexistent run, preview or static bundle returns `404`, not yet ready returns `409`, expired or deleted returns `410`. Downloading does not extend the preview retention period, and HTTP Range requests are supported.

## SSE live runs

### `GET /api/runs/{runId}/stream?after={seq}&logsAfter={seq}`

Success responds `200 text/event-stream`. `after` is the telemetry sequence already consumed, and `logsAfter` the log sequence; invalid/missing values count as `0`. Each update event:

```text
id: 12
event: run
data: {"run":{...},"telemetryDelta":[...],"logDelta":[...]}
```

- `id` is the run revision.
- `run` is the live detail, but without events or telemetry/log bodies; input and node text are truncated.
- Each `telemetryDelta` and `logDelta` keeps at most the latest 80 entries.
- When idle, a comment heartbeat `: heartbeat` is sent every 15 seconds.
- A nonexistent run or failed subscription returns `404`; a server that does not support flush returns `500`.
- The subscription is cancelled when the client disconnects; the stream ends when the server closes the update channel. `Last-Event-ID` is currently not parsed; reconnects must pass the sequences explicitly.

```bash
curl -N -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  "$AGENTFLOW_URL/api/runs/run-1/stream?after=0&logsAfter=0"
```

## Logs, telemetry and downloads

### Cursor pagination

`GET /api/runs/{runId}/logs` and `/telemetry` share a sequence cursor:

- `limit`: default 100, max 200; values less than or equal to 0 also count as 100.
- `after=N`: reads forward, `sequence>N`.
- `before=N`: reads backward, `sequence<N`; when neither `after` nor `before` is passed, the latest page is returned.
- When both are passed, `after` takes precedence.
- Results are always in ascending sequence order.
- `nextAfter` is the last sequence on the page, suitable for incremental refresh; `nextBefore` is the first, suitable for paging backward; `hasMore` indicates there is more data in the current direction; `sequence` is the run's current total sequence number.

### `GET /api/runs/{runId}/logs`

Parameters: `nodeId`, `after`, `before`, `limit`. Success `200`:

```json
{"runId":"run-1","sequence":321,"logs":[{"id":"log-1","sequence":201,"timestamp":"...","level":"info","stream":"stdout","body":"...","source":{},"context":{}}],"nextAfter":201,"nextBefore":201,"hasMore":false}
```

A log body in the response is at most 2000 bytes; nonexistent `404`; query errors usually `400`.

### `GET /api/runs/{runId}/telemetry`

Parameters: `nodeId`, `adapter`, `after`, `before`, `limit`. `adapter` can be `all`/empty, `hooks`, `otel`, `live`, or a specific adapter name. Success `200`:

```json
{"runId":"run-1","sequence":120,"events":[{"id":"ev-1","sequence":101,"category":"tool","name":"tool.call","message":"...","source":{"adapter":"live","protocol":"..."}}],"nextAfter":101,"nextBefore":101,"hasMore":false}
```

The public response trims message, removes attributes, metrics and tool/modelOperation details, and slims down source/context. Nonexistent `404`; query errors usually `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  "$AGENTFLOW_URL/api/runs/run-1/logs?nodeId=implement&before=500&limit=100"
```

### `GET /api/runs/{runId}/logs.txt?nodeId={nodeId}`

Downloads worker logs, `200 text/plain; charset=utf-8`, with the response header:

```text
Content-Disposition: attachment; filename="run-1-worker-logs.txt"
```

Omit `nodeId` to download all nodes. At most 20,000 entries are exported; the format is a header comment followed by time, node, stream and body. Nonexistent run `404`; export failure usually `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -OJ \
  "$AGENTFLOW_URL/api/runs/run-1/logs.txt"
```

### `GET /api/runs/{runId}/artifacts/{artifactId}`

Returns the artifact's raw text content, `200`. `Content-Type` is the recorded media type plus `charset=utf-8`, `Content-Disposition: inline`, and `ETag` is set from the SHA-256. `text/markdown` and `application/json` use `.md` and `.json` file names respectively; other types use `.txt`. A nonexistent artifact returns `404`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -OJ \
  "$AGENTFLOW_URL/api/runs/run-1/artifacts/artifact-1"
```

## Human actions

All of the following endpoints return `200 {"ok":true}` on success; run/node/state errors usually return `400`. For a run associated with an Issue whose execution is closed / delivery is locked, approve, pass, reject and retry return `409`.

### `POST /api/runs/{runId}/approve`

```json
{"nodeId":"approval"}
```

Approves a waiting node.

### `POST /api/runs/{runId}/pass`

```json
{"nodeId":"phpunit-full"}
```

Treats a failed **script** node as passed and continues downstream, without re-executing the node. Used after stopping with `onFailure=fail`, or after rework has reached the maximum number of rounds, so a hard script does not stay stuck forever. Agent / AI nodes cannot be passed manually; use `/retry` with additional context instead.

### `POST /api/runs/{runId}/reject`

```json
{"nodeId":"approval","targetId":"implement","reason":"缺少回归测试"}
```

Rejects and rolls back according to `targetId` / the workflow policy.

### `POST /api/runs/{runId}/retry`

```json
{"nodeId":"implement","reason":"修复失败测试"}
```

Retries a node. Web calls use `Prefer: respond-async` to separate workspace restore from the node re-run:

- When the workspace needs to be restored, `202 {"workspaceRestore":{"status":"restoring","startedAt":"..."},"retryAfterMs":1000}` is returned. The restore continues in the background, and disconnecting the page does not release the restore job's lease; other requests for the same Run reuse that restore job.
- Poll `GET /api/runs/{runId}/workspace/restore`, which returns `idle|restoring|ready|failed`, with `error` on failure. This endpoint is readable only by project members.
- After `ready`, resubmit the original re-run request; only `200 {"ok":true}` means the re-run has started. You can include `expected:{"status":"succeeded","attempt":11,"reworkCount":0}` to avoid re-running a stale attempt if the node changed during the restore.

After the page is closed, only a workspace restore that has already been accepted continues; on returning to the page you can check the restore status and then explicitly start the node re-run. `POST /api/runs/{runId}/resume` and `POST /api/runs/{runId}/workspace/restore` also support `Prefer: respond-async`. Calls without this header keep synchronous semantics.

### `POST /api/runs/{runId}/decline-retry`

```json
{"nodeId":"implement"}
```

Declines a retry suggested by the engine.

### `POST /api/runs/{runId}/cancel`

No request fields needed; an empty JSON `{}` can be used. Cancels the run.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' -d '{"nodeId":"approval"}' \
  "$AGENTFLOW_URL/api/runs/run-1/approve"
```

## Run evaluation

Only runs in a terminal state (`succeeded|failed|cancelled`) are evaluated. Triggered manually, using the requester's executor credentials.

### `POST /api/runs/{runId}/eval`

The request optionally takes `model`, for example `{ "model": "codex:<model>" }`. When omitted or `default`, the default executor and model are chosen from the requester's personal settings. Success returns `202` with the evaluation record (`status=running`). A run in progress returns `409`. Not signed in returns `401`. Missing credentials for the selected executor return `400`.

### `GET /api/runs/{runId}/eval`

The latest evaluation. When there is no record yet, `200` with an empty `status`.

### `GET /api/runs/{runId}/evals`

At most the 10 most recent evaluations.

### `GET /api/runs/{runId}/eval/stream`

SSE `thought` events report the platform stage; `stage` goes through `queued`, `collecting`, `evaluating`, `validating` in order, and `text` describes the stage. `done` is sent when the evaluation completes, `error` on failure.

### `POST /api/runs/{runId}/eval/apply`

Request `{ "evalId":"eval-1", "recommendationIds":["rec-1"] }`. Merges the recommendations confirmed by the user into the **current** LOOP or role, without changing this run's frozen snapshot. A generic read-only template is first cloned into the project and then modified.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' -d '{"model":"default"}' \
  "$AGENTFLOW_URL/api/runs/run-1/eval"
```

## Metrics and analytics

### `GET /api/workflow-metrics`

Returns all `WorkflowMetrics[]`, `200`. Each entry contains the run count, per-status counts, closure/success/rework rates, average duration, token/tool/artifact totals, recent runs and node metrics.

### `GET /api/analytics`

Query parameters:

- `projectId`, `workflowId`: optional filters;
- `userId`, `issueSource`: filter by assignee or requirement source (`local`, `gongfeng`, `tapd`);
- `scope=overview`: returns the lightweight aggregation needed by the usage page, skipping the delivery scan;
- `grain`: trend granularity, one of `day`, `week`, `month`, `all` (aggregates the full history by month);
- `from`, `to`: optional RFC 3339 times; invalid values return `400`.

Success returns `200` with an `AnalyticsSnapshot`: `filter`, `summary`, `trend`, breakdowns by workflow/agent/executor/model/node, `failures`, `coverage`, `deliveries` and `delivery`. `demo` provides average tokens, tool success rate, average human interventions and the automatic completion rate; `runTraces` provides a drill-down index of `TAPD/Issue → workflow_task_id → run_id → trace_id`, and raw events are still read through the Run telemetry pagination endpoint.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  "$AGENTFLOW_URL/api/analytics?projectId=platform&from=2026-09-01T00%3A00%3A00Z"
```

### `GET /api/observability/spec`

Returns the description object of the public observability spec supported by the runtime, `200`. This is a capability description, not a data ingestion endpoint; the internal `/api/otel/v1/traces` is not part of the public API.

## Scheduled tasks

`ScheduleJob` comes in two kinds, distinguished by `skipDispatch`; they cannot be combined in the same job.

Trigger jobs (`skipDispatch=false`) have fields including `id`, `name`, `enabled`, `projectId`, `workflowId` / `useIssueWorkflow`, `intervalSec` or `cron`, the latest execution result, and timestamps. When due, they scan this project's requirements that have not run, apply the baseline gate, then dispatch LOOPs; a conflict on the repository's integration branch marks the job `waiting` with `blockers` and pauses automatic dispatch; the alignment Agent automatically resolves the conflict and merges it into the baseline.

Trigger jobs optionally take `maxDispatch`, configuring the maximum number of requirements successfully triggered per execution, from 1 to 10; when not configured (or 0) it defaults to 10, which also applies to old jobs. Automatic execution and "立即运行" (Run now) share this limit; requirements skipped because they already have a task, are blocked by the baseline, or were skipped at dispatch do not take up a slot, and the remaining requirements are left for later executions. `lastPulled` still records the number of all matching candidates, and `lastDispatched` records the number actually triggered successfully this time. AI scheduled tasks do not use this setting.

AI scheduled tasks (`skipDispatch=true`) have fields including `id`, `name`, `enabled`, `projectId`, `assistantPrompt`, `assistantModel`, `ownerUserId`, and `intervalSec` or `cron`. When triggered, they open a full-permission chat round as the person who saved them, using the task's prompt. The model catalog is read via `GET /api/assistant/models?schedule=1`.

AI scheduled tasks always use automatic execution mode, are not affected by Studio's chat approval mode, and platform writes need no per-item human confirmation.

AI scheduled tasks have no separate duration limit: the round, like an ordinary chat, ends when the CLI exits or someone stops it from the session page; the tool gateway ends together with the round. When a scheduled task is already running on this instance, a due cron firing is skipped: it is not queued and not made up after the current task ends; it waits for the next cron time. A manual run still returns `409`.

### `GET /api/schedule-jobs`

Returns all `ScheduleJob[]`, `200`, without pagination.

### `POST|PUT /api/schedule-jobs`

Creates, or updates by `id`; both methods have the same semantics. `name` is required. The schedule is `intervalSec` (common intervals) or a 5-field `cron` (UTC+8). AI scheduled tasks need `assistantPrompt` or a shared task version. Trigger jobs need `workflowId`, optionally `useIssueWorkflow`. On update, if the request does not include `blockers`, the trigger job's baseline pause state is kept.

The server binds `runAsUserId` to the user signed in for this save. Codex and Claude Code prefer the "账号登录" (account login) on that user's default personal execution machine, which requires Runner 0.10.2 or later with the CLI enabled. When the default machine is offline or account login is not enabled, the task's specified CLI and model run in the cloud with the user's personal API key. When the key is missing or execution fails, the task records the specific reason. When CodeBuddy has no personal key, the platform's shared key is used, and only models allowed by the administrator can be chosen. When the model is empty or `default`, the shared key's default model is used. Old jobs with no execution identity try the personal credentials of the project Owner, then of the Owner of the standalone task record, and finally the platform's shared key.

Saving without credentials returns `400`. Project members without credentials can still disable a job whose execution configuration is unchanged: the server re-checks the project and execution configuration under a row lock and then changes only `enabled` to false. If a concurrent modification makes the check fail, `409` is returned.

When an AI scheduled task's `sessionMode` is empty, each execution opens a new session; with `fixed`, it always continues in the same session. When opening a new session each time, `sessionKeep` sets how many recent sessions to keep (`10` / `50` / `100`, `-1` for unlimited, `50` by default when not passed, other values `400`); after each execution, older sessions are deleted, and execution records are not affected.

`id` is generated when empty; `projectId` defaults to `platform`; `intervalSec<30` is reset to `300`. On update, if `lastRunAt` is not provided, the existing latest-run fields are kept. Success returns `200` with the job; validation/storage errors `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' \
  -d '{"name":"自动修线上单","enabled":true,"projectId":"platform","workflowId":"wf-dev","useIssueWorkflow":true,"intervalSec":3600}' \
  "$AGENTFLOW_URL/api/schedule-jobs"
```

### `DELETE /api/schedule-jobs/{id}`

Success `200 {"ok":true}`; nonexistent / delete failure usually `400`.

### `POST /api/schedule-jobs/{id}/run`

Starts one execution of the job on the server, returning `202` with the `ScheduleJob` with `lastStatus=running`. This HTTP call does not wait for the scan, AI prompt or dispatch to finish; closing the browser or disconnecting the MCP client does not cancel it. Poll `GET /api/schedule-jobs` until `lastStatus` becomes `success` / `failed` / `waiting`. Dispatched LOOPs still run as independent long-running jobs.

- Returns `409` when `AGENTFLOW_SCHEDULER_ENABLED=false` on the current instance.
- Returns `409` when a scheduled task is already running on this instance.
- Usually `400` when the job does not exist.
- Failures after starting are written to the job's `lastStatus` / `lastError`, not returned through this POST's HTTP status code.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  "$AGENTFLOW_URL/api/schedule-jobs/job-1/run"
```

### `POST /api/schedule-jobs/{id}/enabled`

Enables or disables the job's scheduled triggering; request body `{"enabled": true|false}`; `200` returns the updated `ScheduleJob`. Only `enabled` changes: the prompt, execution identity (`runAsUserId`) and session mode stay the same, and an execution already running is not interrupted. Requires write permission on the project (read-only members get `403`); job missing `404`; missing `enabled` `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST -H 'Content-Type: application/json' \
  -d '{"enabled":false}' "$AGENTFLOW_URL/api/schedule-jobs/job-1/enabled"
```

### `GET /api/schedule-job-executions`

Returns execution records `ScheduleJobExecution[]`, ordered by start time descending. Each execution (scheduled trigger or manual run) has one record, containing `status` (running / success / failed / waiting), `error`, `durationMs`, candidate and dispatch counts, an AI reply summary, and the dispatched `runs[]` (`issueId`, `runId`). Each job keeps the most recent 200 records, which are deleted along with the job. AI executions carry `sessionId`. Execution records are kept longer than sessions (sessions are cleaned up by `sessionKeep` and the retention period, and may also be deleted manually), so the list checks on every read whether the session still exists: if it no longer does, `sessionGone: true` is returned. This field is computed only at read time and is never written to the record; executions in progress are not marked.

Each execution generates a 32-character hexadecimal `traceId` when it is claimed, which is written both to the job's `lastTraceId` and to all scheduler log lines of the execution (`schedule job <id> trace=<traceId>: …`), so you can search the server logs for the failure reason by it. The platform tool `schedule_job_executions_list` (available in both `/mcp` and the Studio assistant) corresponds to this endpoint; when you paste a copied Trace ID to the assistant, it queries that execution via `query.traceId`. On a service restart, executions that were still running before the restart are marked failed (「上次运行中断（服务重启）」, "last run interrupted (service restart)").

Query parameters: `projectId`, `jobId`, `status`, `traceId`, `limit` (default 100, max 500). Only records of jobs the caller can read are returned; a `jobId` pointing to a job the caller cannot read returns `403`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  "$AGENTFLOW_URL/api/schedule-job-executions?projectId=platform&status=failed"
```

### `GET /api/schedule-job-executions/dashboard`

One page of the execution records dashboard, with filtering, counting and pagination all done on the server. Parameters: `projectId` (required), `jobId`, `status`, `since` (RFC 3339; only executions started after this), `q` (case-insensitive; matches task name, task ID, Trace ID, error, AI reply and dispatched runs), `offset`, `limit` (default 20, at most 100). Returns:

- `items`: execution records on the current page, ordered by start time descending, with the same fields as above (including `sessionGone`);
- `total`: number of records matching the filters;
- `overview.current` / `overview.previous`: `total`, `finished`, `success`, `failed`, `running`, `avgMs` for the most recent 7×24 hours (including the current hour) and for the 7×24 hours before that; these only vary with `jobId`. Finished executions come from the hourly cumulative statistics table `schedule_job_execution_stats` (kept for 30 days, deleted along with the job), so they are not affected by each job keeping only 200 records; executions in progress are counted from the records;
- `records`: total number of records kept for the project; `recentFailed`: number of failures in the project over the last 7 days (used for the tab badge).

A missing `projectId` or malformed `since` returns 400; a `jobId` belonging to a project the caller cannot access returns 403. The statistics table accumulates from deployment onward. When upgrading, after backing up and stopping the platform, you can manually run `migrations/039_schedule_execution_legacy_stats.sql` to backfill still-retained old executions into missing hourly buckets; the script does not overwrite existing buckets, refuses to backfill when it finds partial overlaps, does not rebuild records that have been cleaned up, and does not estimate old tokens.

The optional `model`, `usage` and `costCny` on AI execution records store this generation's consumption and cost estimate, including retries and calls reported before a failure, but excluding previous executions in the same fixed session and downstream LOOPs. Missing `usage` means nothing was reported. `overview.current` / `overview.previous` additionally return `metered`, `tokens` (`total`, `input`, `output`, `cacheRead`, `cacheWrite`), `avgTokens`, `priced` and `costCny`. `tokens.total` prefers the total reported by the model, otherwise it is input plus output; cache details are not added again. `avgTokens` averages only over executions that reported usage, and `priced` counts only executions that could be priced.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  "$AGENTFLOW_URL/api/schedule-job-executions/dashboard?projectId=platform&status=failed&offset=0&limit=20"
```

Scheduled dispatch freezes the integration branch context and avoids executing the same requirement twice. Whether a requirement has been clarified does not affect dispatch. Worker signals, instance leases and sandbox reclamation are internal mechanisms and not part of the public scheduling API.
