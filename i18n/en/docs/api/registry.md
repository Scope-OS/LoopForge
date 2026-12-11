# Capability registry API

For authentication and common status codes, see [README](README.md). Every `GET` list on this page returns a complete JSON array without pagination; every `PUT` saves/overwrites by `id`.

## Initialization snapshot

### `GET /api/bootstrap`

Returns the aggregate object Studio needs for initialization, `200`:

```json
{
  "projects":[],
  "repositories":[],
  "agents":[],
  "rules":[],
  "skills":[],
  "mcpServers":[],
  "executors":[],
  "sandboxes":[],
  "workflows":[],
  "syncConfig":{},
  "scheduleJobs":[],
  "schedulerEnabled":true,
  "storage":{"driver":"mysql","database":true,"note":"..."}
}
```

Sensitive project and repository tokens are redacted. The Agents here are catalog summaries: large fields such as prompt, interventions, artifactOutputs and verification are omitted, keeping only the identifier, description summary, executor/model, rule/Skill/MCP references and a simplified loop. To get the full definition, call the Agent details endpoint.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" "$AGENTFLOW_URL/api/bootstrap"
```

## Agent

Core fields of `AgentDefinition` include:

```json
{
  "id":"agent-dev",
  "name":"研发 Agent",
  "version":1,
  "description":"实现研发任务",
  "prompt":"读任务输入 {{input}} 和相关源码，做最小且完整的修改……",
  "rules":["rule-secure"],
  "skills":["skill-go"],
  "mcpServers":["gongfeng"],
  "executorId":"codebuddy",
  "model":"model-name",
  "loop":{"enabled":true,"maxIterations":3,"exitCondition":"all_gates_pass","onExhausted":"human"},
  "interventions":[],
  "artifactOutputs":[],
  "verification":[]
}
```

### `GET /api/agents`

Returns the complete `AgentDefinition[]`, `200`. When `projectId` is passed, only that project's roles and roles explicitly shared by other projects are returned; historical roles with no owning project are not returned as global roles.

### `PUT /api/agents`

`id`, `name` and `projectId` are required (when updating an existing role its current `projectId` can be reused); a `version` of `0` is changed to `1`. Success returns `200` with the saved Agent; storage/version errors return `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X PUT \
  -H 'Content-Type: application/json' \
  -d '{"id":"agent-dev","name":"研发 Agent","projectId":"platform","version":1,"rules":[],"skills":[],"mcpServers":[],"loop":{"enabled":false},"verification":[]}' \
  "$AGENTFLOW_URL/api/agents"
```

### `GET /api/agents/{id}`

Returns the complete Agent, `200`; `404` if it does not exist.

### `GET /api/agents/{id}/revisions`

Returns the Agent's `DefinitionRevision[]`, `200`; `404` if the Agent does not exist. A revision contains `id`, `kind`, `entityId`, `version`, `revision`, `name`, `summary`, `payload` and `createdAt`.

### `GET /api/agents/{id}/revisions/{revisionId}`

Returns one historical version belonging to the Agent; returns `404` if it does not exist or the version does not belong to the Agent.

### `POST /api/agents/{id}/revisions/{revisionId}/restore`

No request body. Success returns `200` with the restored Agent; `404` if the Agent does not exist; an invalid revision or failed restore usually returns `400`.

### `DELETE /api/agents/{id}`

Deletes a role definition. Precondition: the role is not referenced by any flow and is not shared; otherwise `409` is returned with the reason. Success returns `204`; `404` if the role does not exist.

## Rules and Skills

### `GET /api/rules`

Returns `RuleDefinition[]` with fields `id`, `name`, `projectId`, `shared`, `description`, `content`, `priority` and `updatedAt`, `200`. The `projectId` query parameter can be used to return only the specified project's assets.

### `PUT /api/rules`

`id`, `name` and `projectId` are required. With `shared=true`, other projects can use the rule read-only; sharing cannot be turned off while it is still referenced by a shared role. Success `200 {"ok":true}`; failure `400/404/409`.

### `DELETE /api/rules?id={id}`

Deletes a rule. Precondition: not shared and not referenced by any role, otherwise `409`; success `204`; missing id `400`; not found `404`.

### `GET /api/skills`

Returns `SkillDefinition[]`, `200`. The `projectId` query parameter can be used to return only the specified project's assets. The file list is provided by `fileRefs`; the body is downloaded via `GET /api/skills/:id/files/SKILL.md`.

### `PUT /api/skills`

`id`, `name` and `projectId` are required. On creation, `content` submitted by old clients is still accepted, and the server saves it as the `SKILL.md` file. The 10 MiB limit is computed on the body after JSON decoding; the rest of the JSON data is limited to 2 MiB. Updating an existing skill only saves metadata. The `files` map is ignored; file uploads use `POST /api/skills/:id/files`.

With `shared=true`, other projects can use the skill read-only; sharing cannot be turned off while it is still referenced by a shared role. Success `200 {"ok":true}`, failure `400/404/409`.

### `DELETE /api/skills?id={id}`

Deletes a skill and its `skill_files` binary files. Precondition: not shared and not referenced by any role, otherwise `409`; success `204`; missing id `400`; not found `404`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X PUT \
  -H 'Content-Type: application/json' \
  -d '{"id":"rule-secure","name":"安全规范","content":"不得提交密钥","priority":100}' \
  "$AGENTFLOW_URL/api/rules"
```

## MCP Server

