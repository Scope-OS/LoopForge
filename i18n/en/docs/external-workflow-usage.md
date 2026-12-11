# External workflow usage integration

External systems run workflows themselves and report one complete summary after success, failure or cancellation. The data is stored separately in `insight_sources` and `insight_executions`; no platform Run is created, and no execution, resume or delivery is triggered. Usage analytics combines and displays Tokens, cost, execution count, success rate, projects, owners, models and trends.

## 1. Create a data source

After logging in, select a project and go to 「用量分析 → 外部数据源」 (Usage analytics → External data sources). Project owners, maintainers or platform administrators can create, view and revoke data sources. When creating one, configure the name, validity period (default 90 days, at most 365 days) and an optional owner mapping.

- External accounts must be explicitly mapped to project members or owners; they are never inferred from same-named users.
- The Token is returned only at creation; the database stores only its SHA-256 digest and a display prefix.
- One Token is bound to one project and source, can be used only for the reporting endpoint, and cannot read or manage platform resources.
- Revocation blocks further writes but keeps existing statistics. When a source expires or is rotated, create a new data source; retries of old executions still belong to the original data source, and the same historical execution cannot be re-reported under a new source.
- When no owner is configured, omit `externalUserId`; the statistics are filed under “未分配” (Unassigned); unknown external accounts are rejected.

