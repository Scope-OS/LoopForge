---
description: Start the devflow multi-agent development workflow
argument-hint: [requirement title] | requirement description
allowed-tools: ["use_skill", "task", "team_create", "send_message", "read_file", "write_to_file", "search_content", "list_dir", "execute_command", "ask_followup_question", "codebase_search"]
---

# /start-devflow

## Usage
```
/start-devflow {requirement description}
/start-devflow Requirement title: {title}\nRequirement description: {description}
```

`TASK_ID` or `TASK_SLUG` can be passed in; when no TASK_ID is passed, the Main Agent generates one automatically in Phase 0.

## Main Agent actions (in strict order)

### Step 0: Clean up the Team with this task's name (safe cleanup) ⚠️

Before starting a new workflow, **clean up only a leftover team with the same name as this task**, so that other parallel tasks that are still running are not deleted by mistake:

1. Resolve this task's `TASK_SLUG` (from the arguments or generated in Phase 0)
2. Compute this run's team name: `multi-agents-devflow-${TASK_SLUG}`
3. Scan the `.codebuddy/teams/` directory and check whether a team directory **with the same name** exists
4. If a leftover team with the same name exists:
   - Try running `team_delete()` to clean up that specific team
   - If `team_delete()` fails, delete the `.codebuddy/teams/multi-agents-devflow-${TASK_SLUG}/` directory directly
5. Only continue with the following steps once the team with the same name is confirmed cleaned up

> ⛔ **Never clean up other teams**: several IDE instances or several CodeBuddy Code processes may be running different tasks at the same time, and each task has its own team.
> Only the team that exactly matches this run's `TASK_SLUG` may be cleaned up; no other team may be touched.

**Edge cases**:
- If the `.codebuddy/teams/` directory does not exist → skip this step
- If there are directories without the `multi-agents-devflow-` prefix → ignore them (not devflow teams)
- If there are other `multi-agents-devflow-{OTHER_SLUG}` directories → do not clean them up (they belong to other tasks)

### Step 1: Parse arguments + read configuration

1. **Parse arguments**: extract title (may be empty) + requirement (required; stop if empty) + TASK_ID (optional)
2. **Read configuration** (only `assets/devflow.defaults.yaml`; optionally `devflow.config.yaml`)

> ⛔ **Do not check that agent/skill files exist before starting**: these files are maintained by the framework and do not vanish on their own.
> Unnecessary read_file calls noticeably increase the latency of the first response.

### Step 2: Phase 0 initialization + size classification (run directly by the Main Agent)

The Main Agent completes Phase 0 itself, **without dispatching it to leader**:
1. Parse the requirement input and generate TASK_SLUG
2. Create the `artifacts_dir` directory skeleton
3. Score on 3 dimensions → decide `size_class`
4. Initialize `workflow-state.json`

### Step 2 (continued): Create the Team + pre-spawn roles by size_class

1. Create the team with `team_create(team_name="multi-agents-devflow-${TASK_SLUG}")`
2. Branch on the `size_class` decided in Phase 0, and pre-spawn the roles that mode needs within a single assistant message:
   - `small` → spawn 1 role: `solo-developer` (it does the final summary itself; do not spawn leader)
   - `medium / large` → spawn 6 roles: `architect` / `developer` / `code-reviewer` / `test-engineer` / `knowledge-engineer` / `leader` (do not spawn `solo-developer`)
   - Each role's prompt must inject `global_agent_rules` from `devflow.defaults.yaml`
   - Format: `"Stand by and listen for main to wake you.\n\n" + global_agent_rules`
   - `mode="bypassPermissions"`

> ⭐ `global_agent_rules` makes sure every agent knows explicitly: when done it must `send_message(recipient="main")`, and must never send to "leader" or any other member.
> After the Main Agent completes Phase 0 it continues directly, without waiting for leader.
> On `SOLO_overflow`, additionally spawn the 6 multi roles, then dispatch architect.

### Step 3: Requirement analysis + clarification (run directly by the Main Agent) ⭐⭐⭐

**Trigger**: `size_class ∈ {medium, large}` (small skips this step and goes straight to the Step 4 scheduling loop to dispatch solo-developer)

**Flow**:

#### 3.1 Autonomous AI requirement analysis
The Main Agent completes this on its own (no interaction with the user):
1. Read the project structure, the code of the relevant modules and the existing interface definitions
2. Identify the modules, services, database tables and upstream/downstream dependencies the requirement involves
3. Sort out technical constraints, compatibility requirements and architectural limits
4. Keep the analysis results in context as input to brainstorming

#### 3.2 Requirement clarification — brainstorming
The Main Agent calls `use_skill("brainstorming")`, injecting devflow context overrides:
- Write the artifact to `{artifacts_dir}/01-requirement/requirement-report.md` (⛔ never write to the default path)
- Skip calling writing-plans (task breakdown is owned by architect)
- The artifact contains: the AI requirement analysis results + the clarification Q&A + the converged conclusions + out-of-scope items

#### 3.3 Automatic hand-off
When done, go straight into the Step 4 scheduling loop and dispatch architect to run TASK-02.
(⛔ Do not show a planning summary and wait for user confirmation; the multi-turn brainstorming conversation has already confirmed things sufficiently)

### Step 4: Enter the scheduling loop

Wake team members with `send_message(recipient=<role>)`, driven by the Routing Table (SSOT: `devflow.defaults.yaml`):

| event | Action |
|-------|------|
| `size_class == small` | `send_message(recipient="solo-developer", ...)` wakes Solo |
| `size_class ∈ {medium, large}` | Step 3 runs requirement analysis + clarification (TASK-01) |
| `TASK-01_completed` | `send_message(recipient="architect", ...)` dispatches design directly (TASK-02) |
| `TASK-02_completed` | `send_message(recipient="developer", ...)` dispatches coding directly (TASK-03) |
| `TASK-02_failed` | `send_message(recipient="architect", ...)` retry |
| `TASK-03_completed` | `send_message(recipient="code-reviewer", ...)` dispatches code review directly (out-of-scope + acceptance pre-checks) |
| `TASK-03_failed` | `send_message(recipient="developer", ...)` retry |
| `CODE-REVIEW_passed` | `send_message(recipient="test-engineer", ...)` dispatches testing directly (TASK-04) |
| `CODE-REVIEW_failed` | `send_message(recipient="developer", ...)` sends it back for fixes (with the review comments) |
| `TASK-04_completed` | `send_message(recipient="knowledge-engineer", ...)` dispatches knowledge capture directly (TASK-05) |
| `TASK-04_failed` | `send_message(recipient="test-engineer", ...)` retry |
| `TASK-05_completed` | `send_message(recipient="leader", ...)` final summary |
| `TASK-05_failed` | `send_message(recipient="knowledge-engineer", ...)` retry |
| `SOLO_failed` | `send_message(recipient="solo-developer", ...)` retry |
| `SOLO_overflow` | The Main Agent reruns Phase 0 directly (forcing medium/large) → additionally spawns the 6 multi roles → dispatches architect |
| `workflow_completed` | Run cleanup (shutdown_request → team_delete) |

> ⚠️ There is no leader gate review: after each stage completes, it hands off directly to the next stage's role. leader only does the final summary at the end of the workflow.

The whole workflow hands off automatically; after brainstorming there are no more manual checkpoints.

After an interruption, continue with `/resume-devflow {TASK_SLUG}`.
