# Translation conventions

Rules for every file under `i18n/en/`. The goal: a translation changes **human text only**. Structure, identifiers and anything code reads stay byte-for-byte the same. `python3 i18n/i18n.py verify` enforces most of this.

Use [GLOSSARY.md](GLOSSARY.md) for recurring terms. Where the glossary says a term is *matched by code*, use its English form **exactly**.

## Always keep verbatim

- File paths, commands, URLs, environment variables, identifiers, role ids (`devflow-architect`), stage ids (`DESIGN`, `TASK-04`).
- Frontmatter, TOML, YAML and JSON **keys**; frontmatter `name:` values; enum values (`pending`, `in_progress`, `completed`, `blocked`, `small`, `medium`, `large`); globs.
- Placeholders that code fills: `$VAR`, `<path>` in commands, `{name}` inside Python format strings.
- Markdown structure: heading levels, list nesting, tables, code fences, link targets (relative links keep their original paths — they resolve the same in `i18n/en/` and in a build).
- Everything listed under [Protected literals](#protected-literals).

## By file type

- **Markdown / `.mdc`** — translate prose, headings, table cells, link text and frontmatter `description:`. Code blocks keep their code; translate Chinese comments inside them.
- **`.yaml` / `.yml` / `*.example`** — translate comments and human-text values (descriptions, instruction blocks). Never keys or values code compares.
- **`.json`** — translate human-text values only (`description`, `title`, prompt text). Leave a file unchanged if all its Chinese is in matched values — e.g. `templates/manifest.json` `content_concepts` already pairs Chinese with English aliases.
- **`.py` / `.sh`** — translate string literals that reach an agent or a user, and comments. Never logic. f-string placeholders may be reordered.
  - **Matching literals become bilingual**, never English-only: a regex or list that matches Chinese text must accept both forms, so projects with existing Chinese artifacts keep working. Examples: `r"^###\s+任务\s+"` → `r"^###\s+(?:任务|Task)\s+"`; `r"^-\s*目标文件：\s*"` → `r"^-\s*(?:目标文件|Target file)[：:]\s*"`; a heading list `["范围", "排除项"]` → `["范围", "Scope", "排除项", "Out of scope"]`.
  - The change must stay inside string constants (`verify` compares the code with strings blanked out). If bilingual matching would need new logic, keep the string Chinese and add a `note` to the file's manifest entry instead.

## Templates and agent output

- Template headings use the English **alias exactly as the validators accept it** (GLOSSARY "Matched by" column).
- In a template, keep **Scope before Out of scope**: `validate_artifacts.py` matches the alias `scope` as a word, so `Out of scope` also matches it and the first heading wins.
- `{{…}}` guidance placeholders are read by agents, not filled by code: translate the text inside (`{{动作导向的任务名}}` → `{{action-oriented task name}}`).
- `{角色中文名}` ("role's Chinese name") → `{role name}`.
- Plan task markers (`### 任务 <ID>：`, `- 目标文件：`, `- 状态：`) become `### Task <ID>: `, `- Target file: `, `- Status: ` — the English build's validators accept both.

## Output-language directive

Add this exact line to the English `local/skills/devflow/rules/core.md`, to every `global.mdc` / `global.md` rule file, and near the top of every agent body:

```text
Write all artifacts, messages and reports in English.
```

## Protected literals

Strings that must survive translation whenever the source contains them (`verify` checks; one per line):

```text
TASK-0
devflow-
.codebuddy
.codex
DEVFLOW_
```

## Forbidden literals

Strings that upstream's `local/scripts/validate.sh` rejects in specific files (`SOLO -> leader` in `.codex/README.md`; `E2E` in the TASK-04 description of `.codebuddy/assets/workflow-state-template.json`). A translation must never introduce them (`verify` checks; one per line):

```text
SOLO -> leader
E2E
```
