# LoopForge Knowledge Connector and MCP Engineering Specification (Spec)

> **Purpose of this document**: this specification defines the engineering contract for LoopForge personal and team Knowledge Connectors, the runtime read-only MCP proxy, and the closed loop of evidence citations.

---

## 1. Core design goals and architectural red lines

1. **Unified connector model**: every knowledge source is abstracted as a user-level `KnowledgeConnector` (owned by `owner_user_id`), with six built-in connector types: `obsidian`, `notion`, `siyuan`, `feishu`, `weknora` and `mcp`.
2. **Zero credential distribution**: upstream API keys, Bearer tokens and OAuth tokens are stored encrypted on the server and are never sent to the frontend or to the Agent runtime container. The SOP Agent runtime only holds a short-lived HMAC token `afkb1.` bound to `RunID + NodeID + Attempt`.
3. **Read-only proxy and approval for write tools**:
   - The SOP runtime proxy endpoint `POST /runners/knowledge/mcp` is strictly read-only; any write tool that could modify external state returns the error `未开放只读工具` ("read-only tool not available").
   - When an AI workspace chat (`AgentToolAssistant`) calls an MCP write tool, it must go through native human approval via `approveKnowledgeWrite`; outside chat mode, write tools are always rejected fail-closed.
4. **Domain isolation**: persistence logic belongs in `internal/repo/knowledge.go` and `internal/repo/knowledge_usage.go`; knowledge-base domain methods must not be attached to `repo.Store`. HTTP routes belong in `internal/httpapi/knowledge*.go`.

---

## 2. Data contract

### 2.1 Database tables (`migrations/047~049`)
- **`knowledge_connectors`**: stores user connector definitions, encrypted credentials (`secret_ciphertext`), OAuth state (`oauth_token_ciphertext`), source scope (`source_scope_json`) and the list of allowed tools (`allowed_tools_json`).
- **`knowledge_connector_usage_counts` / `knowledge_document_usage_counts`**: aggregate, per `(owner_user_id, connector_id[, document_id])`, the number of retrieval calls, hits, and times finally cited by an answer/artifact (`cited_count`).
- **`knowledge_usage_events`**: records recent retrieval and read audit details (including scenario `chat`/`sop`, tool name, query, matched documents and citation status).

### 2.2 Reference binding contract (`internal/domain/knowledge_ref.go`)
```go
type KnowledgeRef struct {
    ConnectorID string   `json:"connectorId"`
    Mode        string   `json:"mode"`              // "all" | "allowlist"
    Sources     []string `json:"sources,omitempty"` // empty when mode=="all"; at least 1 item for "allowlist"
}
```

---

## 3. Error code mapping contract (`internal/apperr` -> HTTP)

- `apperr.Invalid` -> `400 Bad Request`
- `apperr.Forbidden` -> `403 Forbidden`
- `apperr.NotFound` -> `404 Not Found`
- `apperr.Conflict` -> `409 Conflict`
- `apperr.Unavailable` -> `503 Service Unavailable`
- `apperr.Upstream` -> `502 Bad Gateway`

---

## 4. Legacy platform knowledge base compatibility contract and decommissioning TODO

> **TODO(`knowledge-legacy-compat`)**: the following legacy platform-level knowledge base and capture review queue endpoints are **Deprecated (maintained only for backward compatibility)**. New dependencies on them are prohibited; they will be decommissioned according to the checklist once migration is complete.

- **Compatibility endpoint scope**: `/api/knowledge/{settings,check,sources,search,document,candidates,submissions}` (implementation isolated in `internal/{domain,repo,knowledge,httpapi}/*legacy*.go` and `internal/repo/run_knowledge.go`).
- **Compatibility behavior boundaries**:
  - When the legacy platform knowledge base is not configured, `GET /api/knowledge/sources` and `POST /api/knowledge/submissions/:id/publish` return `503 Service Unavailable` with an error message containing `知识库` ("knowledge base"); `POST /api/knowledge/check` returns `200` (`ok: false`).
  - Run artifacts from personal workspaces must never appear in `GET /api/knowledge/candidates`, and submitting a personal-workspace artifact via `POST /api/knowledge/submissions` returns `403 Forbidden`.
  - `GET /api/knowledge/usage` is now served entirely by the new personal connector usage endpoint; the legacy per-role statistics compatibility implementation is no longer maintained.
- **Retirement TODO**:
  - [ ] Provide a standalone identity probe for API tokens, or migrate upstream `e2e/lib/api.mjs` off `POST /api/knowledge/submissions`.
  - [ ] Once no existing callers are confirmed, remove all files marked `TODO(knowledge-legacy-compat)`, their routes, and the dead code in `web/knowledge.js`.

---

## 5. Acceptance test commands

```bash
go vet ./internal/mcpclient ./internal/knowledge ./internal/httpapi ./internal/engine ./internal/repo ./web
go test -count=1 ./internal/mcpclient ./internal/knowledge ./internal/httpapi ./internal/engine ./internal/repo ./docs/api ./internal/mcpserver ./web
npm --prefix chatbot test -- --run
npm --prefix webtest test
```
