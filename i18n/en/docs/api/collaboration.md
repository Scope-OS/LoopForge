# Collaboration and requirements API

For authentication, common status codes and the base URL, see [README](README.md). Array endpoints on this page have no pagination.

## Projects

### `GET /api/projects`

Returns `Project[]`, `200`. A project contains `id`, `key`, `name`, `description`, `color`, `workflowId`, `defaultRepositoryId`, `members`, `clarification`, TAPD configuration and timestamps. Git credentials are stored per user and host in personal settings and do not belong to the project.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" "$AGENTFLOW_URL/api/projects"
```

### `GET /api/projects/{id}`

Returns one redacted `Project`; if it does not exist, returns `404 {"error":"project not found"}`.

### `POST|PUT /api/projects`

Both methods have the same semantics; by default they create or fully update by `id`. Submitting `createOnly: true` only creates. If the identifier already exists, `409` with `code: "project_id_conflict"` is returned and the original project is kept. The request is a `Project`, optionally with clear switches.

```json
{
  "id":"platform",
  "name":"平台研发",
  "key":"PLATFORM",
  "defaultRepositoryId":"repo-platform",
  "workflowId":"wf-dev",
  "codeBuddyApiKey":"",
  "codeBuddyApiKeyClear":false,
  "codeBuddyInternetEnvironmentClear":false,
  "tapdClear":false
}
```

`id` and `name` are required; when `key` is empty, the upper-cased `id` is used. On update, leaving a sensitive value empty keeps the old value; it is only cleared when the corresponding `*Clear=true` is set. `defaultRepositoryId` must belong to this project. Success returns `200` with the redacted project; parameter errors return `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X PUT \
  -H 'Content-Type: application/json' \
  -d '{"id":"platform","name":"平台研发"}' \
  "$AGENTFLOW_URL/api/projects"
```

## Repositories

The main `Repository` fields are `id`, `projectId`, `provider`, `name`, `gongfengProjectId`, `webUrl`, `cloneUrl`, `defaultBranch`, `localPath`, pipeline configuration and `integrateBranch`.

### `GET /api/repositories`

Returns `Repository[]`, `200`. Repositories do not store Git credentials.

### `GET /api/repositories/{id}`

Returns one redacted `Repository`; if it does not exist, returns `404 {"error":"repository not found"}`.

### `POST|PUT /api/repositories`

Creates, or updates by `id`. `projectId` is required, and `repoUrl` can be used to paste a repository address. The platform recognizes GitHub and the deployment adapters; other HTTPS addresses use `https` and explicit SSH addresses use `ssh`, without converting the transport protocol. `name` can be inferred from the address, `defaultBranch` defaults to `main`, and the service generates an `id` when it is empty. Credentials are managed via `/api/users/{id}/git-http-credentials` or `/api/users/{id}/git-ssh-keys`. HTTPS uses the standard Git credential helper; SSH keys can clone and push, but creating a PR/MR still requires the hosting platform's access token and is done by an Agent node. Success returns `200` with the repository; validation failure returns `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' \
  -d '{"projectId":"platform","name":"agentflow","gongfengProjectId":"10001","cloneUrl":"https://example/repo.git","defaultBranch":"main"}' \
  "$AGENTFLOW_URL/api/repositories"
