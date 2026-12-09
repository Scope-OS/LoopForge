# Chatbot Gradual TypeScript Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish minimal mixed JS/TS tooling, cross-language repository guards, a living migration guide with upstream sync procedures, and convert Batch 1 (4 pure leaf utilities in `chatbot/src/`) to strict TypeScript through Checkpoint 1.

**Architecture:** Keep Vite 6 + Vitest 4 as the transpiler and test runner while adding `tsc --noEmit` (`strict: true`, `allowJs: true`, `checkJs: false`, `moduleResolution: "bundler"`) for `chatbot/src/`. Preserve `.js`/`.jsx` relative import specifiers so unconverted JS/JSX callers and tests continue resolving converted `.ts`/`.tsx` modules without touching unconverted files, keeping upstream `Tencent/LoopForge` sync diffs minimal.

**Tech Stack:** React 19.3.1, Vite 6.4.5, Vitest 4.1.12, TypeScript, `@types/react@19`, `@types/react-dom@19`, Go (`web/` tests and `//go:embed`).

**Spec:** [docs/superpowers/specs/2026-12-09-chatbot-typescript-migration-design.md](../specs/2026-12-09-chatbot-typescript-migration-design.md)

## Global Constraints

- Work on branch `chore/chatbot-ts-migration` off `main`; verified `upstream/main` (`https://github.com/Tencent/LoopForge.git`) baseline SHA is `c382709c6734d815f1c09adf8f5dd68a7831a3bd`.
- Scope is Sub-project 1 (`chatbot/src/` only). Keep `web/`, `webtest/`, `e2e/`, `internal/`, `local/`, `chatbot/vite.config.js`, `chatbot/vitest.config.js`, `chatbot/tests/setup.js`, and `chatbot/tests/` in JS/JSX/MJS.
- Do not switch frameworks, bundlers, test runners, or module systems; do not perform broad dependency upgrades.
- Keep `.js`/`.jsx` relative import specifiers in callers/tests; convert modules in-place via `git mv` (never leave duplicate `.js` + `.ts` files).
- Preserve all runtime behavior, defaults, coercion guards, side effects, and `web/native-chat/` build outputs.
- Avoid blanket `any`, `@ts-ignore`, or `@ts-nocheck`.
- Record verified baseline checks separately from post-change checks. Stop after Batch 1 at Checkpoint 1.

---

### Task 1: Establish Pre-Change Baseline

**Files:**
- Inspect only (no files modified)

- [ ] **Step 1: Verify clean working tree and install chatbot dependencies**

Run:
```bash
git status --short && npm --prefix chatbot ci --include=dev --no-audit --no-fund
```
Expected: clean working tree; `chatbot/node_modules` installed from existing `package-lock.json`.

- [ ] **Step 2: Run chatbot coverage baseline**

Run:
```bash
npm --prefix chatbot run coverage
```
Note: If running on Node >= 25 (e.g., Node 26), built-in `globalThis.localStorage` without `--localstorage-file` shadows jsdom in 5 test files; also run with `NODE_OPTIONS="--no-experimental-webstorage"` to record the full Node-22-equivalent baseline:
```bash
NODE_OPTIONS="--no-experimental-webstorage" npm --prefix chatbot run coverage
```
Expected: record exact pass/fail counts, any pre-existing failures/errors, and overall line coverage percentage (>= 81% threshold).

- [ ] **Step 3: Run chatbot production build and Go web test suite baseline**

Run:
```bash
npm --prefix chatbot run build && go test ./web/... -count=1
```
Expected: Vite emits `web/native-chat/` and both `agentflow/web` and `agentflow/web/previewui` pass.

---

### Task 2: Mixed JS/TS Tooling, Cross-Language Guards, and Living Migration Guide

**Files:**
- Modify: `chatbot/package.json`
- Modify: `chatbot/package-lock.json`
- Create: `chatbot/tsconfig.json`
- Create: `chatbot/src/vite-env.d.ts`
- Modify: `chatbot/vitest.config.js`
- Modify: `scripts/build-chatbot.sh`
- Modify: `web/hui_controls_test.go:73-81`
- Modify: `web/brand_test.go:35-48`
- Modify: `chatbot/tests/harness-select.test.mjs:93-98`
- Create: `docs/typescript-migration.md`

**Interfaces:**
- Produces: `npm --prefix chatbot run typecheck` (`tsc --noEmit` checking `chatbot/src` with `strict: true`, `allowJs: true`, `checkJs: false`, `moduleResolution: "bundler"`).
- Produces: Vitest coverage & test patterns including `.ts`/`.tsx` (`exclude: ["src/**/*.d.ts"]`).
- Produces: Go & Vitest source-scanning guards covering `.ts`/`.tsx` files in `chatbot/src/`.
- Produces: `docs/typescript-migration.md` with wave plan, documented JS exceptions, upstream sync runbook, and converted-file mapping table.

