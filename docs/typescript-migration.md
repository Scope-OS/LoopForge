# TypeScript Migration Guide (LoopForge Fork)

This document tracks the gradual JavaScript-to-TypeScript migration in this fork (`Scope-OS/LoopForge`) while keeping upstream updates from `Tencent/LoopForge` manageable.

---

## 1. Upstream Relationship & Baseline

| Item | Verified Value |
|---|---|
| Fork `origin` remote | `git@github.com:Scope-OS/LoopForge.git` |
| `upstream` remote | `https://github.com/Tencent/LoopForge.git` |
| Upstream branch | `main` (`upstream/main`) |
| Migration branch | `chore/chatbot-ts-migration` |
| Verified upstream baseline | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` |

---

## 2. Current JavaScript / TypeScript Setup

- **Completed target (Sub-project 1):** `chatbot/src/` (83/83 first-party React 19 / Vite 6 / Vitest 4 modules migrated to `.ts`/`.tsx`, built into `web/native-chat/` and embedded by Go via `web/embed.go`).
- **Already TypeScript:** `local/tools/tcmcp/web/` (`vite.config.ts`, `src/*.ts`, `src/vite-env.d.ts`).
- **Mixed JS/TS support in `chatbot/`:**
  - `chatbot/package.json` adds `typescript`, `@types/react`, `@types/react-dom`, and `"typecheck": "tsc --noEmit"`.
  - `chatbot/tsconfig.json` uses `"strict": true`, `"allowJs": true`, `"checkJs": false`, `"noEmit": true`, `"moduleResolution": "bundler"`, `"jsx": "react-jsx"`, `"isolatedModules": true`, `"include": ["src"]`.
  - `chatbot/src/vite-env.d.ts` loads `vite/client` types (`?inline` CSS, `.png`, `.svg`).
  - Vite 6 and Vitest 4 continue to handle transpilation and bundle output (`web/native-chat/`). `tsc` never emits JS files into `chatbot/src/`.
  - `chatbot/vitest.config.js` includes `tests/**/*.test.{mjs,js,jsx,ts,tsx}` and measures coverage across `src/**/*.{js,jsx,ts,tsx}` (excluding `src/**/*.d.ts`), preserving the 81% line-coverage threshold.
  - `scripts/build-chatbot.sh` runs `npm --prefix chatbot run typecheck` alongside `test` and `build`.
  - Cross-language guards in `web/hui_controls_test.go`, `web/brand_test.go`, and `chatbot/tests/harness-select.test.mjs` scan `.ts` and `.tsx` in `chatbot/src/`.

### Boundary Conventions

- **Keep `.js`/`.jsx` relative import specifiers:** Under `"moduleResolution": "bundler"`, TypeScript, Vite, and Vitest resolve `./foo.js` → `./foo.ts` (and `./Foo.jsx` → `./Foo.tsx`). Keeping existing suffixes avoids touching unconverted JS callers and tests, minimizing upstream merge conflicts.
- **Single implementation per module:** Convert in-place (`git mv <name>.js <name>.ts` or `.jsx` → `.tsx`). Never maintain parallel `.js` and `.ts` files for the same module.
- **Preserve runtime behavior:** Keep existing defaults, runtime coercion/nullability guards (unconverted JS callers may still pass partial or untyped values), side effects, and serialization formats unchanged.
- **No blanket `any` / `@ts-ignore` / `@ts-nocheck`:** Use strict interfaces, `unknown`, and narrowing; keep any unavoidable assertion narrow and documented.

---

## 3. Migration Order & Rationale (`chatbot/src/`)

Modules convert bottom-up in five waves ordered by dependency depth, git churn, and raw-filename test coupling:

1. **Wave 1 — Pure leaf utilities (0 local JS imports, lowest churn):**
   - **Batch 1:** `execution-target.js`, `local-id.js`, `title-reveal.js`, `artifact-autoreveal.js`.
   - **Remaining Wave 1:** `image-load.js`, `menu-placement.js`, `composer-preferences.js`, `harness-select-model.js`, `effort.js`, `mentions.js`, `display-copy.js`, `element-context.js`, `agent-browser-links.js`, `session-history.js`, `local-conversation-fixtures.js`, `node-conversation.js`, `code-block.js`, `knowledge-citations.js`, and `theme.js` (update `web/theme_sync_test.go` in the same batch).
2. **Wave 2 — Domain & state helpers:** `platform.js`, `engines.js`, `credentials.js`, `session-status.js`, `session-unread.js`, `session-sections.js`, `message-info.js`, `message-queue.js`, `operations.js`, `presentation.js`, `runs.js`, `changes.js`, `activity.js`, `sop-designer.js`, `api.js`, `turn-navigator.js`.
3. **Wave 3 — Custom React hooks:** `usePanelPresence.js`, `useArtifactPanelLayout.js`, `useNativeApprovals.js`, `useExecutionMachines.js`, `useWorkspaceChanges.js`, `useLocalConversations.js`, `useChat.js`.
4. **Wave 4 — Leaf UI components (`.jsx` → `.tsx`):** `HomeLogo.jsx`, `HarnessIcon.jsx`, `ModelProviderIcon.jsx`, `WorkspaceIDE.jsx`, `SlidingTabs.jsx`, `SessionContextMenu.jsx`, `ConversationStatusIcon.jsx` (with `chatbot/tests/conversation-header-layout.test.mjs`), `HarnessSelect.jsx`, `ModelPicker.jsx`, `ExecutionMachinePicker.jsx`, `PermissionPicker.jsx`, `SandboxPicker.jsx`, `MentionPicker.jsx`, `MessageInfo.jsx`, `QueuedMessages.jsx`, `RunAlerts.jsx`, `Participants.jsx`, `IssueContext.jsx`, `KnowledgeSources.jsx`, `GenerationDiagnostics.jsx`, `TurnNavigator.jsx`, `ReferenceInput.jsx`, `NativeApprovalPanel.jsx`, `cli-install.jsx`, `ui.jsx`, `HomeWelcome.jsx`.
5. **Wave 5 — Composite panels & Vite entry points (last):** `RichContent.jsx`, `ActivityTrace.jsx`, `SubagentSession.jsx`, `MessageHistory.jsx`, `ArtifactPanel.jsx`, `ChangesPanel.jsx`, `AgentBrowser.jsx`, `SidePanel.jsx` (with `webtest/tests/i18n-english-surface.test.mjs`), `SidebarPreview.jsx`, `QuickAccessWizard.jsx` (with `web/gongfeng_oauth_notify_test.go`), `SopRunPanel.jsx`, `SopDesigner.jsx`, `App.jsx` (with `web/theme_sync_test.go`, `chatbot/tests/conversation-header-layout.test.mjs`, `chatbot/tests/message-order.test.mjs`), and entry points `main.jsx` & `prompt-editor-entry.jsx` (updating `chatbot/index.html` and `chatbot/vite.config.js` only in that final batch).

---

## 4. Development, Type-Checking, Testing & Build Commands

```bash
# Development server (unchanged)
npm --prefix chatbot run dev

# Type-check converted TypeScript (strict)
npm --prefix chatbot run typecheck

# Unit & component tests (CI uses Node 22; on Node >= 25 set NODE_OPTIONS="--no-experimental-webstorage")
npm --prefix chatbot test
npm --prefix chatbot run coverage

# Production frontend bundle (outputs to web/native-chat/)
npm --prefix chatbot run build

# Full chatbot CI gate (ci + typecheck + test + build)
bash scripts/build-chatbot.sh

# Go embedding & cross-language frontend invariant tests (requires web/native-chat/ built)
go test ./web/... -count=1

# Duplicate-module check (must report zero .js/.ts or .jsx/.tsx collisions in chatbot/src/)
python3 -c '
import glob, os
bases = {}
for p in glob.glob("chatbot/src/*"):
    if p.endswith(".d.ts"): continue
    stem, ext = os.path.splitext(p)
    if ext in {".js", ".jsx", ".ts", ".tsx"}:
        bases.setdefault(stem, []).append(ext)
