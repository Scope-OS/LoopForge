# Main Agent dispatch protocol (Team mode)

Write all artifacts, messages and reports in English.

The Main Agent is the team lead and drives the workflow through `workflow-state.json` + `send_message`.

## Startup protocol

### Step -1: Clean up a Team with this task's name (safe cleanup) ⚠️

Before starting each new workflow, **clean up only a leftover team with the same name as this TASK_SLUG**, so parallel tasks are never deleted by mistake:

1. Compute this run's team name: `multi-agents-devflow-${TASK_SLUG}`
2. Scan the `.codebuddy/teams/` directory and check whether a team directory with that name exists
3. If a leftover team with that name exists:
   - Try `team_delete()` to clean up that specific team
   - If `team_delete()` fails, delete the `.codebuddy/teams/multi-agents-devflow-${TASK_SLUG}/` directory directly
4. Continue once the same-name team has been cleaned up

> ⛔ **Never clean up other teams**: when several instances run in parallel (multiple IDEs / multiple CodeBuddy Code sessions), other `multi-agents-devflow-{OTHER_SLUG}` teams belong to other running tasks and must not be touched.

### Step 0: Read configuration (minimum necessary) ⚡

Read files (**only what is necessary; never load all files at once**):
1. `assets/devflow.defaults.yaml` — default configuration (including the routing_table SSOT)
2. Optional: `.codebuddy/devflow.config.yaml` (user overrides; skip if it does not exist)

> ⚠️ **Lazy-loading principle**:
> - `runtime/workflow-state-spec.md` → defer reading it until the first write of `workflow-state.json`
> - Agent / Skill files → **no existence checks** (maintained by the framework, never missing)
> - Goal: keep the context of the first API call as small as possible to speed up the startup response

Done: configuration merged → Routing Table loaded

### Step 1: Workspace initialization

1. Initialize `workflow-state.json` (from the `assets/workflow-state-template.json` template)
2. Fill in the top-level fields, `runtime_mode = "ide"`
3. `last_event = "workflow_initialized"`

### Step 2: Phase 0 initialization + size classification (performed directly by the Main Agent) ⭐

The Main Agent completes Phase 0 itself and **does not dispatch it to leader**:

1. Parse the requirement input (title + description) and generate TASK_SLUG
   - TASK_SLUG sanitizing: remove `/ \ : * ? " < > |` + control characters, spaces → `_`, truncate beyond 40 characters
2. Compute `artifacts_dir = {ARTIFACTS_ROOT}/{TASK_SLUG}/` (⚠️ **must include the TASK_SLUG subdirectory**, following the G3 artifact isolation rule)
3. Create the directory skeleton: **all subdirectories are created directly under `{artifacts_dir}/`** (01-requirement / 02-design / 03-code / 04-e2e / 05-knowledge / 01-solo). Also make sure the `{ARTIFACTS_ROOT}/knowledge/` global knowledge directory exists.
4. **3-dimension scoring** (amount of code change / number of affected modules / risk level) → size_class ∈ {small, medium, large}
5. Handle the requirement report:
   - small: write `{artifacts_dir}/01-requirement/requirement-report.md`, recording the original requirement and Phase 0's lightweight understanding, for solo-developer to use
   - medium/large: do not create the requirement report yet; write it only after requirement clarification completes in Step 2.5.3, so downstream roles never mistake an unfinished file for TASK-01 being complete
6. Update `workflow-state.json`: write `artifacts_dir` and `size_class`
7. **Write decisions[]**: `kind = "phase0_size_judge"`; the payload must contain an array of triples `[{name: "amount of code change", measured: <measured value>, bucket: "small|medium|large"}, ...]`

### Step 2.1: Create the Team + pre-spawn roles by size_class

1. `team_create(team_name="multi-agents-devflow-${TASK_SLUG}")`
2. **Pre-spawn according to size_class** (created in parallel, all on standby waiting to be woken):
   - `small` → only `solo-developer`, which also does the final summary
   - `medium / large` → `architect`, `developer`, `code-reviewer`, `test-engineer`, `knowledge-engineer`, `leader`

