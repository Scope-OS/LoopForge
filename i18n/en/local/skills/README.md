# DevFlow Skills

This directory provides a portable software delivery workflow:

- `devflow/`: task sizing, requirement clarification, design, planning, implementation, review, testing, knowledge capture and summary.
- `devflow-clarify-requirements/`: the clarification Skill used in the requirement stage, invoked by the main coordinating Agent in the current session.

The scripts depend only on the Python 3.8+ standard library. Currently supported: CodeBuddy, Codex, Cursor, Claude Code, Pi, DeepSeek Harness and Hermes Agent.

## Flow

```text
small:  SOLO → SUMMARY

medium / large:
REQUIREMENT → DESIGN → IMPLEMENT → REVIEW → TEST → [KNOWLEDGE] → SUMMARY
```

- REQUIREMENT: the main Agent researches, asks the user and fills in the requirement report; it does not create a requirement-analysis Agent. After the report passes validation, the user must explicitly confirm it before the workflow can enter DESIGN.
- DESIGN, IMPLEMENT, REVIEW, TEST: each stage creates a new, independent Agent. DESIGN inventories the project's existing test capabilities once; TEST may add tests and fixtures but must not modify production code. If the project already has E2E tests and the change falls within their coverage boundaries, they must be updated in step; if there is no E2E, the workflow does not force it in.
- KNOWLEDGE: a conditional stage. An Agent is created when new reusable constraints, pitfalls, diagnostics or fallback knowledge not yet covered by the project's documentation emerged; when there are only routine results or already-known knowledge, record the reason and skip.
- SUMMARY: the main Agent summarizes the verified artifacts; it does not create a leader/summarizer Agent.
- Code or knowledge retrieval may use an independent read-only helper, but the reviewer may only be used for the formal REVIEW.

Workflow artifacts are written to the project's `artifacts/<task-slug>/`, and the state is kept in `workflow-state.json`.

## Installation

The recommended way is the unified CLI provided by LoopForge Local. Run the following from-source install commands at the repository root; the Portable edition uses its own `skills` command group:

```bash
pipx install ./local
loopforge skills install codebuddy
loopforge skills install codex
loopforge skills install cursor
loopforge skills install claude
loopforge skills install hermes
```

Hermes Agent uses the project-level `.hermes/skills/`. After installing, run
`hermes skills trust .` at the project root, then use `/devflow <software delivery request>`. Hermes's medium/large
stages create independent sub-Agents through the public `delegate_task` tool; when that tool is missing, the reason must be recorded and the workflow degraded to
`single-context`. The installer does not touch `~/.hermes/config.yaml` or the user profile. If you need separate
status, result and approval commands, you can install the optional native plugin per [`hermes-plugin/README.md`](../hermes-plugin/README.md)
and use `/loopforge status|result|approve`; `/devflow` remains the workflow entry point.

`loopforge skills status/update/uninstall <host>` and `loopforge doctor` use
`.devflow/install-state.json` to protect user files. The adapter commands below are kept only as development and
troubleshooting entry points; they are no longer the main installation method for users.
When an old Skill file or symlink conflicts, installation stops by default; after confirming the replacement, use
`loopforge skills install <host> --force`.

### CodeBuddy

Expose `devflow` as a project Skill, then run the adapter installer:

```bash
mkdir -p <project-dir>/.codebuddy/skills
ln -s <absolute-path-to-this-repo>/devflow <project-dir>/.codebuddy/skills/devflow
python3 <absolute-path-to-this-repo>/devflow/adapters/codebuddy/install.py \
  --project-root <project-dir> \
  --refresh-managed
```

After installing, use `/devflow <software delivery request>`. Use only the new `/devflow` command; do not mix it with the old `/start-devflow`, `architect` or `leader` workflows. The new CodeBuddy setup needs only:

- `devflow-stage-executor`
- `devflow-research-helper`

medium/large creates one `multi-agents-devflow-<task-slug>-<run-id>` Team per run, so that a historical Team with the same slug cannot route messages back to an old main. Stages that the actual route executes with an Agent create independent Team members on demand; the creation call must carry the full `team_name` from the state and pass the complete stage rules and task in the initial Prompt in one go; the first execution no longer dispatches a second time via `send_message`. Stage results are returned to main via `send_message`. A plain `task` subagent is not a valid CodeBuddy stage executor.

### Cursor

```bash
python3 <absolute-path-to-this-repo>/devflow/scripts/install_adapter.py \
  --adapter cursor \
  --project-root <project-dir> \
  --refresh-managed
```

