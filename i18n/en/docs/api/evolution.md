# Asset evolution API

The evolution center reviews run problems per project, generates candidates for role prompt / rule bodies, and iterates assets through historical replay, human-confirmed canary releases, and post-release observation. The default autonomy level is L2.

## First-release scope and permissions

- Project members can read; diagnosing, generating, handling the queue and publishing require project write permission.
- Only private roles and rules of the current project may be generated, trialled and published. Shared / platform assets can be diagnosed; to modify one, first copy it as a project-private asset. Existing proposals on shared assets can still be cancelled, and historical versions can still be rolled back manually under the original permissions.
- Replay only accepts flows that are not bound to a repository and consist of role and approval nodes. Scripts, commands, sub-SOPs, role lifecycle scripts, MR verification and node external credential mappings are all rejected. **Command acceptance gates (`mode: "command"`) may take part in replay only in a cloud non-privileged Docker sandbox (such as `generic-docker`)**, and when replay executes such a gate it automatically starts a temporary **`--network none`** offline container (`--cap-drop=ALL`, `--security-opt no-new-privileges`, only the replay workspace mounted, no business credentials injected). This keeps the gate command fully network-isolated without affecting the Agent nodes' own calls to the LLM API; `native`, privileged Docker, or remote execution machines are always rejected. The current workflow definition is checked, so old snapshots cannot be used to bypass this.
- Unsupported samples make the proposal fail before the improver is called; the sample is not silently dropped while claiming verification passed. Asset changes during candidate generation are still handled by the existing CAS / baseline checks.
- Replay resolves only model credentials and strips Git and deployment extension credentials, all MCPs and their config files; the automatic browser MCP is turned off. Execution machines must use a personal model key and cannot use local login credentials. Business runs and real canary releases keep their existing capabilities.
- Automatic background evolution tasks (periodic batch triggers, automatic trajectory detection, automatic reflective correction) **do not use the platform's shared CodeBuddy key by default** (allowed only when `AGENTFLOW_EVOLUTION_AUTO_ALLOW_SHARED_KEY=true` is set explicitly), so unattended tasks do not consume the shared quota. Daily and monthly RSI token budgets can be set per project (`PUT /api/evolution/budget`), and are pre-checked before automatic triggering.
- After 3 consecutive optimizations of a single SOP produce no effective gain, it automatically enters the `sleeping` state, with the sleep interval growing step by step **1 day → 3 days → 7 days → at most 14 days**. Users can wake it manually at any time via `POST /api/evolution/sops/{workflowId}/wake` or by turning the switch back on, which also resets the backoff count.
- The restrictions above close the external write channels known to the platform; when the network-isolation sandbox is not enabled, network egress isolation for arbitrary CLI commands is not provided, and tasks that need Git / MR replay remain out of scope for the first release.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/evolution/overview?projectId=…&days=14` | Overview, budget usage, asset health, SOP list and modifications in progress |
| PUT | `/api/evolution/budget?projectId=…` | Configure the project's daily/monthly RSI token budget `{dailyTokenLimit, monthlyTokenLimit}` |
| POST | `/api/evolution/sops/{workflowId}/wake` | Manually wake a sleeping SOP and reset the no-gain backoff count |
| POST | `/api/evolution/diagnose` | Check recent runs; body `{projectId, days}` |
| GET | `/api/evolution/findings?projectId=…` | Finding records |
| GET | `/api/evolution/findings/{id}/runs?cluster=…` | Original run evidence for a finding cluster |
| POST | `/api/evolution/findings/{id}/dismiss` | Dismiss a finding; body `{reason}` |
| POST | `/api/evolution/findings/{id}/snooze` | Snooze a finding; body `{days}` |
| GET | `/api/evolution/proposals?projectId=…` | Proposal list |
| POST | `/api/evolution/proposals` | Generate a candidate from `{findingId, model?}` or `{projectId, assetKind, assetId, model?}` |
| GET | `/api/evolution/proposals/{id}` | Candidate body, replay and observation results |
| GET | `/api/evolution/proposals/{id}/replays/{rid}/compare` | Node-by-node comparison of the original run and the replay |
| POST | `/api/evolution/proposals/{id}/approve` | `{mode:"canary",percent,minRuns,note?}` starts a canary; `{mode:"release",note?}` publishes |
| POST | `/api/evolution/proposals/{id}/canary/traffic` | `{percent}` adjusts the canary share of new runs (1–99) |
| POST | `/api/evolution/proposals/{id}/reject` | `{note?}` rejects the proposal or stops the canary |
| POST | `/api/evolution/queue/{id}/start` | After re-authorization, read the latest body, then generate and verify the next item |
| POST | `/api/evolution/queue/{id}/reject` | Cancel a queued item |
| GET | `/api/evolution/policies?projectId=…` | Autonomy policies |
| PUT | `/api/evolution/policies/{kind}/{id}` | `{level}` sets L0–L3 |
| GET | `/api/evolution/assets/{kind}/{id}/versions` | Body versions, current hash and drift status |
| POST | `/api/evolution/assets/{kind}/{id}/rollback` | `{version,note?}` manual rollback |
| GET | `/api/evolution/samples?projectId=…` | Pinned regression samples |
| POST | `/api/runs/{id}/feedback` | `{detail,nodeId?}` submits human feedback |
| POST / DELETE | `/api/runs/{id}/pin-sample` | `{note?}` pins / removes a regression sample |
| GET | `/api/runs/{id}/asset-pins` | Asset hashes and versions recorded when the run started |

`assetKind` / `kind` only support `agent` and `rule`. The generation endpoint returns `202` for a new proposal; `200` when the same finding already has a current proposal; and `202` with `{status:"queued",queueId,queue}` when the asset is occupied by another improvement. Generation, verification, canary and post-release observation for the same asset run serially, and the next item does not start automatically.

The overview adds `autoEnabled`, indicating whether the deployment has automatic evolution enabled. `readOnlyReason` in the health data indicates the asset is for diagnosis only. The frontend should disable inapplicable actions based on these two fields; the server enforces the same checks.

Unauthorized requests return `401/403`, missing resources return `404`, and unsupported asset scope, disabled automatic evolution, stale baselines or concurrent state conflicts return `409`. When the replay scope check happens inside the asynchronous candidate job, the error is recorded in the proposal's `error` and the status is `failed`.

## L3 and deployment

`AGENTFLOW_EVOLUTION_AUTO_ENABLED` is off by default. While it is off, the API rejects new L3 settings, and existing L3 policies do not automatically start canaries, publish or roll back; manual operations are still possible. Enabling it requires setting it to `true` consistently on all API / execution instances.

1. First stop generation and canary operations, wait for business runs to finish, and stop the old execution instances. Do not let an old version execute replays or canary runs for the new version.
2. If you trialled the old version of evolution before, first manually inspect and cancel current proposals / canaries on shared assets and finish their replay cleanup; keep the historical data.
3. On a fresh install, the incremental DDL can create missing tables; when creating tables manually, run `043_asset_evolution.sql` and then `045_evolution_asset_queue.sql`. The latter first outputs historical concurrency conflicts; if any records are found, handle them first, then perform the schema upgrade. If equivalent migrations already exist, data does not need to be changed again.
4. `044_product_delivery_review_rework.sql` is a standalone, manually executed data change: when the generic product delivery review fails, the flow returns to design, with at most two rework rounds. It does not run automatically and does not modify project SOP copies already adopted.
5. After all platform and Runner instances have been upgraded together, stay on L2 first and accept using project-private assets and repository-free document flows. If L3 is needed, enable it separately and explicitly.

Migrations are identified by full file name; 039–041 replace the evolution script numbers 027 / 029 / 033 used early on the development branch. Rolling back the binary does not drop the new tables or revert already published asset content; to revert a body, first roll it back manually in the evolution center.