dups = {k: v for k, v in bases.items() if len(v) > 1}
assert not dups, f"Duplicate modules: {dups}"
print("OK: no duplicate JS/TS modules in chatbot/src")
'
```

---

## 5. Documented JS Exceptions & Intentional Non-TS Subsystems

**100% of first-party production JavaScript and `chatbot/tests/` across the repository are migrated** (`chatbot/src/`: 83 modules in Section 7; `web/`: 78 modules in `web/ts/` in Section 8; `internal/preview/`, `internal/runtime/`, and `local/` runtime scripts: 12 upstream scripts / 10 TypeScript sources in Section 9; `chatbot/tests/`: `68/68` files — `setup.ts` + 67 test files — in Section 10). The remaining tracked `.js`/`.jsx`/`.mjs`/`.cjs` files intentionally stay JavaScript to keep test/config tooling minimal and avoid modifying vendored upstream skills:

### Configuration & Separate Test Suites (204 files + 2 configs)
- `chatbot/vite.config.js`, `chatbot/vitest.config.js`: remain `.js` for minimal tooling footprint.
- `web/*_test.js` (33 files) and `web/hui_fake_dom.js`: standalone Node test helpers invoked directly by Go `exec.Command("node", ...)`.
- `webtest/` (109 files: 106 `tests/*.test.mjs`, `lib/load-app.mjs`, 2 scripts under `webtest/scripts/`): `node --test` + `c8` suite (85% line-coverage gate over compiled `web/` scripts).
- `e2e/` (61 `*.mjs` files): Playwright + `node --test` live acceptance suite.

### Excluded Third-Party, Vendored & Generated JavaScript
- `web/monaco/`, `web/vscode-web/`, `web/vendor/echarts/`
- Vendored `brainstorming/scripts/{helper.js,server.cjs}` (8 files across `local/.{agents,claude,codebuddy,codex,cursor}/skills/`)
- Generated `web/native-chat/` bundles and gitignored compiled outputs under `web/`, `internal/preview/`, `internal/runtime/`, and `local/`.

---

## 6. Upstream Sync Procedure

Follow these steps whenever pulling updates from `upstream/main` (`https://github.com/Tencent/LoopForge.git`):

1. **Fetch upstream and inspect incoming commit range** relative to the recorded baseline:
   ```bash
   git fetch upstream main
   git log --oneline --stat <recorded-baseline>..upstream/main
   ```
2. **Create a temporary sync branch** from the fork's working branch:
   ```bash
   git checkout -b sync/upstream-$(date +%Y%m%d)
   ```
3. **Merge `upstream/main`** using the repository's history-preserving policy (`git merge --no-ff upstream/main` or `git merge upstream/main`).
4. **Identify incoming changes** affecting:
   - Unconverted JavaScript (vendored `brainstorming/scripts/` and test suites under `web/*_test.js`, `chatbot/tests/`, `webtest/`, `e2e/`).
   - JavaScript files already converted to TypeScript (check every path in the Section 7 `chatbot/src/`, Section 8 `web/`, and Section 9 `internal/`/`local/` mapping tables, as Git rename detection is not guaranteed).
   - Shared interfaces and callers (Go HTTP/SSE payloads, `window` messages, `web/ts/types/*.d.ts`, `web/ts/extensions/types/vscode.d.ts`, `internal/preview/ts/globals.d.ts`).
   - Package manifests, build configuration, tests, and runtime entry points (`chatbot/package.json`, `web/tsconfig*.json`, `internal/*/tsconfig.json`, `local/tsconfig.json`, `scripts/build-web.sh`, `scripts/build-runtime-js.sh`, `scripts/build-local-js.sh`, `scripts/build-chatbot.sh`, `Dockerfile`, `chatbot/index.html`).
5. **Apply upstream changes to converted TypeScript files** while preserving strict types and intended upstream runtime behavior.
6. **Review converted files even when Git reports a clean merge** to verify no upstream logic change was missed or silently dropped.
7. **Check for reintroduced upstream `.js`/`.jsx`/`.mjs` files**, duplicate `.js`+`.ts` / `.jsx`+`.tsx` / `.mjs`+`.mts` modules (`scripts/build-web.sh`, `scripts/build-runtime-js.sh`, and `scripts/build-local-js.sh` enforce this for their directories), or stale imports (run the duplicate-module check above for `chatbot/src/`).
8. **Run all affected compatibility checks** before considering the sync complete:
   - `bash scripts/build-web.sh` (also runs `scripts/build-runtime-js.sh`)
   - `bash scripts/build-local-js.sh`
   - `npm --prefix webtest run coverage`
   - `npm --prefix chatbot run typecheck`
   - `npm --prefix chatbot run coverage`
   - `bash scripts/build-chatbot.sh`
   - `go test ./web/... ./internal/preview/... -count=1 && go vet ./...`
   - `(cd local && python3 scripts/build-classic-hosts.py --check && bash scripts/test-observability.sh && bash scripts/smoke-npm.sh)`
   - Plus full `go test ./...` if Go files or Go-embedded assets changed.
9. **Update `Last Upstream Commit Reviewed`** in the mapping tables below (and record any deferred changes) only after verification passes.

---

## 7. Converted File Mapping

| Upstream JS Path | Fork TS Path | Last Upstream Commit Reviewed | Notes |
|---|---|---|---|
| `chatbot/src/execution-target.js` | `chatbot/src/execution-target.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 leaf utility; imported via `.js` and extensionless callers |
| `chatbot/src/local-id.js` | `chatbot/src/local-id.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 leaf utility |
| `chatbot/src/title-reveal.js` | `chatbot/src/title-reveal.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 leaf utility |
| `chatbot/src/artifact-autoreveal.js` | `chatbot/src/artifact-autoreveal.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 leaf utility |
| `chatbot/src/image-load.js` | `chatbot/src/image-load.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 leaf utility |
| `chatbot/src/menu-placement.js` | `chatbot/src/menu-placement.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 leaf utility |
| `chatbot/src/composer-preferences.js` | `chatbot/src/composer-preferences.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 leaf hook/storage utility |
| `chatbot/src/effort.js` | `chatbot/src/effort.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 leaf utility |
| `chatbot/src/mentions.js` | `chatbot/src/mentions.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 leaf utility |
| `chatbot/src/display-copy.js` | `chatbot/src/display-copy.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 leaf utility; added `chatbot/src/types/web-globals.d.ts` for `window.lfTranslate` |
| `chatbot/src/harness-select-model.js` | `chatbot/src/harness-select-model.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 leaf utility |
| `chatbot/src/agent-browser-links.js` | `chatbot/src/agent-browser-links.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 leaf utility |
| `chatbot/src/session-history.js` | `chatbot/src/session-history.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 leaf utility |
| `chatbot/src/theme.js` | `chatbot/src/theme.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 leaf utility; updated `web/theme_sync_test.go` |
| `chatbot/src/element-context.js` | `chatbot/src/element-context.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 leaf utility |
| `chatbot/src/local-conversation-fixtures.js` | `chatbot/src/local-conversation-fixtures.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 leaf fixture builder |
| `chatbot/src/node-conversation.js` | `chatbot/src/node-conversation.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 leaf utility |
| `chatbot/src/code-block.js` | `chatbot/src/code-block.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 leaf utility (completes Wave 1) |
| `chatbot/src/knowledge-citations.js` | `chatbot/src/knowledge-citations.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 leaf utility (completes Wave 1) |
| `chatbot/src/platform.js` | `chatbot/src/platform.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 domain helper |
| `chatbot/src/engines.js` | `chatbot/src/engines.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 domain helper |
| `chatbot/src/session-status.js` | `chatbot/src/session-status.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 domain helper |
| `chatbot/src/session-unread.js` | `chatbot/src/session-unread.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 domain helper |
| `chatbot/src/message-info.js` | `chatbot/src/message-info.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 domain helper |
| `chatbot/src/credentials.js` | `chatbot/src/credentials.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 7 Wave 2 domain helper |
| `chatbot/src/session-sections.js` | `chatbot/src/session-sections.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 7 Wave 2 domain helper |
| `chatbot/src/message-queue.js` | `chatbot/src/message-queue.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 7 Wave 2 domain helper |
| `chatbot/src/operations.js` | `chatbot/src/operations.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 7 Wave 2 domain helper |
| `chatbot/src/presentation.js` | `chatbot/src/presentation.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 7 Wave 2 domain helper |
| `chatbot/src/runs.js` | `chatbot/src/runs.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 2 domain helper |
| `chatbot/src/changes.js` | `chatbot/src/changes.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 2 domain helper |
| `chatbot/src/sop-designer.js` | `chatbot/src/sop-designer.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 2 domain helper |
| `chatbot/src/turn-navigator.js` | `chatbot/src/turn-navigator.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 2 domain helper |
| `chatbot/src/api.js` | `chatbot/src/api.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 9 Wave 2 domain helper (completes Wave 2) |
| `chatbot/src/activity.js` | `chatbot/src/activity.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 9 Wave 2 domain helper (completes Wave 2) |
| `chatbot/src/usePanelPresence.js` | `chatbot/src/usePanelPresence.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 custom hook |
| `chatbot/src/useArtifactPanelLayout.js` | `chatbot/src/useArtifactPanelLayout.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 custom hook |
| `chatbot/src/useNativeApprovals.js` | `chatbot/src/useNativeApprovals.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 custom hook |
| `chatbot/src/useExecutionMachines.js` | `chatbot/src/useExecutionMachines.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 custom hook |
| `chatbot/src/useWorkspaceChanges.js` | `chatbot/src/useWorkspaceChanges.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 custom hook |
| `chatbot/src/useLocalConversations.js` | `chatbot/src/useLocalConversations.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 custom hook |
| `chatbot/src/useChat.js` | `chatbot/src/useChat.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 11 Wave 3 custom hook (completes Wave 3) |
| `chatbot/src/HomeLogo.jsx` | `chatbot/src/HomeLogo.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 leaf UI component |
| `chatbot/src/HomeWelcome.jsx` | `chatbot/src/HomeWelcome.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 leaf UI component |
| `chatbot/src/SidebarPreview.jsx` | `chatbot/src/SidebarPreview.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 leaf UI component |
| `chatbot/src/WorkspaceIDE.jsx` | `chatbot/src/WorkspaceIDE.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 leaf UI component |
| `chatbot/src/ConversationStatusIcon.jsx` | `chatbot/src/ConversationStatusIcon.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 leaf UI component |
| `chatbot/src/SlidingTabs.jsx` | `chatbot/src/SlidingTabs.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 leaf UI component |
| `chatbot/src/HarnessIcon.jsx` | `chatbot/src/HarnessIcon.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 leaf UI component |
| `chatbot/src/ModelProviderIcon.jsx` | `chatbot/src/ModelProviderIcon.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 leaf/picker UI component |
| `chatbot/src/SessionContextMenu.jsx` | `chatbot/src/SessionContextMenu.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 leaf/picker UI component |
| `chatbot/src/HarnessSelect.jsx` | `chatbot/src/HarnessSelect.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 leaf/picker UI component |
| `chatbot/src/SandboxPicker.jsx` | `chatbot/src/SandboxPicker.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 leaf/picker UI component |
| `chatbot/src/ExecutionMachinePicker.jsx` | `chatbot/src/ExecutionMachinePicker.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 leaf/picker UI component |
| `chatbot/src/PermissionPicker.jsx` | `chatbot/src/PermissionPicker.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 leaf/picker UI component |
| `chatbot/src/ModelPicker.jsx` | `chatbot/src/ModelPicker.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 leaf/picker UI component |
| `chatbot/src/QueuedMessages.jsx` | `chatbot/src/QueuedMessages.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 UI component |
| `chatbot/src/MessageInfo.jsx` | `chatbot/src/MessageInfo.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 UI component |
| `chatbot/src/Participants.jsx` | `chatbot/src/Participants.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 UI component |
| `chatbot/src/NativeApprovalPanel.jsx` | `chatbot/src/NativeApprovalPanel.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 UI component |
| `chatbot/src/ReferenceInput.jsx` | `chatbot/src/ReferenceInput.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 UI component |
| `chatbot/src/MentionPicker.jsx` | `chatbot/src/MentionPicker.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 UI component |
| `chatbot/src/IssueContext.jsx` | `chatbot/src/IssueContext.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 UI component |
| `chatbot/src/KnowledgeSources.jsx` | `chatbot/src/KnowledgeSources.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 UI component |
| `chatbot/src/cli-install.jsx` | `chatbot/src/cli-install.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 UI component |
| `chatbot/src/RunAlerts.jsx` | `chatbot/src/RunAlerts.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 UI component |
| `chatbot/src/GenerationDiagnostics.jsx` | `chatbot/src/GenerationDiagnostics.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 16 Wave 4 UI component (completes Wave 4) |
| `chatbot/src/TurnNavigator.jsx` | `chatbot/src/TurnNavigator.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 16 Wave 4 UI component (completes Wave 4) |
| `chatbot/src/ui.jsx` | `chatbot/src/ui.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 16 Wave 4 shared UI primitives (completes Wave 4) |
| `chatbot/src/SubagentSession.jsx` | `chatbot/src/SubagentSession.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 17 Wave 5 trace & panel UI component |
| `chatbot/src/ChangesPanel.jsx` | `chatbot/src/ChangesPanel.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 17 Wave 5 workspace changes panel |
| `chatbot/src/MessageHistory.jsx` | `chatbot/src/MessageHistory.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 17 Wave 5 message history & turn scroller |
| `chatbot/src/ActivityTrace.jsx` | `chatbot/src/ActivityTrace.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 17 Wave 5 activity timeline component |
| `chatbot/src/ArtifactPanel.jsx` | `chatbot/src/ArtifactPanel.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 18 Wave 5 artifact & preview panel |
| `chatbot/src/RichContent.jsx` | `chatbot/src/RichContent.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 18 Wave 5 rich content & attachment renderer |
| `chatbot/src/SidePanel.jsx` | `chatbot/src/SidePanel.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 18 Wave 5 side panel & draft card; updated `harness-select.test.mjs`, `webtest/tests/i18n-english-surface.test.mjs` |
| `chatbot/src/AgentBrowser.jsx` | `chatbot/src/AgentBrowser.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 19 Wave 5 agent browser & screencast view |
| `chatbot/src/SopDesigner.jsx` | `chatbot/src/SopDesigner.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 19 Wave 5 LOOP designer panel |
| `chatbot/src/SopRunPanel.jsx` | `chatbot/src/SopRunPanel.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 19 Wave 5 LOOP run panel; updated `harness-select.test.mjs` |
| `chatbot/src/QuickAccessWizard.jsx` | `chatbot/src/QuickAccessWizard.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 20 Wave 5 quick-access wizard; updated `web/gongfeng_oauth_notify_test.go` |
| `chatbot/src/App.jsx` | `chatbot/src/App.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 21 Wave 5 root app component; updated `web/theme_sync_test.go`, `chatbot/tests/harness-select.test.mjs`, `chatbot/tests/message-order.test.mjs`, `chatbot/tests/conversation-header-layout.test.mjs` |
| `chatbot/src/main.jsx` | `chatbot/src/main.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 21 Wave 5 workbench entry point; updated `chatbot/index.html`, `chatbot/tests/harness-select.test.mjs` |
| `chatbot/src/prompt-editor-entry.jsx` | `chatbot/src/prompt-editor-entry.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 21 Wave 5 prompt-editor Shadow DOM entry point; updated `chatbot/vite.config.js` (completes all 83/83 `chatbot/src/` modules) |

