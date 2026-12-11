# English Translation Overlay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** English versions of LoopForge's Chinese docs and `local/` workflow assets, kept in `i18n/en/` outside upstream files, with tooling to detect staleness, build an English installable package, and verify it.

**Architecture:** A mirror tree `i18n/en/<repo path>` holds translations; `i18n/manifest.json` records the git blob id + commit each was translated from. `i18n/i18n.py` (stdlib only) resolves scope, reports staleness, records translations, builds an English copy of `local/` (overlay + regenerate Classic hosts with the translated generator + `+en` version), and verifies it. Matching strings in validators/prompt builders become bilingual in the English copy only.

**Tech Stack:** Python 3 stdlib (`ast`, `tomllib`, `json`, `subprocess` → `git`), `unittest`, bash. PyYAML only inside the throwaway venv used to run upstream's `validate.sh`.

**Spec:** `docs/superpowers/specs/2026-12-11-english-translation-overlay-design.md`

## Global Constraints

- No edits to any upstream-owned file. New files only: `i18n/**`, `CLAUDE.md`, `.claude/agents/translator.md`, `docs/superpowers/**` for this work.
- `i18n/i18n.py` uses the Python standard library only; runs on macOS/Linux with Python ≥ 3.11 (`tomllib`).
- Tests: `unittest`, run with `python3 -m unittest discover -s i18n/tests -t .` from the repo root.
- CLI entry for devflow is `python3 -m devflow_cli.cli` (no `__main__.py`).
- English build version is `<upstream version>+en` in both `local/src/devflow_cli/__init__.py` (`__version__`) and `local/package.json` (`version`) of the build copy.
- Output-language directive, verbatim: `Write all artifacts, messages and reports in English.`
- Translations keep verbatim: paths, commands, URLs, env vars, identifiers, frontmatter/TOML/YAML/JSON keys, `name:` values, enum values, globs, and the protected literals in `i18n/TRANSLATING.md`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- **Upstream deletes or renames a translated file** → `status` reports `renamed old -> new` (or `orphaned`), never a crash, and `build` does not install the orphan. Test in Task 2 and Task 3.
- **Working tree has untracked junk (`__pycache__`, local notes) under `local/`** → `build` output contains only git-tracked files. Test in Task 3.
- **A project installed in Chinese has in-flight Chinese artifacts, then is updated to English** → validators still accept the Chinese plan (bilingual matchers). Test in Task 6 (Chinese fixture).
- **`build --out` points at an existing non-empty directory that is not a previous build** → refuse unless it contains the `.i18n-build` marker; never `rm -rf` an arbitrary path. Test in Task 3.
- **Translator mistranslates a matched literal or a frontmatter `name:`** → `verify` fails naming the file and the key. Test in Task 4.

---

## File Structure

```
CLAUDE.md                            # Task 9
.claude/agents/translator.md         # Task 5
i18n/
  i18n.py                            # thin CLI dispatch (Tasks 1-4)
  i18nlib/__init__.py
  i18nlib/scope.py                   # scope resolution            (Task 1)
  i18nlib/manifest.py                # manifest + status + record  (Task 2)
  i18nlib/build.py                   # build copy                  (Task 3)
  i18nlib/verify.py                  # structural checks           (Task 4)
  scope.json                         # Task 1
  manifest.json                      # Task 2 (empty), filled by record
  devflow-en                         # Task 3
  README.md TRANSLATING.md GLOSSARY.md   # Task 5
  ROLES.md                           # Task 9
  fixtures/en/*.md fixtures/zh/*.md  # Task 6
  tests/test_scope.py test_manifest.py test_build.py test_verify.py test_e2e.py
  tests/helpers.py                   # temp git repo factory
  en/...                             # translations (Tasks 6-9)
```

---

### Task 1: Scope resolution (`scan`)

**Files:**
- Create: `i18n/__init__.py`, `i18n/tests/__init__.py` (empty, so `python3 -m unittest i18n.tests.…` works from the repo root), `i18n/i18n.py`, `i18n/i18nlib/__init__.py`, `i18n/i18nlib/scope.py`, `i18n/scope.json`, `i18n/tests/helpers.py`, `i18n/tests/test_scope.py`

