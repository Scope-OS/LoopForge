# Codex DevFlow startup protocol

The main Codex thread acts as the orchestrator and drives stage transitions through `workflow-state.json`.

## Step 0: Read the configuration

Read:

1. `.codex/assets/devflow.defaults.yaml`
2. `.codex/runtime/workflow-state-spec.md`
3. `.codex/rules/global.mdc`

Optionally read `.codex/workflows/devflow.md` for a recovery check. Never read
`.codebuddy/` at runtime as a source of the Codex workflow.

## Step 1: Workspace initialization

1. Generate `TASK_SLUG` from the requirement.
2. Create `artifacts/{TASK_SLUG}/`.
3. Create the stage directories:
   - `01-requirement/`
   - `02-design/`
   - `03-code/`
   - `04-e2e/`
   - `05-knowledge/`
   - `01-solo/`
4. Create `workflow-state.json` from `.codex/assets/workflow-state-template.json`.
5. Write `task_id`, `task_slug`, `workspace_root`, `artifacts_dir`, `created_at`, `updated_at`.

## Step 2: Phase 0

The main thread does this directly:

1. Parse the requirement title and description.
2. Scan the relevant code, protocols, documents and test entry points.
3. Determine `size_class` from the amount of code change, the number of affected modules and the risk level.
4. Save the Phase 0 result:
   - small: write `01-requirement/requirement-report.md`, recording the original requirement and a lightweight understanding, for solo-developer to use
   - medium/large: write only `01-requirement/phase0-scan.md`; do not create `requirement-report.md` early, so TASK-01 is not mistaken as completed
5. Update `workflow-state.json.last_event = "workflow_initialized"`.

## Step 3: Routing

- `small`: enter SOLO; the `solo-developer` rules complete implementation, verification and summary;
  the small path does not run TASK-01.
- `medium` / `large`: enter Step 3.5, where the main thread runs TASK-01 requirement analysis and clarification,
  then enter the TASK-02 technical design.
- If the user explicitly asks to "give the design first, don't change code", pause before TASK-02 or TASK-03 and wait for confirmation.

## Step 3.5: TASK-01 requirement analysis and clarification

The main Codex thread runs this directly; delegating it to a subagent is forbidden, because this stage needs a multi-turn conversation with the user.