---

## 8. Sub-project 2: `web/` Migration (`chore/web-ts-migration`)

### Setup & Emit Architecture
- **Source & output:** First-party browser scripts and the VS Code Web workspace extension under `web/` live under `web/ts/` (`web/<rel>.js` → `web/ts/<rel>.ts` via `git mv`). `scripts/build-web.sh` runs both `tsc -p web/tsconfig.json` and `tsc -p web/tsconfig.extension.json` (`chatbot/node_modules/.bin/tsc`, TypeScript 7.0.2) to emit classic browser/CommonJS scripts back to `web/<rel>.js` (`"module": "preserve"`, `"moduleDetection": "legacy"`, `"strict": true`). The extension build isolates its `"lib": ["ES2022"]` + ambient `vscode` API types (`web/ts/extensions/types/vscode.d.ts`) from DOM globals.
- **Git & upstream hygiene:** Emitted `web/<rel>.js` files are gitignored so source `.ts` and compiled `.js` are never both tracked by git (`scripts/build-web.sh` fails if a tracked duplicate `.js` exists). `web/embed.go`, `web/*.html` `<script src>` paths, `web/previewui/index.go`, and `webtest` `vm.Script` loaders remain unchanged.
- **Commands:**
  - Compile `web/ts/` → `web/`: `bash scripts/build-web.sh` (or `make build-web`)
  - Browser-free SPA unit & coverage gate (`>=85%` lines): `npm --prefix webtest run coverage`
  - Verify Go embedding & JS invariants: `go test ./web/... -count=1`
  - Full Docker / binary builds (`Dockerfile`, `scripts/build-binaries.sh`, `scripts/build-chatbot.sh`, `Makefile`) invoke `scripts/build-web.sh` before Go embeds `web/` or Vite bundles `chatbot/` (with `LOOPFORGE_SKIP_WEB_BUILD=1` set on the Go builder stage in `Dockerfile` because the preceding `chatbot` stage already copied compiled JS into `/out/web-js/`).
