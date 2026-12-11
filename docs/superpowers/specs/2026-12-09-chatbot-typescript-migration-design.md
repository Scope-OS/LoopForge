# Chatbot Gradual TypeScript Migration Design (Sub-project 1)

**Date:** 2026-12-09  
**Branch:** `chore/chatbot-ts-migration`  
**Status:** Design approved; awaiting spec review before implementation planning

---

## 1. Context, Goal, and Scope

This fork (`Scope-OS/LoopForge`) tracks upstream `Tencent/LoopForge` while gradually migrating first-party JavaScript to TypeScript without breaking runtime behavior, developer commands, cross-language contracts (Go, Python, classic web scripts), or upstream mergeability.

Because LoopForge contains four distinct JavaScript subsystems with incompatible module systems and build models, the migration is decomposed by subsystem. **Sub-project 1** covers **`chatbot/src/`** (83 first-party `.js` / `.jsx` files).

### Priorities & Non-Goals

- Preserve application behavior, React 19 + Vite 6 + Vitest 4 toolchain, developer commands, `web/native-chat/` build outputs, and Go embedding (`web/embed.go`).
- Keep diffs from upstream minimal and localized so `upstream/main` syncs remain straightforward.
- Do **not** switch frameworks, bundlers, test runners, or module systems; do **not** perform broad dependency upgrades or unrelated code cleanups.

---

## 2. Verified Upstream Baseline & Git Strategy

