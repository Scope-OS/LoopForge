# LoopForge Knowledge Connector and MCP Architecture

> This document uses the current repository's actual source code (Go backend, SQL migrations, the native console and the Chatbot frontend) as its only source of truth.

---

## 1. Architecture overview

LoopForge uses a **user-level Knowledge Connector** architecture that supports 6 built-in connector types in a unified way:
- **Four native read-only REST connectors** (`domain.IsNativeRESTConnectorType`; all expose the same 4 read-only tools: `list_knowledge_bases`, `search_knowledge`, `list_documents`, `read_document`):
  - `obsidian`: connects to the Obsidian Local REST API
  - `notion`: connects to the Notion API (`2026-03-11`, Blocks converted to Markdown)
  - `siyuan`: connects to the local SiYuan Note kernel (`:6806`)
  - `feishu`: connects to a Feishu custom enterprise app (Wiki spaces and cloud documents; `tenant_access_token` is cached and renewed automatically)
- **`weknora` connector**: connects to an external or locally deployed WeKnora instance (`/api/v1/*`, `X-API-Key` authentication; also mapped to the 4 standard read-only tools above)
- **`mcp` generic connector**: connects to any knowledge base service that follows the Streamable HTTP MCP protocol (supports `none` / `bearer` / `headers` / `oauth` authentication)

---

## 2. Module topology and core source paths

| Layer | Source path | Core responsibilities |
|---|---|---|
| **Domain** | `internal/domain/knowledge.go`, `internal/domain/knowledge_ref.go` | Defines the connector type enum (`obsidian`/`notion`/`siyuan`/`feishu`/`weknora`/`mcp`), `KnowledgeConnector`, `KnowledgeRef` (`connectorId` / `mode` / `sources`), the 5-state `KnowledgeRead`, and parsing of the citation marker `[[knowledge:<id>]]`. |
| **Knowledge foundation** | `internal/knowledge/service.go`, `service_oauth.go`, `crypto.go` | User-level connector CRUD, connectivity probing (`CheckConnector`), AES-GCM credential encryption, OAuth 2.0 (PKCE / DCR / State validation / automatic refresh) and usage statistics. |
| **Native and MCP connectors** | `internal/knowledge/connector_{common,obsidian,notion,siyuan,feishu,weknora,mcp}.go` | Shared SSRF-protected dialer, adaptation to the standard 4-tool contract, MCP Streamable HTTP client pool (isolated by `OwnerUserID + ConnectorID`), write-tool detection, and rate-limit retries. |
| **Executor and evidence backfill** | `internal/knowledge/executor.go`, `tool_adapter.go`, `evidence.go` | `ExecuteReferenceToolWithHistory`, `BuildCatalogXML` (the `<bound_knowledge_bases>` L0 catalog), and the four-level evidence backfill chain `enrichReadEvidences`. |
| **Engine & Runtime** | `internal/engine/assets.go`, `node_execute.go`, `internal/runtime/platform_mcp.go` | Resolves the role-level `KnowledgeBase` switch and SOP node-level `KnowledgeRefs`, issues short-lived read-only `afkb1.` proxy tokens, and after a node completes persists via `MarkKnowledgeReadCited` and `UsageCounter.MarkCited`. |
| **HTTP API** | `internal/httpapi/knowledge.go`, `knowledge_oauth.go`, `knowledge_proxy.go`, `agent_tool_mcp.go` | `/api/knowledge/*` connector and usage endpoints, OAuth authorization and callback (including the `knowledge_oauth_state` cookie against CSRF), the strictly read-only MCP proxy `/runners/knowledge/mcp`, and the human-approval gate for write tools in the chat assistant. |
| **Repo & Migrations** | `internal/repo/knowledge.go`, `knowledge_usage.go`, `migrations/047~049_*.sql` | Persistence for `knowledge_connectors`, `knowledge_connector_usage_counts`, `knowledge_document_usage_counts` and `knowledge_usage_events`. |
| **Web & Chatbot** | `web/app/knowledge.js`, `web/app/knowledge-refs.js`, `chatbot/src/KnowledgeSources.jsx` | The native console's "我的知识库" (My knowledge bases) management page, the knowledge-scope picker dialog, `[N]` citation badges in chat, and the collapsible sources panel. |