- **Remaining JS & documented exceptions in `web/`:**
  - **100% of first-party production scripts under `web/` are migrated to `web/ts/`** (browser scripts via `web/tsconfig.json`, VS Code Web workspace extension via `web/tsconfig.extension.json`).
  - Only `web/*_test.js` (standalone Node test helpers invoked by Go `exec.Command("node", ...)`), `web/hui_fake_dom.js` (shared Node fake DOM harness), and excluded third-party/generated assets (`web/monaco/`, `web/vscode-web/`, `web/vendor/`, `web/native-chat/`) remain JS.
- **Wave order:**
  - **Wave 1 (Standalone & PreviewUI scripts — lowest coupling):** `boot-theme.js`, `boot.js`, `gongfeng-oauth-done.js`, `knowledge-oauth-done.js`, `bot-bind.js`, `bot-approve.js`, `login.js`, `previewui/theme.js`.
  - **Wave 2+ (SPA utilities, HUI controls, view modules, core shell):** standalone page helpers (`vscode.js`, `rooms.js`, `knowledge.js`, `evolution.js`, `orchestrate.js`), leaf `web/app/*.js` controls & helpers, and finally `web/app.js` + feature modules + `web/app/start.js` with shared classic-script global declarations in `web/ts/types/`.

### Converted File Mapping (`web/`)

