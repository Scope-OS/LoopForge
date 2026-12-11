# Platform live-test suite

Tests a real deployment's HTTP/API, Runner, MySQL, model execution and browser pages. The default target is `http://127.0.0.1:8090`; explicitly choose your own acceptance environment, because the test cases create, modify and clean up test resources.

```bash
cd e2e
npm ci
npx playwright install chromium
./run.sh unit     # pure Node unit checks; no browser, platform or webtest dependency
./run.sh layout   # isolated Chromium layout checks; no platform, login or webtest dependency
# First create an API Token in the platform's personal settings and pass it in securely through the current terminal environment.
export AGENTFLOW_E2E_BASE=http://127.0.0.1:8090
./run.sh api
./run.sh ui
```

### Run against the current code

To verify local changes that are not merged yet, use `local.sh`. It builds and starts a temporary platform from the currently checked-out code, prepares a MySQL container, test users and Tokens, and a local bare repository, and cleans everything up afterwards. The platform provides the built-in `generic-docker`; test cases create `e2e-native` as needed.

```bash
./local.sh                                         # all API test cases
./local.sh api/30-runs.test.mjs api/35-runner-mode.test.mjs
AGENTFLOW_E2E_CODEBUDDY_API_KEY=ck_... ./local.sh api/40-model.test.mjs   # with a real model
./local.sh all                                     # API + UI
```

A brand-new database has no knowledge base, generic templates or built-in roles, so assertions that depend on them are skipped locally. `local.sh` also: enables the local-only acceptance login (`AGENTFLOW_LOCAL_LOGIN_USER`, for endpoints that only accept a web login session), creates a second non-admin user B and its Token, and runs `migrations/001_run_obs_generated_columns.sql` once the tables are ready (migrations do not run at startup; without it, telemetry filtering on run details returns 400).

| Variable | Purpose |
| --- | --- |
| `AGENTFLOW_E2E_TOKEN` | API Token of the test account; must be provided explicitly. Local configuration of other applications is not read |
| `AGENTFLOW_E2E_TOKEN_B` | Token of a second **non-admin** user, used to verify the privilege boundaries for non-member, viewer, member and maintainer. If unset, these test cases are skipped; `local.sh` sets it automatically |
| `AGENTFLOW_E2E_BASE` | Acceptance environment, default localhost:8090 |
| `AGENTFLOW_E2E_MODEL` | Set explicitly to `1` to enable paid model tests; off by default |
| `AGENTFLOW_E2E_MODEL_ID` | Model ID used by real Agent nodes, e.g. `deepseek-v4.1-flash` |
| `AGENTFLOW_E2E_CLI_KEY` | Personal credential for the selected CLI during local live tests |
| `AGENTFLOW_E2E_CLI_BASE_URL` | Optional custom model gateway for local live tests |
| `AGENTFLOW_E2E_EXECUTOR` | Executor, default `codebuddy` |
| `AGENTFLOW_E2E_SANDBOX` | Sandbox used by LOOPs, default `e2e-native`: a native sandbox created automatically in the test project; scripts run isolated on the deployment machine (Linux requires bubblewrap) |
| `AGENTFLOW_E2E_MODEL_SANDBOX` | Sandbox used by real-model test cases; its image must contain the executor CLI. Defaults to the same as `AGENTFLOW_E2E_SANDBOX` |
| `AGENTFLOW_E2E_REPO_CLONE_URL` | Test cases with a code repository clone this repository (read-only, no push). If unset, these test cases are skipped; `local.sh` sets it automatically to the local bare repository |
| `AGENTFLOW_E2E_REPO_BRANCH` | Baseline branch of the repository above, default `main` |
| `AGENTFLOW_E2E_PROJECT` | Test project, default `e2e-auto` |
| `AGENTFLOW_E2E_VIEW_PROJECT` | Second project for page walkthroughs, default `welcome` |
| `LOOPFORGE_TEST_USER` / `LOOPFORGE_TEST_PASSWORD` | Real password login for UI; username defaults to admin; locally the password defaults to reading `.local/admin-password` |
| `AGENTFLOW_E2E_KEEP` | Set to `1` to keep resources for diagnosis |
| `AGENTFLOW_E2E_KNOWN_ERRORS` | Regex. Frontend errors that are already fixed but not yet deployed to the target environment are temporarily ignored, e.g. `'Content Security Policy'` |
| `E2E_CHROMIUM` | Optional Chromium path |

The API Token and the UI login account should belong to the same user. Model Keys are configured in the platform's personal settings, and the network environment must match the edition the Key belongs to. Tests never write model Keys into test source code. Do not publish `.auth/`, raw failure traces or local credential files.

### Bulk-import model Keys and Git Tokens when testing a deployment

Copy the configuration template to the Git-ignored `.local/e2e-model-keys.json`, or in CI mount a private JSON file in the same format. For each account fill in `apiKeys` and the GitHub personal access token `gitToken` as needed; the password is read from the CI secret environment variable named by `passwordEnv`. Test accounts must be created and have their passwords set in advance. After the platform health check passes, run the commands below from the repository root (Node.js 20+). [Configuration template](model-keys.example.json)

```bash
export AGENTFLOW_E2E_BASE=http://127.0.0.1:8090
export AGENTFLOW_E2E_MODEL_KEYS_FILE="$PWD/.local/e2e-model-keys.json"
node e2e/setup-model-keys.mjs
```

If the pipeline already calls `node e2e/setup-auth.mjs`, just pass the same environment variables to that step; it imports the credentials first and then creates the LoopForge test API Token. Set `LOOPFORGE_TEST_USER` to choose the test account the Token belongs to. Remote test platforms use HTTPS.