**Interfaces:**
- Produces: `load_scope(repo: Path) -> dict`; `resolve(repo: Path, cfg: dict) -> list[ScopeItem]` where `ScopeItem = NamedTuple(path: str, kind: Literal["asset","doc"])`, paths repo-relative POSIX, sorted; only git-tracked files (`git ls-files`). `has_cjk(text) -> bool` (U+4E00–U+9FFF). `py_has_cjk_literal(source: str) -> bool` (CJK in a `Constant` str that is not a module/class/function docstring; f-string parts count).
- Produces: `tests/helpers.py: make_repo(files: dict[str, str|bytes], symlinks: dict[str,str]={}) -> Path` (temp dir, `git init`, commit all).
- CLI: `python3 i18n/i18n.py scan [--kind asset|doc]` prints `kind<TAB>path` lines, then `N assets, M docs`.

`scope.json` values (from spec):
```json
{
  "asset_roots": ["local/skills", "local/.codebuddy", "local/.codex"],
  "asset_extra": ["local/scripts/build-classic-hosts.py"],
  "asset_ext": [".md", ".mdc", ".yaml", ".yml", ".json", ".py", ".sh", ".example"],
  "asset_exclude": ["**/tests/**", "**/__pycache__/**", "local/.codex/agents/*.toml"],
  "doc_exclude": ["node_modules/**", "**/vendor/**", "third_party/**", "i18n/**", "docs/superpowers/**", "CHANGELOG.md", "local/tools/tcmcp/**", "local/.claude/**", "local/.cursor/**", "local/skills/**", "local/.codebuddy/**", "local/.codex/**"],
  "doc_min_cjk_ratio": 0.05
}
```
Doc rules: `.md`, has CJK, not excluded, not `*.zh-CN.md` whose `<stem>.md` sibling exists, not a file whose `<stem>.zh-CN.md` sibling exists, and CJK chars / non-space chars ≥ `doc_min_cjk_ratio`. Asset `.py`/`.sh`: `.py` needs `py_has_cjk_literal`; `.sh` needs CJK on a non-comment line.

- [ ] **Step 1: Write failing tests** in `test_scope.py`:
  - `test_asset_md_with_cjk_included` — `local/skills/a/SKILL.md` "你好" → `("local/skills/a/SKILL.md","asset")`.
  - `test_generated_and_tests_excluded` — files under `local/.claude/x.md`, `local/skills/devflow/tests/t.md`, `local/.codex/agents/a.toml` (all CJK) → none in result.
  - `test_py_comment_only_excluded` / `test_py_literal_included` — `# 注释\nx=1` excluded; `MSG = "任务"` included; `"""文档"""` module docstring only → excluded.
  - `test_doc_with_zh_sibling_excluded` — `README.md` (CJK) + `README.zh-CN.md` → neither listed.
  - `test_low_ratio_doc_excluded` — English doc with one `中文` link → excluded.
  - `test_untracked_ignored` — CJK file created after commit → excluded.
- [ ] **Step 2:** Run `python3 -m unittest i18n.tests.test_scope -v` → FAIL (module missing).
- [ ] **Step 3:** Implement `scope.py` and `scan` subcommand in `i18n.py` (argparse subparsers; `--repo` default = parent of `i18n/`).
- [ ] **Step 4:** Run tests → PASS. Run `python3 i18n/i18n.py scan | tail -1` on the real repo; expected roughly `~166 assets, ~45 docs` — paste the counts into the commit message.
- [ ] **Step 5: Commit** `feat(i18n): scope resolution and scan`.

### Task 2: Manifest, `record`, `status`

**Files:**
- Create: `i18n/i18nlib/manifest.py`, `i18n/manifest.json` (`{"version":1,"entries":{}}`), `i18n/tests/test_manifest.py`
- Modify: `i18n/i18n.py` (add subcommands)

**Interfaces:**
- Consumes: `resolve`, `make_repo`.
- Produces: `Entry = {"source_blob": str, "source_commit": str, "depends_on"?: dict[str, str], "note"?: str}` keyed by source path. `load(repo) -> dict`, `save(repo, data)` (sorted keys, 2-space indent, trailing newline). `record(repo, paths: list[str]) -> None` — for each path requires `i18n/en/<path>` to exist, stores `git rev-parse HEAD:<path>` and `git rev-parse HEAD`; fails if source has uncommitted changes. `record_new(repo) -> list[str]` — records only in-scope paths with a translation and no entry. `status(repo) -> Report` with lists `ok, missing, stale, renamed: list[tuple[old,new]], orphaned, notes: list[tuple[path,str]]`. `Report.exit_code` = 1 if any of missing/stale/renamed/orphaned else 0.
- Special entries: `i18n/ROLES.md` (source path itself, not in scope) uses `depends_on` = `{dep_path: blob_at_record}`; stale if any dependency's current blob differs.
- CLI: `status [--json]`, `record <path>...`, `record --new`, `diff <path>` (runs `git diff <source_blob> HEAD:<path>`).