```

`workBranchNaming` sets how the SOP names the work branches it creates automatically. Omitting the field on update keeps the saved configuration; new repositories default to `feature/`.

- `{"mode":"prefix","prefix":"feat/"}` adds the given prefix to the original branch name body. When `prefix` is empty, the branch name body is used as is.
- `{"mode":"ai","executorId":"codebuddy","model":"hy4std","prompt":"用小写英文概括改动，带上需求编号"}` uses the specified CLI and model to generate the full branch name (the example prompt reads "summarize the change in lowercase English, including the requirement number"). `executorId` and `model` are required; `prompt` can be empty. The call uses the SOP assignee's credentials or the login of an authorized execution machine. When the platform can reach the remote repository, a name that collides with an existing branch is regenerated according to the original naming requirements. Node retries reuse the saved branch name.

### `DELETE /api/repositories?id={id}`

`id` is required. On success the repository is deleted, project default-repository settings that reference it are cleared, and `200 {"status":"deleted"}` is returned; a missing `id` or a storage error returns `400`.

## Issue

Common `Issue` fields:

- `id`, `projectId`, `number`, `title`, `description`
- `status`: `backlog|todo|in_progress|in_review|done|blocked|cancelled`
- `priority`, `kind` (`requirement|issue`), `assigneeType`, `assigneeId`
- `workflowId`, `repositoryId`, `repositoryIds`, `baseBranch`, `repositoryBranches`, `latestTaskId`
- `source` (`local|gongfeng|tapd`), `externalRef`
- `clarification`: `summary`, `status` (`analyzing|in_progress|ready`; historical data may be `needs_user`), `history`, `questions`, and write-back fields. Clarification is an optional step: it does not score, does not start automatically, and does not block dispatching a LOOP.
- Requirement breakdown fields `parentId`, `dependsOn`, `autoDispatch`: see "Requirement breakdown and dependencies" below.
- Delivery fields `deliveryState`, `deliveryMrUrl`, `deliveryMrState`, `deliveryMrs`, `deliveryUpdatedAt`. `deliveryMrs` has one entry per repository (`repositoryId`, `repository`, `project`, `iid`, `url`, `state`, `targetBranch`), derived when the LOOP succeeds by querying Gongfeng for MRs on each repository's work branch; only if none is found does it fall back to same-project links in MR-type artifacts. `deliveryMrUrl` is the first entry, and `deliveryMrState` is the aggregate state (`merged` only when all have been merged into the default branch).

### `GET /api/issues`

First refreshes task/issue status based on the associated runs, then returns the matching requirements.

Optional query: `projectId`, `status` (comma-separated, OR), `source` (comma-separated, OR), `q` (fuzzy title match that ignores case, spaces and punctuation and supports multiple keywords in any order; also matches id / number / external ID), `limit`, `offset`.

- Without `limit`: returns `Issue[]` (the shape the Studio board keeps using).
- With `limit`: returns `{items,total,offset,limit,hasMore}`. `limit` is treated as 50 by default, max 200; `offset` defaults to 0. An invalid `limit`/`offset` returns `400`.

Success `200`.

### `POST|PUT /api/issues`

Both methods have the same semantics. Request:

```json
{
  "id":"issue-local-1",
  "projectId":"platform",
  "title":"增加审计日志",
  "description":"记录配置变更",
  "kind":"requirement",
  "repositoryId":"repo-platform",
  "workflowId":"wf-dev",
  "syncTarget":"gongfeng"
}
```

`projectId` and `title` are required, and the project must exist. `status` defaults to `backlog` and `priority` to `medium`; when no repository is specified, the project's default repository is inherited, and a specified repository must belong to the project. A single repository can continue an existing feature branch via `baseBranch`; if empty, a work branch is created from the configured main branch.

For multiple repositories, `repositoryBranches` specifies an existing feature branch per repository ID, for example `{"repositoryIds":["api","web"],"repositoryBranches":{"api":"feature/api","web":"feature/web"}}`. This mapping takes precedence over `baseBranch`; repositories not specified or left empty create a work branch from their own configured main branch. When continuing an existing branch, the MR still targets the repository's configured main branch. Repositories in the mapping must already be bound, and development cannot happen directly on the main branch or the integration branch. When updating or re-importing from TAPD, omitting the mapping keeps the branches of repositories that are still bound, while an explicit `{}` clears all selections; changing any repository's branch resets the code clarification session and keeps the business answers.

#### Requirement breakdown and dependencies

- `parentId`: parent requirement (same project). The parent waits for all child requirements to complete, which suits attaching an integration acceptance LOOP; cancelled children no longer block the parent.
- `dependsOn`: list of same-project requirement IDs that must be completed first (deduplicated, at most 50). Unfinished prerequisites (including cancelled ones) block starting.
- `autoDispatch`: once all prerequisites and children are complete (`done|closed|completed`), the platform checks every 30 seconds and automatically dispatches the bound LOOP; the task's `triggerOrigin` is `dependency`. Both starts and failures are written to the operation log; a failure is recorded only once.

A requirement cannot be placed under itself or its own descendants, cannot depend on itself or on a nonexistent requirement, and cannot form a circular wait; otherwise `400` is returned, for example `依赖会形成循环等待：#2 → #4 → #2` ("the dependency would form a circular wait: #2 → #4 → #2"). On update, omitting these three fields keeps the original values; explicit `""`, `[]`, `false` clear them. External sync keeps these three fields when it overwrites a requirement. Scheduled LOOPs skip requirements that still have unfinished prerequisites.