| Upstream JS Path | Fork TS Source Path | Emitted Ignored Path | Last Upstream Commit Reviewed | Notes |
|---|---|---|---|---|
| `web/boot-theme.js` | `web/ts/boot-theme.ts` | `/web/boot-theme.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 early head theme script |
| `web/boot.js` | `web/ts/boot.ts` | `/web/boot.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 early i18n/lang bootstrap script |
| `web/gongfeng-oauth-done.js` | `web/ts/gongfeng-oauth-done.ts` | `/web/gongfeng-oauth-done.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 OAuth popup completion script; updated `web/gongfeng_oauth_notify_test.go` and `internal/httpapi/studio_test.go` spacing |
| `web/knowledge-oauth-done.js` | `web/ts/knowledge-oauth-done.ts` | `/web/knowledge-oauth-done.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 knowledge OAuth popup completion script; updated `internal/httpapi/knowledge_oauth_test.go` spacing |
| `web/bot-bind.js` | `web/ts/bot-bind.ts` | `/web/bot-bind.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 1 standalone bot binding page script |
| `web/bot-approve.js` | `web/ts/bot-approve.ts` | `/web/bot-approve.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 1 standalone bot draft approval page script |
| `web/login.js` | `web/ts/login.ts` | `/web/login.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 1 standalone login page script |
| `web/previewui/theme.js` | `web/ts/previewui/theme.ts` | `/web/previewui/theme.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 1 preview site picker theme/search script |
| `web/app/git-ssh.js` | `web/ts/app/git-ssh.ts` | `/web/app/git-ssh.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2 shared Git URL/SSH/HTTPS parsers (also imported by `chatbot/src/`) |
| `web/app/hui-tooltip.js` | `web/ts/app/hui-tooltip.ts` | `/web/app/hui-tooltip.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2 shared HUI tooltip delegation widget |
| `web/app/hover-ink.js` | `web/ts/app/hover-ink.ts` | `/web/app/hover-ink.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2 shared hover ink interaction directive |
| `web/app/sliding-tabs.js` | `web/ts/app/sliding-tabs.ts` | `/web/app/sliding-tabs.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2 shared sliding-tabs indicator widget |
| `web/app/hui-upload.js` | `web/ts/app/hui-upload.ts` | `/web/app/hui-upload.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 2 HUI upload zone control |
| `web/app/hui-date.js` | `web/ts/app/hui-date.ts` | `/web/app/hui-date.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 2 HUI date picker control |
| `web/app/hui-select.js` | `web/ts/app/hui-select.ts` | `/web/app/hui-select.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 2 HUI select & HuiPopover/HuiAuto registry |
| `web/app/sidebar-mode-motion.js` | `web/ts/app/sidebar-mode-motion.ts` | `/web/app/sidebar-mode-motion.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 2 sidebar mode transition snapshot/animation helper |
| `web/app/dashboards.js` | `web/ts/app/dashboards.ts` | `/web/app/dashboards.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 2 dashboard metrics & formatting helpers |
| `web/app/flow-history.js` | `web/ts/app/flow-history.ts` | `/web/app/flow-history.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 2 flow designer undo/redo history controller |
| `web/app/revisions.js` | `web/ts/app/revisions.ts` | `/web/app/revisions.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 2 revision history modal, diff, and MCP import helpers |
| `web/app/run-activation.js` | `web/ts/app/run-activation.ts` | `/web/app/run-activation.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 2 async run activation and workspace restore poller |
| `web/app/notification-editor.js` | `web/ts/app/notification-editor.ts` | `/web/app/notification-editor.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 2 shared Bot notification editor for LOOPs & schedules |
| `web/i18n.js` | `web/ts/i18n.ts` | `/web/i18n.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 runtime DOM translation and language switcher |
| `web/i18n-en.js` | `web/ts/i18n-en.ts` | `/web/i18n-en.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 English translation dictionaries |
| `web/vscode.js` | `web/ts/vscode.ts` | `/web/vscode.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 VS Code Web workbench bootstrapper & toolbar; updated `web/workspace_preparation_test.go` slice spacing |
| `web/app/knowledge-refs.js` | `web/ts/app/knowledge-refs.ts` | `/web/app/knowledge-refs.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 2 personal knowledge connector picker (also imported by `chatbot/src/`) |
| `web/app.js` | `web/ts/app.ts` | `/web/app.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 7 Wave 3 main SPA shell, API client, router, modals, Markdown/code highlighter; updated `tsc` whitespace/strict-eval assertions in `web/assets_detail_test.go`, `web/assistant_settings_test.go`, `web/boot_loader_test.go`, `web/default_project_test.go`, `web/run_queue_test.go`, `web/sop_catalog_harness_test.go`, `web/syntax_test.go`, `web/theme_migration_test.go`, `web/theme_sync_test.go`, `web/toast_harness_test.go`, `web/topbar_title_test.go` |
| `web/app/start.js` | `web/ts/app/start.ts` | `/web/app/start.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 7 Wave 3 SPA bootstrapper and entry point; updated `web/boot_loader_test.go` whitespace check |
| `web/app/platform-public-url.js` | `web/ts/app/platform-public-url.ts` | `/web/app/platform-public-url.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 3 platform public URL admin card |
| `web/app/github-connect.js` | `web/ts/app/github-connect.ts` | `/web/app/github-connect.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 3 GitHub Device Flow connector and repository picker |
| `web/app/issue-bulk-delete.js` | `web/ts/app/issue-bulk-delete.ts` | `/web/app/issue-bulk-delete.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 3 bulk issue selection and delete workflow |
| `web/app/platform-ssh-hosts.js` | `web/ts/app/platform-ssh-hosts.ts` | `/web/app/platform-ssh-hosts.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 3 platform trusted Git SSH hosts admin card |
| `web/app/git-ssh-keys.js` | `web/ts/app/git-ssh-keys.ts` | `/web/app/git-ssh-keys.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 8 Wave 3 personal Git SSH key manager dialog |
| `web/app/flow-palette.js` | `web/ts/app/flow-palette.ts` | `/web/app/flow-palette.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 9 Wave 3 flow designer icon set, node palette, and LOOP switcher; updated `web/flow_copy_name_test.go` comma spacing |
| `web/app/flow-viewport.js` | `web/ts/app/flow-viewport.ts` | `/web/app/flow-viewport.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 9 Wave 3 flow designer canvas pan/zoom/minimap viewport |
| `web/app/repo_drawer.js` | `web/ts/app/repo_drawer.ts` | `/web/app/repo_drawer.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 9 Wave 3 project repository add/edit drawer |
| `web/app/assistant-models.js` | `web/ts/app/assistant-models.ts` | `/web/app/assistant-models.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 9 Wave 3 shared AI model & executor catalog picker |
| `web/app/git-http-credentials.js` | `web/ts/app/git-http-credentials.ts` | `/web/app/git-http-credentials.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 9 Wave 3 personal Git HTTP(S) token manager dialog |
| `web/app/platform-https-hosts.js` | `web/ts/app/platform-https-hosts.ts` | `/web/app/platform-https-hosts.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 platform Git HTTPS/HTTP host trust cards |
| `web/app/mcp.js` | `web/ts/app/mcp.ts` | `/web/app/mcp.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 MCP catalog, custom form, and mcp.json import; updated `web/mcp_harness_test.go` & `web/syntax_test.go` (`TestMCPLogoHasBrokenImageFallback`) for `tsc` spacing |
| `web/app/shared-schedules.js` | `web/ts/app/shared-schedules.ts` | `/web/app/shared-schedules.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 shared schedule market, publish preflight, and version comparison |
| `web/app/schedule-executions.js` | `web/ts/app/schedule-executions.ts` | `/web/app/schedule-executions.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 scheduled execution dashboard and trace diagnostics |
| `web/app/project-wizard.js` | `web/ts/app/project-wizard.ts` | `/web/app/project-wizard.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 10 Wave 3 multi-step new project wizard dialog |
| `web/app/evolution-simple.js` | `web/ts/app/evolution-simple.ts` | `/web/app/evolution-simple.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 11 Wave 4 evolution simplified asset-group queue and traffic actions |
| `web/app/evolution-review.js` | `web/ts/app/evolution-review.ts` | `/web/app/evolution-review.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 11 Wave 4 evolution review diff, trial table, and evidence panels |
| `web/app/evolution-home.js` | `web/ts/app/evolution-home.ts` | `/web/app/evolution-home.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 11 Wave 4 evolution home task list and SOP detection settings |
| `web/app/evolution-story.js` | `web/ts/app/evolution-story.ts` | `/web/app/evolution-story.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 11 Wave 4 evolution replay effects, release advice, and artifact evidence |
| `web/app/observability-dashboard.js` | `web/ts/app/observability-dashboard.ts` | `/web/app/observability-dashboard.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 observability dashboard summary, Vibe Coding, and member token cards |
| `web/app/obs-charts.js` | `web/ts/app/obs-charts.ts` | `/web/app/obs-charts.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 ECharts wrapper layer and pure option constructors; updated `web/obs_charts_test.go` (`TestEChartsVendoredAndEmbedded`) for `tsc` spacing |
| `web/app/project-credentials.js` | `web/ts/app/project-credentials.ts` | `/web/app/project-credentials.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 12 Wave 4 project credentials management page and flow credential picker |
| `web/app/access.js` | `web/ts/app/access.ts` | `/web/app/access.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 access tokens, MCP setup prompt, and command palette; updated `web/syntax_test.go` (`TestGotoCredentialBranches`, `TestCodexStyleLeftMiniRailLayout`) for `tsc` spacing |
| `web/app/skillhub.js` | `web/ts/app/skillhub.ts` | `/web/app/skillhub.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 SkillHub marketplace browser, detail drawer, and install/update dialogs |
| `web/app/composer.js` | `web/ts/app/composer.ts` | `/web/app/composer.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 requirement composer modal and TAPD/issue creation; updated `web/syntax_test.go` (`TestRequirementDirectCreateUI`) for `tsc` spacing |
| `web/app/bots.js` | `web/ts/app/bots.ts` | `/web/app/bots.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 13 Wave 4 notification bots setup wizard, delivery watch, and interaction history |
| `web/app/issue-attachments.js` | `web/ts/app/issue-attachments.ts` | `/web/app/issue-attachments.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 requirement attachments, HTML prototype preview/composer, and Markdown HTML block enhancer |
| `web/app/agents.js` | `web/ts/app/agents.ts` | `/web/app/agents.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 role catalog, model/effort pickers, and role wizard persistence; updated `web/syntax_test.go` (`TestGenericTemplateEditorUsesBundledRoles`, `TestGenericRoleSaveSendsTheVersionItEdited`) for `tsc` spacing/null-safe workflow id |
| `web/app/issue-model.js` | `web/ts/app/issue-model.ts` | `/web/app/issue-model.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 requirement/issue status derivation, playbook normalization, and action menu; updated `web/syntax_test.go` (`TestTAPDImportUI`, `TestIssueFilterAndManualCloseUI`) for `tsc` spacing |
| `web/app/sops.js` | `web/ts/app/sops.ts` | `/web/app/sops.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 14 Wave 4 LOOP catalog, template adoption, preflight check, and FLIP card motion; updated `web/sop_catalog_harness_test.go`, `web/sops_harness_test.go`, and `web/syntax_test.go` (`TestGenericTemplateRequirementPreflight`) for `tsc` spacing/strict nullability |
| `web/knowledge.js` | `web/ts/knowledge.ts` | `/web/knowledge.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 knowledge center connection, source scoping, role toggle, distill review, and search drawer |
| `web/rooms.js` | `web/ts/rooms.ts` | `/web/rooms.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 project room messaging, `@` mentions, issue/LOOP dispatch, and approvals |
| `web/workbench.js` | `web/ts/workbench.ts` | `/web/workbench.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 standalone Codex-style space workbench (`window.LoopForgeWorkbench`) |
| `web/orchestrate.js` | `web/ts/orchestrate.ts` | `/web/orchestrate.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 15 Wave 4 LOOP designer streaming AI orchestrator, canvas animation, and edit merge |
| `web/app/projects.js` | `web/ts/app/projects.ts` | `/web/app/projects.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 16 Wave 5 project switcher, context header, admin directory, members/join review, and TAPD settings; updated `web/topbar_harness_test.go` for `tsc` spacing |
| `web/app/assistant-settings.js` | `web/ts/app/assistant-settings.ts` | `/web/app/assistant-settings.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 16 Wave 5 personal assistant preferences UI, validation, and model/effort cascade |
| `web/app/assets.js` | `web/ts/app/assets.ts` | `/web/app/assets.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 16 Wave 5 rules/skills/sandboxes capability asset catalog, file tree upload/preview, and Dockerfile setup; updated `web/syntax_test.go` (`TestRuleGlobalSOPPicker`, `TestAssetSaveKeepsSelectedIdentity`) for `tsc` spacing |
| `web/app/runners.js` | `web/ts/app/runners.ts` | `/web/app/runners.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 17 Wave 5 run modal preflight, execution machines management, CLI auth/update polling, and model catalog picker; updated `web/runner_cli_notice_test.go` and `web/runner_default_rule_test.js` for `tsc` spacing |
| `web/app/approvals.js` | `web/ts/app/approvals.ts` | `/web/app/approvals.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 17 Wave 5 pending approvals inbox, human gate callouts, browser reminders, and batch approve/reject controls; updated `web/syntax_test.go` (`TestApprovalsAreProjectScoped`, `TestRunRetryContextSkipsScriptNodes`, `TestApprovalBadgeRefreshesOutsideApprovals`) for `tsc` spacing |
| `web/app/sync-schedule.js` | `web/ts/app/sync-schedule.ts` | `/web/app/sync-schedule.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 17 Wave 5 external tracker sync panel, AI/dispatch schedule editor, cron preview, and baseline alignment; updated `web/syntax_test.go` (`TestScheduleIssueStatusPicker`) for `tsc` spacing |
| `web/app/harness-motion.js` | `web/ts/app/harness-motion.ts` | `/web/app/harness-motion.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 18 Wave 5 Harness UI SVG artwork hydration and hover/click motion controller |
| `web/app/issue-drawer.js` | `web/ts/app/issue-drawer.ts` | `/web/app/issue-drawer.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 18 Wave 5 requirement/issue detail drawer, clarification workspace, SOP lanes, delivery cards, and comment discussion; updated `web/issue_clarify_draft_test.js` and `web/syntax_test.go` (`TestClarifyModelPickerAndMCPPrompt`, `TestClarifyOptionToggleLogic`) for `tsc` spacing |
| `web/app/issues.js` | `web/ts/app/issues.ts` | `/web/app/issues.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 19 Wave 5 requirements table/kanban views, snapshots, editor modal, TAPD import, repository modal, dispatch/rerun flows, and Git URL parsing; updated `web/syntax_test.go` (`TestRepositoryFormUsesSingleURL`, `TestTAPDImportUI`, `TestRunRetryContextSkipsScriptNodes`) for `tsc` spacing |
| `web/evolution.js` | `web/ts/evolution.ts` | `/web/evolution.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 19 Wave 5 RSI evolution workbench, line/word diff, findings/proposals detail lifecycle, replay comparison, and canary/watch controls |
| `web/app/knowledge.js` | `web/ts/app/knowledge.ts` | `/web/app/knowledge.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 20 Wave 5 personal knowledge connectors gallery, drawer, health check, sub-sources, and usage events filtering |
| `web/app/observability.js` | `web/ts/app/observability.ts` | `/web/app/observability.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 20 Wave 5 analytics filter bar, scoped KPIs, trend/breakdown/heat/delivery cards, CSV/HTML report export, and external sources modal; updated `web/syntax_test.go` (`TestObsDeliveryBadgeShowsWithoutFullScan`, `TestUsageAnalysisUI`) for `tsc` spacing |
| `web/app/flows.js` | `web/ts/app/flows.ts` | `/web/app/flows.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 21 Wave 6 LOOP workflow canvas, nodes/edges/reject routes, property inspector, agent task book/governance/assets/hooks, preview contract, and SOP creation wizard; updated `web/flow_copy_name_test.go` (`TestFlowDesignerCopiesSOPName`) and `web/theme_sync_test.go` (`TestShellAndChatShareThemePreference`, `TestProfilePopoverOwnsThemeSwitcher`) for `tsc` spacing |
| `web/app/evolution-sop.js` | `web/ts/app/evolution-sop.ts` | `/web/app/evolution-sop.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 21 Wave 6 LOOP evolution home, priority/budget/assertion dialogs, Canvas 2D trend charts, split/inline diffs, and canary workflow controls |
| `web/app/workbench.js` | `web/ts/app/workbench.ts` | `/web/app/workbench.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 22 Wave 6 personal credentials panel, wizard, model catalog, platform admin accounts/shared key/admins, user profile popover, and workbench dashboard; updated `web/git_token_verify_test.go`, `web/gongfeng_oauth_notify_test.go`, and `web/syntax_test.go` (`TestCredentialListAndWizard`, `TestApprovalsAreProjectScoped`, `TestPlatformAdminLivesOnItsOwnView`) for `tsc` spacing |
| `web/app/runs.js` | `web/ts/app/runs.ts` | `/web/app/runs.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 23 Wave 6 run list/detail/live SSE & polling, knowledge citation rendering, DAG topology layout, embedded VS Code workspace, multi-site preview & design reference comparison, child LOOP status/polling, run eval & artifact preview modal; updated `web/run_queue_test.go`, `web/run_queue_test.js`, and `web/syntax_test.go` (`TestApprovalsAreProjectScoped`, `TestRequirementDirectCreateUI`, `TestRunRetryContextSkipsScriptNodes`, `TestPreviewIframeHttpsFallback`) for `tsc` spacing |
| `web/extensions/agentflow-workspace/extension.js` | `web/ts/extensions/agentflow-workspace/extension.ts` | `/web/extensions/agentflow-workspace/extension.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 24 Wave 6 VS Code Web workspace extension (`AgentFlowFS`, `AgentFlowBaseFS`, `AgentFlowHistoryProvider`, SCM groups, search providers, PTY terminal); compiled via `web/tsconfig.extension.json` (`"lib": ["ES2022"]`) with `web/ts/extensions/types/vscode.d.ts`, updated `scripts/build-web.sh` & `Dockerfile` |

