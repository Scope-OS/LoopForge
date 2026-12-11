# English translation overlay — design

Date: 2026-12-11
Status: draft (revised after expert review), awaiting approval

## Intent

LoopForge (this fork: `origin` = Scope-OS/LoopForge, `upstream` = Tencent/LoopForge) is largely written in Chinese: the human docs, and the agent workflow assets under `local/` (Markdown/`.mdc` prompts, rules, templates, YAML/JSON config, and Python scripts that build prompts and validate agent output).

We want English versions that:

1. people can read (the Chinese Markdown docs), and
2. agents run on, for **every host and edition** — Classic (`claude`, `cursor`, `codex`, `codebuddy`) and Portable (`skills/`, installed for `codex`, `claude`, `cursor`, `codebuddy`, `pi`, `dsh`, `hermes`) — reading English instructions **and writing their outputs (plans, reviews, reports) in English**, with the workflow's validators and hand-offs still working,

while keeping upstream syncs (`git merge upstream/main`) conflict-free and making it obvious which translations went stale after a sync.

Plus orientation docs: a root `CLAUDE.md`, an English `AGENTS.md`, a guide to the devflow agent roles, and a translator role so Claude can keep translations current.

## Goals

- Every in-scope file has an English counterpart under `i18n/en/`, at the same relative path.
- `status` reports **missing**, **stale**, **renamed** and **orphaned** translations, and the translator can diff exactly what changed upstream.
- `build` produces an English copy of the `local/` package that installs for every host/edition via a wrapper, and whose own validation suite passes.
- English agents produce English artifacts that pass `validate_plan.py` / `validate_artifacts.py` and carry hand-offs between stages.
- Root `CLAUDE.md`, a translator subagent, translation conventions + glossary, and a roles guide.

## Non-goals

