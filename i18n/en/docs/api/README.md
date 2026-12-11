# LoopForge HTTP API

This documentation follows the current implementation in `internal/httpapi/server.go`, `dispatch.go` and `schedule.go`. Endpoints are split by domain:

- [Collaboration and requirements](collaboration.md): projects, repositories, Issues, comments, clarification and tasks
- [Capability registry](registry.md): Agents, rules, Skills, MCP, executors, environments and sandbox configuration
- [Asset evolution](evolution.md): problem diagnosis, candidate replay, in-project canary releases, versions and rollback
- [Orchestration and runs](orchestration.md): LOOPs, runs, approvals, logs, artifacts, analytics and scheduled tasks
- [Shared AI scheduled tasks and subscriptions](shared-schedules.md): published versions, business parameters, independent execution and manual upgrades
- [External sync](sync.md): Gongfeng/TAPD sync

## Basic conventions

- Example base URL: `http://127.0.0.1:8090`.
- Except for downloads and SSE, requests and responses are UTF-8 JSON. Write requests use `Content-Type: application/json`.
- JSON request bodies are limited to 2 MiB.
- Times use RFC 3339, for example `2026-09-02T12:00:00Z`.
- The service may enable gzip for ordinary responses; clients can send `Accept-Encoding: gzip`. SSE, OTLP and responses explicitly requesting `text/event-stream` are not compressed.
- Apart from run logs/telemetry, list endpoints return complete arrays; there is no general pagination.
- Cross-origin browser requests are only allowed from the same host as the API; cross-origin requests return `403`. Preflight `OPTIONS` returns `204`.

### Authentication

In production, after setting `AGENTFLOW_AUTH_REQUIRED=true`:

- Studio uses the HttpOnly cookie issued after password login on `/login.html`; `POST /api/auth/password` requires a same-origin Origin and JSON `{login,password}`.
- Signed-in users request a personal token under "接入方式 → 我的 Token" (Access methods → My tokens); the REST API and MCP use
  `Authorization: Bearer afp_<token>`.
- The plaintext token is shown only once; tokens support an expiry, last-used time and immediate revocation.
- `GET/POST /api/auth/tokens` and `DELETE /api/auth/tokens/{id}` only accept the login cookie;
  a Bearer token is not allowed to create more tokens by itself.
- Missing, expired or revoked credentials return `401` with
  `WWW-Authenticate: Bearer realm="AgentFlow"`.
- `-basic-user` / `-basic-pass` are the outer Basic Auth kept for compatibility with old deployments.
- Documentation examples consistently use environment variables to avoid writing credentials into history:

```bash
export AGENTFLOW_URL=http://127.0.0.1:8090
export AGENTFLOW_TOKEN='afp_xxx'
curl -H "Authorization: Bearer $AGENTFLOW_TOKEN" "$AGENTFLOW_URL/api/health"
```

### Common responses and status codes

Errors usually look like this (`错误说明` is a placeholder for the error description):

```json
{"error":"错误说明"}
```

- `200 OK`: read, update or action succeeded; some write endpoints return `{"ok":true}`.
- `201 Created`: a run was created, a task dispatched, or a LOOP cloned successfully.
- `204 No Content`: a LOOP was deleted or a CORS preflight succeeded.
- `400 Bad Request`: invalid JSON, missing fields, invalid references or wrong business parameters.
- `401 Unauthorized`: Basic Auth failed.
- `403 Forbidden`: a cross-origin request was rejected or execution is disabled on the current instance.
- `404 Not Found`: the resource or sub-path does not exist.
- `405 Method Not Allowed`: the path exists but the method is not supported.
- `409 Conflict`: version conflict, state does not allow the action, duplicate dispatch, a running resource blocks deletion, or the scheduler is shut down.
- `500 Internal Server Error`: streaming output is not supported or the clarification executor failed.
- `504 Gateway Timeout`: AI clarification exceeded 10 minutes.

Note: most errors from the underlying storage/engine are currently mapped to `400`, not `500`. Some `PUT` registry endpoints require `id`; when it is missing, the current implementation may return an empty `200`. Callers should still treat `id` as required.

## API index

### General

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Health check, returns `{"status":"ok","role":"api"}` |
| `GET` | `/api/capabilities` | Lists the public HTTP/MCP operation manifest |
| `GET` | `/api/bootstrap` | Fetches the Studio initialization catalogs and storage information in one call |
| `POST`, `DELETE` | `/mcp` | Stateless MCP Streamable HTTP entry point |

### Collaboration and requirements