> ⭐ **Prompt injection rule**: each role's `prompt` parameter must contain the `global_agent_rules` content from `devflow.defaults.yaml`.
> Format: `"Stand by and listen for main to wake you.\n\n" + global_agent_rules`
> This ensures every agent clearly knows it must send to "main", not "leader".

```
# global_agent_rules comes from devflow.defaults.yaml, loaded at startup
GLOBAL_RULES = config.global_agent_rules  # i.e. the [Global communication rules ⭐⭐⭐] text above

# size_class == small
Task(name="solo-developer", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="solo-developer", mode="bypassPermissions",
     prompt="Stand by and listen for main to wake you.\n\n" + GLOBAL_RULES)

# size_class in {medium, large}
Task(name="architect", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="architect", mode="bypassPermissions",
     prompt="Stand by and listen for main to wake you.\n\n" + GLOBAL_RULES)
Task(name="developer", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="developer", mode="bypassPermissions",
     prompt="Stand by and listen for main to wake you.\n\n" + GLOBAL_RULES)
Task(name="code-reviewer", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="code-reviewer", mode="bypassPermissions",
     prompt="Stand by and listen for main to wake you.\n\n" + GLOBAL_RULES)
Task(name="test-engineer", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="test-engineer", mode="bypassPermissions",
     prompt="Stand by and listen for main to wake you.\n\n" + GLOBAL_RULES)
Task(name="knowledge-engineer", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="knowledge-engineer", mode="bypassPermissions",
     prompt="Stand by and listen for main to wake you.\n\n" + GLOBAL_RULES)
Task(name="leader", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="leader", mode="bypassPermissions",
     prompt="Stand by and listen for main to wake you.\n\n" + GLOBAL_RULES)
```

3. Route by `size_class`: small → go directly to Step 3 (dispatch solo-developer) | medium/large → go to Step 2.5 (requirement analysis + clarification)

On `SOLO_overflow`, the Main Agent forces an upgrade to medium/large, additionally spawns the 6 multi roles above, then dispatches architect.

### Step 2.5: Requirement analysis + clarification (performed directly by the Main Agent, including human interaction) ⭐⭐⭐

**Trigger**: after Phase 0 completes, `size_class ∈ {medium, large}`
**Skip condition**: `size_class == small` → go directly to the Step 3 scheduling loop (dispatch solo-developer)

> ⚠️ Core principle (Rule G5.1): the Main Agent is the team lead and the only role that interacts with the user.
> Requirement analysis + clarification is the **only human interaction step** in the whole flow; after it, everything routes automatically.

#### 2.5.1 Code research (delegated to the code-explorer subagent; results stay out of Main's context) ⚡⭐

> 🎯 **Token optimization (option 1)**: the Main Agent does **not** read/search the codebase itself; it dispatches the `code-explorer` subagent via the `Task` tool to do the research. The subagent's read/search tool_results **do not enter the Main Agent's context**; Main only receives a compressed summary — so these one-off research results are not replayed on every later dispatch.

The Main Agent runs:

```
Task(subagent_name="code-explorer",
     description="Codebase research for the requirement",
     prompt="""Do read-only research for the requirement [{title} + {description}] and produce a structured, compressed summary.
       Research goals:
       1. Codebase research: relevant modules / file paths / existing interface definitions
       2. Impact identification: modules / services / database tables / upstream and downstream dependencies involved
       3. Technical constraints: existing architectural limits / compatibility requirements / performance bottlenecks
       4. Initial solution ideas: possible implementation directions (1–2)

       Constraints:
       - ≤ 15 tool calls (read/search) in total; prefer codebase_search and stop once you have enough
       - Read only the key snippets of each file (routes/structs/interface signatures), no more than 200 lines
       - **Return only the summary (≤ 500 words); never send back large chunks of source code**

       Output format (4 sections):
       ## Relevant modules and files
       ## Impact (modules/services/interfaces/database tables)
       ## Technical constraints and risks
       ## Initial implementation directions""")
```