- [ ] **Step 1: Write failing tests** in `test_manifest.py`:
  - `test_missing_when_no_translation`.
  - `test_ok_after_record`.
  - `test_stale_after_source_commit` — edit + commit source → `stale == [path]`, `exit_code == 1`.
  - `test_record_rejects_uncommitted_source`.
  - `test_renamed_detected` — record `docs/a.md`, `git mv` to `docs/b.md` + commit → `renamed == [("docs/a.md","docs/b.md")]`, not in missing/orphaned.
  - `test_orphaned_when_source_deleted`.
  - `test_record_new_skips_existing_entries` — stale entry stays stale after `record_new`.
  - `test_roles_depends_on_stale`.
  - `test_notes_do_not_affect_exit_code`.
  - `test_diff_shows_source_change` — output contains the added line.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Renames: for each missing+orphaned pair, use `git diff -M --name-status <entry.source_commit> HEAD` and pair `R*` lines.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(i18n): manifest, record and status`.

### Task 3: `build` and `devflow-en`

**Files:**
- Create: `i18n/i18nlib/build.py`, `i18n/devflow-en` (bash, executable), `i18n/tests/test_build.py`
- Modify: `i18n/i18n.py`

**Interfaces:**
- Consumes: `status`, `resolve`.
- Produces: `build(repo: Path, out: Path, allow_stale: bool=False) -> BuildResult(out, overlaid: list[str], version: str)`. Steps, in order: (1) if `out` exists: must contain `.i18n-build` else raise `BuildError("refusing to overwrite ...")`; then remove it. (2) `git archive HEAD local/ | tar -x` into a temp dir, move `local/` contents to `out` (symlinks preserved). (3) for each path under `i18n/en/local/**` whose target exists in `out`, copy it over; others reported as skipped. (4) run `python3 <out>/scripts/build-classic-hosts.py --write` with `cwd=out`. (5) rewrite `__version__ = "X"` → `"X+en"` in `out/src/devflow_cli/__init__.py` and `"version": "X"` → `"X+en"` in `out/package.json`. (6) write `out/.i18n-build` with the source commit. Before (1): if `status` has missing/stale/renamed/orphaned among **asset** paths and not `allow_stale`, raise `BuildError` listing them.
- `devflow-en <build-dir> <devflow args...>`: fail with message if `<build-dir>/.i18n-build` missing; else `PYTHONPATH=<build-dir>/src DEVFLOW_ASSET_ROOT=<build-dir> exec python3 -m devflow_cli.cli "$@"`.
- CLI: `build --out DIR [--allow-stale]`; prints the install example from the spec.

- [ ] **Step 1: Write failing tests** in `test_build.py` (use a fixture repo built by `make_repo` with a minimal `local/` containing `scripts/build-classic-hosts.py` stub that writes `.claude/generated.md` from `.codebuddy/x.md`, `src/devflow_cli/__init__.py`, `package.json`, a relative symlink, and one translated asset):
  - `test_overlay_applied_and_regenerated` — `out/.codebuddy/x.md` is English; `out/.claude/generated.md` derives from English.
  - `test_version_suffixed` — both files show `0.2.3+en`.
  - `test_untracked_not_copied` — untracked `local/junk.pyc` absent from out.
  - `test_symlink_preserved` — `os.path.islink`.
  - `test_refuses_foreign_dir` — out dir with a file and no marker → `BuildError`, file still exists.
  - `test_rebuild_removes_deleted_upstream_file`.
  - `test_stale_asset_blocks_unless_allowed`; `test_stale_doc_does_not_block`.
  - `test_devflow_en_refuses_missing_build` — subprocess exit code ≠ 0, stderr mentions `.i18n-build`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Also `python3 i18n/i18n.py build --out "$TMPDIR/lf-en" --allow-stale` on the real repo succeeds and `i18n/devflow-en "$TMPDIR/lf-en" --help` prints usage.
- [ ] **Step 5: Commit** `feat(i18n): build English package and devflow-en wrapper`.

### Task 4: `verify` (structural checks)

**Files:**
- Create: `i18n/i18nlib/verify.py`, `i18n/tests/test_verify.py`
- Modify: `i18n/i18n.py`

**Interfaces:**
- Produces: `verify_pair(src: Path, en: Path, protected: list[str]) -> list[str]` (error strings `"<path>: <problem>"`); `verify_all(repo) -> list[str]` over every manifest entry; `protected_literals(repo) -> list[str]` parsed from the fenced block under `## Protected literals` in `i18n/TRANSLATING.md` (one per line).
- Checks by type:
  - `.md`/`.mdc`: if source has `---` frontmatter, en must too; same keys in same order; `name:` value equal. Fenced code block count equal.
  - `.json`: both parse; key paths (recursive) equal.
  - `.toml`: both parse with `tomllib`; key paths equal.
  - `.yaml/.yml/.example`: stdlib-only — the sequence of `^\s*[\w.-]+:` key tokens (ignoring comments) is equal.
  - `.py`: en compiles; `ast.dump` of both with every `Constant(str)` and `JoinedStr` replaced by a placeholder is equal.
  - `.sh`: `bash -n` passes.
  - All: every protected literal present in the source is present in en.
- CLI: `verify` prints errors, exit 1 if any.

- [ ] **Step 1: Write failing tests**: `test_frontmatter_name_changed_fails`, `test_frontmatter_key_renamed_fails`, `test_json_key_changed_fails`, `test_toml_ok_when_values_translated`, `test_py_string_change_ok`, `test_py_logic_change_fails` (`>` → `>=`), `test_protected_literal_dropped_fails` (`SOLO -> leader`), `test_sh_syntax_error_fails`, `test_md_translated_prose_ok`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(i18n): structural verification`.

### Task 5: Conventions, glossary, translator role, README

**Files:**
- Create: `i18n/TRANSLATING.md`, `i18n/GLOSSARY.md`, `i18n/README.md`, `.claude/agents/translator.md`

**Interfaces:**
- Consumes: CLI from Tasks 1-4. `TRANSLATING.md` must contain the `## Protected literals` fenced block that Task 4 parses.

Content requirements:
- `TRANSLATING.md`: the per-type rules from the spec section "Translation rules" verbatim in substance; the output-language directive line and where it goes (`skills/devflow/rules/core.md`, every `global.mdc`, each agent body); placeholder rule (`{{…}}` guidance translated, `{角色中文名}` → `{role name}`); bilingual matcher rule with the examples `(?:任务|Task)`, `(?:目标文件|Target file)[:：]`; "Scope" before "Out of scope" rule. Protected literals initially: `SOLO -> leader`, `E2E`, `TASK-`, plus anything found by grepping `local/scripts/validate.sh` and `local/scripts/e2e.sh` for quoted strings matched against asset files (implementer: run that grep and list results).
- `GLOSSARY.md`: table `Chinese | English | Where it is matched`. Seed with every pair from `content_concepts` in `local/skills/devflow/templates/manifest.json` (English column = the alias exactly), every heading in `HANDOFF_HEADINGS` (`build_stage_prompt.py:16-50`) with its English, the plan markers `任务→Task`, `目标文件→Target file`, `状态→Status`, and role names from `local/skills/devflow/agents/manifest.json`.
- `README.md`: what/why, layout, sync workflow (4 steps from spec), build + install commands (classic and portable examples), revert warning about stock `loopforge update` and the `+en` version, how to run tests and `verify`.
- `.claude/agents/translator.md`: frontmatter `name: translator`, `description:` (when to use: translating or updating files in `i18n/en/`). Body: read `TRANSLATING.md` + `GLOSSARY.md`; for stale files use `python3 i18n/i18n.py diff <path>` and update incrementally; write only under `i18n/en/`; never edit upstream files or `manifest.json`; after writing, run `python3 i18n/i18n.py verify` and report; the orchestrator runs `record`.

- [ ] **Step 1:** Write the four files.
- [ ] **Step 2:** `python3 -m unittest discover -s i18n/tests -t .` still passes; add `test_protected_literals_parsed_from_repo` to `test_verify.py` asserting `"SOLO -> leader" in protected_literals(REPO)` and run → PASS.
- [ ] **Step 3: Commit** `docs(i18n): translation conventions, glossary, translator agent`.

### Task 6: Bilingual matchers, templates, core rules + end-to-end test

**Files:**
- Create (translations): `i18n/en/local/skills/devflow/scripts/{validate_plan,validate_artifacts,validate_design_artifacts,build_stage_prompt,build_helper_prompt,workflow_state}.py` (each only if in scope per `scan`), `i18n/en/local/skills/devflow/templates/*.md`, `i18n/en/local/skills/devflow/templates/manifest.json` (if in scope), `i18n/en/local/skills/devflow/rules/**`
- Create: `i18n/fixtures/en/{requirement-report,execution-plan,tech-design}.md`, `i18n/fixtures/zh/` same names, `i18n/tests/test_e2e.py`

**Interfaces:**
- Consumes: `build` (Task 3), glossary (Task 5).
- Matching rule: every regex/heading literal the scripts match on accepts both the Chinese and the English form from `GLOSSARY.md`; `HANDOFF_HEADINGS` entries become `["范围", "Scope", ...]` or the lookup accepts aliases — whichever keeps `verify` (string-only AST change) passing. User-facing messages become English.

- [ ] **Step 1: Write failing test** `test_e2e.py` (skips unless `I18N_E2E=1`, since it needs a build): build to a temp dir with `allow_stale=True`; for `lang in ("en","zh")`: run `<out>/skills/devflow/scripts/workflow_state.py init --project-root <tmp> --slug demo --size medium`, place `fixtures/<lang>/` files at the artifact paths the state expects (`01-requirement/requirement-report.md`, `02-design/execution-plan.md`, `02-design/tech-design.md` under the state's artifact root), then:
  - `validate_plan.py <plan> --require-pending` exit 0;
  - `validate_artifacts.py <artifact_root> --path 01-requirement/requirement-report.md` exit 0;
  - `build_stage_prompt.py --state <state> --stage IMPLEMENT` stdout contains a sentence unique to the fixture's Scope section (hand-off non-empty).
  - For `en`: stdout of `build_stage_prompt` contains no CJK outside quoted fixture text — assert `not has_cjk(stdout)` (the en fixture has none).
- [ ] **Step 2:** `I18N_E2E=1 python3 -m unittest i18n.tests.test_e2e -v` → FAIL (English plan rejected).
- [ ] **Step 3:** Translate the scripts (bilingual matchers), templates (English alias headings, translated `{{…}}` guidance, Scope before Out of scope), and `rules/core.md` (+ directive line). Write fixtures by filling the English/Chinese templates with short realistic content.
- [ ] **Step 4:** Run e2e → PASS for both languages; `python3 i18n/i18n.py verify` → no errors for these files.
- [ ] **Step 5:** `python3 i18n/i18n.py record <each translated path>`; commit `feat(i18n): bilingual validators, English templates and core rules`.

### Task 7: Translate remaining agent assets (parallel batches)

**Files:**
- Create: `i18n/en/<path>` for every remaining `asset` from `python3 i18n/i18n.py scan --kind asset` not yet translated.

Batches (independent; one translator subagent each, writing only under `i18n/en/`): (a) `local/.codebuddy/**` + `local/scripts/build-classic-hosts.py`; (b) `local/.codex/**` (reuse batch (a)'s English wording where the Chinese matches — run after (a)); (c) `local/skills/**` excluding files done in Task 6; (d) hooks and other `.py`/`.sh` assets. Every agent body, every `global.mdc` and `rules/*.md` gets the directive line; `{角色中文名}` → `{role name}`.

- [ ] **Step 1:** Dispatch batches (a), (c), (d) in parallel, then (b).
- [ ] **Step 2:** `python3 i18n/i18n.py verify` → no errors (fix reported files).
- [ ] **Step 3:** `python3 i18n/i18n.py record --new`; `python3 i18n/i18n.py status` → zero missing/stale for assets.
- [ ] **Step 4:** `python3 i18n/i18n.py build --out "$TMPDIR/lf-en"` (no `--allow-stale`) succeeds; `grep -rlP '[\x{4e00}-\x{9fff}]' "$TMPDIR/lf-en"/{.claude,.cursor,.codex/agents}` lists only files whose remaining CJK is a bilingual matcher or protected literal — review the list.
- [ ] **Step 5: Commit** `feat(i18n): English agent assets for all hosts`.

### Task 8: Translate docs (parallel batches)

**Files:**
- Create: `i18n/en/<path>` for every `doc` from `scan --kind doc`, including `i18n/en/AGENTS.md`.

Batches by top-level dir: `design.md` alone; `docs/proposals` + `docs/testing`; rest of `docs/`; root files + `e2e/` + `scripts/` + `skills/` + `local/` docs. Relative links unchanged.

- [ ] **Step 1:** Dispatch batches in parallel.
- [ ] **Step 2:** `verify` → no errors; `record --new`; `status` → exit 0 (assets and docs).
- [ ] **Step 3: Commit** `docs(i18n): English translations of Chinese docs`.

### Task 9: Orientation docs

**Files:**
- Create: `CLAUDE.md`, `i18n/ROLES.md`
- Modify: `i18n/manifest.json` (ROLES entry via a new `record --roles` flag, or by hand-shaped call to `manifest.record_depends("i18n/ROLES.md", deps)` — add `record_depends(repo, path: str, deps: list[str])` to `manifest.py` with a test `test_record_depends_then_ok`).

- `CLAUDE.md`: ≤ 60 lines. What LoopForge is (Go platform `cmd/` `internal/`, `web/`, `chatbot/`, local workflow `local/`); where docs are (`i18n/en/` for English); `@i18n/en/AGENTS.md` and `@local/AGENTS.md` imports; translation rules (never translate upstream files in place; use the `translator` agent; `python3 i18n/i18n.py status|build|verify`; after `git merge upstream/main` run `status`); pointer to `i18n/README.md` and `i18n/ROLES.md`.
- `ROLES.md`: one section per role in `local/skills/devflow/agents/manifest.json`: purpose, stage, inputs → outputs (artifact paths), hands off to, defining files per host (Classic: `.codebuddy/agents/<role>.md`, `.codex/agents/<role>.md`, `.claude/agents/devflow-<role>.md`, `.cursor/agents/devflow-<role>.md`; Portable: `skills/devflow/agents/<file>`). Plus a stage-flow line (requirement → design → implement → review → test → knowledge → summary, and the SOLO path). `depends_on` = the agents manifest and each Portable agent file.

- [ ] **Step 1:** Write `test_record_depends_then_ok` → FAIL; implement `record_depends` + `record --depends-on` CLI flag → PASS.
- [ ] **Step 2:** Write `CLAUDE.md` and `ROLES.md`; record ROLES with its deps; `status` exit 0.
- [ ] **Step 3: Commit** `docs: CLAUDE.md and devflow roles guide`.

### Task 10: Full verification

**Files:** none created except fixes found.

- [ ] **Step 1:** `python3 -m unittest discover -s i18n/tests -t .` and `I18N_E2E=1 python3 -m unittest i18n.tests.test_e2e` → all pass.
- [ ] **Step 2:** `python3 i18n/i18n.py status` exit 0; `verify` exit 0.
- [ ] **Step 3:** `python3 i18n/i18n.py build --out "$TMPDIR/lf-en"`; in a scratch venv (`python3 -m venv "$TMPDIR/venv" && "$TMPDIR/venv/bin/pip" install pyyaml`), run `PATH="$TMPDIR/venv/bin:$PATH" bash "$TMPDIR/lf-en/scripts/validate.sh"` → passes (note: the `+en` version must not trip the npm/Python version equality check — both are bumped; if it compares against something else, record the failure and fix in `build`).
- [ ] **Step 4:** Install matrix into fresh temp projects with `i18n/devflow-en "$TMPDIR/lf-en" install <host> --edition classic` for `codebuddy codex cursor claude`, and `--edition portable` for every host in `local/src/devflow_cli/editions.py` `HOSTS` → all exit 0; `status` shows `0.2.3+en`.
- [ ] **Step 5:** Update paths: (i) install Chinese with `PYTHONPATH=local/src python3 -m devflow_cli.cli install claude`, then `devflow-en … update` → succeeds with no conflicts; (ii) English install, edit one translation, commit, `record`, rebuild, `update` → no conflicts and the edit is present.
- [ ] **Step 6:** Remaining-CJK report on every installed scratch project: `grep -rnP '[\x{4e00}-\x{9fff}]'` → every hit is a bilingual matcher or protected literal; list them in the final report.
- [ ] **Step 7:** Commit any fixes; final commit `chore(i18n): verification pass`.