Management endpoints (use a logged-in session or a personal API Token):

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/insights/v1/sources` | Create; returns `{source, token}` |
| GET | `/api/insights/v1/sources?projectId=...` | List; credentials are not returned |
| DELETE | `/api/insights/v1/sources/{id}` | Revoke; history is kept |

Example create request:

```json
{"projectId":"your-project","name":"团队评审流水线","expiresInDays":90,"userMappings":{"zhangsan":123}}
```

Here `123` must be replaced with the platform user ID of a member of this project. `userMappings` can be omitted when only project statistics are needed.

## 2. Save the execution summary

Save the following as `usage.json`, replacing the example with the real execution ID, times and model metering:

```json
{
  "id": "build-123:completed",
  "type": "workflow_execution",
  "externalExecutionId": "build-123",
  "workflow": {"id": "code-review", "name": "代码评审"},
  "externalUserId": "zhangsan",
  "url": "https://ci.example.com/build/123",
  "startedAt": "2026-10-09T02:00:00Z",
  "finishedAt": "2026-10-09T02:03:00Z",
  "executionDurationMs": 150000,
  "status": "succeeded",
  "usage": [{
    "provider": "example-provider",
    "model": "example-model",
    "inputTokens": 12000,
    "outputTokens": 3000,
    "cacheReadTokens": 2000,
    "cacheWriteTokens": 0,
    "reasoningTokens": 1000,
    "costUsd": null,
    "costStatus": "unknown"
  }]
}
```

Metering contract:

- One record is one **complete execution summary**, not an increment or a session snapshot. Only `succeeded/failed/cancelled` are accepted; a workflow re-run must use a new execution ID.
- `usage` contains 1–64 items, one per provider/model; multiple calls to the same model are summed first. Per-model execution status/success rate cannot be inferred from the workflow result.
- Input includes cache read/write Tokens, and output includes reasoning Tokens. Total Tokens = input + output; cache/reasoning sub-items are not added again. Adapters must first convert the vendor's raw accounting.
- Each Token count is a non-negative integer not exceeding 10^12; the sum of cache reads and writes must not exceed input, and reasoning must not exceed output.
- The unit of the originally reported cost is always USD. `reported/estimated` require a non-negative amount (0 is a known zero cost); `unknown` requires `costUsd: null`. When some models are unknown, the known amounts are kept and marked as partially unrecognized.
- `executionDurationMs` is optional; it is the sum of active node durations, excluding manual approval and queueing; when omitted, it does not take part in the overview's execution-duration percentiles/average. Start and end times are used to compute wall-clock duration.
- Times use RFC3339 and are normalized by the server to UTC with millisecond precision; records are filed into daily/weekly/monthly trends and time filters by `finishedAt`. Historical back-reporting is allowed, and live reads do not depend on import time; the end time cannot be more than 5 minutes later than the current time.
- `url` is optional; only HTTP(S) addresses without credentials are accepted, used to go back to the original system to view the execution.
- Client-supplied `projectId/sourceId/responsibleUserId` are not accepted; these attributions come from the credential and the administrator's configuration. Unknown fields are rejected; a single request is at most 1 MiB.

## 3. Integrate workflows through the Skill

The portable Skill lives in `skills/report-workflow-usage/` and contains `SKILL.md`, a standalone Python reporting script, the protocol and workflow mounting instructions. External Agent workflows can reference this Skill directly; in AgentFlow you can upload the folder/ZIP in 「技能管理」 (Skill management) and then bind it to the role used by the finishing node.

The host injects the final summary file path into `AGENTFLOW_USAGE_FILE`, and the address and secret into `AGENTFLOW_URL` and `AGENTFLOW_INSIGHT_TOKEN` respectively; the finishing node uses `$report-workflow-usage`. The Skill supports an offline `--check`, and refuses to report when real input/output Tokens are missing.

The Skill does not automatically get executor statistics or inherit the process environment; the host must provide the final file and environment variables. To count the complete consumption of the last Agent itself, the host should call the script inside the Skill after that Agent exits. Platform-native Runs are not reported twice.

For detailed integration see [Workflow integration](../skills/report-workflow-usage/references/workflow-integration.md). Generate the upload package:

```sh
python3 -m zipfile -c /tmp/report-workflow-usage.zip skills/report-workflow-usage
```

## 4. Report directly with the script

Set `AGENTFLOW_INSIGHT_TOKEN` in your CI secret configuration, then run:

```sh
export AGENTFLOW_URL='https://your-agentflow.example.com'
python3 scripts/report-workflow-usage.py usage.json
```

The repository entry point delegates to the same script inside the Skill, to avoid two implementations drifting apart. The script reads `AGENTFLOW_INSIGHT_TOKEN`, retries a bounded number of times on network errors, 429 and 5xx, and rejects redirects; it never deletes the JSON file. The credential is placed only in the Authorization header. Use HTTPS in production; the gateway must let this path through to the service itself, where the data-source credential performs the final authentication.

You can also call `POST /api/insights/v1/ingest` directly with `Authorization: Bearer <数据源Token>` (the data source Token):

- `201 {"status":"accepted",...}`: the transaction has been persisted and is immediately available for analysis.
- `200 {"status":"duplicate",...}`: a safe retry from the same source with the same record ID and the same content.
- `409`: the content for the record ID changed, or the execution ID is already taken by another record under the same source; old facts are not overwritten.
- `400/413`: field or size error; fix it and resubmit.
- `401/403`: invalid, expired or revoked credential, or the source project has been deleted.

Within a source, both `(sourceId, id)` and `(sourceId, externalExecutionId)` are unique; database constraints and transactions guarantee idempotency across multiple instances. The first version does not support overwrite corrections, live snapshots, call details or automatic cross-source deduplication; a single execution should designate only one authoritative source, to avoid duplicate reports from both the workflow and the model gateway.

## 5. Dashboard and statistics boundaries

「执行来源」 (Execution source) can be set to all, in-platform or external workflow; the corresponding API is `/api/analytics?origin=all|internal|external`. Project, owner, time and business-domain permission scopes all apply at the same time. External workflows isolate names/IDs per source, and the returned workflow key is `external:{sourceId}:{workflowId}`.

External data lacks association with platform requirements, so it does not count toward requirement counts, MR delivery counts, requirement sources or requirement categories. Selecting a requirement-source filter excludes external records. Manual intervention, automatic completion rate and first-pass rate use only platform execution events; these quality metrics are not inferred from external summaries. External trace rows link to the original system and do not jump to a non-existent platform Run.

New domain writes belong to `InsightsRepo` / `insightsHandlers`, and analytics reads belong to `AnalyticsRepo`. The SQL baseline is `migrations/003_external_workflow_usage.sql`, executed manually by operations; production incremental DDL can create missing tables/indexes, but does not automatically migrate data or seed.

Statistics are displayed in CNY: Hy keeps the reported amount, and other models are recomputed at public standard prices with input/output/cache components; the original reported facts are not rewritten. For the detailed rules see [Token cost statistics](token-pricing.md).