### Post-Migration Verification & Hardening Notes (`webtest` & Docker)
- **Docker multi-stage build guard:** Added `LOOPFORGE_SKIP_WEB_BUILD=1` support in `scripts/build-binaries.sh` and set it in the Go `build` stage of `Dockerfile` so `build-binaries.sh --platform` reuses `/out/web-js/` without requiring Node/npm in the Go builder image.
- **Promise-returning `.onclick` handlers in `web/ts/app/runs.ts`:** Replaced `{ void ...; }` wrappers on async `.onclick` handlers (including `[data-apply-eval]` and `[data-copy-artifact]`) with direct arrow returns so awaiting `el.onclick()` awaits the underlying Promise cleanly.
- **`webtest` regex updates (`tsc` whitespace) & 85% coverage gate:** Updated regex whitespace in `webtest/tests/i18n-english-surface.test.mjs` and `webtest/tests/i18n-pages.test.mjs`, and added `webtest/tests/assistant-settings.test.mjs`, `webtest/tests/issue-attachments.test.mjs`, and `webtest/tests/knowledge-page.test.mjs` so `npm --prefix webtest run coverage` passes the unchanged 85% threshold (`85.58%` lines).

---

## 9. Sub-project 3: `internal/preview/`, `internal/runtime/`, and `local/` Runtime Scripts (`chore/runtime-ts-migration`)

### Setup & Emit Architecture
- **Go-embedded preview scripts (`internal/preview/`):** Browser IIFE sources moved to `internal/preview/ts/*.ts` with `internal/preview/ts/globals.d.ts` and `internal/preview/tsconfig.json` (`"target": "ES2020"`, `"module": "preserve"`, `"moduleDetection": "legacy"`, `"strict": true`), emitting gitignored `.js` files into `internal/preview/` for `//go:embed`.
- **Go-embedded container/DSH scripts (`internal/runtime/`):** Node ESM sources moved to `internal/runtime/ts/*.mts` and `internal/runtime/ts/browser_assets/cdp-relay.mts` with `internal/runtime/tsconfig.json` (`"target": "ES2022"`, `"module": "ESNext"`, `"strict": true`, `@types/node`), emitting gitignored `.mjs` files into `internal/runtime/`.
- **`local/` CLI, DSH plugin, and observability uploader (`local/`):** 5 upstream scripts (with the 3 identical `cls_uploader.mjs` copies unified into one canonical source `local/ts/observability/cls_uploader.mts`) live under `local/ts/` and compile via `local/tsconfig.json` into gitignored runtime targets via `scripts/build-local-js.sh` (without shipping `.ts` sources in npm/tarball releases).
- **Commands & wiring:**
  - `bash scripts/build-runtime-js.sh` compiles `internal/preview/` and `internal/runtime/` (invoked automatically by `scripts/build-web.sh` and `scripts/build-binaries.sh --helpers`, and pre-built into `Dockerfile` `chatbot` stage so Go `build` needs no Node/npm).
  - `bash scripts/build-local-js.sh` compiles `local/ts/` to `local/bin/loopforge.mjs` (executable with `#!/usr/bin/env node`), `local/dsh-plugin/index.js`, and the 3 host `cls_uploader.mjs` bundles (invoked automatically by `local/scripts/{validate,test-observability,smoke-npm,smoke-install,build-release-archive,e2e}.sh` and `.github/workflows/release-local.yml`).

### Converted File Mapping (`internal/` & `local/`)