A new Issue must be bound to an external tracker: if the request has no valid `source/externalRef`, `syncTarget` must be `gongfeng` or `tapd`, and the service creates it in the external system synchronously before saving; Gongfeng also requires a repository. On update, multiple empty fields inherit the original values. Success returns `200` with the Issue; validation/sync errors usually return `400`.

### `GET /api/issues/{issueId}`

Success `200`:

```json
{"issue":{"id":"issue-1","title":"..."},"comments":[{"id":"comment-1","body":"..."}]}
```

A missing Issue returns `404`.

### `POST /api/issues/{issueId}/comments`

The request is an `IssueComment`; the service overrides `id` and `issueId`, and `authorType` defaults to `member`. `body` must be non-empty. Success `200 {"ok":true}`; missing Issue `404`; storage error `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' \
  -d '{"authorId":"u-1","body":"验收范围已确认"}' \
  "$AGENTFLOW_URL/api/issues/issue-1/comments"
```

### `GET /api/issues/{issueId}/runs`

Returns an array of run summaries for the Issue, newest first, `200`; missing Issue `404`. Summaries omit artifact contents, telemetry, logs, events and the workflow snapshot, and truncate some text.

## AI multi-turn clarification

### `POST /api/chat-clarify`

Clarifies a requirement that has not been saved yet. `projectId` is required and must exist; request fields:

```json
{
  "projectId":"platform",
  "repositoryId":"repo-platform",
  "title":"增加审计日志",
  "description":"记录配置变更",
  "message":"需要覆盖项目配置",
  "history":[{"role":"user","content":"..."},{"role":"assistant","content":"..."}]
}
```

### `POST /api/issues/{issueId}/chat-clarify`

Same request structure, using the saved Issue as context; missing Issue `404`.

Clarification of a saved Issue runs as a **server-side background job**: disconnecting the browser, closing the page or clicking outside the drawer does not cancel it. The foreground can still watch the thinking process via SSE; a `GET` on the same path (`Accept: text/event-stream`) reattaches to the running job. `POST /api/issues/{issueId}/chat-clarify/cancel` cancels only that one item. Clarification is only started by the user; import, creation and sync never start it automatically; on a service restart, only the round that was being analyzed before the restart is resumed.

Clarification focuses only on the work item itself: its title and description are the scope boundary. Adjacent features seen in the code and new requests raised by the user's answers are not followed up; they are only listed in one line under 「不在本次范围」 ("Not in scope this time") in the conclusion. When the remaining details can be assumed from existing code conventions, it gives a conclusion directly (`ready=true`), and after several consecutive rounds it actively converges.

At most 10 minutes. Response modes:

1. Plain JSON: do not set the SSE `Accept`. Success returns `200` (if the client disconnects early, the job still continues and the response may be truncated):

   ```json
   {"result":"原始模型结果","parsed":{"summary":"...","questions":[],"ready":true},"repository":{"id":"repo-platform","analyzed":true},"issue":{}}
   ```