- Editing any upstream file in place (installer, CLI, generator, validators, CI).
- Translating the platform (Go, `web/`, `chatbot/`), `local/tools/tcmcp/`, tests, CLI `--help` text, `CHANGELOG.md`, or `docs/superpowers/**`.
- Upstreaming the translations; making Codex agents working *in this repo* read English (root `AGENTS.md` stays upstream's; `CLAUDE.md` covers Claude only).
- Automated API-driven translation (chosen: script flags, Claude retranslates on request).

## Anti-goals (failure even if it "works")

- Any edit to an upstream-owned file. Only new files: `i18n/**`, root `CLAUDE.md`, root `.claude/agents/translator.md`, this spec and its plan. (Accepted risk: add/add conflict if upstream ever adds a root `CLAUDE.md`.)
- English agents whose plans fail validation, or whose hand-offs are silently empty.
- Agents that half-switch: English prompts but Chinese guidance text in templates, or no instruction to write in English.
- Silent staleness, including after a source is renamed.
- A project silently reverting to Chinese on a plain `loopforge update` without the user being able to tell.

## Constraints (verified in code)

- `devflow install/update` treats managed files whose hash differs from the install record as conflicts (`local/src/devflow_cli/core.py:296-360`) → English must be the *installed* content, not overlaid afterwards.
- `core.py:62-74` finds assets from `DEVFLOW_ASSET_ROOT` or relative to its own location; `devflow_cli` has no `__main__.py` — entry point is `python3 -m devflow_cli.cli`.
- Package roots: `skills`, `.codebuddy`, `.codex`, `.cursor`, `.claude` (`local/setup.py:8`).
- `local/.claude` and `local/.cursor` and the Codex `.toml` agents are **generated** by `local/scripts/build-classic-hosts.py` from `.codex` + `.codebuddy`; its Chinese lives in string constants (`ROLES`, command bodies, README, `adapt()` replacements). `validate.sh` runs it with `--check` (byte equality).
- Validators/prompt builder match **Chinese-only** literals: `validate_plan.py:59-74` (`### 任务`, `- 目标文件：`, `- 状态：`), `build_stage_prompt.py:16-50` (`HANDOFF_HEADINGS`). Only `content_concepts` in `templates/manifest.json` already has English aliases.
- Templates contain ~82 Chinese `{{…}}` guidance placeholders that no code substitutes.
- Python 3 standard library only; macOS/Linux.

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | Mirror tree `i18n/en/` + manifest + `status`/`build` scripts | Zero upstream conflicts; one build step before installing | **Chosen** (by you) |
| B | Mirror tree + script-rebuilt `en` branch | Branch to rebuild/force-push each sync | Rejected |
| C | Translate in place on a long-lived branch | Conflicts on every upstream edit | Rejected |

Decisions within A (my calls, reasons given):

- **Install from an English build copy, not overlay into projects** — overlay breaks `devflow update` (hash conflicts).
- **Translate the generator, regenerate inside the build copy** — instead of hand-translating ~130 generated `.claude`/`.cursor`/`.toml` files. `build-classic-hosts.py` is translated like any prompt-builder (string constants only) and run as a black box in `<out>`. One upstream edit → one stale file, not three; `validate.sh --check` passes by construction.
- **Make matching strings bilingual, don't just preserve them** — e.g. `(?:任务|Task)`, `(?:目标文件|Target file)[:：]`, each `HANDOFF_HEADINGS` entry gets its English alias. Still a string-constant-only change; keeps in-flight Chinese tasks working after a project switches to English.

## Design

### Layout

```
CLAUDE.md                          # new, English orientation; imports @i18n/en/AGENTS.md
.claude/agents/translator.md       # new, Claude Code subagent: the translator role
i18n/
  README.md                        # how it works: sync, build, install, revert risk
  TRANSLATING.md                   # rules per file type + protected literals list
  GLOSSARY.md                      # terms, pinned to validator aliases and bilingual matchers
  ROLES.md                         # guide to devflow roles (original English)
  scope.json                       # include roots / exclude globs / CJK-ratio threshold
  i18n.py                          # CLI: scan | status | record | build | verify
  devflow-en                       # wrapper: runs the CLI from a build copy
  manifest.json                    # per path: source_blob, source_commit (+ depends_on for ROLES.md, optional note)
  fixtures/                        # English sample artifacts for the end-to-end check
  en/                              # same relative paths as the sources
```

### Scope (`scope.json`, resolved by `scan`)

**Agent assets** — files under `local/{skills,.codebuddy,.codex}/` that contain CJK, excluding `**/tests/**`, `__pycache__`, and generated outputs (`local/.claude/**`, `local/.cursor/**`, `local/.codex/agents/*.toml`). Types: `.md`, `.mdc`, `.yaml`, `.yml`, `.json`, `*.example`, and `.py`/`.sh` **only if they contain a CJK string literal outside docstrings/comments** (detected via `ast`). Plus `local/scripts/build-classic-hosts.py`.

**Docs** — `.md` files elsewhere in the repo with CJK, excluding: `node_modules/`, `.git/`, `vendor/`, `third_party/`, `i18n/`, `docs/superpowers/**`, `CHANGELOG.md`, `local/tools/tcmcp/**`, files that have a `.zh-CN.md` sibling or are themselves `*.zh-CN.md` with an English sibling, and mostly-English files (CJK ratio below a threshold, e.g. a language-switch link).

Reviewer's estimate after these rules: ~166 asset files + ~45 docs. The first build step prints the list for review.

### Translation rules (`TRANSLATING.md`)

- **Always verbatim:** paths, commands, URLs, env vars, identifiers, frontmatter/TOML/YAML/JSON keys, `name:` values, enum values, globs, and the **protected literals list** (strings `validate.sh` or code checks, e.g. `"SOLO -> leader"`, `"E2E"`, task IDs).
- **Markdown/`.mdc`:** translate prose, headings, tables, `description:`; code blocks keep code, Chinese comments translated.
- **`{{…}}` placeholders:** translate the guidance text inside (no code substitutes them); `{角色中文名}` → `{role name}`.
- **Config (`.yaml/.json/*.example`):** human-text values and comments only.
- **Python/shell:** string literals that reach agents/users and comments; **matching literals become bilingual** (regex alternation / extra alias entries) per `GLOSSARY.md`; logic untouched. f-strings may reorder placeholders.
- **Templates:** English headings use the exact validator alias (`GLOSSARY.md`); keep "Scope" before "Out of scope" (first-match alias collision in `validate_artifacts.py:68-75`).
- **Output language directive:** the English `skills/devflow/rules/core.md`, every `global.mdc`, and each agent body gain one line: "Write all artifacts, messages and reports in English."

### Manifest and staleness

Each entry records `source_blob` (git blob id of the source when translated) and `source_commit`. `status`:

- **stale** — current blob ≠ recorded; translator runs `git diff <source_blob> HEAD:<path>` to see exactly what changed and updates incrementally.
- **renamed** — pairs missing+orphaned via `git diff -M --name-status <source_commit> HEAD`.
- **missing / orphaned** — as named.
- `ROLES.md` is stale when any of its `depends_on` sources changed.
- Notes are informational; exit code is non-zero only for missing/stale/renamed/orphaned.

`record <path>...` takes explicit paths only (`--new` = only paths with no manifest entry). Parallel translator subagents write only under `en/`; one orchestrator step runs `record`, so `manifest.json` has a single writer.

### `build --out <dir>`

1. Recreate `<dir>` from scratch from `git archive HEAD local/` (tracked files only, symlinks preserved).
2. Overlay `i18n/en/local/**` (existing files only).
3. Run `<dir>/scripts/build-classic-hosts.py --write` to regenerate `.claude`, `.cursor`, Codex `.toml` in English.
4. Set the version to `<upstream>+en` in `devflow_cli/__init__.py` and `package.json` so `status`/`doctor` show the English build.
5. Refuse if any *asset* translation is missing/stale (docs don't gate builds) unless `--allow-stale`.

### Installing and updating

```bash
python3 i18n/i18n.py build --out ~/.loopforge-en
i18n/devflow-en ~/.loopforge-en install claude --project-root /path/to/project   # classic
i18n/devflow-en ~/.loopforge-en skills install pi --project-root /path/to/project # portable
```

The wrapper refuses if the build dir is missing (otherwise a pip-installed CLI silently falls back to the Chinese copy). `i18n/README.md` warns: updating with the stock `loopforge` CLI reverts untouched files to Chinese; the `+en` version makes it visible.

### Sync workflow

1. `git fetch upstream && git merge upstream/main`.
2. `python3 i18n/i18n.py status`.
3. Ask Claude "update the stale translations" → translator diffs and updates, then `record`.
4. `build`, then `devflow-en … update` in projects.

### Orientation docs

- **`CLAUDE.md`** — what LoopForge is, where things live, `@i18n/en/AGENTS.md` and `@local/AGENTS.md` imports (no paraphrase to go stale), and the translation rules: never translate upstream files in place; use the translator agent and `i18n/i18n.py`.
- **`i18n/en/AGENTS.md`** — translation of root `AGENTS.md`.
- **`i18n/ROLES.md`** — devflow roles: purpose, stage, inputs/outputs, hand-offs, defining file per host/edition; `depends_on` tracked.
- **`.claude/agents/translator.md`** — runs `status`, translates per `TRANSLATING.md`/`GLOSSARY.md`, writes to `i18n/en/`, never touches the manifest except via `record`.

### Verification (`i18n.py verify`, run before calling it done)

1. `status` all ok.
2. Structural: frontmatter/TOML/YAML/JSON parse and keys/`name:` equal the source's; `.py` compiles and differs from the source only in string constants; `bash -n` on `.sh`.
3. `bash <out>/scripts/validate.sh` passes on the build copy (includes generator `--check`, links, frontmatter, config).
4. End-to-end on English fixtures in `i18n/fixtures/`: `workflow_state.py` init → `build_stage_prompt.py` (hand-off section non-empty) → `validate_plan.py` and `validate_artifacts.py` pass. Same with a Chinese fixture (bilingual matchers).
5. Install matrix: 4 hosts × classic, 7 hosts × portable into scratch projects; then real update paths — Chinese install → English update, and English v1 → edit a translation → rebuild → update — with conflicts handled as the CLI documents.
6. Remaining-CJK report on the **installed** scratch projects (catches text generated at install time); only protected literals / bilingual matchers allowed.

## Left to the builder

- Batching/order of the initial translation (CodeBuddy and `skills/` first); glossary beyond validator aliases.
- CJK-ratio threshold; `status` output format; fixture content.

## Branch

Work goes on a new branch from `main` (currently equal to `upstream/main`).