0. Code research is delegated to a read-only explorer agent (results stay out of the main thread's context) ⚡⭐:
   - The main thread does **not** read/search the codebase at scale itself; instead it uses `multi_agent_v1.spawn_agent`
     to dispatch a read-only research agent of type explorer and only takes back a **≤500-word** structured summary as
     brainstorming input — so these one-off research results are not replayed across the 6+ later dispatches.
   - The research prompt must ask for four output sections: relevant modules and files; impact (modules/services/interfaces/database tables);
     technical constraints and risks; initial implementation directions (1–2).
   - Research constraints: ≤15 read/search calls in total; prefer semantic search; read only the key parts of a single file
     (≤200 lines); return only a summary; never send back large chunks of source code.
   - What must not be delegated is the multi-turn brainstorming conversation below; delegating the research is not restricted.
1. You must invoke or explicitly use the `superpowers:brainstorming` skill:
   - Prefer the `$superpowers:brainstorming` /
     `$superpowers-brainstorming` skill that Codex has already discovered.
   - If the skill was not injected into the current session, read
     `.codex/skills/superpowers/brainstorming/SKILL.md` and run its
     `DevFlow Override` in full.
   - medium/large must not skip TASK-01 directly, nor complete TASK-01 automatically on the grounds that "the requirement is already clear enough"
     or "no further clarification is needed".
2. Inject the devflow override constraints:
   - The output path is fixed as `artifacts/{TASK_SLUG}/01-requirement/requirement-report.md`
   - Do not write to `docs/superpowers/specs/`
   - Do not commit to git
   - Do not call `writing-plans`
   - The requirement report must contain the AI code/context analysis, the clarification Q&A, the converged conclusions, what is in scope,
     what is out of scope, success criteria, risks and open questions
3. Requirement clarification must proceed one question and one answer at a time. Even if the existing user input looks complete enough, you must
   ask the user one explicit clarification or confirmation:
   - When something is ambiguous, ask one specific clarifying question and wait for the user's answer.
   - When nothing is obviously ambiguous, restate the requirement boundaries, success criteria and out-of-scope items, and ask the user to confirm.
   - Before the user explicitly replies with confirmation, never write `TASK-01_completed` and never route to TASK-02.
4. After the user confirms, first write the clarification Q&A and the confirmed conclusions into requirement-report.md, then update
   `workflow-state.json`:
   - `current_stage = "TASK-01"`
   - `stages["TASK-01"].status = "completed"`
   - `stages["TASK-01"].artifact_path = "{artifacts_dir}/01-requirement/requirement-report.md"`
   - `last_event = "TASK-01_completed"`
   - `next_target = "architect"`
5. Then enter TASK-02 according to the routing table.

## Step 3.6: Context compaction checkpoint (mandatory before entering the dispatch loop) ⭐

The output of the code research summary + the multi-turn brainstorming conversation has been **fully persisted** to
`01-requirement/requirement-report.md`, so its detailed history in the main-thread session is of no further value to the later
dispatch loop. Compact proactively before entering Step 4 so the dispatch loop starts from a **lightweight, clean**
context, instead of one-off heavy contexts being replayed across 6+ dispatches.

Trigger: `config.multi.compact_after_brainstorming == true` (default true).

1. **If the runtime supports explicit compaction** (e.g. `/compact`) → run it, keeping only the [dispatch hand-off card] below.
2. **If not** → the main thread explicitly outputs and anchors the [dispatch hand-off card]; from then on the dispatch loop **relies only on
   it + workflow-state.json + requirement-report.md (reread as needed)**
   and no longer references the original research/conversation text.

```
[Dispatch hand-off card] (≤200 words; the only resident context the dispatch loop needs)
- task_id / task_slug / size_class
- artifacts_dir / workflow_state_path
- requirement_report: 01-requirement/requirement-report.md (all requirement details are here; downstream roles read it themselves)
- Current: last_event = "TASK-01_completed" / next_target = "architect"
```

> ⛔ Downstream roles already read the requirement details from `requirement-report.md`; the main thread does not need to keep
> the original brainstorming conversation.

## Step 4: Codex multi-agent dispatch

Role stages from TASK-02 onward must be dispatched through Codex `multi_agent_v1.spawn_agent`.
The main Codex thread is only responsible for preparing context, dispatching tasks, receiving results, merging artifacts and updating
`workflow-state.json`.

### 4.1 Dispatch rules

| Stage | Codex agent type | Role file | Artifacts |
|------|------------------|----------|------|
| TASK-02 | explorer | `.codex/agents/architect.md` | `02-design/tech-design.md`, `02-design/execution-plan.md` |
| TASK-03 | worker | `.codex/agents/developer.md` | `03-code/change-report.md`, `03-code/api-docs.md` |
| CODE-REVIEW | explorer | `.codex/agents/code-reviewer.md` | `03-code/code-review-report.md` |
| TASK-04 | explorer | `.codex/agents/test-engineer.md` | `04-e2e/test-report.md` |
| TASK-05 | explorer | `.codex/agents/knowledge-engineer.md` | `05-knowledge/knowledge-report.md` |
| final summary (medium/large only) | explorer | `.codex/agents/leader.md` | `workflow-summary.md` |

### 4.2 Required content of the dispatch prompt

When dispatching each agent, the main thread must include:

1. The path of the current `workflow-state.json`.
2. The current stage name and the target artifact paths.
3. A summary of the responsibilities in the corresponding `.codex/agents/<role>.md`.
4. The necessary `.codex/rules/` and checklists.
5. The collaboration constraint "you are not the only agent; do not revert or overwrite changes by other agents/the user".
6. For worker stages, an explicit statement of the file ownership boundaries.
7. The stage report format constraint: on completion, a **compact, structured report** (≤500 words) must be returned, containing
   `event`, `stage`, `status` (passed/failed/blocked/not-run), `next_target`,
   `artifact_paths` and a summary of the key constraints/decisions (1–3 items, referenced rather than inlined in full);
   never send back large chunks of source code or full tool logs.

### 4.3 State recording

After every successful `spawn_agent`, the main thread must append a record to
`workflow-state.json.decisions[]`:

```json
{
  "kind": "codex_agent_spawned",
  "stage": "TASK-02",
  "role": "architect",
  "agent_type": "explorer",
  "agent_id": "<spawn_agent returned id>"
}
```

### 4.4 Degradation rules

The main thread may run a stage inline only when `multi_agent_v1.spawn_agent` is not in the tool list, or calling it returns
a "tool unavailable / not found" type of error.
When degrading, you must write to `decisions[]`:

```json
{
  "kind": "codex_agent_spawn_unavailable",
  "stage": "TASK-02",
  "role": "architect",
  "reason": "multi_agent_v1.spawn_agent not available in this session"
}
```

### 4.5 Every stage follows the same protocol

1. Read `workflow-state.json` (only "read → change locally → write"; `decisions[]` only grows and
   gets bigger with every read, so after writing, do not keep the full JSON in context).
2. Write the current stage status as `in_progress`.
3. Dispatch the corresponding role with `spawn_agent`.
4. Wait for the agent to return its stage report.
5. Check that the artifacts exist and the paths are correct.
6. Write back the stage status, `last_event`, `next_target` and `updated_at`.
7. The main thread continues scheduling according to `.codex/assets/devflow.defaults.yaml.routing_table` combined with the
   `event` in the stage report; reread the full JSON to double-check only when the report does not match the state, when judging the failure
   retry count, or on interruption recovery.

## Step 5: Recovery

`$devflow-codex resume TASK_SLUG`:

1. Read `artifacts/{TASK_SLUG}/workflow-state.json`.
2. Determine the recovery point from `current_stage`, `last_event` and each stage's `status`.
3. Keep existing artifacts; do not reset `task_slug`.
4. Continue from the most recent incomplete stage.

## Step 6: Status

`$devflow-codex status TASK_SLUG`:

1. Read `workflow-state.json`.
2. Summarize the current stage, the most recent event, the next target, the artifacts produced and any blockers.
3. Do not modify files.

## Step 7: Completion

When the flow completes:

1. For medium/large, leader generates `workflow-summary.md`; small uses the summary already generated by solo-developer.
2. Update `summary.status = "completed"`.
3. Keep all intermediate artifacts and `workflow-state.json`.
4. Summarize the changes, verification, risks and follow-up suggestions for the user.