`MCPServerDefinition` fields are `id`, `name`, `description`, `transport`, `command`, `args`, `workingDirectory`, `installScript`, `fileRefs`, `url`, `environment`, `headers`, `authType`, `timeoutSec` and `updatedAt`. `authType=github-token` means that at runtime the requirement assignee's GitHub token is injected for the official GitHub MCP; the asset itself must not store personal tokens. The content of files uploaded for stdio is stored in `mcp_files`; the payload only stores the `fileRefs` list.

### `GET /api/mcp-servers`

Returns `MCPServerDefinition[]`, `200`.

### `PUT /api/mcp-servers`

`id` is required. `transport=http` requires an `http://` or `https://` URL; `transport=stdio` or empty requires `command`; `timeoutSec` ranges from 0 to 600. Success returns `200 {"ok":true}` and reloads the sync configuration; validation failure returns `400`.

### `POST /api/mcp-servers/:id/files`

Uploads a stdio MCP folder or ZIP. The multipart file field is `files`, and folder-relative paths are passed in the `paths` field in the same order. An upload batch replaces the MCP's entire file tree, with content stored in MySQL; 1MB per file, 64MB in total, at most 500 files. ZIP path traversal, absolute paths and symbolic links are rejected.

### `GET|DELETE /api/mcp-servers/:id/files/:path`

Downloads or deletes one uploaded file. After a deletion, the `fileRefs` of the MCP payload are refreshed accordingly.

### `POST /api/mcp-servers/import`

Bulk import. The request can be:

- a single MCP object;
- an array of MCP objects;
- `{"mcpServers": ...}` or `{"servers": ...}`;
- an object map keyed by server id.

Every entry is validated and saved one by one; success returns `200`:

```json
{"imported":2,"servers":[{"id":"gongfeng","name":"工蜂","transport":"http","url":"https://..."}]}
```

Invalid JSON, an empty list or a failed entry validation returns `400`. Duplicate `id`s within the same import (ignoring leading/trailing whitespace, case-insensitive) also return `400`, and nothing in the batch is saved.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' \
  -d '[{"id":"docs","name":"文档 MCP","transport":"http","url":"https://mcp.example.com","timeoutSec":30}]' \
  "$AGENTFLOW_URL/api/mcp-servers/import"
```

## Executors

### `GET /api/executors`

Returns the read-only catalog of built-in CLIs (CodeBuddy, Codex, Claude Code, plus OpenCode, Cursor CLI, Antigravity, Kimi Code, Pi, DeepSeek Harness and ZCode). CLIs cannot be added or modified via the API; the model is set in the Agent, and the API key/base URL come from the personal settings of the requirement assignee (the project Owner if none is specified).

## Sandbox Profile

A docker sandbox's Dockerfile lives in the sandbox and is shared along with it; there is no separate Dockerfile asset. A native sandbox only has environment variables and uses the tools installed on the machine that actually executes it (the user's execution machine, a cloud Runner, or the platform host itself); repositories are cloned shared from that machine's repository cache. The old `/api/dockerfiles`, `/api/environments`, environment install scripts and the `local` type have been removed; existing deployments must complete [sandbox migration 041](../deployment.md#migrating-existing-sandboxes-to-inline-assets) before starting the new version.

### `GET /api/sandboxes`

Returns `SandboxProfile[]`, `200`. Fields are `id`, `name`, `driver` (`native|docker`; saving `seatbelt` or `bwrap` is normalized to `native`, which at runtime resolves to seatbelt on macOS and bwrap on Linux; un-migrated `local` rows also read back as `native`), `dockerfile`, `readOnlyRootFS`, `environment`, and the optional `toolchain`, `cpuMillicores`, `memoryMiB` and `storageMiB`. `toolchain` records the tools and versions inside the sandbox so that Agents can choose a sandbox. `dockerfile` is `{content, files}`, where `files` are build context files (relative path → content).

### `PUT /api/sandboxes`

`id` is required; success `200 {"ok":true}`; validation/storage failure `400`. `docker` must have a non-empty `dockerfile.content`; `dockerfile` and `readOnlyRootFS` only apply to `docker` and are discarded on save after switching to `native`. Keys in `files` must be safe relative paths, and variable names must not contain `=`/NUL. A `driver` of `local` returns `400`.

Docker sandboxes can set the integers `cpuMillicores`, `memoryMiB` and `storageMiB`. `1000` millicores equal 1 core.
When set, CPU must be at least `10` millicores, memory at least `6` MiB, and storage at least `1` MiB.
Omitting them or passing `0` uses the execution machine's configuration. When both are set, the smaller value applies.
`storageMiB` limits the container's writable layer; it is skipped automatically when the execution machine's Docker storage backend does not support quotas.
For native sandboxes these three fields can be omitted or set to `0`.

### `DELETE /api/sandboxes?id={id}`

Deletes a sandbox configuration. Precondition: not the built-in `generic-docker`, not shared, and not referenced by any LOOP, otherwise `409`; success `204`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X PUT \
  -H 'Content-Type: application/json' \
  -d '{"id":"sandbox-go","name":"Go 隔离环境","projectId":"my-project","driver":"docker","cpuMillicores":1500,"memoryMiB":2048,"storageMiB":8192,"dockerfile":{"content":"FROM golang:1.23\nWORKDIR /workspace\n"},"readOnlyRootFS":false}' \
  "$AGENTFLOW_URL/api/sandboxes"
```

`/api/sandboxes` only manages configurations referenced by LOOPs; it does not create, query or reclaim runtime sandboxes. Sandbox reclamation is not a public API.