---

## 3. Core security boundaries

1. **Credentials never sent to clients, stored encrypted**: a connector's `secret_ciphertext` and `oauth_token_ciphertext` are AES-GCM encrypted in the database; HTTP responses only ever return boolean flags (`secretConfigured` / `oauthConnected`). Changing the host/scheme/port of `endpoint` forcibly clears previously stored credentials.
2. **Strict multi-tenant isolation**: all connectors, MCP client caches, tool caches, concurrency semaphores and usage statistics are isolated by `owner_user_id`. A session bound to a personal knowledge base does not share personal connector context with other project members or with non-members.
3. **SSRF and redirect protection**: all connectors and `mcpclient` go through the shared SSRF-protected dialer, which validates the resolved target IP (blocking link-local/cloud metadata `169.254.0.0/16`, Alibaba Cloud metadata/CGNAT `100.64.0.0/10`, etc.), and cross-origin redirects are restricted to prevent credential leaks.
4. **SOP proxy is strictly read-only**: `POST /runners/knowledge/mcp` only exposes read-only tools and validates an active `RunID + NodeID + Attempt`. In AI workspace chats, MCP write tools are intercepted by default and trigger human approval.

---

## 4. Backward-compatibility layer for the legacy platform knowledge base (Deprecated / TODO)

> **TODO(`knowledge-legacy-compat`)**: to avoid breaking existing callers and the upstream E2E suite, the repository still keeps the legacy platform-level single knowledge base (lightcloud kb) and the capture review queue endpoints in a separate compatibility layer. All new integrations and features must be built on the **user-level knowledge connectors** from sections 1–3; adding new features to the compatibility layer is prohibited.

- **Retained compatibility routes (14)**:
  - `GET/PUT /api/knowledge/settings`, `POST /api/knowledge/check`
  - `GET /api/knowledge/sources`, `POST /api/knowledge/search`, `GET /api/knowledge/document`
  - `GET /api/knowledge/candidates`
  - `GET/POST /api/knowledge/submissions`, `GET/PUT/DELETE /api/knowledge/submissions/:id`, `POST /api/knowledge/submissions/:id/{publish,reject}`
- **Isolated source files and tables**:
  - Source: `internal/domain/knowledge_legacy.go`, `internal/repo/knowledge_legacy.go`, `internal/repo/run_knowledge.go`, `internal/knowledge/legacy_compat.go`, `internal/httpapi/knowledge_legacy.go` (all carry the `TODO(knowledge-legacy-compat)` marker), plus the compatibility registration and write-permission guards in `internal/httpapi/server.go` / `project_write_access.go`.
  - Tables: `knowledge_settings` and `knowledge_submissions` in `migrations/002_knowledge_base.sql` (`migrations/047_knowledge_connectors.sql` explicitly keeps them and does not drop them).
- **Decommissioning TODO list**:
  - [ ] Migrate `tokenOwner()` in `e2e/lib/api.mjs` and the token probe in `e2e/api/64-auth-permissions.test.mjs` to a dedicated auth/connector endpoint, so they no longer borrow `POST /api/knowledge/submissions`.
  - [ ] Confirm there are no production callers or dependencies on the historical capture review queue, then migrate/retire the legacy route assertions in `internal/httpapi/assistant_personal_workspace_test.go` and `e2e/api/{00-smoke,50-platform,90-route-sweep}.test.mjs`.
  - [ ] Remove the leftover `/knowledge.js` include in `web/index.html` and the old `web/knowledge.js`.
  - [ ] Delete all of the `*_legacy*.go` / `run_knowledge.go` compatibility code above and the corresponding route registrations, and plan archiving of the historical tables as needed.
