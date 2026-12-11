# LoopForge platform

Preserve the platform architecture; keep deployment-specific adapters isolated. Detailed source synchronization records are maintained locally and are not required for community changes. The original local workflow runtime lives in `local/`; follow `local/AGENTS.md` there. Never copy private deployment files, credentials, staff data, or internal infrastructure into this repository.

# AGENTS.md

This file is for every AI agent and human contributor working in this repository. It sets the structural rules for the repo layer and the handler layer.
New code must follow them; when you find a historical deviation, move it back into place before continuing.

## Repo layer (internal/repo)

One Repo per domain; files and methods each belong to exactly one:

| Domain Repo | Owns |
|---|---|
| `CatalogRepo` | agents/rules/skills/MCP servers/executors/sandboxes (docker embeds a Dockerfile, native has only environment variables)/workflows/repositories/sync config/schedule jobs/definition revisions/generic templates |
| `ProjectsRepo` | projects, project members |
| `IssuesRepo` | issues, issue comments |
| `TasksRepo` | tasks (cross-instance idempotency records) |
| `UsersRepo` | users, credentials (including the platform-shared CodeBuddy Key), platform admins |
| `TokensRepo` | API tokens |
| `AssistantRepo` | Studio assistant sessions, scheduled prompts |
| `RunsRepo` | runs and their sub-resources, run leases, workflow metrics, run evals |
| `RunnersRepo` | CLI runner registry, runner tasks/events |
| `DeliveryRepo` | MR delivery state and locks |
| `AnalyticsRepo` | read-only operational analytics views |
| `PreviewsRepo` | run previews |
| `EngineInstancesRepo` | engine instances |
| `EvolutionRepo` | asset evolution: evo policies/findings/proposals/replays/signals/samples, asset versions, run asset pins |

Rules:

1. **Do not add domain methods to `Store`.** `Store` (repo.go) does only two things:
   - composes the domain Repos (anonymous embedding) and the connection lifecycle (`Open`/`Close`);
   - views that must merge across domains (all of these have now been moved down into domain Repos, e.g.
     `CatalogRepo.Workflow`/`Workflows` merging generic_templates).
   - Behavior contract of the merged view: `CatalogRepo.Workflows` first sorts the
     workflows table rows by `UpdatedAt`, and generic templates are always appended at the end (never mixed into the sort);
     in `Workflow(id)` a generic template takes precedence over a physical row with the same ID; the write paths
     (`PutWorkflow`/`DeleteWorkflow`) go through `storedWorkflow` and see only the physical table.
2. For a new entity, first find the domain Repo it belongs to; if there really is none, create a new `XxxRepo` and wire it in
   `newStore`. Cross-domain collaboration uses explicit pointer injection in `newStore` (e.g. `RunsRepo` holds
   `issues`/`catalog`); circular dependencies are not allowed.
3. The only shared dependency of domain Repos is the gorm handle (`deps`); do not add anything else to `deps`.
4. A file that hangs receivers of several domains is a code smell; methods of the same domain may be spread over several files
   (e.g. `runs.go`/`run_evals.go` both belong to `RunsRepo`), but a file must not define methods for another domain.

## Migrations and seed (migrations/)

1. **Code does no migrations and no seeding.** `repo.Open()` is responsible only for the connection and gorm
   AutoMigrate's incremental DDL (adding missing tables/columns/indexes). The baseline schema, data migrations
   (changing data, deleting rows, dropping columns) and seed data are all written as SQL
   scripts under `migrations/`. Official Compose installs and upgrades execute the specified SQL as described in the deployment docs. Migration 041 is run
   by `./start.sh pull` after it confirms the target image is compatible and the database still has the old asset tables, before starting the new version.
   Other migrations that need operator action are run manually according to the release notes.
2. Every branch brings its own migration scripts; nothing is generated automatically (there is no seedgen-like
   tool). Scripts are named `NNN_description.sql`, with increasing sequence numbers.
3. Do not add `ensureXxx`/`migrateXxx`/`seedXxx`-style startup self-healing logic to the
   production path. Test-only default data lives only in `internal/repo/opentest.go`
   (`OpenTest`, called only by tests; production code must not reference it).

## Handler layer (internal/httpapi)

1. One handler struct per domain (`authHandlers`, `usersHandlers`,
   `catalogHandlers`, `issuesHandlers`, `tasksHandlers`, `runsHandlers`,
   `previewsHandlers`, `streamHandlers`, `runnersHandlers`,
   `scheduleHandlers`, `tokenHandlers`, `syncHandlers`,
   `assistantHandlers`, `mcpHandlers`,
   `marketHandlers`, `evolutionHandlers`…), wired as pointers in `Server` in `server.go`.
2. **A new domain must get its own new handler struct**; do not hang its methods on an existing domain handler
   or on `Server`.
3. Several files for the same domain are allowed (`run_eval.go`/`run_workspace.go` belong to
   `runsHandlers`), but a file must not define methods for another domain's handler.
   Purely shared package-level helpers (no receiver) may go in a separate helper file.
4. `Server` keeps only service-level endpoints and entry wiring (`health`, `capabilities`,
   `openAPI`, `bootstrap`, `observabilitySpec`, `otel`, etc.).
5. Cross-domain collaboration uses explicit injection (e.g. `issuesHandlers` holds `tasks`/`stream`),
   mirroring the repo layer.

## Frontend design references (chatbot/, web/)

1. Before changing the frontend, read the root `design.md` and follow its layout, icon, motion and delivery conventions.
2. Visual structure and layout follow Grasp (MIT; license at `chatbot/src/assets/provider-logos/LICENSE.grasp`).
3. Icons, motion and the component design language follow Harness UI (MIT; license at `web/app/harness-ui-LICENSE.txt`).
4. When bringing in upstream assets or code, keep the MIT license and attribution; license file locations are listed in
   `design.md` under "设计参考" (Design references).

## History of structural fixes

- 2026-09: `platform_admin.go` merged entirely into `UsersRepo`; `generic_store.go`
  template CRUD merged into `CatalogRepo`; `previewsHandlers` split out of `run_preview.go`
  (the runner-side upload endpoint returned to `runners.go`); the domain
  methods of `agent_tool_native.go` returned to `assistant.go`/`clarify_mcp.go`, leaving only package-level helpers;
  the `Workflow`/`Workflows` merged view moved down into `CatalogRepo` (write paths go through
  `storedWorkflow` and see only the physical table); all in-code seed/data migrations deleted
  (`seed`/`ensureGenericDockerDefaults`/`ensurePlatformAdmins`/
  `migrateLegacyProjectTapd`), `Open` keeps only the connection + gorm AutoMigrate,
  `migrations/` emptied into a directory of manual SQL scripts, and test default data moved into
  `internal/repo/opentest.go`.
