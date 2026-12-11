# LoopForge (Scope-OS fork)

This is a fork of Tencent/LoopForge (`upstream`). Most upstream docs and agent prompts are in Chinese. **English versions live in `i18n/en/` at the same relative path** — read `i18n/en/<path>` when `<path>` is in Chinese.

## What's here

- **Platform** (Go): `cmd/`, `internal/` (repos, HTTP API, runtime), `migrations/`; web UI in `web/`; chat bot in `chatbot/` (TypeScript). Architecture: `i18n/en/design.md`, `docs/architecture.md`.
- **Local workflow** (`local/`, "DevFlow"): agent workflow installed into projects for Claude Code, Cursor, Codex, CodeBuddy (Classic) and the Portable `skills/` edition. Roles explained in `i18n/ROLES.md`.
- **Docs**: `docs/` (English versions in `i18n/en/docs/`).

## Rules

Platform rules (English translation of the root `AGENTS.md`):

@i18n/en/AGENTS.md

Local workflow rules:

@local/AGENTS.md

## Translations (fork-only)

- **Never translate upstream files in place.** Upstream files stay byte-identical so `git merge upstream/main` never conflicts over translations. Only `i18n/**`, this file and `.claude/agents/translator.md` are fork-only.
- Tooling: `python3 i18n/i18n.py scan | status | diff <path> | record <path>... | verify | build --out DIR`. How it works: `i18n/README.md`.
- After merging upstream, run `python3 i18n/i18n.py status`; update stale translations with the `translator` agent, which follows `i18n/TRANSLATING.md` and `i18n/GLOSSARY.md`, then `verify` and `record`.
- To install the workflow in English: `python3 i18n/i18n.py build --out DIR`, then `i18n/devflow-en DIR install <host> --project-root <project>`.
- Tests: `python3 -m unittest discover -s i18n/tests -t .` (add `I18N_E2E=1` for the end-to-end run).
