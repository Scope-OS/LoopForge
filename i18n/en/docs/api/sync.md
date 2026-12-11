# Gongfeng and TAPD sync API

For authentication and common status codes, see [README](README.md). The sync service accesses external systems using the MCP Servers in the registry and the project/repository configuration.

When a work item is imported for the first time, the platform requirement status is initialized from the Gongfeng / TAPD status. When an existing requirement is synced again (automatically, manually, pulled by a scheduled task, or re-synced individually), the platform status, closing source and automatic execution status are kept; only the external content and the original status and sync time in `externalRef` are refreshed. An external close still blocks execution through the original status, but does not overwrite the platform status of an existing requirement; an external reopen also does not automatically reopen the platform requirement.

TAPD stories and tasks use the handler `owner` as the platform assignee; bugs use `current_owner`. For multi-person fields only the first non-empty person is taken, matched by platform login name or Chinese name; if no match is found, a manual import falls back to the current operator and an automatic sync falls back to the project Owner. Existing work items keep their platform assignee, which is only filled in by the rules above when empty.

## Sync configuration

`SyncConfig` fields:

```json
{
  "playbookSeedRev":1,
  "gongfengProjectId":"10001",
  "gongfengMcpUrl":"https://...",
  "tapdWorkspaceId":"123",
  "tapdIterationId":"456",
  "tapdMcpUrl":"https://...",
  "autoSyncEnabled":true,
  "autoSyncIntervalSec":300,
  "lastSyncAt":"2026-09-02T12:00:00Z",
  "lastSyncStatus":"success",
  "lastSyncError":""
}
```

### `GET /api/sync/config`

Returns the current configuration, `200`.

### `POST|PUT /api/sync/config`

Both methods have the same semantics. Saves the configuration, reconfigures the sync service and starts/refreshes automatic sync. When `autoSyncIntervalSec<=0` it is set to `300`; `lastSyncAt`, `lastSyncStatus` and `lastSyncError` submitted by the client are ignored and the server's current values are kept.

Success returns `200` with the saved `SyncConfig`; JSON/storage errors return `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X PUT \
  -H 'Content-Type: application/json' \
  -d '{"gongfengProjectId":"10001","tapdWorkspaceId":"123","tapdIterationId":"456","autoSyncEnabled":true,"autoSyncIntervalSec":300}' \
  "$AGENTFLOW_URL/api/sync/config"
```

## Manual pull

### `POST /api/sync/now`

No request body. Reloads the MCP auth configuration, starts a full pull in the background, and returns immediately:

```json
{"status":"started","syncing":true}
```

Normal status code `200`. This endpoint starts an asynchronous long-running job: `200` only means the goroutine has started, not that the sync succeeded, and no job ID is returned. Poll `/api/sync/status` for `syncing` and the latest result in the configuration; you can also check `/api/sync/logs`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  "$AGENTFLOW_URL/api/sync/now"

curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  "$AGENTFLOW_URL/api/sync/status"
```

The current implementation does not change the HTTP response when another sync is already running; the sync service handles mutual exclusion internally.

## Status and logs

### `GET /api/sync/status`

Returns `200`:

```json
{
  "syncing":false,
  "config":{"lastSyncStatus":"success","lastSyncAt":"..."},
  "logs":[]
}
```

`logs` holds the recent sync records, in the same format as below.

### `GET /api/sync/logs`

Returns at most the 100 most recent `SyncLog[]`, newest first, without cursor pagination:

```json
[
  {
    "id":"sync-...",
    "direction":"pull",
    "source":"gongfeng",
    "action":"sync_issues",
    "status":"success",
    "count":12,
    "message":"...",
    "startedAt":"...",
    "finishedAt":"..."
  }
]
```

Normal status code `200`. The service keeps at most 200 records internally, but the API only exposes the most recent 100.

## Pushing an existing Issue to an external system

### `POST /api/sync/create`

Request:

```json
{"issueId":"issue-1","target":"gongfeng"}
```

- `issueId` and `target` are required.
- `target` can only be `gongfeng|tapd`.
- When pushing to Gongfeng, an Issue not bound to a repository tries to inherit the project's default repository; a valid Gongfeng repository configuration is still required in the end.
- The MCP auth configuration is reloaded before the call.

Success returns `200` with the saved Issue including `source` and `externalRef`; field errors / external creation failures usually return `400`; a missing Issue returns `404`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' \
  -d '{"issueId":"issue-1","target":"tapd"}' \
  "$AGENTFLOW_URL/api/sync/create"
```

When creating a local Issue you can also pass `syncTarget` directly in `POST /api/issues`; see [Collaboration and requirements API](collaboration.md).

## Relationship to scheduled tasks

The automatic sync configuration controls the periodic pull; `/api/schedule-jobs` is used to pull candidates from Gongfeng/TAPD sources and dispatch a specified LOOP. The two are not the same job model. For the scheduled task endpoints, see [Orchestration and runs API](orchestration.md).

The sync API has no SSE, file download or pagination endpoints. External MCP auth, internal Worker signals, OTLP, instance leases and sandbox reclamation are not part of the public API on this page.