| Upstream JS/MJS Path | Fork TS Source Path | Emitted Ignored Path(s) | Last Upstream Commit Reviewed | Notes |
|---|---|---|---|---|
| `internal/preview/backend_intercept.js` | `internal/preview/ts/backend_intercept.ts` | `/internal/preview/backend_intercept.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 preview fetch/XHR/EventSource/WebSocket/sendBeacon retarget IIFE |
| `internal/preview/devserver_intercept.js` | `internal/preview/ts/devserver_intercept.ts` | `/internal/preview/devserver_intercept.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 dev-server prefix/HMR/cookie/resource rewrite IIFE (preserves `var cookiePrefix`) |
| `internal/preview/history_shim.js` | `internal/preview/ts/history_shim.ts` | `/internal/preview/history_shim.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 History API / navigation prefix shim IIFE |
| `internal/runtime/dsh_project_credentials.mjs` | `internal/runtime/ts/dsh_project_credentials.mts` | `/internal/runtime/dsh_project_credentials.mjs` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 DSH shell env plugin embedded via `//go:embed` |
| `internal/runtime/dsh_reasoning.mjs` | `internal/runtime/ts/dsh_reasoning.mts` | `/internal/runtime/dsh_reasoning.mjs` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 DSH reasoning delta stream plugin embedded via `//go:embed` |
| `internal/runtime/dsh_subagent_tool_policy.mjs` | `internal/runtime/ts/dsh_subagent_tool_policy.mts` | `/internal/runtime/dsh_subagent_tool_policy.mjs` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 DSH subagent tool guard plugin embedded via `//go:embed` |
| `internal/runtime/browser_assets/cdp-relay.mjs` | `internal/runtime/ts/browser_assets/cdp-relay.mts` | `/internal/runtime/browser_assets/cdp-relay.mjs` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Chromium CDP stdio-to-WebSocket relay embedded via `//go:embed` |
| `local/bin/loopforge.mjs` | `local/ts/bin/loopforge.mts` | `local/bin/loopforge.mjs` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 npm CLI Python bootstrap bin (preserves `#!/usr/bin/env node` and `0755`) |
| `local/dsh-plugin/index.js` | `local/ts/dsh-plugin/index.ts` | `local/dsh-plugin/index.js` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 DSH plugin `/loopforge` command & `loopforge_status` tool |
| `local/.{codebuddy,claude,cursor}/skills/agent-observability/scripts/core/cls_uploader.mjs` | `local/ts/observability/cls_uploader.mts` | `local/.{codebuddy,claude,cursor}/skills/agent-observability/scripts/core/cls_uploader.mjs` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 unified CLS SDK log uploader emitted to all 3 Classic host skill bundles |

---

## 10. Sub-project 4: `chatbot/tests/` Migration (`chore/chatbot-tests-ts-migration`) — Complete (`68/68`, `100%`)

### Setup & Mixed JS/TS Test Strategy
- **Type-checking scope:** `chatbot/tsconfig.json` has `"include": ["src", "tests"]` with `"strict": true`, `"allowJs": true`, `"checkJs": false`, and `"noEmit": true`. All `68/68` files under `chatbot/tests/` (`setup.ts` + `67` Vitest suites) are now strictly type-checked TypeScript modules (`0` remaining `.js`/`.jsx`/`.mjs` files in `chatbot/tests/`).
- **Vitest bootstrap:** `chatbot/vitest.config.js` loads `setupFiles: ["tests/setup.ts"]` (keeping `chatbot/vite.config.js` and `chatbot/vitest.config.js` as `.js` configuration exceptions).
- **Commands:**
  - Strict typecheck (covering `chatbot/src` + migrated `chatbot/tests`): `npm --prefix chatbot run typecheck`
  - Run tests (Node >= 25): `NODE_OPTIONS="--no-experimental-webstorage" npm --prefix chatbot test`
  - Coverage gate (`81%` lines): `NODE_OPTIONS="--no-experimental-webstorage" npm --prefix chatbot run coverage`
- **Migration order:**
  1. **Wave 1 (Setup + smallest leaf/CSS/pure-function tests)** — establish `setup.ts` and validate JSDOM/Node/React boundary typing on small files (`<= 35` lines) first.
  2. **Wave 2 (Small unit & module-load tests, 40–140 lines)** — `title-reveal`, `module-load`, `artifact-preview-toolbar`, `workspace-*`, `devserver-cookie`, `queued-messages`, `artifact-autoreveal`, `native-approval-css`, `image-load`, `message-queue`, `conversation-runs`, `theme`, pickers, CSS/layout/utility tests.
  3. **Wave 3 (Medium domain & component tests, 150–350 lines)** — `changes`, `credentials`, `sidebar-actions`, `activity-trace-*`, `execution-machine*`, `native-approval*`, `element-picker`, `generation-diagnostics`, `cli-install`, `conversation-navigation`, `session-sections`, `sop-designer`, `composer-operations`.
  4. **Wave 4 (Large component & hook integration tests, 380+ lines)** — `code-block`, `activity`, `subagents`, `agent-browser`, `i18n-english`, `reference-input`, `turn-navigator`, `quick-access-wizard`, `knowledge-citations`, `message-queue-hook`, `components`, `app-render`, `hooks`.

### Converted File Mapping (`chatbot/tests/`)