- [ ] **Step 1: Install minimal TypeScript devDependencies**

Run:
```bash
npm --prefix chatbot install --save-dev --no-audit --no-fund typescript @types/react@19 @types/react-dom@19
```
Verify with `git diff chatbot/package.json` that only `typescript`, `@types/react`, and `@types/react-dom` were added to `devDependencies`.

- [ ] **Step 2: Add `typecheck` script to `chatbot/package.json`**

Update `"scripts"` in `chatbot/package.json`:
```json
  "scripts": {
    "dev": "vite --host 0.0.0.0",
    "build": "vite build",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "coverage": "vitest run --coverage"
  },
```

- [ ] **Step 3: Create `chatbot/tsconfig.json` and `chatbot/src/vite-env.d.ts`**

Create `chatbot/tsconfig.json`:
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

Create `chatbot/src/vite-env.d.ts`:
```ts
/// <reference types="vite/client" />
```

- [ ] **Step 4: Update `chatbot/vitest.config.js` and `scripts/build-chatbot.sh`**

In `chatbot/vitest.config.js`:
- Change `include: ["tests/**/*.test.{mjs,js,jsx}"],` to `include: ["tests/**/*.test.{mjs,js,jsx,ts,tsx}"],`
- Change `include: ["src/**/*.{js,jsx}"],` under `coverage` to:
```js
        include: ["src/**/*.{js,jsx,ts,tsx}"],
        exclude: ["src/**/*.d.ts"],
```

In `scripts/build-chatbot.sh`:
```bash
#!/usr/bin/env bash
# Reproducible frontend build; must finish before any Go embedding/build starts.
set -euo pipefail
chat_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$chat_root"
node -e 'if (+process.versions.node.split(".")[0] < 22) { console.error("Chatbot build requires Node >= 22"); process.exit(1) }'
npm --prefix chatbot ci --include=dev --no-audit --no-fund
# Type-check and tests read src; Vite only writes web/native-chat. Run them together.
status=0
npm --prefix chatbot run typecheck &
typecheck_pid=$!
npm --prefix chatbot test &
test_pid=$!
npm --prefix chatbot run build &
build_pid=$!
wait "$typecheck_pid" || status=$?
wait "$test_pid" || status=$?
wait "$build_pid" || status=$?
exit "$status"
```

- [ ] **Step 5: Update cross-language repository invariant guards**

In `web/hui_controls_test.go`:
```go
		if ext := filepath.Ext(path); !d.IsDir() && (ext == ".js" || ext == ".jsx" || ext == ".mjs" || ext == ".ts" || ext == ".tsx") {
```

In `web/brand_test.go`:
```go
			switch filepath.Ext(path) {
			case ".js", ".jsx", ".ts", ".tsx", ".html", ".json", ".txt":
				files = append(files, path)
			}
```
and:
```go
		if strings.HasSuffix(file, "_test.js") || strings.HasSuffix(file, ".test.js") || strings.HasSuffix(file, ".test.jsx") || strings.HasSuffix(file, ".test.ts") || strings.HasSuffix(file, ".test.tsx") {
```

In `chatbot/tests/harness-select.test.mjs`:
```js
  const files = readdirSync(new URL("../src/", import.meta.url)).filter((name) => !name.endsWith(".d.ts") && /\.([jt]sx?|mjs)$/.test(name));
```

- [ ] **Step 6: Create `docs/typescript-migration.md`**

Include:
1. Upstream relationship (`origin`, `upstream`, branch `main`, verified baseline `c382709c6734d815f1c09adf8f5dd68a7831a3bd`).
2. Current JS/TS setup and minimal mixed JS/TS rules (keep `.js`/`.jsx` relative import specifiers).
3. Migration order (Waves 1–5) and rationale.
4. Development, type-checking, testing, and build commands.
5. Documented JS exceptions and deferred subsystems.
6. 9-step Upstream Sync Procedure.
7. Converted File Mapping Table (`| Upstream JS Path | Fork TS Path | Last Upstream Commit Reviewed | Notes |`), initialized empty before Batch 1.

- [ ] **Step 7: Verify tooling, guards, build, and Go web tests**

Run:
```bash
npm --prefix chatbot run typecheck
NODE_OPTIONS="--no-experimental-webstorage" npm --prefix chatbot run coverage
NODE_OPTIONS="--no-experimental-webstorage" bash scripts/build-chatbot.sh
go test ./web/... -count=1
```
Expected: `tsc --noEmit` exits 0, Vitest coverage >= 81%, `scripts/build-chatbot.sh` exits 0 emitting `web/native-chat/index.html` and `web/native-chat/prompt-editor.js`, and `go test ./web/... -count=1` passes.

- [ ] **Step 8: Commit Task 2**