| Item | Verified Value |
|---|---|
| `origin` remote | `git@github.com:Scope-OS/LoopForge.git` |
| `upstream` remote | `https://github.com/Tencent/LoopForge.git` |
| Upstream branch | `main` (`upstream/main`) |
| Fork working branch | `chore/chatbot-ts-migration` (branched from `main`) |
| Verified baseline commit | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` (`HEAD` and `upstream/main` identical at branch creation) |

Work proceeds on `chore/chatbot-ts-migration` in small, atomic, reversible commits:
1. Design spec (`docs/superpowers/specs/2026-12-09-chatbot-typescript-migration-design.md`).
2. Mixed JS/TS tooling, cross-language test guards, and living migration guide (`docs/typescript-migration.md`).
3. Batch 1 conversion (4 pure leaf utilities) + mapping table update, followed by **Checkpoint 1** review before expanding to Batch 2.

---

## 3. Repository JS/TS Inventory & Documented Exceptions

### In Scope (Sub-project 1)
- `chatbot/src/*.{js,jsx}` — 83 first-party React/UI/domain modules built by Vite into `web/native-chat/`.

### Already TypeScript
- `local/tools/tcmcp/web/` (`vite.config.ts`, `src/*.ts`, `src/vite-env.d.ts`).

### Config & Test Exceptions Inside `chatbot/`
- `chatbot/vite.config.js`, `chatbot/vitest.config.js`, `chatbot/tests/setup.js`: remain `.js` as minimal configuration/bootstrap exceptions.
- `chatbot/tests/*.test.{mjs,js,jsx}` (67 test files): remain JS/JSX while `chatbot/src/` converts, avoiding unnecessary diff churn against upstream tests. Raw-filename `readFileSync` references in tests are updated only in the batch that converts the referenced source file.

### Deferred First-Party Subsystems (Out of Scope for Sub-project 1)
- `web/` (60 `web/app/*.js`, root `web/*.js`, `web/previewui/theme.js`, `web/extensions/agentflow-workspace/extension.js`, `web/*_test.js`): classic global-scope `<script>` SPA with no build step, directly embedded via `web/embed.go`, syntax-checked via `node --check` and concatenated/sliced as raw source strings by Go tests (`web/app_bundle_test.go`, `web/syntax_test.go`), and executed in `vm.Script` by `webtest/lib/load-app.mjs`.
- `webtest/` (103 `tests/*.test.mjs`, `lib/load-app.mjs`, `scripts/*.mjs`): `node --test` + `c8` (85% coverage gate).
- `e2e/` (61 `*.mjs` files): `node --test` + Playwright live acceptance suite.
- `internal/runtime/*.mjs` (4 files) and `internal/preview/*.js` (3 files): directly embedded into Go binaries via `//go:embed`.
- `local/` (`local/bin/loopforge.mjs` npm CLI bin, `local/dsh-plugin/index.js`, `cls_uploader.mjs` copies).

### Excluded Third-Party, Vendored, and Generated JavaScript
- `web/monaco/`, `web/vscode-web/`, `web/vendor/echarts/`
- Vendored `brainstorming/scripts/` copies under `local/.{claude,codebuddy,codex,cursor}/skills/`
- Generated Vite build output `web/native-chat/` (gitignored, built by `scripts/build-chatbot.sh` and `Dockerfile`).

---

## 4. Architecture Section 1: Mixed JS/TS Tooling, Compiler Config & Cross-Language Guards

### Dependencies (`chatbot/package.json` & `chatbot/package-lock.json`)
Add only the minimum `devDependencies` required to type-check React 19 + Vite 6:
- `typescript`
- `@types/react` (major version 19, matching `react: 19.3.1`)
- `@types/react-dom` (major version 19, matching `react-dom: 19.3.1`)

Update `chatbot/package-lock.json` via `npm --prefix chatbot install --save-dev` so `npm --prefix chatbot ci` in `scripts/build-chatbot.sh` and `Dockerfile` remains reproducible.

### Compiler Configuration (`chatbot/tsconfig.json` & `chatbot/src/vite-env.d.ts`)
- **`chatbot/tsconfig.json`**:
  ```json
  {
    "compilerOptions": {
      "target": "ES2022",
      "lib": ["ES2022", "DOM", "DOM.Iterable"],
      "module": "ESNext",
      "moduleResolution": "bundler",
      "jsx": "react-jsx",
      "strict": true,
      "allowJs": true,
      "checkJs": false,
      "noEmit": true,
      "isolatedModules": true,
      "skipLibCheck": true,
      "resolveJsonModule": true
    },
    "include": ["src"]
  }
  ```
  - `strict: true` enforces full strictness on every converted `.ts`/`.tsx` file immediately.
  - `allowJs: true` + `checkJs: false` lets converted TypeScript import unconverted `.js`/`.jsx` files and vice versa without blocking Batch 1 on pre-existing JS type errors.
  - `noEmit: true` ensures `tsc` never writes `.js` files into `chatbot/src/`; Vite 6 and Vitest 4 continue to own transpilation and bundle output to `web/native-chat/`.
- **`chatbot/src/vite-env.d.ts`**:
  - `/// <reference types="vite/client" />` (mirrors `local/tools/tcmcp/web/src/vite-env.d.ts`, providing types for `?inline` CSS and `.png`/`.svg` asset imports).
  - Ambient declarations for side-effect imports from `../../web/app/*.js` and shared `window` globals will be added incrementally under `chatbot/src/types/` only when a converted module requires them.

### Scripts, Build & Coverage Integration
- **`chatbot/package.json`**: add `"typecheck": "tsc --noEmit"`.
- **`scripts/build-chatbot.sh`**: run `npm --prefix chatbot run typecheck` alongside `npm --prefix chatbot test` and `npm --prefix chatbot run build` so `make build`, `make build-chatbot`, and CI (`platform.yml` `core` job) all gate on type-checking.
- **`chatbot/vitest.config.js`**:
  - Widen `test.include` from `["tests/**/*.test.{mjs,js,jsx}"]` to `["tests/**/*.test.{mjs,js,jsx,ts,tsx}"]`.
  - Widen `test.coverage.include` from `["src/**/*.{js,jsx}"]` to `["src/**/*.{js,jsx,ts,tsx}"]` so the existing 81% line-coverage threshold continues to include converted `.ts`/`.tsx` files.
- **`Dockerfile`**: unchanged (`npm --prefix chatbot run build` emits the exact same `web/native-chat/` artifacts).

### Cross-Language Repository Invariant Guards
Existing tests that scan `chatbot/src/` by file extension must recognize `.ts`/`.tsx` so converted modules cannot silently bypass repo-wide invariants:
- `web/hui_controls_test.go`: update `filepath.WalkDir("../chatbot/src", ...)` extension check to include `.ts` and `.tsx` alongside `.js`, `.jsx`, `.mjs`.
- `web/brand_test.go`: update `filepath.WalkDir` extension switch to include `.ts` and `.tsx`, and skip `.test.ts` / `.test.tsx` alongside `.test.js` / `.test.jsx`.
- `chatbot/tests/harness-select.test.mjs`: widen `readdirSync` filter from `/\.(jsx?|mjs)$/` to `/\.([jt]sx?|mjs)$/`.

Tests that read specific filenames directly (e.g. `web/theme_sync_test.go` reading `theme.js` and `App.jsx`, `web/gongfeng_oauth_notify_test.go` reading `QuickAccessWizard.jsx`, `webtest/tests/i18n-english-surface.test.mjs` reading `SidePanel.jsx`, `chatbot/tests/conversation-header-layout.test.mjs` reading `ConversationStatusIcon.jsx` and `App.jsx`, `chatbot/tests/message-order.test.mjs` reading `App.jsx`) remain untouched until the batch that converts those specific files.