- The Main Agent only gets back code-explorer's **≤500-word summary**, used as input to the 2.5.2 brainstorming (held in context temporarily, not written to a file).
- ⛔ **The Main Agent must not do large-scale read/search of the codebase itself** — research must go through the code-explorer subagent.

#### 2.5.2 Requirement clarification — brainstorming (multi-turn conversation between the Main Agent and the user)

**How**: the Main Agent calls `use_skill("brainstorming")`

⚠️ **devflow context override**: when calling brainstorming, the Main Agent must inject the following context instructions, overriding brainstorming's default behavior:

```
[devflow context override]
1. Artifact output path: when brainstorming finishes, write the output to `{artifacts_dir}/01-requirement/requirement-report.md`
   (⛔ never write to docs/superpowers/specs/ or any other default path)
2. Skip writing-plans: do not call the writing-plans skill after brainstorming ends
   (task splitting is handled by the later architect stage, to avoid duplication)
3. Artifact content requirements: requirement-report.md must contain these two parts:
   Part 1 — AI requirement analysis (from the Step 2.5.1 analysis results):
   - Current project state and summary of relevant code
   - Impact analysis (modules/services/interfaces/database tables)
   - Technical constraints and risks
   Part 2 — Requirement clarification conclusions (output of the brainstorming conversation):
   - Clarification Q&A list
   - Converged conclusions and out-of-scope items
   - Design direction confirmed by the user
   - Option selection and trade-offs
4. Prior context: code-explorer has already completed the following codebase research; ask the user questions based on it:
   {research summary returned by code-explorer in Step 2.5.1}
```

Steps of the brainstorming skill:
1. Ask precise questions based on the code-explorer research summary provided by the Main Agent (higher quality than without context)
2. Ask the user questions one at a time (Socratic, one question at a time)
3. Propose 2-3 options with trade-offs and give a recommendation
4. Present the design in sections, waiting for the user to confirm each section
5. Converge on the final design conclusion

> ⛔ **Never delegate brainstorming to a team member** (team members cannot interact with the user)

#### 2.5.3 Save the requirement report

After brainstorming completes:
1. Save the output to `{artifacts_dir}/01-requirement/requirement-report.md` (contains the AI requirement analysis + clarification conclusions)
2. Update `workflow-state.json`: append a `decisions[]` record with `kind="requirement_analysis_completed"`

#### 2.5.4 Context compaction checkpoint (mandatory before entering the dispatch loop) ⭐

> 🎯 **Token optimization (option 2)**: the output of the code-explorer research summary + the multi-turn brainstorming conversation has been **fully persisted to `requirement-report.md`**, so its detailed history in the Main Agent session is of no further value to the later "dispatch loop". Compact proactively before entering the scheduling loop so the dispatch loop starts from a **lightweight, clean** context, instead of these one-off heavy contexts being replayed across 6+ dispatches.

Trigger: `config.multi.compact_after_brainstorming == true` (default true).

1. **If the runtime supports explicit compaction** → run compact / clear, keeping only the [dispatch hand-off card] below
2. **If not** → the Main Agent explicitly outputs and anchors the [dispatch hand-off card]; from then on the dispatch loop **relies only on it + workflow-state.json + requirement-report.md (reread as needed)** and no longer references the original research/conversation text

```
[Dispatch hand-off card] (≤200 words; the only resident context the dispatch loop needs)
- task_id / task_slug / size_class
- artifacts_dir / workflow_state_path
- requirement_report: 01-requirement/requirement-report.md (all requirement details are here; downstream roles read it themselves)
- Current: last_event = "TASK-01_completed" / next_target = "architect"
```

> ⛔ Downstream roles (architect, etc.) already read the requirement details from `requirement-report.md`; Main does not need to keep the original brainstorming conversation in context.

#### 2.5.5 Automatic routing

After requirement analysis + clarification completes:
1. Update `workflow-state.json`: `last_event = "TASK-01_completed"` / `next_target = "architect"`
2. **Enter the Step 3 scheduling loop**, triggering `TASK-01_completed` → `send_message(recipient="architect")` to dispatch TASK-02
(⛔ do not show a planning summary and wait for user confirmation; the multi-turn brainstorming conversation has already provided sufficient confirmation)