Run:
```bash
git add chatbot/package.json chatbot/package-lock.json chatbot/tsconfig.json chatbot/src/vite-env.d.ts chatbot/vitest.config.js scripts/build-chatbot.sh web/hui_controls_test.go web/brand_test.go chatbot/tests/harness-select.test.mjs docs/typescript-migration.md
git commit -m "chore(chatbot): add mixed JS/TS tooling, guards, and migration guide"
```

---

### Task 3: Batch 1 Conversion (4 Pure Leaf Utilities) + Checkpoint 1 Verification

**Files:**
- Rename & Type: `chatbot/src/execution-target.js` → `chatbot/src/execution-target.ts`
- Rename & Type: `chatbot/src/local-id.js` → `chatbot/src/local-id.ts`
- Rename & Type: `chatbot/src/title-reveal.js` → `chatbot/src/title-reveal.ts`
- Rename & Type: `chatbot/src/artifact-autoreveal.js` → `chatbot/src/artifact-autoreveal.ts`
- Modify: `docs/typescript-migration.md` (add 4 Batch 1 rows to mapping table)

**Interfaces:**
- Consumes: `chatbot/tsconfig.json` (`strict: true`, `moduleResolution: "bundler"`).
- Produces:
  - `execution-target.ts`: `export interface ExecutionTargetSession`, `export function executionLocked(session?: ExecutionTargetSession | null): boolean`
  - `local-id.ts`: `export function localId(prefix: string): string`
  - `title-reveal.ts`: `export const TITLE_FADE = 260`, `export interface TitleRevealTiming`, `export interface ShouldRevealTitleParams`, `export function titleRevealTiming(title?: string | null): TitleRevealTiming`, `export function shouldRevealTitle(params: ShouldRevealTitleParams): boolean`
  - `artifact-autoreveal.ts`: `export const PANEL_ROOM_BREAKPOINT = 800`, `export interface PanelRoomOptions`, `export interface ArtifactLike`, `export interface RevealArtifactPanelOptions`, `export function panelFitsBesideConversation(options?: PanelRoomOptions): boolean`, `export function isGeneratedArtifact(artifact?: ArtifactLike | null): boolean`, `export function shouldRevealArtifactPanel(options?: RevealArtifactPanelOptions): boolean`

- [ ] **Step 1: Rename the 4 Batch 1 files in-place via `git mv`**

Run:
```bash
git mv chatbot/src/execution-target.js chatbot/src/execution-target.ts
git mv chatbot/src/local-id.js chatbot/src/local-id.ts
git mv chatbot/src/title-reveal.js chatbot/src/title-reveal.ts
git mv chatbot/src/artifact-autoreveal.js chatbot/src/artifact-autoreveal.ts
```

- [ ] **Step 2: Add strict TypeScript types to `chatbot/src/execution-target.ts`**

```ts
export interface ExecutionTargetSession {
  executionTargetLocked?: boolean | null;
  messages?: ReadonlyArray<unknown> | null;
  runId?: string | null;
  workspaceRunId?: string | null;
  ownWorkspaceRunIds?: ReadonlyArray<unknown> | null;
  parentSessionId?: string | null;
  taskId?: string | null;
}

export function executionLocked(session?: ExecutionTargetSession | null): boolean {
  return !!(
    session?.executionTargetLocked ||
    session?.messages?.length ||
    session?.runId ||
    session?.workspaceRunId ||
    session?.ownWorkspaceRunIds?.length ||
    session?.parentSessionId ||
    session?.taskId
  );
}
```

- [ ] **Step 3: Add strict TypeScript types to `chatbot/src/local-id.ts`**

```ts
let counter = 0;

/**
 * Client-side id for placeholders that never leave the browser.
 * crypto.randomUUID only exists in secure contexts, and LoopForge is served
 * over plain HTTP, so fall back to a timestamp, a counter and a random suffix.
 * These ids only key UI state and must not be used as secrets.
 */
export function localId(prefix: string): string {
  const uuid =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}
```

- [ ] **Step 4: Add strict TypeScript types to `chatbot/src/title-reveal.ts`**

```ts
export const TITLE_FADE = 260;
const BASE_STEP = 16,
  MIN_STEP = 10,
  MAX_TOTAL = 900;

export interface TitleRevealTiming {
  chars: string[];
  step: number;
  fade: number;
  total: number;
}

export interface ShouldRevealTitleParams {
  sessionId?: string | null;
  revealId?: string | null;
  lastRevealedId?: string | null;
  reducedMotion?: boolean;
}

/** Per-character cadence for the header title; long titles compress the step so the whole reveal stays under ~0.9s. */
export function titleRevealTiming(title?: string | null): TitleRevealTiming {
  const chars = Array.from(title || "新对话");
  const gaps = Math.max(1, chars.length - 1);
  const step = Math.max(
    MIN_STEP,
    Math.min(BASE_STEP, (MAX_TOTAL - TITLE_FADE) / gaps),
  );
  return {
    chars,
    step,
    fade: TITLE_FADE,
    total: Math.round(step * (chars.length - 1) + TITLE_FADE),
  };
}

/** Only a conversation reached by switching (or a direct URL) reveals its title, once per arrival. */
export function shouldRevealTitle({
  sessionId,
  revealId,
  lastRevealedId,
  reducedMotion = false,
}: ShouldRevealTitleParams): boolean {
  return (
    !!sessionId &&
    sessionId === revealId &&
    sessionId !== lastRevealedId &&
    !reducedMotion
  );
}
```