---

## 5. Architecture Section 2: Phased Migration Order, Batch 1 & Boundary Conventions

### Phased Wave Plan (`chatbot/src/`)

Modules are ordered bottom-up by dependency depth, git churn, and cross-repo raw-filename test coupling:

1. **Wave 1 — Pure leaf utilities (0 local JS imports, lowest churn):**
   - **Batch 1 (initial conversion — 4 files, ~100 LOC):**
     - `chatbot/src/execution-target.js` → `chatbot/src/execution-target.ts` (6 lines, churn 1; imported with `.js` by `session-sections.js` and `useChat.js`, and extensionless by `ExecutionMachinePicker.jsx` — proving mixed JS/TS resolution works for both import styles).
     - `chatbot/src/local-id.js` → `chatbot/src/local-id.ts` (16 lines, churn 1; covered by `tests/local-id.test.mjs`).
     - `chatbot/src/title-reveal.js` → `chatbot/src/title-reveal.ts` (36 lines, churn 1; covered by `tests/title-reveal.test.mjs`).
     - `chatbot/src/artifact-autoreveal.js` → `chatbot/src/artifact-autoreveal.ts` (42 lines, churn 1; covered by `tests/artifact-autoreveal.test.mjs`).
   - **Remaining Wave 1 batches:** `image-load.js`, `menu-placement.js`, `composer-preferences.js`, `harness-select-model.js`, `effort.js`, `mentions.js`, `display-copy.js`, `element-context.js`, `agent-browser-links.js`, `session-history.js`, `local-conversation-fixtures.js`, `node-conversation.js`, `code-block.js`, `knowledge-citations.js`, and `theme.js` (updating `web/theme_sync_test.go` in that batch).
2. **Wave 2 — Domain/data helpers:** `platform.js`, `engines.js`, `credentials.js`, `session-status.js`, `session-unread.js`, `session-sections.js`, `message-info.js`, `message-queue.js`, `operations.js`, `presentation.js`, `runs.js`, `changes.js`, `activity.js`, `sop-designer.js`, `api.js`, `turn-navigator.js`.
3. **Wave 3 — Custom hooks:** `usePanelPresence.js`, `useArtifactPanelLayout.js`, `useNativeApprovals.js`, `useExecutionMachines.js`, `useWorkspaceChanges.js`, `useLocalConversations.js`, `useChat.js`.
4. **Wave 4 — Leaf UI components (`.jsx` → `.tsx`):** `HomeLogo.jsx`, `HarnessIcon.jsx`, `ModelProviderIcon.jsx`, `WorkspaceIDE.jsx`, `SlidingTabs.jsx`, `SessionContextMenu.jsx`, `ConversationStatusIcon.jsx` (with `chatbot/tests/conversation-header-layout.test.mjs`), `HarnessSelect.jsx`, `ModelPicker.jsx`, `ExecutionMachinePicker.jsx`, `PermissionPicker.jsx`, `SandboxPicker.jsx`, `MentionPicker.jsx`, `MessageInfo.jsx`, `QueuedMessages.jsx`, `RunAlerts.jsx`, `Participants.jsx`, `IssueContext.jsx`, `KnowledgeSources.jsx`, `GenerationDiagnostics.jsx`, `TurnNavigator.jsx`, `ReferenceInput.jsx`, `NativeApprovalPanel.jsx`, `cli-install.jsx`, `ui.jsx`, `HomeWelcome.jsx`.
5. **Wave 5 — Composite panels & Vite entry points (last):** `RichContent.jsx`, `ActivityTrace.jsx`, `SubagentSession.jsx`, `MessageHistory.jsx`, `ArtifactPanel.jsx`, `ChangesPanel.jsx`, `AgentBrowser.jsx`, `SidePanel.jsx` (with `webtest/tests/i18n-english-surface.test.mjs`), `SidebarPreview.jsx`, `QuickAccessWizard.jsx` (with `web/gongfeng_oauth_notify_test.go`), `SopRunPanel.jsx`, `SopDesigner.jsx`, `App.jsx` (with `web/theme_sync_test.go`, `chatbot/tests/conversation-header-layout.test.mjs`, `chatbot/tests/message-order.test.mjs`), and finally entry points `main.jsx` and `prompt-editor-entry.jsx` (updating `chatbot/index.html` and `chatbot/vite.config.js` only in that final batch).

