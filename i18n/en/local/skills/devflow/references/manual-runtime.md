# Runtime fallback

Read this only when Python or script execution is unavailable. Use the host's file read/write and Git capabilities to run the same workflow as the scripts.

## State operations

Before initializing, confirm that `artifacts/<slug>/` does not exist; if it exists, do not overwrite it — resume the old task or choose another slug. Copy [workflow-state.json](../templates/workflow-state.json) to `artifacts/<slug>/workflow-state.json` and fill in the time, current directory, size, mode and the matching route from [workflow.json](../config/workflow.json); mark stages not in the route as `skipped`. For design-file tasks, set `requires_design_artifacts` to `true`. For medium/large, set `execution_mode` to `isolated` and choose `host_adapter` per [runtime-core.md](runtime-core.md); set it to `single-context` only when the host cannot create independent Agents, and record `fallback_reason` and show it to the user. Create the directories in the artifact contract.

Before every state change, copy the file to `workflow-state.json.bak`, then write the new JSON in full:

1. `prepare`: allowed only when `stage == next_stage`, nothing is awaiting approval and the stage is `pending|failed`. First record the hashes of the required artifacts, then copy the missing templates and record `prepared_at`; do not overwrite existing artifacts.
2. `assign`: REQUIREMENT and SUMMARY directly register the coordinator's identity and do not create or assign a stage Agent; other isolated stages create a new Agent after prepare and register the fixed logical role, the adapter executor type, the topology and the executor ID returned by the host. A Team adapter must also register the same `team_name` from the state; the same applies to read-only retrieval Agents. Passing off a plain subagent as a Team member is forbidden, as is using the reviewer for research before REVIEW.
3. `start`: must already be prepared; isolated mode also requires a valid assign. Change to `in_progress` and record the event and time.
4. `completed`: confirm that the required artifacts are new or changed relative to the prepare baseline, then check for unfilled placeholders, empty content and key semantics; design-file tasks additionally check the design context; once passed, move to the next stage.
5. `failed`: increment the failure count and clear the prepare baseline; on reaching 2, change to `blocked`. A REVIEW failure returns to IMPLEMENT; other stages retry themselves.
6. `overflow`: available only for SOLO; upgrade to the medium isolated route and set the next stage to REQUIREMENT.
7. `manual`: wait for user approval after DESIGN, REVIEW and TEST complete.
8. Before SUMMARY completes, re-check all completed stages and artifacts; only once they pass, mark the workflow `completed`.

## Manual checks

- Plan: Scope, Tasks, Validation and Risks/Rollback all have non-empty content; Scope contains explicit files/directories; every task has a target file; Validation contains executable commands.
- Design: overview, components and at least one section are all non-empty; each section covers layout, content and validation; evidence has at least one image or PDF.
- Reports: check against the template for unfilled placeholders, empty bodies, too little content and key semantics; differences in heading wording are not failures.
- Git preflight: confirm the current directory, repository root, branch, working tree status and remote; do not clean a dirty working tree automatically.

When any check cannot be completed reliably, mark the stage blocked; do not assume it passed.
