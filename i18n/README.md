# English translation overlay

This fork keeps English versions of upstream's Chinese files **next to** them, never in place, so `git merge upstream/main` never conflicts over translations.

- `i18n/en/<path>` — the English version of `<path>` (same relative path).
- `i18n/manifest.json` — for each translation, the git blob and commit of the source it was translated from.
- `i18n/i18n.py` — the tooling (Python 3.11+, standard library only).
- `i18n/devflow-en` — runs the devflow installer from an English build.
- [TRANSLATING.md](TRANSLATING.md) — translation rules. [GLOSSARY.md](GLOSSARY.md) — terms. [ROLES.md](ROLES.md) — the devflow roles explained.

Two kinds of files are in scope (`python3 i18n/i18n.py scan`):

- **Docs:** Chinese Markdown anywhere in the repo, for people to read. Open `i18n/en/<path>` instead of `<path>`.
- **Agent assets:** the workflow prompts, rules, templates, config and prompt-building scripts under `local/skills`, `local/.codebuddy` and `local/.codex`. These are installed into projects through an English build (below). The Claude Code and Cursor bundles (`local/.claude`, `local/.cursor`) are generated, so they are not translated by hand: the build regenerates them from the English sources with a translated generator.

## After pulling from upstream

```bash
git fetch upstream && git merge upstream/main
python3 i18n/i18n.py status          # missing / stale / renamed / orphaned
```

Then ask Claude: *"update the stale translations"*. It uses the `translator` agent (`.claude/agents/translator.md`), which reads `python3 i18n/i18n.py diff <path>` to see exactly what changed upstream and updates the English to match. Afterwards:

```bash
python3 i18n/i18n.py verify          # structure and heading levels unchanged, Chinese matchers kept,
                                     # template headings accepted by the validators, no forbidden strings
python3 i18n/i18n.py record <path>...    # mark those translations current
```

`record --new` records translations that have no manifest entry yet. It never marks a stale translation current.

- **Renamed upstream:** `git mv` the English file to the new path, update it, and `record` the new path; the old entry is dropped.
- **Deleted upstream, or no longer Chinese (orphaned):** delete the English file and run `python3 i18n/i18n.py record --forget <path>`. Until then `build` refuses, and it never installs an orphaned translation over upstream's file.

## Running the agents in English

```bash
python3 i18n/i18n.py build --out ~/.loopforge-en
i18n/devflow-en ~/.loopforge-en install claude --project-root /path/to/project
i18n/devflow-en ~/.loopforge-en install pi --edition portable --project-root /path/to/project
i18n/devflow-en ~/.loopforge-en update claude --project-root /path/to/project
```

`build` exports `local/` from git (tracked files only), overlays the English assets, regenerates `.claude` / `.cursor` / the Codex agents, and sets the version to `<upstream>+en`. It refuses to build while an asset translation is missing, stale, renamed or orphaned (`--allow-stale` overrides), only ever deletes a directory it built itself, and builds into a temporary directory first, so a failed build leaves the previous one intact.

**Watch out:** updating a project with the stock `loopforge` / `devflow` CLI installs upstream's Chinese files again. The installed version is recorded in the project's `.devflow/install-state.json` (`package_version`): `+en` means English.

What stays Chinese in an English install, on purpose: upstream's tests, Python files whose Chinese is only in comments or docstrings (agents never see it), the observability dashboard HTML, keyword lists matched against user requests, and the Chinese halves of bilingual matchers (so existing Chinese artifacts and commands such as `/devflow 继续 <slug>` keep working). The devflow CLI's own `--help` text is also still Chinese.

In English projects, the workflow's validators accept both Chinese and English artifact formats, so work started in Chinese still validates.

## Tests

```bash
python3 -m unittest discover -s i18n/tests -t .
I18N_E2E=1 python3 -m unittest i18n.tests.test_e2e     # builds, then runs the workflow scripts end to end
```