### Typing & Boundary Conventions
- **Keep `.js`/`.jsx` relative import specifiers:** Because `tsconfig.json` uses `"moduleResolution": "bundler"` and Vite/Vitest resolve `./foo.js` to `./foo.ts` (and `./Foo.jsx` to `./Foo.tsx`), converting a module does **not** require touching unconverted callers or test imports.
- **Single implementation per module:** Convert in-place via `git mv <file>.js <file>.ts` (or `.jsx` → `.tsx`). Never leave parallel `.js` and `.ts` files for the same module so runtime resolution can never load stale JavaScript.
- **Preserve runtime behavior:** Keep all exported names, default values, coercion/nullability guards (e.g., `Number(...)` and `Number.isFinite(...)` in `artifact-autoreveal.ts`; optional-chaining guards for partial objects passed from unconverted JS callers), side effects, and serialization formats unchanged.
- **Strict, honest types:** Export clear structural interfaces/types (`type`/`interface`), prefer `unknown` + narrowing over `any`, and avoid `@ts-ignore` / `@ts-nocheck` (any unavoidable narrowing or assertion must be local and commented).
- **Minimal diff discipline:** Preserve existing comments, formatting, and directory structure; avoid unrelated refactors.

---

## 6. Architecture Section 3: Living Migration Guide, Upstream Sync Procedure & Verification Gates

### Living Migration Guide (`docs/typescript-migration.md`)
Created in `docs/` alongside `docs/upstream-sync.md`, documenting:
1. Current JS/TS inventory and minimal mixed JS/TS setup in `chatbot/`.
2. Migration wave order (Waves 1–5) and selection rationale.
3. Developer and CI commands (`dev`, `typecheck`, `test`, `coverage`, `build`, `go test ./web/...`).
4. Documented JS exceptions and deferred subsystems (`web/`, `webtest/`, `e2e/`, `internal/`, `local/`).
5. **Converted File Mapping Table:**
   `| Upstream JS Path | Fork TS Path | Last Upstream Commit Reviewed | Notes |`
   Recording only verified `upstream/main` commit SHAs (starting with `c382709c6734d815f1c09adf8f5dd68a7831a3bd` for Batch 1).
6. **Upstream Sync Runbook (9 steps):**
   1. `git fetch upstream` and inspect incoming commits relative to the recorded baseline (`git log --stat <baseline>..upstream/main`).
   2. Create a temporary sync branch from the fork's working branch (e.g., `sync/upstream-YYYYMMDD`).
   3. Merge `upstream/main` into the sync branch, preserving shared history.
   4. Identify incoming changes touching unconverted JS, already-converted JS→TS paths (via the mapping table), shared interfaces (`web/app/*.js`, Go HTTP/SSE contracts), package manifests, build configs, tests, and entry points.
   5. Apply relevant upstream changes to the corresponding `.ts`/`.tsx` files while preserving strict types and intended upstream runtime behavior.
   6. Review every converted file touched upstream even when Git reports a clean merge (do not rely on Git rename detection).
   7. Check for upstream `.js`/`.jsx` files reintroduced alongside `.ts`/`.tsx` replacements, duplicate implementations, or stale imports.
   8. Run all compatibility checks (`typecheck`, `coverage`, `scripts/build-chatbot.sh`, `go test ./web/...`).
   9. Update `Last Upstream Commit Reviewed` in `docs/typescript-migration.md` (and note any deferred items) only after verification passes.

### Verification Gates

1. **Pre-change baseline (run before editing `chatbot/` or `web/`):**
   - `npm --prefix chatbot ci --include=dev --no-audit --no-fund`
   - `npm --prefix chatbot run coverage`
   - `npm --prefix chatbot run build`
   - `go test ./web/... -count=1`
   Any pre-existing failures are recorded separately from migration work.

2. **Post-tooling & Post-Batch 1 verification:**
   - `npm --prefix chatbot run typecheck` (`tsc --noEmit` — must pass with 0 errors)
   - `npm --prefix chatbot run coverage` (all tests pass, line coverage >= 81% including `.ts` files)
   - `bash scripts/build-chatbot.sh` (typecheck + test + Vite build emitting `web/native-chat/index.html` and `web/native-chat/prompt-editor.js`)
   - `go test ./web/... -count=1` (verifies Go embed + `hui_controls_test.go` + `brand_test.go` + all web tests)
   - Duplicate-module check confirming no `.js`/`.ts` or `.jsx`/`.tsx` basename collision in `chatbot/src/`.

3. **Checkpoint 1 Report:**
   Stop after Batch 1 and report: files converted and selection rationale, tooling changes made, exact checks run and observed results, remaining JS and documented exceptions, upstream sync implications, and the recommended Batch 2.
