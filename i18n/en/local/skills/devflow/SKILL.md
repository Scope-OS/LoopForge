---
name: devflow
description: Use when the user explicitly asks for a structured, resumable, multi-stage software delivery workflow, or asks to continue an existing task with devflow. Covers task sizing, requirements, design, planning, implementation, design-file implementation, code review, testing, fixed artifact archiving, knowledge capture and preview deployment; works across different Agents, languages, frameworks and repositories. Ordinary one-off small changes, standalone Q&A or code operations that need no workflow orchestration should not trigger it automatically just because they are software development.
---

# DevFlow

## Required

1. Set the user's current directory as `PROJECT_ROOT`; do not search parent directories for a project or switch projects automatically. First read the host project's instructions, then run `python3 <SKILL_ROOT>/scripts/inspect_context.py .` to discover the project's actual conventions.
2. Read [rules/core.md](rules/core.md) before starting any stage. `rules/` is not loaded automatically by the host; `build_stage_prompt.py` deterministically injects the core rules, the current stage's rules and the profile rules matched by project evidence, according to [rules/manifest.json](rules/manifest.json).
3. For the full workflow, read [references/workflow-contract.md](references/workflow-contract.md). For medium/large, also read [references/agent-execution.md](references/agent-execution.md) and [references/runtime-core.md](references/runtime-core.md), and load exactly one matching `adapters/` implementation.
4. For each stage, prefer `workflow_state.py prepare ... --emit-prompt` to prepare templates and generate the prompt in one call, then run `start → finish`; call `build_stage_prompt.py` on its own only for a resumed state that has already been prepared. REQUIREMENT and SUMMARY are executed by the coordinator in the current context and do not create stage Agents; for the other route stages in isolated mode, add `spawn → assign` after the prompt and before start. Only `assign` after the host has actually returned an executor ID, and register the `executor_type` the adapter requires.
5. REQUIREMENT invokes `$devflow-clarify-requirements` to complete the evidence analysis, user interaction and requirement report. After the report passes content validation, present a summary to the user and wait for explicit confirmation; only after confirmation may you run `approve --stage REQUIREMENT --user-confirmed` and enter DESIGN. DESIGN and the later isolated stages read only the upstream artifacts allowed by the manifest and the evidence currently needed; the coordinator must not write them on their behalf.

The scripts depend only on the Python 3.8+ standard library. When Python is unavailable, read [references/manual-runtime.md](references/manual-runtime.md) and apply the equivalent gates; do not skip them.

## Read as needed

- Frontend, backend, Go, SQL and design-file profile rules are selected automatically by the stage Prompt; when the classification is unclear but the user or project has confirmed it, add one explicitly with `build_stage_prompt.py --profile <id>`.
- Review, test and knowledge-capture rules are injected automatically per stage; the rule entry point is [references/quality.md](references/quality.md).
- When the user explicitly asks for a preview or deployment: [references/preview-deploy.md](references/preview-deploy.md)

When you cannot classify, check the project evidence first; do not inject every profile rule because it "might be relevant". Mixed projects can combine several profiles.

## Non-negotiable

- `agents/manifest.json` is the single source of truth for logical roles, responsibilities and upstream stages; `templates/manifest.json` is the single source of truth for artifacts. Adapters only map a small number of host executors and must not copy the list of logical roles.
- `prepare` only generates missing templates and records a baseline; it does not overwrite existing artifacts. Stage executors fill in the templates and remove every `{{...}}`; do not rework them repeatedly over heading wording or layout.
- For medium/large, REQUIREMENT and SUMMARY are executed by the coordinator; DESIGN, IMPLEMENT, REVIEW and TEST each use an independent Agent. KNOWLEDGE is a conditional stage: create an Agent only when there is new reusable knowledge; otherwise record the basis with `decide-knowledge --decision skip --reason ...` and skip it; do not decide by size across the board. A `single-context` degradation with a concrete reason is allowed only when the host really does not support it.
- The REQUIREMENT user confirmation gate cannot be skipped in either `auto` or `manual` mode; without the user's explicit confirmation, no DESIGN executor may be created.
- Protect the user's existing changes; do not automatically stash, commit, push, deploy or perform any other unauthorized external write operation.
- Declare completion only on the basis of real commands, observations and artifacts, clearly distinguishing passed, failed, blocked and not-run.
