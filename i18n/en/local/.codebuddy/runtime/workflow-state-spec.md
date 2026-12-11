# workflow-state.json persisted state specification

The only persisted channel for passing context between roles. Every role must read this document before starting.

## File location

- **Path**: `{ARTIFACTS_ROOT}/{TASK_SLUG}/workflow-state.json` (abbreviated `{WORKFLOW_STATE_PATH}`)
- **ARTIFACTS_ROOT**: `artifacts.root_dir` in `devflow.defaults.yaml` (default `{project_root}/artifacts`)
- **artifacts_dir**: `{ARTIFACTS_ROOT}/{TASK_SLUG}/` (⚠️ a separate subdirectory per requirement, following the G3 artifact isolation rule)
- **Lifecycle**: created by the Main Agent during Phase 0 initialization; kept for auditing after the workflow ends

## JSON Schema (v1.3)

```json
{
  "version": "1.3",
  "task_id": "", "task_slug": "",
  "run_mode": "auto", "runtime_mode": "ide",
  "size_class": "medium", "current_stage": "TASK-02",
  "last_event": null, "next_target": null,
  "workspace_root": "", "artifacts_dir": "",
  "created_at": "", "updated_at": "",
  "project_config": {
    "name": "", "default_branch": "master",
    "coding_standards": ""
  },
  "stages": {
    "SOLO":        { "status": "pending", "executor": "solo-developer", ... },
    "TASK-02":     { "status": "pending", "executor": "architect", ... },
    "TASK-03":     { "status": "pending", "executor": "developer", ... },
    "CODE-REVIEW": { "status": "pending", "executor": "code-reviewer", ... },
    "TASK-04":     { "status": "pending", "executor": "test-engineer", ... },
    "TASK-05":     { "status": "pending", "executor": "knowledge-engineer", ... }
  },
  "decisions": [],
  "summary": { "status": "not_started", "report_path": null, "completed_at": null }
}
```

Each stage contains: `status`, `executor`, `description`, `artifact_path`, `artifact_http`, `review_result`, `review_comment`, `retry_count`, `started_at`, `completed_at`, `self_check` (hard_gate/check_time/actor), `api_docs_path` (optional, TASK-03/SOLO stages, path of the API documentation), `api_docs_generated` (optional, bool).

> Note: v1.3 removed the TASK-01 stage (requirement analysis is merged into Main Agent Step 2.5) and added the CODE-REVIEW stage. Each stage routes directly to the next stage on completion (no leader artifact review). medium/large is summarized by the leader after TASK-05; small is summarized by solo-developer itself.

## Stage enumeration

| Stage | Executor | Description |
|------|--------|------|
| PHASE-0 | Main Agent | Initialization + size classification |
| SOLO | solo-developer | Single-agent end-to-end flow (small only) |
| TASK-02 | architect | Technical design + execution plan |
| TASK-03 | developer | Code implementation |
| CODE-REVIEW | code-reviewer | Code review |
| TASK-04 | test-engineer | Add and run the necessary tests using the project's existing setup |
| TASK-05 | knowledge-engineer | Knowledge capture |

## Top-level fields

| Field | Description |
|------|------|
| `version` | Schema version `"1.3"` |
| `task_id` | Requirement identifier |
| `task_slug` | `{title}_{YYYYMMDD_HHMM}`, immutable |
| `run_mode` | `"auto"` / `"manual"` |
| `runtime_mode` | `"ide"` (team-async mode), immutable |
| `size_class` | `"small"` / `"medium"` / `"large"`, written by the Main Agent in Phase 0, immutable |
| `current_stage` | Current stage |
| `last_event` | Most recent event (e.g. `"TASK-02_completed"`) |
| `next_target` | Name of the next target role |
| `last_error` | Most recent error message; the reason is written on send-back, set to `null` on pass |

## Status transitions

```
pending → in_progress → completed → passed / failed
pending → skipped (optional stages)
failed → in_progress (retry)
```

## Read/write permissions per role

> Principle: each role writes only the fields it owns; reads are unrestricted.

- **Main Agent**: initializes all top-level + Phase 0 fields + `current_stage` + `updated_at`
- **Leader**: final summary `decisions` (append) + `summary`
- **Each executing role**: its own stage's `status` / `artifact_*` / `self_check` / `completed_at`
- **code-reviewer**: the CODE-REVIEW stage's `status` / `review_result` / `review_comment` / `artifact_path`
- **Immutable fields**: `version` / `task_id` / `task_slug` / `runtime_mode` / `created_at`

## Operating rules

### Read (first step of every spawn)

`read_file` → parse the JSON → extract the needed fields

### Startup write (at stage start, immediately after the startup protocol)

After a role is woken up, has read the JSON and completed its startup protocol, it **immediately** writes these fields:

1. `read_file` to reread (make sure it is current)
2. **Get the current actual time**: `execute_command("date -u +%Y-%m-%dT%H:%M:%S%z")` → assign it to `now`
3. Update the fields: `stages[current stage].status = "in_progress"` + `stages[current stage].started_at = now` + `updated_at = now` + `current_stage = current stage`
4. `write_to_file` to write back the complete JSON

> ⚠️ `started_at` must be written when the stage **starts**, not postponed until the stage ends.

### Completion write (at stage end, the last step of the task)

1. `read_file` to reread (make sure it is current)
2. **Get the current actual time**: `execute_command("date -u +%Y-%m-%dT%H:%M:%S%z")` → assign it to `now`
3. Update your own fields in memory. ⚠️ All timestamp fields (`updated_at` / `completed_at` / `summary.completed_at`) **must use the `now` value obtained in step 2**; never reuse a previously read or cached time value
4. `write_to_file` to write back the complete JSON

### What to write

**When an executing role completes**: `status="completed"` + `artifact_path` + `completed_at=now` + `self_check` + `last_event="TASK-XX_completed"` + `next_target=<routing_table target>`

**When code-reviewer completes**: `status="completed"` + `review_result="passed|failed"` + `review_comment` + `artifact_path` + `completed_at=now` + `last_event="CODE-REVIEW_passed|failed"`

**When the Leader summarizes**: `summary.status="completed"` + `summary.report_path` + `summary.completed_at=now`

**When any role determines that it has failed** ⭐: `status="failed"` + `stages[current stage].retry_count = (previous value or 0) + 1` + `last_error=<failure reason>` + `completed_at=now` + `last_event="TASK-XX_failed"`. `retry_count` may only be incremented by the failing role itself in this step and must not be written by the Main Agent on its behalf; during its scheduling self-check the Main Agent only reads this value to decide between retrying and pausing (see the "Scheduling self-check" section), without modifying it.

## Initialization protocol

The Main Agent creates it from the template → fills in `task_id`/`task_slug`/`run_mode`/`runtime_mode`/`project_config` → Phase 0 3-dimension scoring writes `size_class` → `current_stage="PHASE-0"` → `last_event="workflow_initialized"`

## Resuming after interruption

Read the JSON → determine the resume point from `current_stage` + `status`:
- `pending` → spawn the executing role
- `in_progress` → if the artifact exists, move to the next stage; otherwise rerun
- `completed` → dispatch the next role according to routing_table
- `failed` → retry if retry_count<2, otherwise pause

## Error handling

- Role exception (JSON not written): retry if retry_count<2; pause if ≥2
- Corrupted JSON: restore from `.bak` or intervene manually
- Write conflicts: advance serially; reread before every write

## Forbidden

- ❌ Writing fields outside your permissions / skipping the JSON read or write / modifying decisions history / modifying immutable fields / deleting the JSON / size_class