2. SSE: send `Accept: text/event-stream`. The response is `200 text/event-stream`, and the events may be, in order:
   - `open`: `{"repository":{...}}`
   - `thought`: `{"kind":"thinking","text":"..."}` or `{"kind":"tool","tool":"Read","detail":"file.go"}`
   - `done`: contains `result`, `parsed`, `repository`, and the persisted `issue`
   - `error`: `{"error":"..."}`. Note that the response header is already `200`; in-stream errors are not turned into HTTP 5xx.

In plain mode, field/project errors return `400`, execution failure `500`, timeout `504`. A failed repository pull degrades gracefully and is explained in `repository.reason`; it does not necessarily fail the request.

```bash
curl -N -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" \
  -H 'Accept: text/event-stream' -H 'Content-Type: application/json' \
  -d '{"projectId":"platform","title":"增加审计日志","description":"记录配置变更"}' \
  "$AGENTFLOW_URL/api/chat-clarify"
```

### `POST /api/chat-clarify/cancel`

No request body. Cancels all clarification requests currently running on this instance and returns `200 {"cancelled":true}`. It does not cancel selectively by user or clarification ID.

## Dispatch, reopen and tasks

### `POST /api/issues/{issueId}/dispatch`

Starts the bound LOOP. The request body can be omitted; optional:

```json
{"rerun":false,"workflowId":"generic-backend-delivery","clarification":"问：限流按用户还是按 IP？\n答：按用户，每分钟 10 次"}
```

`clarification` is the clarification conclusion and point-by-point answers confirmed with the user in the conversation (at most 16384 bytes; more returns `400`). The requirement only stores the clarification conclusion, not the answers from the conversation, so only content passed in here is frozen into the run input, placed after the saved clarification conclusion. In that case the run's `executionContext.clarificationInput` is `{"status":"included","source":"conversation"}`.

Success returns `201` with a `Task` containing `id`, `issueId`, `workflowId`, `runId`, `status`, `dispatchMode`, `triggerOrigin` and the frozen `repository`.

- The first manual dispatch creates a deterministic primary task.
- If it has already been executed, `rerun:true` must be passed explicitly, which creates a new task; passing `rerun:true` before anything has run returns `400`.
- The workflow is resolved from the Issue, then source/kind defaults, then the project default; if still empty, `400` is returned.
- States such as already running, a manually imported/created requirement whose clarification has not passed, delivery locked, or the external Gongfeng Issue being closed return `409`. Requirements synced in from external systems do not go through the clarification gate and can be dispatched directly.
- Unfinished prerequisites or children return `409`, with `error` listing the unfinished items, for example `前置需求未完成：#2 登录（进行中）` ("prerequisite not finished: #2 Login (in progress)").
- A missing Issue returns `404`; execution disabled on the instance can return `403`; other engine errors usually return `400`.

```bash
curl -u "$AGENTFLOW_USER:$AGENTFLOW_PASS" -X POST \
  -H 'Content-Type: application/json' -d '{"rerun":true}' \
  "$AGENTFLOW_URL/api/issues/issue-1/dispatch"
```

This is the "start" endpoint for a long-running job: it only waits for the run to be created, not for the LOOP to finish. Afterwards use `/api/runs/{runId}/stream` or poll the run.

### `POST /api/issues/{issueId}/reopen`

Explicitly reopens a delivered Issue; success returns `200` with the updated Issue. `409` if it cannot be reopened; `404` if the Issue does not exist.

### `GET /api/tasks`

Refreshes and returns all `Task[]`, `200`, without pagination. Task status is mapped from the run to `running|completed|failed|cancelled`; the stage of the associated Issue is updated accordingly.

### `GET /api/tasks/{id}`

Returns one `Task` after refreshing its status; if it does not exist, returns `404 {"error":"task not found"}`.