| Upstream JS Path | Fork TS Path | Last Upstream Commit Reviewed | Notes |
|---|---|---|---|
| `chatbot/tests/setup.js` | `chatbot/tests/setup.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 Vitest JSDOM setup (`ResizeObserver`, `IntersectionObserver`, `setTimeout`/timer cleanup, `HTMLAnchorElement.click` guard); updated `vitest.config.js` `setupFiles` & `tsconfig.json` `include` |
| `chatbot/tests/engines.test.mjs` | `chatbot/tests/engines.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 executor inference unit test |
| `chatbot/tests/message-order.test.mjs` | `chatbot/tests/message-order.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 source-order check against `src/App.tsx` (`@vitest-environment node`) |
| `chatbot/tests/main.test.jsx` | `chatbot/tests/main.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 entrypoint mount & error-boundary unit test |
| `chatbot/tests/code-block-css.test.mjs` | `chatbot/tests/code-block-css.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 CSS rule check against `src/styles.css` |
| `chatbot/tests/local-id.test.mjs` | `chatbot/tests/local-id.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 `localId` UUID & HTTP fallback unit test |
| `chatbot/tests/project-access.test.mjs` | `chatbot/tests/project-access.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 project chat authorization unit test |
| `chatbot/tests/effort.test.mjs` | `chatbot/tests/effort.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 model reasoning-effort helper unit test |
| `chatbot/tests/message-actions-layout.test.mjs` | `chatbot/tests/message-actions-layout.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 1 Wave 1 CSS toolbar layout check against `src/styles.css` |
| `chatbot/tests/artifact-autoreveal.test.mjs` | `chatbot/tests/artifact-autoreveal.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 artifact panel auto-reveal unit test |
| `chatbot/tests/artifact-preview-toolbar.test.mjs` | `chatbot/tests/artifact-preview-toolbar.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 preview/source CSS switch check against `src/artifact-preview.css` |
| `chatbot/tests/conversation-runs.test.mjs` | `chatbot/tests/conversation-runs.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 conversation run helper unit test |
| `chatbot/tests/devserver-cookie.test.js` | `chatbot/tests/devserver-cookie.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 devserver cookie isolation test evaluating emitted `internal/preview/devserver_intercept.js` |
| `chatbot/tests/image-load.test.mjs` | `chatbot/tests/image-load.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 image loading helper unit test |
| `chatbot/tests/message-queue.test.mjs` | `chatbot/tests/message-queue.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 message queue unit test; widened `approvalUserId`/`userId` to `string \| number` in `src/message-queue.ts`, `src/useChat.ts`, and `src/useLocalConversations.ts` to match Go numeric/string user IDs |
| `chatbot/tests/module-load.test.jsx` | `chatbot/tests/module-load.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 top-level module smoke test |
| `chatbot/tests/native-approval-css.test.mjs` | `chatbot/tests/native-approval-css.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 native approval CSS layout rule check |
| `chatbot/tests/queued-messages.test.jsx` | `chatbot/tests/queued-messages.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 `QueuedMessages` component test |
| `chatbot/tests/sandbox-picker.test.jsx` | `chatbot/tests/sandbox-picker.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 `SandboxPicker` component & options unit test |
| `chatbot/tests/theme.test.mjs` | `chatbot/tests/theme.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 theme preference storage & fallback test |
| `chatbot/tests/title-reveal.test.mjs` | `chatbot/tests/title-reveal.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 title reveal helper unit test |
| `chatbot/tests/workspace-changes-poll.test.jsx` | `chatbot/tests/workspace-changes-poll.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 `useWorkspaceChanges` polling hook test |
| `chatbot/tests/workspace-ide.test.jsx` | `chatbot/tests/workspace-ide.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 2 Wave 2 `ArtifactPanel` IDE tab & `WorkspaceIDE` component test |
| `chatbot/tests/attachment-retry.test.jsx` | `chatbot/tests/attachment-retry.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 image attachment retry & viewer unit test |
| `chatbot/tests/changes.test.mjs` | `chatbot/tests/changes.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 unified diff & workspace changes parser unit test |
| `chatbot/tests/chat-data.test.mjs` | `chatbot/tests/chat-data.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 artifact collection, project binding & elapsed timing unit test |
| `chatbot/tests/harness-select.test.mjs` | `chatbot/tests/harness-select.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 `HarnessSelect` option model & workbench dialog guard test |
| `chatbot/tests/menu-placement.test.mjs` | `chatbot/tests/menu-placement.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 viewport-clamped dropdown placement unit test |
| `chatbot/tests/message-info.test.mjs` | `chatbot/tests/message-info.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 message metadata & token breakdown unit test; added optional `totalTokens` to `MessageUsageLike` in `src/message-info.ts` |
| `chatbot/tests/platform-assets.test.mjs` | `chatbot/tests/platform-assets.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 saved assets & MR/PR artifact deduplication unit test |
| `chatbot/tests/project-picker-options.test.mjs` | `chatbot/tests/project-picker-options.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 project picker ordering & binding options unit test |
| `chatbot/tests/reliability.test.mjs` | `chatbot/tests/reliability.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 OOXML PPT export, stream restore & explicit run rail unit test |
| `chatbot/tests/run-problems.test.mjs` | `chatbot/tests/run-problems.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 `runProblems` & `approvalWaitReason` unit test; narrowed `approvalWaitReason` `run` parameter to `Pick<RunLike, "workflowSnapshot" \| "nodes">` in `src/runs.ts` |
| `chatbot/tests/scrollbar-width.test.mjs` | `chatbot/tests/scrollbar-width.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 CSS scrollbar fallback & repaint rule check against `src/styles.css` |
| `chatbot/tests/session-history.test.mjs` | `chatbot/tests/session-history.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 session history grouping, search & idle-run filtering unit test |
| `chatbot/tests/session-status.test.mjs` | `chatbot/tests/session-status.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 reply status, waiting approval & tooltip presentation unit test |
| `chatbot/tests/session-unread.test.jsx` | `chatbot/tests/session-unread.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 3 Wave 2/3 unread reply marker & `useReadReplies` hook test |
| `chatbot/tests/activity-trace-groups.test.jsx` | `chatbot/tests/activity-trace-groups.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `ActivityTrace` & `SubagentSession` grouping/pagination test |
| `chatbot/tests/activity-trace-waiting.test.jsx` | `chatbot/tests/activity-trace-waiting.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 waiting-approval & subagent badge timeline test; widened `NativeApprovalItem.actorId` and `NativeApprovalChatLike.user.id` to `string \| number` in `src/useNativeApprovals.ts` |
| `chatbot/tests/changes-panel.test.jsx` | `chatbot/tests/changes-panel.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `ChangesPanel` diff list, lazy preview & branch link test |
| `chatbot/tests/cli-install.test.jsx` | `chatbot/tests/cli-install.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `CLIInstallAction` polling, retry & i18n test |
| `chatbot/tests/conversation-header-layout.test.mjs` | `chatbot/tests/conversation-header-layout.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 header title/project-capsule CSS & `App.tsx` layout check (`@vitest-environment node`) |
| `chatbot/tests/conversation-navigation.test.mjs` | `chatbot/tests/conversation-navigation.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `platform.ts`, `node-conversation.ts` & proposal receipt unit test |
| `chatbot/tests/credentials.test.mjs` | `chatbot/tests/credentials.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 credential guides, environment intent & error hint matching unit test |
| `chatbot/tests/element-picker.test.jsx` | `chatbot/tests/element-picker.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `element-context`, iframe/CDP picking & `browser_inspect.go` parity test |
| `chatbot/tests/execution-machine-picker.test.jsx` | `chatbot/tests/execution-machine-picker.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `ExecutionMachinePicker` menu & sandbox status chip test |
| `chatbot/tests/execution-machines.test.jsx` | `chatbot/tests/execution-machines.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `useExecutionMachines` hook test; added `= null` default for optional `draftTarget` in `src/useExecutionMachines.ts` |
| `chatbot/tests/generation-diagnostics.test.jsx` | `chatbot/tests/generation-diagnostics.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `GenerationDiagnostics` report fetch, copy & v2 timeline test |
| `chatbot/tests/native-approval.test.jsx` | `chatbot/tests/native-approval.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `NativeApprovalPanel` command/MCP card & redaction test |
| `chatbot/tests/pickers-and-activity.test.jsx` | `chatbot/tests/pickers-and-activity.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 `MentionPicker`, `ModelPicker`, `PermissionPicker` & `Participants` test |
| `chatbot/tests/sidebar-actions.test.jsx` | `chatbot/tests/sidebar-actions.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 4 Wave 3 2-tab sidebar personal/scheduled & rerun test |
| `chatbot/tests/session-sections.test.mjs` | `chatbot/tests/session-sections.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 3 sidebar section grouping & visibility unit test; widened `userId`/`currentUserId` to `string \| number \| null` in `src/session-sections.ts` |
| `chatbot/tests/native-approvals-waiting.test.jsx` | `chatbot/tests/native-approvals-waiting.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 3 waiting-approval SSE sync & badge unit test |
| `chatbot/tests/sop-designer.test.jsx` | `chatbot/tests/sop-designer.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 3 SOP designer iframe bridge & `SOPRunBanner` component test |
| `chatbot/tests/composer-operations.test.mjs` | `chatbot/tests/composer-operations.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 3 composer prompt-editor operations, mentions & clipboard paste unit test |
| `chatbot/tests/code-block.test.jsx` | `chatbot/tests/code-block.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 `CodeBlock` syntax highlight, copy & diagram preview component test |
| `chatbot/tests/activity.test.mjs` | `chatbot/tests/activity.test.ts` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 SSE activity merge, tool grouping & step presentation unit test |
| `chatbot/tests/subagents.test.jsx` | `chatbot/tests/subagents.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 subagent collection, model provenance & `ArtifactPanel` tab test |
| `chatbot/tests/agent-browser.test.jsx` | `chatbot/tests/agent-browser.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 embedded browser inspection, screenshot & URL guard test |
| `chatbot/tests/i18n-english.test.jsx` | `chatbot/tests/i18n-english.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 English locale UI & translation coverage test |
| `chatbot/tests/reference-input.test.jsx` | `chatbot/tests/reference-input.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 `ReferenceInput` rich-text mention composer & `prompt-editor-entry` test |
| `chatbot/tests/turn-navigator.test.jsx` | `chatbot/tests/turn-navigator.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 `TurnNavigator` scroll spy & turn extraction test; widened `findActiveTurnIndex` parameter in `src/turn-navigator.ts` |
| `chatbot/tests/quick-access-wizard.test.jsx` | `chatbot/tests/quick-access-wizard.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 `QuickAccessWizard` channel pairing & QR login component test |
| `chatbot/tests/knowledge-citations.test.jsx` | `chatbot/tests/knowledge-citations.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 `Markdown` & `ArtifactPanel` knowledge citation rendering test |
| `chatbot/tests/message-queue-hook.test.jsx` | `chatbot/tests/message-queue-hook.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 5 Wave 4 `useMessageQueue` & queued edit/send hook integration test |
| `chatbot/tests/components.test.jsx` | `chatbot/tests/components.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 4 `RichContent`, `SidePanel`, `DraftCard`, `ArtifactPanel`, `SopRunPanel` & `RunAlerts` test; added `PlatformSavedResultData.runId` in `src/platform.ts` and `RunNodeLike.nodeId` in `src/runs.ts` |
| `chatbot/tests/app-render.test.jsx` | `chatbot/tests/app-render.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 4 full `<App />` render, handoff, upload, artifact drawer & sidebar status test |
| `chatbot/tests/hooks.test.jsx` | `chatbot/tests/hooks.test.tsx` | `c382709c6734d815f1c09adf8f5dd68a7831a3bd` | Batch 6 Wave 4 `useChat`, `useLocalConversations`, `usePanelPresence`, `useArtifactPanelLayout` & `useConversationRuns` hook test |
