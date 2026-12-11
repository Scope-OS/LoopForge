# Workflow contract

## Root directory and state

The full workflow uses `artifacts/<task-slug>/` in the current directory. `task-slug` may contain only letters, digits, dots, underscores and hyphens; if none is provided, generate one from the task first and show it to the user.

Use Python 3.8+ to run this Skill's bundled `scripts/workflow_state.py`; the script depends only on the standard library. In the commands below, `<PYTHON>` is preferably `python3`; use `python` only after confirming its version meets the requirement:

- Initialize: `<PYTHON> <SKILL_ROOT>/scripts/workflow_state.py init --project-root . --slug <slug> --size <small|medium|large> --mode <auto|manual> [--require-design-artifacts] [--execution-mode <isolated|single-context>] [--host-adapter <adapter-id>]`
- Prepare a stage: `prepare --state artifacts/<slug>/workflow-state.json --stage <stage>`
- Prepare and generate the stage prompt: `<PYTHON> <SKILL_ROOT>/scripts/workflow_state.py prepare --state ... --stage <stage> --emit-prompt [--request <user goal>] [--input <extra path>] [--profile <profile rule confirmed to apply>]`. This is a single call; run `build_stage_prompt.py` on its own only when resuming a stage that has already been prepared. Downstream prompts use the confirmed upstream artifacts as the hand-off and no longer re-embed the original request text; the original request is still used only for profile rule matching.
- Register the stage executor: `assign --state ... --stage <stage> --role <required-role> --executor-type <adapter-stage-executor> --executor-id <host-agent-id> --dispatch-tool <adapter-dispatch-tool> [--team-name <workflow-team>]` (not run for coordinator stages; a Team adapter must pass the team_name from the state)
- Register a read-only retrieval helper: `helper --state ... --stage <stage> --role <helper-role> --executor-type <adapter-research-executor> --executor-id <host-agent-id> --purpose <bounded-purpose> --dispatch-tool <adapter-dispatch-tool> [--team-name <workflow-team>]`
- Start a stage: `start --state artifacts/<slug>/workflow-state.json --stage <stage>`
- Finish a stage: `finish --state ... --stage <stage> --result <completed|failed|overflow>`
- User/manual gate approval: `approve --state ... --stage <stage> [--user-confirmed]`. REQUIREMENT must pass `--user-confirmed` after the user has explicitly confirmed the requirement report; the Agent must not infer confirmation on its own.
- Resume suggestion: `resume --project-root . --slug <slug> [--fresh-team]`; `resume --state ...` is also supported (returns the next action read-only, without re-initializing)
- Upgrade an old CodeBuddy state: `upgrade-team --state ...` (allowed only for policy v2 when no intermediate-stage Agent has been registered or executed yet; switches in place to Team v3)
- Change the Team owner: `rotate-team --state ...` (when resuming the Team topology, directly drops the old executor bindings, restores the old in-progress stage to pending and returns the new Team name)
- Check: `status|validate --state ...`

When the same slug already exists, `init` refuses to overwrite it; to resume a task, run `resume` on the existing state and continue with the returned action; re-running `init` is forbidden. For design-file tasks pass `--require-design-artifacts`. medium/large defaults to `isolated` and must choose the `--host-adapter` that matches the real lifecycle tools.

The Team topology's `team_name` is a run-instance identifier that the state machine allocates at initialization from the task slug and a random `run_id`. Callers may only use the full name returned by the state file; they must not rebuild the name from the slug alone or attach to a historical same-named Team. A new run of the same slug and an old Team must have different names.
When resuming in another CodeBuddy main session, use `resume --fresh-team`. The result gives a `delete_team_name`: delete that exact Team directly, without reading its configuration, members, inbox or status, then call `rotate-team` and create a new Team. When the state file does not exist, it returns `restart-required`; delete the returned old Team name and stop resuming, without trying again.

## Fixed routes

```text
small:  PHASE-0 -> SOLO -> SUMMARY
medium/large: PHASE-0 -> REQUIREMENT -> DESIGN -> IMPLEMENT -> REVIEW
              -> TEST -> [KNOWLEDGE] -> SUMMARY
```

