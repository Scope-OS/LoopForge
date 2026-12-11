# DevFlow roles

LoopForge's local workflow (`local/`, "DevFlow") splits a development task into **stages**. Each stage is owned by one **role**, which reads the artifacts of earlier stages and writes its own. This page explains who does what. It is original English, not a translation; `python3 i18n/i18n.py status` reports it stale when the role definitions it was written from change.

## Routes

The coordinator sizes each task, and the size picks the route (`local/skills/devflow/config/workflow.json`):

| Size | Route |
|---|---|
| `small` | SOLO → SUMMARY |
| `medium`, `large` | REQUIREMENT → DESIGN → IMPLEMENT → REVIEW → TEST → KNOWLEDGE → SUMMARY |

Artifacts live under the task's artifact directory, at the paths below. Before a stage starts, `build_stage_prompt.py` hands it a compact extract of the upstream artifacts it needs (selected sections only); the role reads the full files only if that extract isn't enough.

**Access levels:** `write` changes code; `test-write` may only add or change tests; `report` writes only its artifacts; `read` is read-only.

## Stage roles

| Stage | Role id | Runs as | Access | Reads | Writes |
|---|---|---|---|---|---|
| SOLO | `devflow-solo-developer` | agent | write | the request | `01-solo/solo-report.md` |
| REQUIREMENT | `devflow-requirement-owner` | coordinator | report | the request, the codebase | `01-requirement/requirement-report.md` |
| DESIGN | `devflow-architect` | agent | report | requirement report | `02-design/tech-design.md`, `02-design/execution-plan.md` (+ `02-design/design-context/*.md` for tasks from a design file) |
| IMPLEMENT | `devflow-developer` | agent | write | tech design, execution plan | code changes, `03-code/change-report.md` (+ `03-code/api-docs.md` when an HTTP API changes) |
| REVIEW | `devflow-code-reviewer` | agent | report | requirement report, execution plan, change report, the actual diff | `03-code/review-report.md` |
| TEST | `devflow-test-engineer` | agent | test-write | requirement report, execution plan, review report | tests, `04-test/test-report.md` |
| KNOWLEDGE | `devflow-knowledge-engineer` | agent (conditional) | report | tech design, review report, test report | `05-knowledge/knowledge-report.md` |
| SUMMARY | `devflow-summarizer` (Classic: `leader`) | coordinator | report | every report from the route | `workflow-summary.md` |

What each one is for:

- **Solo developer** — the whole small task in one pass: a short plan, the change, self-review, tests and a report.
- **Requirement owner** — the coordinator itself researches the codebase, asks the user what's unclear, and pins down scope, out-of-scope, decisions, acceptance criteria and open questions.
- **Architect** — turns the confirmed requirement into a technical design (approach, impact, risks, rollback) and an execution plan of tasks with target files and validation commands. Writes no code.
- **Developer** — implements the approved plan, task by task, and reports what changed, how it was validated and any deviation from the plan.
- **Code reviewer** — independently reviews the real diff against the requirement and plan, including out-of-scope changes; issues a verdict with findings and evidence.
- **Test engineer** — adds the tests the risk calls for, at the layers the project already has (it doesn't introduce new test frameworks), runs them, and reports results and what was not run.
- **Knowledge engineer** — runs only when the task produced facts or decisions worth reusing across tasks; records just those.
- **Summarizer / leader** — the coordinator's final summary: what was delivered, the verification evidence, remaining risks and follow-ups.

## Helper roles

Bounded, read-only helpers a stage can call; they never change files or make decisions.

- **Code explorer** (`devflow-code-explorer`) — finds and summarizes relevant code; not a reviewer.
- **Knowledge retriever** (`devflow-knowledge-retriever`) — finds relevant docs and recorded knowledge.

## Where each role is defined

The same roles exist in two editions, in different files per host:

| Edition / host | Role files |
|---|---|
| Portable (`skills/`, any host) | `local/skills/devflow/agents/devflow-<role>.md`, registry in `agents/manifest.json`; stage rules in `rules/stages/<stage>.md`, shared rules in `rules/core.md` |
| Classic, CodeBuddy | `local/.codebuddy/agents/<role>.md` (`architect`, `code-reviewer`, `developer`, `knowledge-engineer`, `leader`, `solo-developer`, `test-engineer`); rules in `local/.codebuddy/rules/` |
| Classic, Codex | `local/.codex/agents/<role>.md` and generated `devflow-<role>.toml`; rules in `local/.codex/rules/` |
| Classic, Claude Code / Cursor | generated: `local/.claude/agents/devflow-<role>.md`, `local/.cursor/agents/devflow-<role>.md` (built from `.codex` + `.codebuddy` by `local/scripts/build-classic-hosts.py`) |

Classic has no separate requirement-owner or helper agent files: the coordinator command (`/start-devflow`) runs the requirement stage itself. The English versions of all of these are in `i18n/en/local/...`; to run the agents in English, see [README.md](README.md).