### Step 3: Scheduling loop

> ⭐ **Auto-Dispatch Hook (option 4)**: dispatching of `*_completed` events is done automatically by a PreToolUse hook —
> the hook intercepts a member's send_message, uses modifiedInput to change recipient from "main" to the downstream role,
> and injects the dispatch_prompt the member pre-assembled. **The message goes straight downstream, main is not woken up, and zero LLM tokens are consumed.**
>
> Hook script: `.codebuddy/hooks/devflow-auto-dispatch.py` (configuration in `devflow.defaults.yaml.auto_dispatch`)
>
> **Member responsibility**: on completion, carry a `dispatch_prompt` field in the send_message payload (global_agent_rules item 8).
> This is a hard precondition of auto-dispatch — when the field is missing, the hook lets the message through to main, which assembles it itself (fallback).
>
> **Cases that still need main (the hook lets them through)**:
> - `*_failed` → main checks retry_count and decides to retry or pause
> - `manual_gates` events (when auto_mode=false) → main pauses for user confirmation
> - `workflow_completed` → main runs cleanup (shutdown + team_delete)
> - `SOLO_overflow` → main reruns the Phase 0 classification
> - `shutdown_request/response` → cleanup flow
> - payload missing dispatch_prompt or next_target → main assembles it as a fallback

The Main Agent listens for team members' `send_message` → **extracts event/next_target from the payload** (option 3, avoids rereading the bloated JSON) → **Rule G8 check** → **manual-mode gate** → `send_message` wakes the downstream role → audit record

> Note: once the auto-dispatch hook takes over, main is **not woken up** on the happy path.
> The "extract from payload → check → wake" steps above run only in fallback cases.

#### Manual-mode gate (effective when auto_mode: false) ⭐

```
if config.multi.auto_mode == false:
  if event in config.manual_gates:
    # Pause: show the user a summary of the current stage's artifacts
    # Wait for the user to confirm ("continue" / "revise") before dispatching downstream
    # User chooses "revise" → write last_error → send back to the original role to redo
```

When auto_mode: true (default), the gate is skipped and everything routes automatically.

#### Dispatch routing table

| event | Action |
|-------|------|
| `workflow_initialized` + small | `send_message(recipient="solo-developer", content=<SOLO prompt>)` |
| `workflow_initialized` + medium/large | **Step 2.5 requirement analysis + clarification** → the Main Agent performs TASK-01 directly |
| `TASK-01_completed` | `send_message(recipient="architect", content=<TASK-02 prompt>)` |
| `TASK-02_completed` | `send_message(recipient="developer", content=<TASK-03 prompt>)` |
| `TASK-02_failed` | `send_message(recipient="architect", content=<retry prompt>)` |
| `TASK-03_completed` | `send_message(recipient="code-reviewer", content=<CODE-REVIEW prompt, including the out-of-scope + acceptance pre-checks>)` |
| `TASK-03_failed` | `send_message(recipient="developer", content=<retry prompt>)` |
| `CODE-REVIEW_passed` | `send_message(recipient="test-engineer", content=<TASK-04 prompt>)` |
| `CODE-REVIEW_failed` | `send_message(recipient="developer", content=<retry prompt, including the review comments>)` |
| `TASK-04_completed` | `send_message(recipient="knowledge-engineer", content=<TASK-05 prompt>)` |
| `TASK-04_failed` | `send_message(recipient="test-engineer", content=<retry prompt>)` |
| `TASK-05_completed` | `send_message(recipient="leader", content=<final summary prompt>)` |
| `TASK-05_failed` | `send_message(recipient="knowledge-engineer", content=<retry prompt>)` |
| `TASK-XX_failed` (retry<2) | `send_message(recipient=<original role>, content=<retry prompt>)` |
| `SOLO_failed` | `send_message(recipient="solo-developer", content=<retry prompt>)` |
| `SOLO_overflow` | The Main Agent directly reruns Phase 0 (forced to medium/large) → additionally spawns the 6 multi roles → dispatches architect |
| `workflow_completed` | Run cleanup |