- The import is skipped when no file path is given, the file is empty, or all credential values are empty. Blank strings and `null` are both treated as empty, and the corresponding existing credentials are kept. It exits non-zero when an explicitly specified file cannot be read, the configuration is wrong, or login or saving fails.
- `gitToken` is saved as the test account's `github.com` HTTPS Git credential. Importing again updates the same credential. When importing only a Git Token, `apiKeys` can be omitted. The test deployment must support saving Git credentials per host.
- `dsh` corresponds to DeepSeek Harness, `kimi` to Kimi Code. CodeBuddy can store only one Key per account; iOA and the China domestic edition use `ioa` and `internal` respectively. For the international edition fill in `""` explicitly; omitting the environment field keeps the account's existing configuration.
- The import only saves credentials. Running real-model test cases still requires `AGENTFLOW_E2E_MODEL=1` and choosing the executor and model ID per test case. The test deployment must support the CLIs used in the configuration.

## Coverage

- `api/00-smoke`: health, rejection of anonymous and forged identities, Token permission boundaries, and about 40 read endpoints.
- `api/10-catalog`: CRUD for rules, skill files, MCP, environments, sandboxes, roles and LOOPs; revisions/restore/clone, reference protection, template adoption, repository registration.
- `api/20-issues`: requirements, comments, audit, clarification gate, dispatch, close and reopen, deletion (if execution records exist, forced deletion must be confirmed; rejected while executing; finished execution records can be force-deleted).
- `api/30-runs`: script execution, artifacts and workspace, approve/reject, rework, retry, pause/resume, cancel, child LOOPs and SSE.
- "Child LOOP with a code repository" in `api/30-runs` and `api/35-runner-mode`: the parent flow writes a file → the child LOOP reads it and writes another → the parent flow reads it; also checks that nodes made no commits and nothing was pushed to the remote, covering both the platform host and the execution machine.
- `api/35-runner-mode`: downloads, starts and binds a real Runner, verifies cross-node artifact hand-off and failure scenarios, and restores the default execution machine afterwards.
- `api/36-cloud-pool`: the Worker/execution-pool path and shared sandboxes when there is no personal Runner.
- `api/40-model`: a real model generates files that are verified by a script, an Agent in a child LOOP modifies the parent flow's code, run evaluation, assistant Q&A, session saving and SSE; when the assistant creates a new project in a project conversation, the draft does not belong to the current project, and after the draft is confirmed and executed the next turn does not write it again.
- `api/45-delivery-model`: four real-model roles complete planning, code fix, independent review and delivery; real Python tests, manual approval, and a code-hash check after acceptance.
- `api/50-platform`: knowledge review queue, collaboration and dispatch, scheduled tasks, assistant tasks, platform MCP, no credential leakage. When no external knowledge base is configured, the corresponding retrieval test cases are explicitly skipped.
- `api/60-spaces`: requirement session creation validation, editing and pinning, main timeline and topic messages, linked requirements, artifact versions and sandboxed previews, members and invitations, read-only panels.
- `api/62-integrations`: notification bots (Secret is write-only and never echoed back), external data sources and collection Tokens, business domains and project ownership history, IM account binding (accepts only a web login session). No external IM is contacted at any point.
- `api/64-auth-permissions`: local acceptance login (loopback + same-origin only), personal Tokens can only be managed with a login session, logout, read/write boundaries for non-member/viewer/member/maintainer, assistant attachments visible only to the uploader.
- `api/68-workspace-edit`: manual takeover of a stopped run's workspace: not writable while running, viewer cannot take over, `expectedSha256` overwrite protection and path validation, relay editing by other members, diff projection, `resume` at an approval point cannot skip the approval.
- `api/69-assistant-sessions`: AI session saving (author cannot be forged), renaming, linking requirements (optimistic concurrency), branching and editing, archiving, deletion, sharing and permissions of project sessions.
- `ui/01-views`: with a real password session, walks every page in the demo project and the test project; checks page content, the console and failed requests, without mocking the login endpoint.
- `ui/02-interactions`: after creating a requirement it is visible in the list → click to open the drawer → start a script LOOP; enter the approval queue from the sidebar, fill in context and approve; run-detail approval and required-tab assertions; designer edit-and-save and optional real AI analysis.
- `ui/03-workbench-settings`: AI workbench session list (open, search, rename, archive, delete), personal credential wizard (format validation, save, clear), Bot creation and deletion, Bot page permissions as seen by viewer/member, domain management editing and blocking of duplicate identifiers.
- `public/`: public login, language/theme, real script approval, and regressions for the home-page draft and real-model conversation; see the [run instructions](public/README.md).

## Running individually and artifacts

```bash
node --test --test-concurrency=1 api/40-model.test.mjs
npx playwright test ui/02-interactions.spec.mjs
npm run cleanup -- --all --dry-run
```

HTML reports and screenshots are in `test-results/`; you can also write them elsewhere with `--output=<directory>`. Each file registers the resources it creates and cleans them up in reverse order; `run.sh` also runs a fallback cleanup. Tests do not create external GitHub PRs/Issues, do not write back to external knowledge bases, and do not send real enterprise notifications. Behavior involving these services requires separate configuration and authorization; a local pass cannot substitute for a live external test.


Each `run.sh` invocation exports a unique `AGENTFLOW_E2E_RUN_TAG`. Its final sweep only removes resources belonging to that invocation. To inspect or clean an interrupted run, pass the same tag. `node cleanup.mjs --all --dry-run` lists the whole dedicated test project's leftovers; remove `--dry-run` only when no other suite is running there. Permission tests temporarily change fixture membership, so use separate projects for simultaneous acceptance runs. `api/05-cleanup-scope.test.mjs` protects an unrelated waiting workflow while sweeping another run.