`SOLO` must still complete planning, implementation, self-review and targeted testing; they are just merged into one stage. When the host supports sub-Agents, work may be delegated by responsibility; otherwise run it sequentially. After a stage has failed 2 times in total, automatic progression stops.

Size is judged by impact rather than lines of code: a single module, an expected 3 files or fewer, and no interface/data/architecture impact is small; cross-module or about 4–10 files is medium; a larger scope, or anything involving interfaces, data models, migrations, architecture or high-risk releases, is large. When `SOLO` finds the limit exceeded, it ends with `overflow` and upgrades to the medium route.

In both `auto` and `manual` mode, REQUIREMENT must wait for the user to confirm the requirement report, and no DESIGN Agent may be created before confirmation. Apart from that, `auto` progresses continuously; `manual` also sets an approval wait after DESIGN, REVIEW and TEST complete. A REVIEW failure returns to IMPLEMENT for fixes; failures in other stages retry the current stage.

## Artifact contract

```text
artifacts/<task-slug>/
├── workflow-state.json
├── 01-requirement/requirement-report.md
├── 02-design/tech-design.md
├── 02-design/execution-plan.md
├── 02-design/design-context/           # design-file tasks only
├── 03-code/change-report.md
├── 03-code/api-docs.md                  # when IMPLEMENT changes an API
├── 03-code/review-report.md
├── 04-test/test-report.md
├── 05-knowledge/knowledge-report.md
├── 01-solo/solo-report.md               # small route only
├── 01-solo/api-docs.md                   # when SOLO changes an API
└── workflow-summary.md
```

Each stage receives only the exact artifacts declared in the manifest. The prompt generator deterministically extracts the sections the current role needs from the verified artifacts as a condensed hand-off; Agents by default no longer open the full upstream text, and read the source files only when the hand-off is missing or contradictory.

[templates/manifest.json](../templates/manifest.json) is the single source of truth for fixed artifacts and conditional blueprints; the actual templates live in `templates/`. `prepare` copies only fixed artifacts and does not overwrite existing files. When an HTTP API changes, the executor generates `api-docs.md` at the fixed path from the `api-docs-*` blueprint in the manifest. Stage executors remove every `{{...}}`; any new artifact must be registered in the manifest.

The validators block missing contract sections, unfilled placeholders, empty content, too little content and key semantic errors; they add no extra gates for heading style or layout preferences.

## Stage gates

- `REQUIREMENT`: scope, out-of-scope items, acceptance criteria and open questions are clear; after content validation passes, present a summary to the user and enter the mandatory confirmation gate.
- `DESIGN`: the approach, affected files, risks, rollback and validation commands are clear; `finish` automatically runs the execution plan validation.
- `IMPLEMENT`: at most 3 planned tasks per batch; mark complete only after the batch's validation passes.
- `REVIEW`: zero blockers; otherwise return to `IMPLEMENT`. When the actual diff changes an HTTP API, missing API documentation or documentation inconsistent with the contract is a P1 blocker.
- `TEST`: reuse the project's existing test capabilities inventoried in DESIGN. If E2E tests already exist and the change falls within their coverage boundaries, add the corresponding cases; if not, do not force them in. Tests may be added, but production code must not be modified; distinguish failed, blocked and not-run.
- `KNOWLEDGE`: a conditional stage. After TEST, first judge the knowledge value; run it for new module/interface constraints, unexpected failure modes, diagnostic methods, compatibility/data/security/operations pitfalls or reusable recovery approaches. When there are only routine results, one-off processes, or knowledge already covered by existing documentation, skip with `decide-knowledge --decision skip --reason ...`. Do not decide by size.
- `SUMMARY`: `finish` automatically re-validates all completed stages and required artifacts in the actual route, without mixing the small and medium/large contracts.

Every `prepare` records a baseline for the required artifacts. `finish --result completed` accepts only artifacts created or changed after prepare; an old report cannot pass the gate directly.

External write operations still require the user's explicit authorization and cannot be triggered automatically by the state machine.