- [ ] **Step 5: Add strict TypeScript types to `chatbot/src/artifact-autoreveal.ts`**

```ts
// The artifact drawer shares the conversation column on wide layouts and turns
// into an overlay that covers the chat below 800px (see
// useArtifactPanelLayout's compact mode), so auto-revealing it there would hide
// the answer the user is reading.
export const PANEL_ROOM_BREAKPOINT = 800;

// collectArtifacts labels files that came with a user message with this source;
// they are already visible in the composer and were not generated by the reply.
const USER_UPLOAD_SOURCE = "上传的文件";

export interface PanelRoomOptions {
  viewportWidth?: number | string | null;
  sidebarOpen?: boolean;
  sidebarWidth?: number | string | null;
}

export interface ArtifactLike {
  source?: string | null;
}

export interface RevealArtifactPanelOptions extends PanelRoomOptions {
  addedArtifacts?: number;
  panelOpen?: boolean;
}

export function panelFitsBesideConversation({
  viewportWidth = 0,
  sidebarOpen = false,
  sidebarWidth = 0,
}: PanelRoomOptions = {}): boolean {
  const width = Number(viewportWidth);
  if (!Number.isFinite(width) || width <= 0) return false;
  const navigation = sidebarOpen ? Number(sidebarWidth) || 0 : 0;
  return width - navigation >= PANEL_ROOM_BREAKPOINT;
}

export function isGeneratedArtifact(artifact?: ArtifactLike | null): boolean {
  return Boolean(artifact) && artifact?.source !== USER_UPLOAD_SOURCE;
}

/**
 * A newly generated artifact opens the drawer so the user does not have to
 * notice the unread badge. Restored artifacts (the first snapshot of an
 * existing conversation) and conversations without artifacts leave the drawer
 * exactly as the user left it.
 */
export function shouldRevealArtifactPanel({
  addedArtifacts = 0,
  panelOpen = false,
  viewportWidth = 0,
  sidebarOpen = false,
  sidebarWidth = 0,
}: RevealArtifactPanelOptions = {}): boolean {
  if (panelOpen || !(addedArtifacts > 0)) return false;
  return panelFitsBesideConversation({ viewportWidth, sidebarOpen, sidebarWidth });
}
```

- [ ] **Step 6: Update `docs/typescript-migration.md` mapping table**

Add rows for `execution-target`, `local-id`, `title-reveal`, and `artifact-autoreveal` with `Last Upstream Commit Reviewed` = `c382709c6734d815f1c09adf8f5dd68a7831a3bd`.

- [ ] **Step 7: Run Post-Batch 1 Verification Gates**

Run:
```bash
npm --prefix chatbot run typecheck
NODE_OPTIONS="--no-experimental-webstorage" npm --prefix chatbot run coverage
NODE_OPTIONS="--no-experimental-webstorage" bash scripts/build-chatbot.sh
go test ./web/... -count=1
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
print("No duplicate JS/TS modules in chatbot/src")
'
```
Expected:
- `tsc --noEmit` exits 0.
- All 67 test files pass, >= 81% line coverage, and `execution-target.ts`, `local-id.ts`, `title-reveal.ts`, `artifact-autoreveal.ts` appear in coverage output.
- `scripts/build-chatbot.sh` exits 0 and emits `web/native-chat/index.html` and `web/native-chat/prompt-editor.js`.
- `go test ./web/... -count=1` passes.
- Zero duplicate `.js`/`.ts` or `.jsx`/`.tsx` modules in `chatbot/src/`.

- [ ] **Step 8: Commit Batch 1**

Run:
```bash
git add chatbot/src/execution-target.js chatbot/src/execution-target.ts chatbot/src/local-id.js chatbot/src/local-id.ts chatbot/src/title-reveal.js chatbot/src/title-reveal.ts chatbot/src/artifact-autoreveal.js chatbot/src/artifact-autoreveal.ts docs/typescript-migration.md
git commit -m "refactor(chatbot): migrate Batch 1 leaf utilities to TypeScript"
git status --short
git log --oneline -n 5
```
Stop and present the **Checkpoint 1 Report** to the user.
