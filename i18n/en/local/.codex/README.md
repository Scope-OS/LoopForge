# Codex DevFlow usage guide

`.codex/` holds the native Codex devflow workflow assets. The Codex runtime reads only
this directory and does not depend on `.codebuddy/`.

## How to start

Trigger it in Codex in natural language or by skill name:

```text
$devflow-codex start <requirement description>
```

Equivalent examples:

```text
Run this requirement with devflow: ...
Execute with Codex devflow: ...
$devflow-codex status <task_slug>
$devflow-codex resume <task_slug>
$devflow-codex abort <task_slug>
```

Codex does not automatically register the repository's slash commands in the `/` menu, so trigger it by skill name
or in natural language.

## Runtime boundary

At runtime Codex devflow reads only the following local assets:

- `.codex/skills/devflow-codex/SKILL.md`
- `.codex/skills/superpowers/brainstorming/SKILL.md`
- `.codex/skills/knowledge-distillation/SKILL.md`
- `.codex/assets/devflow.defaults.yaml`
- `.codex/assets/workflow-state-template.json`
- `.codex/runtime/start-workflow.md`
- `.codex/runtime/workflow-state-spec.md`
- `.codex/agents/*.md`
- `.codex/rules/*.mdc`
- `.codex/checklists/*.md`

`.codebuddy/` is CodeBuddy's copy of the runtime assets. The two can keep the same flow contract, but during Codex
execution do not read `.codebuddy/` as a runtime source.

## Skill discovery entry points

Repository skills are exposed to Codex through `.agents/skills/`:

```text
.agents/skills/devflow-codex -> ../../.codex/skills/devflow-codex
.agents/skills/superpowers-brainstorming -> ../../.codex/skills/superpowers/brainstorming
.agents/skills/knowledge-distillation -> ../../.codex/skills/knowledge-distillation
```

If the current Codex session has not dynamically discovered newly added skills, the relevant agent documents fall back to
reading and running the local `.codex/skills/.../SKILL.md`.

## Workflow state

Every run creates:

```text
artifacts/{task_slug}/
  workflow-state.json
  workflow-summary.md
  01-requirement/
  02-design/
  03-code/
  04-e2e/
  05-knowledge/
  01-solo/
```

`workflow-state.json` is the only persistent hand-off state. It must be read before every stage starts and written back
after the stage completes. When a stage completes, update at least:

- The `stages.<stage>` fields you own
- `current_stage`
- `last_event`
- `next_target`
- `updated_at`

`current_stage` stays as the stage that just completed; the next routing step is expressed by `last_event` and
`next_target`.

## Stage routing

Small requirements take the solo path:

```text
PHASE-0 -> SOLO -> workflow_completed
```

Medium/large requirements take the multi-agent path:

```text
PHASE-0
  -> TASK-01 main requirement clarification
  -> TASK-02 architect technical design
  -> TASK-03 developer code implementation
  -> CODE-REVIEW code-reviewer code review
  -> TASK-04 test-engineer E2E verification
  -> TASK-05 knowledge-engineer knowledge capture
  -> leader final summary
  -> workflow_completed
```

TASK-02 and later must be dispatched through `multi_agent_v1.spawn_agent` when the tool is available. Only when the
spawn tool does not exist, or returns an unavailable/not found type of error, may the main thread degrade to inline execution,
and the reason must be recorded in `workflow-state.json.decisions[]`.

## Required Skills

- `devflow-codex`: the main workflow entry point.
- `superpowers:brainstorming`: TASK-01 requirement clarification for medium/large requirements.
- `knowledge-distillation`: TASK-05 reusable knowledge capture.

TASK-01 uses the DevFlow Override in the brainstorming skill and outputs to:

```text
artifacts/{task_slug}/01-requirement/requirement-report.md
```

TASK-01 for medium/large requirements must not be skipped automatically. Even if the requirement already looks clear enough, you must ask the user
one clarification or confirmation and wait for an explicit reply before writing `TASK-01_completed` and entering
TASK-02.

TASK-05 uses the DevFlow Override in the knowledge-distillation skill and outputs to:

```text
artifacts/knowledge/{task_slug}.md
```

## Checking status and resuming

Checking status is read-only and does not modify files:

```text
$devflow-codex status <task_slug>
```

Resuming reads `artifacts/{task_slug}/workflow-state.json`, keeps existing artifacts, and continues from
the most recent incomplete or failed stage:

```text
$devflow-codex resume <task_slug>
```

When resuming, do not delete existing artifacts and do not reset `task_slug`.

## Important rules

- Do not call CodeBuddy-specific primitives such as `team_create`, `send_message`,
  `team_delete`.
- Do not treat `.codebuddy/` as a Codex runtime source.
- Do not modify database migration files that have been applied and are immutable by project convention.
- TASK-03 must not write formal artifacts into `04-e2e/` or `05-knowledge/`.
- For medium/large requirements, do not skip TASK-01, and do not enter TASK-02 automatically on the grounds that "no further clarification is needed".
- If the knowledge-distillation instructions are unavailable, do not hand-write the TASK-05 knowledge capture and pass it off as passed;
  mark the stage failed and write `last_error`.