Reopen the Cursor session, then use `/devflow <request>`. The current session must actually provide `Task`.
The installer generates two host Agents from the Cursor manifest and links `.cursor/skills/`
to the canonical `skills/`; do not edit the generated Agent files directly.

### Claude Code

```bash
python3 <absolute-path-to-this-repo>/devflow/scripts/install_adapter.py \
  --adapter claude \
  --project-root <project-dir> \
  --refresh-managed
```

After `.claude/skills` or `.claude/agents` is created for the first time, restart Claude Code, then use `/devflow <request>`.
Claude Code's Agents are generated with their own permission fields, but the executor body comes from the
same source as Cursor's.

On platforms that cannot create symlinks, add `--copy-skills` to the install command. A copy install records a managed manifest in the host
directory; after the upstream Skill is updated, running the install command again with `--copy-skills` and
`--refresh-managed` refreshes it deterministically, and same-named directories not managed by the installer are always kept.

### Codex

Copy or link the two Skill directories into `${CODEX_HOME:-~/.codex}/skills/`, then ask Codex in your project to use `$devflow`. The Codex adapter uses dynamically created independent Agents and does not need generated project-level Agent files.

## Run modes

- `auto`: continue to the next stage once the stage gate passes.
- `manual`: wait for human approval after DESIGN, REVIEW and TEST.
- `isolated`: the default mode for medium/large; intermediate stages use independent Agents.
- `single-context`: explicitly degrade to this, recording the reason, only when the host really cannot create independent Agents.

In both `auto` and `manual`, medium/large pauses after the REQUIREMENT report is complete and waits for the user to confirm the outcome, scope, out-of-scope items, key decisions and acceptance criteria. This confirmation is a mandatory gate and is not part of automatic progression.

Frontend, backend and mixed tasks share the same state machine and artifact contract. DevFlow loads `references/frontend-workflow.md`, `backend-workflow.md` or the design-file reference according to the task; splitting it into two duplicate Skills is not recommended.

## Resuming a task

Do not run `init` again for an existing slug. In CodeBuddy just enter:

```text
/devflow resume <task-slug>
```

The Chinese form `/devflow 继续 <task-slug>` is also supported. You do not need to provide the `workflow-state.json` path. The script call is:

```bash
python3 <skill-path>/scripts/workflow_state.py resume \
  --project-root <project-dir> \
  --slug <task-slug> \
  --fresh-team
```

`resume` returns a JSON action:

- `prepare`: prepare the next stage.
- `spawn-and-assign`: create the stage Agent according to the adapter topology and register its real ID; CodeBuddy creates a new member in the same Team.
- `start-assigned`: start the already registered executor.
- `continue-executor`: continue the existing in-progress Agent without creating a new ID.
- `upgrade-team`: when an old CodeBuddy v2 state has not yet registered any intermediate-stage executor, first upgrade it in place to Team v3.
- `rotate-team`: when CodeBuddy resumes from a new main session, first directly delete the returned same-named old Team, then allocate a new Team and drop the old executor bindings.
- `restart-required`: the state file does not exist; after deleting the returned same-named old Team, stop resuming and resubmit the original request.
- `approve`: handle the user confirmation or a manual gate; for REQUIREMENT use `--user-confirmed` only after the user has explicitly confirmed.
- `assess-knowledge`: decide whether to run KNOWLEDGE based on the final diff, review and test evidence; decide by knowledge value, not task size.
- `completed`: the workflow is complete.

For advanced use you can still pass the full path with `--state <workflow-state.json>`.

State and artifact checks:

```bash
python3 <skill-path>/scripts/workflow_state.py status --state <state-path>
python3 <skill-path>/scripts/workflow_state.py validate --state <state-path>
```

## Self-tests and evaluation

After modifying a Skill, run:

```bash
python3 devflow/scripts/validate_config.py
python3 -m unittest discover -s devflow/tests -v
python3 <skill-creator-path>/scripts/quick_validate.py devflow
```

The regression tests cover: Markdown code blocks misread as headings, the execution plan contract, project instruction discovery, stage prompt self-checks, rejection of the wrong host Agent, resume suggestions, and a full medium lifecycle that creates no requirement/summary sub-Agents. There are also CLI E2E cases covering a real temporary project, code tests, stage prompt generation, artifact gates and workflow completion. After a real task finishes, run `validate` on its `workflow-state.json` to check the actual artifacts and host hand-offs.