| Method | Path |
|---|---|
| `GET`, `POST`, `PUT` | `/api/projects` |
| `GET` | `/api/projects/{id}` |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/repositories` |
| `GET` | `/api/repositories/{id}` |
| `GET`, `POST`, `PUT` | `/api/issues` |
| `GET` | `/api/issues/{issueId}` |
| `POST` | `/api/issues/{issueId}/comments` |
| `GET` | `/api/issues/{issueId}/runs` |
| `POST` | `/api/issues/{issueId}/chat-clarify` |
| `POST` | `/api/issues/{issueId}/reopen` |
| `POST` | `/api/issues/{issueId}/dispatch` |
| `POST` | `/api/chat-clarify` |
| `POST` | `/api/chat-clarify/cancel` |
| `GET` | `/api/tasks` |
| `GET` | `/api/tasks/{id}` |

### Capability registry

| Method | Path |
|---|---|
| `GET`, `PUT` | `/api/agents` |
| `GET` | `/api/agents/{id}` |
| `DELETE` | `/api/agents/{id}` |
| `GET` | `/api/agents/{id}/revisions` |
| `GET` | `/api/agents/{id}/revisions/{revisionId}` |
| `POST` | `/api/agents/{id}/revisions/{revisionId}/restore` |
| `GET`, `PUT`, `DELETE` | `/api/rules` |
| `GET`, `PUT`, `DELETE` | `/api/skills` |
| `GET`, `PUT` | `/api/mcp-servers` |
| `POST` | `/api/mcp-servers/import` |
| `GET` | `/api/executors` |
| `GET`, `PUT`, `DELETE` | `/api/sandboxes` |

### Orchestration, runs and observability

| Method | Path |
|---|---|
| `GET`, `PUT` | `/api/workflows` |
| `GET`, `DELETE` | `/api/workflows/{id}` |
| `GET` | `/api/workflows/{id}/revisions` |
| `GET` | `/api/workflows/{id}/revisions/{revisionId}` |
| `POST` | `/api/workflows/{id}/revisions/{revisionId}/restore` |
| `POST` | `/api/workflows/{id}/publish` |
| `POST` | `/api/workflows/{id}/clone` |
| `GET` | `/api/workflow-metrics` |
| `GET` | `/api/analytics` |
| `GET` | `/api/observability/spec` |
| `GET`, `POST` | `/api/runs` |
| `GET`, `DELETE` | `/api/runs/{runId}` |
| `GET` | `/api/runs/{runId}/stream` |
| `GET` | `/api/runs/{runId}/wait` |
| `GET` | `/api/runs/{runId}/logs` |
| `GET` | `/api/runs/{runId}/logs.txt` |
| `GET` | `/api/runs/{runId}/telemetry` |
| `GET` | `/api/runs/{runId}/artifacts/{artifactId}` |
| `POST` | `/api/runs/{runId}/approve` |
| `POST` | `/api/runs/{runId}/pass` |
| `POST` | `/api/runs/{runId}/reject` |
| `POST` | `/api/runs/{runId}/retry` |
| `GET`, `POST` | `/api/runs/{runId}/workspace/restore` |
| `POST` | `/api/runs/{runId}/decline-retry` |
| `POST` | `/api/runs/{runId}/cancel` |
| `GET`, `POST`, `PUT` | `/api/schedule-jobs` |
| `DELETE` | `/api/schedule-jobs/{id}` |
| `POST` | `/api/schedule-jobs/{id}/run` |
| `POST` | `/api/schedule-jobs/{id}/enabled` |
| `GET` | `/api/schedule-job-executions` |

### Sync

| Method | Path |
|---|---|
| `GET`, `POST`, `PUT` | `/api/sync/config` |
| `POST` | `/api/sync/now` |
| `GET` | `/api/sync/logs` |
| `GET` | `/api/sync/status` |
| `POST` | `/api/sync/create` |

## Public capability discovery and MCP

### `GET /api/capabilities`

Returns `200`:

```json
{
  "operations":[
    {"name":"projects_list","description":"List projects with secrets redacted","method":"GET","path":"/api/projects","readOnly":true}
  ],
  "mcp":{"streamableHttp":"/mcp","stdioCommand":"agentflow-mcp"}
}
```

`operations` is the capability manifest shared by HTTP and MCP. It explicitly excludes signals, OTLP, leases and sandbox maintenance.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  "$AGENTFLOW_URL/api/capabilities"
```

### `POST /mcp`

Stateless JSON-RPC 2.0 MCP entry point. The request body is at most 4 MiB; protocol versions `2024-11-05`, `2025-03-26` and `2025-06-18` are supported, and other versions fall back to `2025-06-18`. Supported:

- `initialize`, `ping`
- `tools/list`, `tools/call`
- `resources/list`, `resources/templates/list`, `resources/read`
- `notifications/*` (returns HTTP `202` with no JSON-RPC response)

`tools/list` is generated from the operation manifest of `/api/capabilities`. The `tools/call` parameter format is:

```json
{"name":"issues_dispatch","arguments":{"path":{"id":"issue-1"},"query":{},"body":{"rerun":true}}}
```

Underlying HTTP 2xx / non-2xx map to the tool result's `isError:false/true` respectively; JSON responses are also placed in `structuredContent.data`, with the original HTTP status in `structuredContent.status`. Artifacts and logs can also be read through the resource templates `agentflow://runs/{runId}/artifacts/{artifactId}` and `agentflow://runs/{runId}/logs`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' \
  "$AGENTFLOW_URL/mcp"
```

When JSON-RPC has a response, HTTP is `200`; a JSON parse failure is `400`; `GET /mcp` and other unsupported methods are `405`. `DELETE /mcp` returns `204`; because the service is stateless it exists only for protocol compatibility and does not destroy any session. MCP uses the same deployment-level Basic Auth as the public API.

## Endpoints explicitly not part of the public API

The following implementation details should not be treated as stable capabilities by external clients:

- `POST /api/runs/{runId}/signals`: internal entry point for Workers to report envelopes to the control plane.
- `POST /api/otel/v1/traces`: internal OTLP receiver available only on loopback; even with Basic Auth enabled, local calls can bypass Basic Auth.
- `ownerInstanceId`, `leaseUntil`, `executionGeneration`, `workspaceHost`, `workspaceRoot` in a run, and `sandboxId` on nodes/runs: instance lease and execution location metadata, intended only as opaque diagnostic fields.
- Sandbox reclamation, cleanup and lifecycle operations: there is currently no public HTTP endpoint. `/api/sandboxes` only manages sandbox configuration templates and does not perform reclamation.

Therefore this documentation set provides no call examples for Worker signals, OTLP, lease management or sandbox reclamation.