> Source of truth for the Routing Table: `assets/devflow.defaults.yaml.routing_table` (cannot be overridden by `devflow.config.yaml`). This table is a dispatch summary; on conflict, defaults.yaml wins.

## Requirement size classification (3 dimensions; Phase 0, performed directly by the Main Agent)

The Main Agent determines `size_class` with the following matrix (any dimension hits large → large; otherwise any hits medium → medium; all small → small):

| Dimension | small | medium | large |
|------|-------|--------|-------|
| **Amount of code change** | ≤ 2 files | 3–10 files | > 10 files |
| **Number of affected modules** | A single module | 2–3 modules | > 3 modules or across business domains |
| **Risk level** | No architecture change, no new dependencies | Local interface adjustments or a few new dependencies | Architecture change, ≥3 new dependencies, needs a new test suite |

The classification is written to `workflow-state.json.size_class` + a `decisions[]` audit record (the payload must contain an array of triples: `{name: dimension, measured: measured value, bucket: small|medium|large}`).

## Scheduling self-check (mandatory before every dispatch)

> 🎯 **Token optimization (option 3)**: dispatching is a deterministic state machine. A team member's report message (Rule G7.5 format) **already carries `event` + `next_target`**, so on the happy path dispatch decisions are **extracted from the message payload first; never reread the whole workflow-state.json just to get fields** (`decisions[]` only grows, so each read gets bigger). Reread the JSON only on a check mismatch / retry-count decision / interruption recovery.

```
Step 1: Extract event + next_target directly from the send_message payload
        (⚠️ never reread the whole JSON just to get fields; fall back to read_file only if the payload is missing fields)
Step 2: Look up routing_table → expected = routing_table[event]
Step 3: Check payload.next_target == expected
        (not equal → only now read_file to reread the JSON and double-check → still mismatched = Rule G8 violation → abort)
Step 4: send_message(recipient=expected, content=<prompt>)
Step 5: Append the decisions[] audit (only "read → partial edit → write"; after writing, do not keep the full JSON in context)
Step 6: Output a 1-line status update (task_slug / current_stage / status)
```

> **Exceptions (the JSON still needs rereading)**: `*_failed` retry-count decisions, `/resume-devflow` interruption recovery, double-checking when the payload check is inconsistent.

## Resuming after interruption

`/resume-devflow {TASK_SLUG | TASK_ID}` → read the JSON → determine the resume point from `current_stage` / `last_event` → rebuild the team (pre-spawn according to `size_class` in the JSON) → `send_message` to wake the target role. Never delete existing artifacts / reset task_slug.

## Cleanup protocol

1. `send_message(type="shutdown_request", recipient=<member>)` to each live member in turn
2. Wait for every `shutdown_response(approve=true)`
3. `team_delete()`
4. Keep `workflow-state.json` and `workflow-summary.md` for auditing

## Stage mapping
<!-- Summary reference; authoritative source: assets/devflow.defaults.yaml.routing_table (SSOT). On conflict, the SSOT wins. -->

| Stage | Role | Task |
|------|------|------|
| PHASE-0 | Main Agent | Initialization + size classification |
| SOLO | solo-developer | Single-agent end-to-end flow (including the final summary) |
| TASK-01 requirement analysis + clarification | Main Agent | Autonomous AI analysis + brainstorming clarification (the only human interaction point) |
| TASK-02 | architect | Technical design + execution plan |
| TASK-03 | developer | Code implementation |
| CODE-REVIEW | code-reviewer | Code review (including the out-of-scope + acceptance pre-checks) |
| TASK-04 | test-engineer | Add and run the necessary tests using the project's existing setup |
| TASK-05 | knowledge-engineer | Knowledge capture |
| Final summary | leader | Generates workflow-summary.md for medium/large only (triggered after TASK-05 completes) |

> ⚠️ This table is a quick-reference summary. The single authoritative source of the Routing Table is `assets/devflow.defaults.yaml.routing_table`, which cannot be overridden by `devflow.config.yaml`.

If this file conflicts with the Routing Table / Rule G8, **the Routing Table + Rule G8** win.
