# LoopForge Enterprise IM Integration Implementation Plan (Single-Branch Development)

This is version 3, dated 2026-11-18. Status: in progress. The code and automated tests for Stages A–E (R1, Feishu private chat closed loop) are complete, and R1 passed acceptance on 2026-11-18 (R1-01/02/05 passed in the real environment; the rest were waived by the acceptance owner). Stage F (R2, DingTalk private chat closed loop) passed acceptance on 2026-11-19, see `docs/testing/im-r2-acceptance.md`. Stage G passed acceptance on 2026-11-20, see `docs/testing/im-stage-g-acceptance.md`; differences between the implementation and this document are in section 9.3. Stage H (data retention, installation configuration, migration and rollback manual) is complete; the final test record is in `docs/testing/im-final-test-record.md`, and differences between the implementation and this document are in section 10.1. Acceptance commits, the staging drill, fault tests and item-by-item results are in `docs/testing/im-r1-acceptance.md`. Version 3 fills in implementation conventions for database time, physical configuration columns, lock order, retry terminal states, deactivation semantics, state enums, organization confirmation and the maintenance window, and re-checks the source code and migration numbers against `origin/main@e89cda9`. This document is the execution checklist for the `feature/enterprise-im` branch.

The goal is to extend LoopForge's existing WeCom Bot, account binding, interaction queue and notification service to Feishu and DingTalk. The first round completes account binding, private-chat queries and reliable replies for all three channels, then connects the project assistant and proactive LOOP notifications.

**Baseline.** The development branch `feature/enterprise-im` was created on 2026-11-18 from `origin/main@e89cda9804643d3631e77652d1bca47a079adb69`. Version 2 was based on `69e4bf0`; there are 20 commits between the two, and none of the Bot, notification, identity or assistant entry files listed in section 2.1 changed. The highest number in the migrations directory has gone from 033 to 035, so this plan's new migration scripts use 036 and 037 instead.

## 1. Delivery scope and default behavior

| Scope | Delivered by this branch |
| --- | --- |
| WeCom compatibility | Existing Bots, bindings, conversations, notifications and cards keep working; send state and connection ownership change handling are added |
| Feishu | Custom enterprise app using the official Go SDK long connection; supports private-chat text, account binding, read-only project queries, replying to the original message |
| DingTalk | Internal enterprise app connected via the Stream protocol (SDK usage scope in section 8.3); supports private-chat text, account binding, read-only project queries, replying via the session Webhook |
| Assistant | Uses the bound user's personal model credentials and project permissions; new channels run only read-only tasks in the first round |
| Proactive notifications | Send `succeeded`, `failed` and `waiting` text notifications to verified targets, reusing the existing LOOP notification tasks |
| Management and operations | Bot configuration, credential rotation, connection status, interaction and delivery records, manual reconciliation or resend, data retention |
| Later extensions | Group chats, interactive cards, attachments and write operations for Feishu and DingTalk, opened per channel after separate acceptance |

The first round uses the following product defaults. These are design choices of this plan and can be adjusted during implementation review.

- **Write operations default to read-only.** Newly created Bots (**including newly created WeCom Bots**) default to `writeApproval=readonly`. When historical WeCom records lack this field, they keep mapping to the existing auto-execute policy. When a new channel receives a write request, it directs the user to the project page. Changing new WeCom Bots from "自动执行" ("Auto-execute") to "只读" ("Read-only") is a change admins will notice, so it goes into the release notes and `CHANGELOG.md`, see section 12.
- **Configuration ownership and execution permissions.** A Bot configuration belongs to exactly one project. A bound user's execution permissions come from their platform account and the current project. Even if the Bot was created by a platform admin, messages from ordinary members are executed with that member's permissions.
- **Chat scope.** In the first round Feishu and DingTalk handle only private-chat text; group messages are counted and processing ends there. WeCom's existing group chats and cards keep working under the original protocol.
- **Unique receive configuration.** Within one LoopForge deployment, one enterprise app can have only one enabled receive configuration. Different environments need their own separate bot apps. Leases are coordinated within the database scope of one deployment.
- **Unbound users.** Unbound users first receive a web binding link, confirm their existing LoopForge account on the web page, and then the original IM sender submits `/bind <code>`. After binding succeeds, the user must resend the business request.
- **Reply form.** WeCom keeps the existing streaming progress. In the first round Feishu and DingTalk return only the final text; when processing takes longer, a separate acknowledgement notice is sent, with its own record and delivery key.
- **Web sign-in.** Web binding uses LoopForge's existing sign-in. Enterprise SSO can be used as an existing sign-in entry.

This branch is accepted against IM-01 to IM-12 in section 11. Real integration testing for the three channels records evidence separately.

## 2. Existing code and where changes land

### 2.1 Verified implementation

| Existing location | Current behavior | This change |
| --- | --- | --- |
| `internal/domain/notification.go` | `NotificationBot` stores the external Bot ID, project, enabled state, model and notification target | Add channel, organization scope, configuration version and write policy |
| `internal/botinteraction/service.go` | Directly maintains the WeCom connection, enqueueing, model processing and replies | Stage A already switched to orchestration through the channel interface; Stage C adds lease versions and send recovery |
| `internal/botinteraction/socket.go` | WeCom sending and ack waiting; errors were previously returned as strings | Stage A already records whether writing started and the ack state, converted into explicit send results |
| `internal/botinteraction/progress.go`, `cards.go` | WeCom streaming progress and interactive cards | Stage A already wrapped them as optional capabilities of the WeCom adapter |
| `internal/notification/service.go`, `provider.go` | Uses the official `wecom-cli` to query conversations and send notifications, reusing the existing notification queue | Split by channel; Feishu and DingTalk add proactive sending independent of the receiving connection |
| `internal/repo/notifications.go` | `NotificationsRepo` stores configurations as a JSON payload and scans rows one by one on save to prevent duplicate enablement; deliveries already have `lease_token` | Add physical columns, configuration version, delivery key and lifecycle transactions |
| `internal/repo/bot_credentials.go` | `UsersRepo` writes the incoming secret as-is, keyed by **configuration ID**, into a column named `ciphertext` | Introduce versioned credential encryption and key rotation |
| `internal/repo/bot_identities.go` | Two-phase binding, nonce digest, 15-minute validity, unbinding | Add configuration ownership, channel display, atomic rate limiting and revocation linkage |
| `internal/repo/bot_interactions.go` | Queue, conversations, 45-second connection lease, 10-second renewal, result saving | Add epoch, conditional updates, send phase and old-owner protection |
| `internal/httpapi/bot_interactions.go` | `botExecutionUser` checks binding and project permissions; `generateBotReply` connects to the existing assistant | Take the identity scope by channel, re-check the configuration before execution, pass in the read-only policy |
| `internal/httpapi/bot_identities.go` | Signed-in web confirmation; the original sender sends back the confirmation code | Extend metadata, validate by configuration, multi-channel copy |
| `web/app/bots.js`, `web/bot-bind.js` | Bot management, send records, binding confirmation page | Keep the original pages, add channel, status, confirmation information and resend operations |
| `docs/api/openapi.yaml` | Existing Bot, interaction and binding APIs | Sync interface fields, error codes and new operations |

The following facts were checked one by one against `origin/main@e89cda9`. [Interaction Repo](../../internal/repo/bot_interactions.go) · [Credential Repo](../../internal/repo/bot_credentials.go) · [Bot conversation entry](../../internal/httpapi/bot_interactions.go)

| Item checked | Source evidence and where the revision lands |
| --- | --- |
| Result write-back | `SaveBotReply` updates only by interaction ID and `running` state and does not check `RowsAffected`. Stage C adds an ownership condition and handles the conflict when 0 rows are updated |
| Send completion | `MarkBotReplySent` changes `ready` directly to `replied`. Stage C adds a `sending` state and explicit result transitions |
| Credential storage | `putBotCredential` writes the incoming secret as-is, and `BotCredential` returns it as-is on read; the row primary key is the configuration ID. Stage B adds encryption wrapping |
| WeCom fallback sending | `service.process` calls `ws.send` directly after `ws.stream` fails. Stage A keeps this behavior; Stage C changes it to classify by delivery evidence, and the user-visible change is accepted separately by IM-08 |
| CLI native sessions | `generateBotReply` generates a `cliSessionID` each round, and the session ID returned when calling `runAssistantCLI` is discarded. Stage B creates the table and wires in the write point |
| Notification card IDs | The interaction ID of a user message is derived from `BotMessageID(bot.BotID, msgid)`, i.e. the external ID; notification cards and detail interactions are derived from `BotMessageID(bot.ID, "notification:"…)`, i.e. the configuration ID. Both stay unchanged; `IdentityScope()` is used only for deduplicating platform messages |
| Duplicate enablement prevention | `SaveNotificationBot` first uses `lockBotDefinition` to create and lock a row in `bot_connections` by external BotID, then scans the payloads of all configurations. Stage B switches to a unique `receive_slot` column; WeCom's connection row key stays unchanged |
| Notification states | Existing values of `notification_deliveries.status`: `pending`, `sending`, `sent`, `failed`, `cancelled`, `expired`, `awaiting_authorization`, `target_unavailable`. WeCom `waiting`/`failed` card notifications are recorded as `sent` once they enter the interaction queue; the actual delivery state is in the corresponding interaction record |
| Deactivation handling | When the notification worker claims a task and finds the Bot deactivated, it records the task as `cancelled`. The conversation worker stops the connection via `reconcile`, but the interaction record's state is unchanged |
| Migration numbers | `origin/main@e89cda9` already has `034_schedule_job_executions.sql` and `035_codebuddy_model_catalog.sql`. This plan uses 036 and 037; if the target branch adds more migrations before merging, shift the numbers and explain it in the PR |

### 2.2 Structural conventions

Follow the conventions of the root `AGENTS.md`:

- **Repo ownership.** Notifications belong to `NotificationsRepo`, credentials and bindings to `UsersRepo`, interactions and connections to `BotInteractionsRepo`, drafts and native session mappings to `AssistantRepo`.
- **Methods and collaboration.** New domain methods go on the corresponding Repo; cross-domain collaboration uses the existing explicit injection. The shared `deps` keeps only the gorm handle.
- **handler.** Organized by domain ownership.
- **Frontend.** Keep the Bot management layout, status badges and existing design tokens from `design.md`.

[Repository conventions](../../AGENTS.md) · [Frontend conventions](../../design.md)

New or adjusted files are listed below. "Already added" means committed in Stage A.

```text
internal/botinteraction/
  channel.go                 channel interface and event, reply, send-result types (already added in Stage A)
  channel_wecom.go           wraps the existing socket / progress / cards (already added in Stage A)
  channel_feishu.go          Feishu adapter (already added in Stage E)
  channel_dingtalk.go        DingTalk adapter (Stage F)
  inbound.go                 shared inbound validation, classification and persistence (already added in Stage A)
  delivery.go                reply state machine and recovery (already added in Stage C)
  retention.go               data retention (Stage H)
  service.go                 orchestrates connections, claiming and processing
internal/credcrypt/
  keyring.go                 AES-GCM credential encryption/decryption (already added in Stage B)
internal/repo/
  dbtime.go                  database time dialect functions (already added in Stage B)
  notifications.go           Bot configuration and notification delivery
  bot_credentials.go         credential storage
  bot_identities.go          identity binding
  bot_interactions.go        connections, interactions and conversations
  bot_native_sessions.go     Bot-to-native-CLI session mapping, owned by AssistantRepo (already added in Stage B)
internal/httpapi/
  notifications.go           Bot management
  bot_identities.go          binding confirmation
  bot_interactions.go        assistant entry
  bot_interaction_records.go conversation records and manual operations
web/app/bots.js
web/bot-bind.js
migrations/
  036_enterprise_im_channels.sql
  037_bot_binding_ownership.sql
scripts/im-sdk-probe/        SDK pinned-version probe, standalone Go module (already added in Stage A)
docs/
  im-channels.md             configuration and integration manual
  api/im.md                  IM management and usage APIs
  api/openapi.yaml
```

## 3. Single-branch development

All stages are completed on the `feature/enterprise-im` branch and finally combined into one PR. Each stage keeps 1–3 independently reviewable commits. Development uses a separate worktree.

```bash
git fetch origin main
git worktree add -b feature/enterprise-im ../LoopForge-im origin/main
cd ../LoopForge-im
git rev-parse HEAD   # e89cda9804643d3631e77652d1bca47a079adb69
```

`AGENTFLOW_*` environment variables and the `cmd/agentflow` name follow the project's existing conventions.

| Stage | Main commit subject | Verifiable result after the stage |
| --- | --- | --- |
| A | `refactor(im): define channel contracts and wrap wecom` | WeCom works through the channel interface and existing regressions pass; a simulated channel covers receiving, acks and disconnects; the pinned SDK versions pass probe verification |
| B | `feat(im): scope bot configs and encrypt credentials` | Channel configuration, physical columns, database time functions, identity scope, encryption, CLI session mapping writes and manual migrations are usable |
| C | `fix(im): fence workers and persist delivery outcomes` | Ownership-change protection, send recovery, deactivation and deletion semantics, manual resend and the records page are usable |
| D | `feat(im): bind channel identities and enforce read-only policy` | Two-phase binding and the read-only business path are usable |
| E | `feat(im): connect feishu private chats` | Real Feishu private chats complete organization confirmation, binding, queries and replies |
| F | `feat(im): connect dingtalk stream chats` | Real DingTalk private chats pass the same acceptance and complete reply-expiry verification |
| G | `feat(im): deliver sop notifications across channels` | All three channels send proactive notifications; WeCom can optionally use web confirmation for write operations; DingTalk expired replies can be resent via proactive one-on-one chat instead |
| H | `docs(im): record rollout and acceptance evidence` | Retention policy, deployment notes, real acceptance and the final PR are complete |

Stage checks use only capabilities that have already been implemented. Channels not yet connected show as in development in the UI, and the API returns an explicit `channel_not_ready`. Feishu and DingTalk business messages go through the same entry, so Stage D's read-only constraint must be completed before Stage E.

## 4. Channel interface and runtime rules

### 4.1 Receiving, replying and proactive sending

Channel adapters live in the `internal/botinteraction` package so that the WeCom adapter can directly wrap the existing unexported socket methods. Shared orchestration only handles domain events and send results. The signatures below landed in Stage A (`channel.go`).

```go
type Channel interface {
    Kind() string
    Verify(context.Context, domain.NotificationBot, Credential) (Verification, error)
    Connect(context.Context, domain.NotificationBot, Credential, InboundSink) (Conn, error)
}

type Conn interface {
    Done() <-chan struct{}
    Reply(context.Context, OutboundMessage) SendResult
    Close() error
}

// Returning Accepted=true means this event created a new interaction; a duplicate event returns Accepted=false with a nil err.
// When err is returned, the adapter sends a failure ack per the platform protocol so the platform redelivers.
type InboundSink func(context.Context, InboundEvent) (InboundAck, error)

// Proactive notifications are sent via the app API; the instance only needs to hold the notification delivery lease.
type PushSender interface {
    Push(context.Context, domain.NotificationBot, Credential, OutboundMessage) SendResult
}

type SendOutcome string

const (
    Delivered    SendOutcome = "delivered"
    NotDelivered SendOutcome = "not_delivered"
    Rejected     SendOutcome = "rejected"
    Unknown      SendOutcome = "unknown"
)

type SendResult struct {
    Outcome           SendOutcome
    Code              string
    Retryable         bool
    PlatformMessageID string
    SafeDetail        string
}
```

In version 2 `InboundSink` returned only `error`; version 3 changes it to also return `InboundAck`. The reason is that WeCom must send the "已收到，正在处理…" ("Received, processing...") acknowledgement stream message only after "a new interaction was created successfully", and a duplicate event must not send it again.

`InboundEvent` contains:

- **Message fields:** business message ID, platform event ID, sender, conversation, chat type, message type, body and quote;
- **Trusted event fields:** the app identifier, organization scope and reply route that the adapter reads from the trusted event;
- **WeCom-specific fields:** card action, delivery ID, card task ID and request ID.

The server decides the project, model and permissions from the Bot configuration of the current connection, and does not trust project information carried in the event.

`OutboundMessage` contains:

- the internal interaction or delivery ID;
- the frozen target;
- the body;
- whether it is the final reply;
- the persisted `send_key`;
- the reply route.

Logs and public DTOs use only redacted information.

WeCom's streaming progress and cards are provided through optional interfaces (`progressConn`, `cardConn`); Feishu and DingTalk use only plain text replies in the first round.

`PushSender` is implemented by the channel object, independently of `Conn`. In Stage A, WeCom's `Push` wraps the injected `wecom-cli` send function; the notification service still calls `Provider` directly along the original path and switches to `PushSender` in Stage G.

WeCom credential validation reuses `CLIProvider`'s signature authentication: Stage A adds `CLIProvider.Verify`, which `notification.New` explicitly injects into the WeCom channel. Validation calls only the authentication endpoint and does not establish a short-lived verification connection, so it will not kick off a running receiving connection.

### 4.2 Identity and connection scope

`botId` in the JSON continues to be the external app identifier. A new channel field `channel` is added, with values `wecom`, `feishu`, `dingtalk`.

| Identifier | Historical WeCom | Feishu, DingTalk |
| --- | --- | --- |
| Configuration ID | `NotificationBot.ID` | `NotificationBot.ID` |
| External ID | Original `BotID` | App ID / Client ID |
| Identity scope `IdentityScope()` | Original external Bot ID | Internal configuration ID |
| Platform message deduplication | `BotMessageID(bot.IdentityScope(), messageID)` | `BotMessageID(bot.IdentityScope(), messageID)` |
| Internal card interaction ID | Keep `BotMessageID(bot.ID, "notification:"…)` | No cards generated in the first round |
| Conversation ID | Keep the existing derivation rule (internal configuration ID, chat type, Chat ID) | Use the same derivation function |
| Receive placeholder `ReceiveSlot()` | Stable derivation from channel and external ID | Stable derivation from channel and external ID |
| Connection lease `LeaseKey()` | Original external Bot ID | Receive placeholder value |

`ReceiveSlot` uses `channel + ":" + hex(sha256(externalID))`, shorter than the existing column's 191-character limit. This unique column is written only when `enabled && interactionEnabled`; otherwise SQL `NULL` is written.

**Fields that cannot change after creation:** configuration ID, channel, external app ID and project. The organization scope is first confirmed per sections 8.2 and 8.3, and is likewise fixed once it enters the `locked` state.

- Changing the name, model, enabled state, or replacing the Secret of the same app uses the update endpoint.
- Switching project or app requires creating a new configuration and binding again.
- When an old client submits without `channel`, it is always treated as WeCom; new clients must submit the channel explicitly.

Reading bindings, creating challenges, confirmation, unbinding, platform message deduplication and assistant execution all call `IdentityScope()`. Old WeCom bindings continue to be accessed by the original key.

`bot_connections.bot_id` stores `LeaseKey()`:

- WeCom rows store the original external Bot ID;
- Feishu and DingTalk rows store `ReceiveSlot()`, i.e. `channel:hex(sha256(externalID))`, for example `dingtalk:<lowercase hex SHA-256 of the Client ID>` for DingTalk.

Claiming, renewing and releasing connections, status queries, and the arguments for locking by connection row in section 7.1 all pass `bot.LeaseKey()`. `bot_interactions.bot_id`, on the other hand, keeps storing the internal configuration ID. These two columns represent the connection lease and configuration ownership respectively and must not be mixed up.

### 4.3 Configuration, credentials and reconnection

**Save flow.** Secret validation is done outside the database transaction. The save request carries the expected `configVersion`; inside the transaction, following the lock order in section 7.1, the configuration row is locked first, the version compared, and then the configuration and ciphertext are updated atomically; a version conflict returns `409 config_changed`.

**Two version numbers.** Both are physical columns on `notification_bots`, with a copy kept in the payload for display:

| Version number | When it increments | When it does not |
| --- | --- | --- |
| `config_version` | Every successful configuration write: name, model, enabled state, write policy, organization lock, target change | Recording candidate fields such as `tenantCandidate` |
| `credential_version` | Only when the Secret changes | — |

**Reconnection looks only at connection-related fields.** The receiving service compares a fingerprint of these fields: channel, external app ID, `credential_version`, `enabled`, `interaction_enabled`. Only when the fingerprint changes is the old connection closed and a reconnect made. The existing `reconcile` uses `UpdatedAt` to decide whether to reconnect; Stage B changes it to compare this fingerprint.

So organization locking and changing the name or model only increment `config_version` and do not trigger a reconnect; the new values are validated from the next event or next execution round. Outbound sending re-reads the configuration and current credentials every time.

State handling for deactivation and deletion is in section 7.2. The transaction that deletes a Bot also revokes that configuration's challenges and bindings. For historical WeCom bindings associated by external ID, first check whether other retained configurations still use the same identity scope. Secrets and session Webhooks in historical records are removed during cleanup after cancellation or reaching a terminal state.

## 5. Data model, credentials and migration

### 5.1 Incremental fields

| Entity or table | Proposed new fields and constraints |
| --- | --- |
| `notification_bots` | Physical columns: `channel`, `external_app_id`, `tenant_key`, nullable unique column `receive_slot`, `enabled`, `interaction_enabled`, `config_version BIGINT NOT NULL DEFAULT 0`, `credential_version BIGINT NOT NULL DEFAULT 0`. The payload also stores channel, organization name, `tenantState`, `tenantCandidate` (including the candidate event ID, receive time and the credential version at that time), confirmer and confirmation time, `writeApproval`. Physical columns and payload are written in the same transaction; ownership decisions read only the physical columns |
| `user_bot_credentials` | Keep the existing columns; ciphertext switches to a versioned envelope format |
| `bot_connections` | `epoch BIGINT`, `lease_until_us BIGINT`, ownership change count, last event time, authentication failure count, ignored group message count; the original owner and `lease_until` columns are kept for display only |
| `bot_interactions` | `project_id` (authorization snapshot for the records page), `lease_owner`, `lease_epoch`, `config_version`, `platform_event_id`, `platform_message_id`, `msg_type`, `content_length`, `reply_route` ciphertext, `route_expires_at_us`, `send_key`, `delivery_generation`, `send_started_at_us`, `send_attempts`, `undelivered_retries`, `next_send_at_us`, `send_lease_until_us`, `resent_by`, `confirmed_by`, `confirmed_at`, `receipt_source`, `terminal_reason` |
| `bot_conversations` | Send-target metadata required by the current channel, `target_verified_at`, the notice rate-limiting window and count. Authorization-type URLs are stored separately as ciphertext |
| `bot_user_bindings` | `config_id`, keeping the original identity primary key. Required for new channels; historical WeCom is backfilled after review |
| `bot_binding_challenges` | `config_id`, `channel`, `sender_mask`; the original nonce/code hashes and validity are kept |
| `notification_deliveries` | `send_key`, `delivery_generation`, `send_started_at_us`, `send_lease_until_us`, `platform_message_id`, send result classification, `confirmed_by`, `confirmed_at`, `receipt_source`; continues to use the existing `lease_token` |
| `bot_pending_drafts` | Stage G WeCom web confirmation drafts: user, configuration, project, operation summary, frozen parameters, validity, state, execution key. Methods belong to `AssistantRepo` |
| `bot_native_sessions` | Created and written in Stage B: configuration, project, platform user, conversation, interaction, engine, requested session ID, native session ID, server-side storage scope, relative log path, lifecycle and cleanup state. Methods belong to `AssistantRepo` |

Indexes:

- `idx_bot_queue` covers configuration, state and `next_send_at_us`; pending-state queries and the records page each get the indexes they need.
- Bodies use utf8mb4.
- Equality comparisons on identifiers use stable derived keys or binary comparison, to avoid case folding.

#### Interaction state enum (`bot_interactions.status`)

| State | Meaning | Terminal? |
| --- | --- | --- |
| `queued` | Enqueued, waiting for execution | No |
| `running` | Being executed (model or card action) by the worker holding the lease | No |
| `ready` | Reply body saved, waiting to send (including replies held while the Bot is deactivated) | No |
| `sending` | Send claimed; the network call may be in progress | No |
| `replied` | The platform confirmed delivery, or an admin manually confirmed receipt (`receipt_source=manual`) | Yes |
| `reply_failed` | The platform explicitly rejected, it was explicitly not delivered and retries are exhausted, or the reply route has expired | Yes; can be resent manually |
| `reply_unknown` | Delivery cannot be confirmed; waiting for manual reconciliation | Yes; can be manually confirmed or resent |
| `cancelled` | Cancelled before execution, or cancelled during execution due to deactivation or deletion | Yes |

The existing `ExpireBotCard` records expired cards as `replied` and writes a reason; this behavior stays unchanged.

#### Notification state enum (`notification_deliveries.status`)

| State | Meaning | Terminal? |
| --- | --- | --- |
| `pending` | Waiting to send or waiting to retry | No |
| `sending` | Send claimed | No |
| `sent` | The platform confirmed delivery, receipt was manually confirmed, or the WeCom card was handed to the interaction queue | Yes |
| `failed` | The platform explicitly rejected, or retries are exhausted | Yes; can be retried |
| `send_unknown` | Delivery cannot be confirmed; waiting for manual reconciliation (new) | Yes; can be manually confirmed or resent |
| `awaiting_authorization` | Channel authorization expired | No; retried after authorization is restored |
| `target_unavailable` | Target unavailable | Yes; can be retried |
| `cancelled` | Bot deactivated or deleted, source deleted, project mismatch | Yes |
| `expired` | Older than 24 hours, or the waiting node has moved on | Yes |

Notifications do not use the interaction `reply_*` state names. Frontend badges and queries handle each table's enum separately.

### 5.2 Database time

All leases, send windows, retry times and route validity are **written and evaluated using database time**; the Go process's wall clock is only used to decide when to cancel locally ahead of time.

- **Storage format.** These fields are stored as epoch microseconds in `BIGINT`, with column names suffixed `_us`, avoiding format and time zone comparison differences between MySQL `DATETIME` and SQLite text times.
- **Dialect function.** `internal/repo/dbtime.go` provides `dbNowUS(db)`, returning the SQL expression for the current dialect:
  - MySQL: `CAST(UNIX_TIMESTAMP(NOW(6)) * 1000000 AS SIGNED)`, independent of the session time zone;
  - SQLite: `CAST(ROUND((julianday('now') - 2440587.5) * 86400000000.0) AS INTEGER)`.
- **Writes and checks both happen in SQL.** Writes use `SET lease_until_us = <dbNowUS> + 45000000` and checks use `lease_until_us > <dbNowUS>`. The Go side does not pass in a current-time value.
- **Tests.** Stage B writes dedicated tests for this function, covering writes, comparisons, cross-second boundaries and `OpenTest` time injection under SQLite; MySQL tests cover the same assertions. Controllable-clock tests are implemented by replacing the `dbNowUS` expression with a fixed value.
- **Display columns.** The original `DATETIME` columns (such as `lease_until`) are kept and written in the same statement, for display and compatibility only; they do not take part in checks.

### 5.3 Credential encryption

`internal/credcrypt` uses the standard library's AES-256-GCM, generating a random nonce for every encryption.

**Key configuration.** Injected via `AGENTFLOW_CREDENTIAL_KEYS`, in the format `kid:base64(32字节)[,kid:base64(32字节)]` (32字节 = 32 bytes); the first key is the current write key.

**Ciphertext format.** Wrapped as `lf1:<kid>:<base64(nonce || ciphertext)>`. Credential content is serialized as `{"secret":"..."}`, and the AAD encodes the configuration ID and channel. The AAD for session Webhooks encodes the configuration, interaction ID and field purpose.

**Read/write rules:**

- Historical plaintext can still be read; the admin page marks it as "待迁移" ("Pending migration").
- Data with the `lf1:` prefix must be parsed as ciphertext; a decryption failure returns an error directly.
- New writes require a valid key; when the key is missing, `503 credential_key_missing` is returned.

**Migration command.** Add the operations subcommand `-credential-action status|reencrypt`, which migrates old plaintext or old-kid ciphertext one by one on explicit instruction and records counts of successes, skips and failures. The command can be run repeatedly. Key parsing and Repo injection use the existing wiring entry; logs record only kid and counts.

### 5.4 Manual migration order

Follow the "incremental DDL and manual data migration" convention in `AGENTS.md`. Production MySQL is the acceptance database; SQLite `OpenTest` is used for service tests.

1. **Backup and read-only check.** Back up the database and the original version's binary. First run the read-only check, listing duplicately enabled WeCom configurations, orphaned bindings, and bindings whose ownership cannot be determined.
2. **Stop old replicas, start the new version in maintenance mode.** First stop **all** old-version replicas. `AGENTFLOW_BOT_WORKERS_ENABLED` is a switch added in Stage B that old binaries do not recognize, so you cannot rely on old versions pausing their workers via this switch. Then start one new-version instance with `AGENTFLOW_BOT_WORKERS_ENABLED=false`. With the switch off:
   - neither the conversation nor the notification background entry starts;
   - Bot configuration write endpoints return `503 bot_maintenance`;
   - the incremental DDL at startup adds missing tables, columns and indexes, and `receive_slot` starts as `NULL`.
3. **Run the `036` backfill section.** Fill in channel, external app ID, receive placeholder, physical enabled columns and version columns. Old values missing a channel are all recognized as WeCom. Duplicate placeholders are handled before backfilling; if the script fails, the transaction rolls back.
4. **Run the `037` ownership query.** For clear matches, backfill `config_id` on bindings and challenges. For records where multiple configurations share an old WeCom identity, keep the list and confirm ownership against the configuration that is actually enabled.
5. **Re-encrypt credentials.** Configure the same Keyring on all replicas, run the explicit `reencrypt`, and re-check the counts.
6. **Restore service.** Restart all new-version replicas with `AGENTFLOW_BOT_WORKERS_ENABLED=true`. Verify WeCom first, then enable Feishu and DingTalk in turn.

**Script notes:**

- `036` also adds the baseline DDL for `bot_native_sessions` and the project ownership snapshot for interactions.
- `037` outputs two separate lists for historical native sessions, "可证实映射" ("verifiable mappings") and "待核查" ("pending review"); records with insufficient mapping evidence are marked as pending review.
- Scripts confirm that the required columns exist before referencing them; DDL and backfill run in separate sections and stop on error.
- MySQL version compatibility is verified with the target test image, and explicit manual DDL is generated from schema checks.
- Record table row counts, binding ownership counts and conflict counts before and after migration.

**Upgrade and rollback.** After the upgrade completes, all running replicas use the same new lease protocol. Once credential encryption is complete, the binary rolled back to must have the same decryption capability; to go back to an older version, use the pre-upgrade backup and reconcile the business data added during the downtime window.

## 6. Inbound, binding and business permissions

### 6.1 Shared inbound flow

Processing chain: `SDK 事件 → 校验当前配置与应用/企业 → 分类 → 事务入队 → 平台确认 → worker 执行` (SDK event → validate current configuration and app/organization → classify → transactional enqueue → platform ack → worker execution). Stage A already extracted "create an interaction from the event and enqueue it" into `Service.accept` in `inbound.go`; WeCom, the simulated channel and the later Feishu and DingTalk adapters all go through this entry.

**Ack time limit.** The Feishu handler does only validation and a bounded database transaction, so that it stays within the official roughly 3-second ack window; the enqueue operation therefore has a short timeout.

**Ack result.** Both successful persistence and duplicate events are acked normally. When the database write fails, the handler returns an error; the pinned Feishu SDK then replies 500, and the platform redelivers later (see section 8.2). [Feishu long connection](https://open.feishu.cn/document/ukTMukTMukTM/uYDNxYjL2QTM24iN0EjN/event-subscription-configure-) · [Feishu event redelivery](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/event-subscription-guide/event-subscriptions)

**Deduplication.** The business deduplication key is `IdentityScope + 平台业务消息 ID` (IdentityScope + platform business message ID); the platform event ID is stored separately for troubleshooting. When the platform redelivers, even with a different event ID, the same business message executes only one round. The acknowledgement notice is also sent through a persisted record, using a different key from the final reply.

**Input limits:**

- The text limit for new channels is provisionally 8000 Unicode characters.
- Non-text and over-long input records only the type and length, and the user is notified subject to rate limiting; the body is classified before it reaches the assistant.
- WeCom keeps its existing input and history limits.
- The same conversation of the same Bot is processed serially.

### 6.2 Two-phase binding

1. An unbound private-chat sender receives `/bot-bind.html#request=<nonce>`. The server stores only the hash of the nonce, valid for 15 minutes.
2. The web page signs in via the existing `/api/auth/current` and shows the channel, Bot name, project, the redacted sender, and the account to be bound.
3. After the user confirms, the page sends a same-origin POST `/api/bot-bindings/claim`. The server stores a digest of a short-lived confirmation code, and the page shows `/bind <code>`.
4. The user sends the confirmation code in the original IM. The adapter reads the sender from the trusted event of the original Bot; shared processing validates configuration scope, original sender, validity and the confirmation code digest, and writes the binding and consumes the challenge in the same transaction.
5. After binding succeeds, the user is prompted to resend the business request. Challenges, confirmation codes and binding commands are stripped before reaching the model and before building history.

**Unbinding and re-checks.** Keep the existing `/unbind` command and the unbind entry in personal settings. Both the status API and the confirmation API re-check: the configuration exists, the Bot is enabled, the current account is valid, and it has project access. The binding page accepts only same-origin write requests, and authorization relies on the web sign-in session.

**Rate limiting:**

- Guidance messages are sent at most 3 times per 10 minutes by default; a user actively requesting a new link is limited to once per minute; counts use atomic updates.
- When a valid challenge already exists, the user is told to look at the previous link.
- Old links only have their hash stored and cannot be regenerated; when the user actively requests a new link, the old challenge is invalidated and a new one created.

### 6.3 Business execution and the read-only constraint

`botExecutionUser` reads the current configuration and binding every round and checks: the user exists, the Bot state, project membership permissions, and the configuration version. Every tool call still goes through the platform's existing permission checks. Binding validity and tool authorization are verified once more at the execution boundary, to cover being unbound or having permissions revoked during execution.

Stage D adds an explicit read-only flag to `assistantExecMode` and threads it through the tool catalog, the tool gateway and terminal draft handling:

- **Platform tools.** Read-only tools stay open according to project permissions; write tools are rejected by the same policy in both the tool catalog and the execution gateway.
- **External MCP and native tools.** Classified by actual capability; only capabilities confirmed as read-only are opened. CLI commands, file writes and other tools with write capability are always rejected in read-only mode.
- **Write drafts.** When the model produces a write draft, it replies "请在平台页面确认操作" ("Please confirm the operation on the platform page"). In the first round, new channels complete status queries only through the read-only assistant.
- **Model credentials.** Use the bound user's own model credentials; when the user has not configured a key, prompt them to configure it rather than falling back to the Bot creator's identity.
- **Prompt boundary.** Model input keeps the role hierarchy and the user's original message; input markers in the prompt distinguish material sources. Write permissions and target validation are enforced on the server and do not depend on the prompt.

Verify the policy with three kinds of real project queries: project status, LOOP progress and one's own to-dos. The first batch of real acceptance uses ordinary project member accounts.

## 7. Connection leases and the send state machine

### 7.1 Lock order, connection and interaction ownership

**The lock order is fixed: configuration → connection → interaction/delivery.** When there are multiple rows of the same kind of table, lock them in ascending primary key order. Every write with an ownership condition (saving results, starting a send, writing back send results, writing the card task ID, switching conversations, recovery, deactivation, deletion, manual resend, manual confirmation) runs the following steps in one transaction:

1. `SELECT … FROM notification_bots WHERE id = ? FOR UPDATE`: read the physical columns `enabled`, `interaction_enabled`, `config_version`.
2. `SELECT … FROM bot_connections WHERE bot_id = <bot.LeaseKey()> FOR UPDATE`: check `owner`, `epoch`, and `lease_until_us > <dbNowUS>`. Deletion, deactivation and manual operations have no connection owner; they only lock and do not compare the owner.
3. Conditionally update the interaction or delivery row and check `RowsAffected`.

```sql
-- Step 3 example (MySQL); steps 1 and 2 already hold locks in the same transaction
UPDATE bot_interactions
SET status = ?, updated_at = ?
WHERE id = ?
  AND status = ?
  AND lease_owner = ?
  AND lease_epoch = ?;
```

If any condition in steps 1 or 2 fails, or step 3 updates 0 rows, `ErrLeaseLost` or an explicit state conflict is returned and the execution loop immediately stops local work. SQLite has no row locks and serializes with a database-level write lock; `r.locking(tx)` adds no clause on SQLite, with the same semantics in tests. Stage C's review checklist checks the lock order of every write path one by one; MySQL tests use two concurrent transactions to reproduce interleaving of "delete" and "write back result" and confirm there is no deadlock.

**Connection lease.** Keep the 45-second TTL and 10-second renewal; writes and checks use database time per section 5.2.

- When the owner changes or the lease expires and is reclaimed, `epoch` is incremented atomically; when the same valid owner renews, the epoch stays the same.
- Claiming an interaction saves `lease_owner`, `lease_epoch` and `config_version`. Connection-related Repo methods are uniformly keyed by `bot.LeaseKey()`; the configuration filter when claiming interactions uses `bot.ID`.

**Renewal failure and recovery.** When a receiving replica fails to renew, it closes the connection and cancels the model and send contexts. On recovery:

- `running` records under the old epoch get the existing notice "执行已中断，请核查结果" ("Execution was interrupted, please check the result");
- `ready` records continue delivering the saved result.

### 7.2 Reply sending, retries and terminal states

```text
queued → running → ready → sending → replied
             └──interrupted──→ ready (interruption notice)

sending → explicitly not delivered, retry limit not reached   → ready (next_send_at_us, keep body and key)
sending → explicitly not delivered, retry limit reached       → reply_failed (undelivered_exhausted)
sending → platform explicitly rejected                        → reply_failed
sending → delivery unknown (Feishu, within window)            → ready (same key, back off per window)
sending → delivery unknown (Feishu window expired / WeCom / DingTalk) → reply_unknown
ready   → reply route expired                                 → reply_failed (route_expired)
reply_unknown / reply_failed → manual resend → ready (generation + 1, new key)
reply_unknown → manually confirmed received → replied (receipt_source=manual)

queued              → deactivate / delete → cancelled (bot_disabled / bot_deleted)
running             → deactivate / delete → cancelled, and a cancel signal is sent to the local task; the execution record is kept
ready               → deactivate          → stays ready (held; not claimed while deactivated)
ready               → delete              → cancelled (bot_deleted; body kept on the records page)
sending             → deactivate / delete → reply_unknown (bot_disabled_during_send / bot_deleted_during_send)
```

**Two kinds of automatic retry are handled separately:**

| Result | Basis | Handling |
| --- | --- | --- |
| `Delivered` | The platform confirmed the reply succeeded | Recorded as `replied`, with the receipt saved. This state only means the platform confirmed it was sent |
| `NotDelivered` | There is evidence the request was not submitted, or the platform explicitly says it was not sent and can be retried | **Retry by count**: after the first failure, at most 3 automatic retries at intervals of 5 seconds, 30 seconds and 2 minutes, counted separately in `undelivered_retries`; once exhausted it moves to `reply_failed` (notifications move to `failed`). Consistent across all channels; retries reuse the same key |
| `Rejected` | The platform explicitly rejected it | Moves directly to `reply_failed`, showing a safe error code. Verified rate-limit codes or refreshable authentication errors are handled as `NotDelivered` |
| `Unknown` | The request may have been written: reading the ack timed out, the network dropped, or the process exited during the send phase | **Feishu**: recover by fixed key and time window (section 7.3), not counted in `undelivered_retries`; when the window expires it moves to `reply_unknown`. **WeCom, DingTalk**: move directly to `reply_unknown` (notifications move to `send_unknown`) |

Send steps:

1. Claim a `ready` record and re-check the binding, project, current configuration and reply route. The re-check uses the current configuration, requiring the app identity, organization scope and enabled state to be valid, but not requiring equality with the `config_version` from when the reply was generated. This way replies held during deactivation can still be sent after re-enabling.
2. Atomically write, in the lock order of section 7.1: `sending`, the first `send_started_at_us` of the current generation (written only when empty), the send count, and a short send lease `send_lease_until_us`. `send_key` is already persisted when the reply is first generated.
3. Call the SDK only after the transaction commits; network operations are not inside the transaction. A single send times out after 10 seconds; before sending, at least 15 seconds must remain on the connection lease.
4. Classify by the platform receipt and request evidence, and conditionally write back the result and the platform message ID.

**Delivery evidence.** When `WriteJSON` errors, the request may already have been partially written; an HTTP 5xx can also occur after the platform has already processed the request. Classification is therefore based on actual request evidence, not the error type. The existing WeCom path of "if streaming fails, proactively send again" only uses fallback sending from Stage C onward when non-delivery is confirmed.

**Send window during an ownership change.** When an interaction in `sending` is taken over by a new owner, its existing send occupancy window is kept. The new owner waits until the original send lease expires plus a reserved clock skew before performing platform idempotent recovery or moving it to pending reconciliation. External IM APIs cannot check the database epoch, so the send window, fixed key and unknown state together prevent duplicate sends.

**Deactivation and deletion.** Both deactivation and deletion transactions follow the lock order:

- **Late write-backs.** If a successful write-back commits first, the interaction stays `replied` and the notification stays `sent`; if deactivation or deletion commits first, `sending` records move to `reply_unknown` or `send_unknown`. A late write-back from an old worker stops due to failed state, lease or configuration checks, and late receipts are written to a separate audit.
- **Pending-reconciliation records after deletion.** They can still be manually reconciled and confirmed as received; a manual resend returns `409 bot_deleted`. The deletion transaction clears the reply route, send lease and old write-back credentials, and keeps the body, generation, key and existing receipts. Conversation records keep a project ownership snapshot, so project admins can keep viewing them from the project records page.
- **Replies held during deactivation.** The records page shows "停用期间暂存" ("Held during deactivation"). After re-enabling, those whose reply route is still valid are sent normally, and expired ones move to `reply_failed` (`route_expired`).
- **Effect of deactivation on notifications.** Keep the existing behavior: if deactivation is found when claiming, record `cancelled`; those in `sending` move to `send_unknown`.

### 7.3 Fixed keys and manual handling

**Fixed key.** When a reply is first generated, a random UUID or equivalent opaque key is persisted. Automatic retries read the same key, body and target from the database.

**Feishu recovery window.** Feishu's `uuid` parameter provides a one-hour request deduplication window; this plan uses "the current generation's first `send_started_at_us` + 55 minutes" as the recovery limit:

- **Clock.** The first time value is written using database time, and recovery and retry eligibility are computed with the same database clock. Automatic retries, connection ownership changes and process restarts do not reset this value.
- **Check before every send.** The window is re-checked before every SDK call, and the timeout of a single request must also fall within the limit.
- **Backoff.** Within the window, back off at 5 seconds, 30 seconds and 2 minutes in turn, then at most once every 2 minutes; at the deadline it moves to `reply_unknown`.

[Reply deduplication field in the pinned Feishu SDK](https://github.com/larksuite/oapi-sdk-go/blob/v3.13.0/service/im/v1/model.go)

**The SDK's own retries.** The adapter explicitly sets the retry policy of the SDK and HTTP client, ensuring underlying retries reuse the same key. For sends without platform idempotency protection, the shared state machine decides whether to retry, and the SDK's automatic resend option is turned off.

**Records page operations.** When WeCom and DingTalk lack verified platform idempotency, `Unknown` always goes to `reply_unknown`. The records page offers two separate operations, "确认已收到" ("Confirm received") and "再次发送" ("Send again"); "Send again" clearly warns that it may duplicate.

**Manual resend:**

- Only accepts records in `reply_unknown` or `reply_failed` state.
- Validates within a transaction: operation permission, Bot and binding valid, target and route still usable.
- After validation passes: state changes to `ready`, `delivery_generation += 1`, a new key is generated, the send count, `undelivered_retries` and `next_send_at_us` are reset, and the current generation's `send_started_at_us` is cleared (filled in by the database when it first enters `sending`).
- The operator and reason are recorded, only the saved result is delivered, and the normal send worker then claims it.
- Deduplication on the request's action key covers the state update, so repeated clicks return the same generation.

**Manual confirmation of receipt:**

- Interactions change from `reply_unknown` to `replied`; notifications change from `send_unknown` to `sent`.
- `confirmed_by`, database-time `confirmed_at` and `receipt_source=manual` are written, and the UI shows "人工确认" ("Manually confirmed").
- The related audit fields are added to the interaction and notification models in Stage C.

**Conflict responses.** When the Bot has been deleted, a manual resend returns `409 bot_deleted`; when the route has expired it returns `409 route_expired`. DingTalk replies with expired routes can be resent via proactive one-on-one chat from Stage G onward, see section 9.2.

## 8. Implementation details for the three channels

### 8.1 WeCom

**Receiving.** From Stage A, `channel_wecom.go` wraps `dial`, `socket.request`, `stream` and card updates. Errors from `socket.request` now carry the send phase, classified as follows:

| Situation | Classification |
| --- | --- |
| Failed before writing | `NotDelivered` |
| Write failed, or after writing the ack timed out, the connection closed or the context was cancelled | `Unknown` |
| The platform returned a non-zero error code | `Rejected` |

Stage A only maps the classification back to the existing behavior, so user-visible behavior is unchanged:

- `Delivered` is recorded as sent;
- `Rejected` is recorded as send failed;
- other cases disconnect and reconnect, then resend `ready` records;
- after a streaming failure, fallback sending still happens once.

**Proactive notifications.** Keep using the official CLI's conversation discovery, target validation and authorization state.

**The compatibility regression pins the following:**

- derivation results for historical external Bot IDs, binding IDs, message IDs and lease keys;
- private chat, group chat, @ in groups, the new-conversation command and streaming progress;
- server-side task IDs and operator authorization checks for `waiting` and `failed` notification cards;
- target discovery, authorization expiry handling and final text for proactive notifications;
- same-key platform receipts, connection interruption, unknown send results and manual resend.

### 8.2 Feishu

**Dependency version.** The official `github.com/larksuite/oapi-sdk-go/v3@v3.13.0`. Stage A already verified it with the probe module under Go 1.26.11, with these conclusions:

- `ws.Client.Start(ctx)` blocks and returns `context canceled` after the context is cancelled;
- `Close` and `CloseAndWait` are provided;
- when the event handler returns an error, the SDK replies 500 and the platform redelivers accordingly;
- `ReplyMessageReqBody.Uuid`, `CreateMessageReqBody.Uuid` and the `tenant/v2` `Query` all compile;
- govulncheck v1.9.0 found no vulnerabilities.

The dependency is written into the main module's `go.mod`, `go.sum` and `THIRD_PARTY_NOTICES.md` when Stage E first actually uses it, to avoid `go mod tidy` removing a not-yet-used dependency. [Feishu Go SDK](https://github.com/larksuite/oapi-sdk-go)

| Step | Implementation convention |
| --- | --- |
| App | Custom enterprise app with the bot, one-on-one chat receive and send permissions enabled, published to pilot members |
| Verify | Obtain a `tenant_access_token` with the App ID / Secret to validate credentials. Organization ownership enters `awaiting_confirmation` and is locked via the flow below |
| Organization info assist | Use the app token to call `GET /open-apis/tenant/v2/tenant/query` (the official "获取企业信息" ("Get organization info") API, available to custom apps, rate-limited to 1000 calls/minute). The pinned SDK's `Tenant` model contains `tenant_key`, the organization name and display_id. The query result is only auxiliary information on the confirmation page, shown alongside the event candidate value; an API failure (e.g. `1184001` no permission) does not block the flow. The required permissions are as shown in the Open Platform app console |
| Connect | Official long-connection client plus a message event dispatcher, with `WithAutoReconnect(false)`; the shared connection loop handles reconnecting. `Conn.Done()` is closed when `Start` returns, and `Close` calls `CloseAndWait` |
| Events | `header.app_id`, `header.tenant_key`, `event_id`, `message_id`, `sender.open_id`, `chat_id`, `chat_type`, `message_type`, text JSON |
| Reply in the original conversation | Message Reply API, passing the original `message_id`, the text and the persisted `send_key` (as `uuid`) |
| Proactive notifications | Message Create API, using the current Bot's verified target with a separate delivery key |
| Authentication and rate limiting | Extract the platform error code from the SDK response and build an explicit retryable list; on unknown error codes, conservatively stop automatic resending and show a diagnosable reason |

**Organization confirmation flow (`tenantState`).** Feishu and DingTalk share these states: `awaiting_confirmation` → `locked`, or `conflict` on anomalies.

1. After a new configuration passes Verify it is saved with `tenantState=awaiting_confirmation`. The receive configuration occupies the unique ReceiveSlot as usual, and the connection can receive events used to discover the organization. The admin page shows "等待企业确认" ("Waiting for organization confirmation").
2. From the SDK connection authenticated with the current credentials, the adapter reads the first message event with a matching App ID and non-empty `tenant_key`, and saves `tenantCandidate`, the event ID, the receive time and the credential version at that time. **Writing candidate fields does not increment `config_version`.** That event ends there:
   - no binding or business interaction is created;
   - a persisted notice record replies to the sender: "机器人正在完成企业确认，请稍后重发消息。" ("The bot is completing organization confirmation; please resend your message later.")
   - when a different candidate value appears, the state changes to `conflict`, a conflict diagnosis is shown, and the system waits for an admin to restart discovery.
3. The Bot admin confirms the candidate organization on a same-origin page: POST `/api/notification-bots/:id/tenant/confirm`, carrying the candidate value and `configVersion`. The transaction checks the candidate source, the current credential version and management permission, then writes the fixed `tenant_key`, the confirmer and the database confirmation time; the state becomes `locked` and `config_version` is incremented. Because step 2 did not change the version, the version the admin page has is still valid; locking does not trigger a reconnect either (see section 4.3).
4. After locking, prompt test users to resend their business messages. Every event received afterwards must match the fixed value. Rotating credentials of the same app keeps the locked scope, and event ownership continues to be checked. Changing the app or the locked organization scope requires creating a new configuration.
5. Stage E adapter tests, HTTP tests and real tests cover: before discovery, candidate collected, concurrent confirmation, credential rotation, and rejection of cross-organization messages after locking. A Bot that has obtained a token but is not yet locked keeps showing "企业待确认" ("Organization pending confirmation") in the UI and API.

Feishu event samples must cover: organization or app mismatch, the same message with different delivery IDs, app-scoped `open_id`, short transaction failure, SDK shutdown. When the receiver uses `open_id`, its app scope is preserved. [Feishu identity scopes](https://open.feishu.cn/document/platform-overveiw/basic-concepts/user-identity-introduction/introduction)

### 8.3 DingTalk

**Only part of the SDK is used.** The dependency is the official `github.com/open-dingtalk/dingtalk-stream-sdk-go@v0.9.1`, the current latest stable version; there is also `v0.9.2-beta.1`. Stage A probe verification found the following problems, so **Stage F does not use the SDK's `StreamClient` connection loop or `ChatbotReplier`**:

| Problem | Evidence | Impact |
| --- | --- | --- |
| Receiving another frame after a heartbeat timeout triggers an unrecovered panic that exits the process | In the probe, the server does not answer pong and pushes a text frame 10 seconds later; the child process exits with `send on closed channel` (exit 2). The cause is that `processLoop` closes `readChan`/`closeChan` on exit while the reader goroutine and the pong-timeout goroutine still write to them | The whole host process crashes, interrupting service for all projects |
| `Start` does not accept a context when connecting | Internally calls `dialer.Dial` instead of `DialContext` | May hang on stop |
| Auto-reconnect loops forever with `context.Background()` | `reconnect` implementation | May reconnect even after `Close` is called, creating zombie connections |
| `ChatbotReplier` uses the default redirect policy and a fixed 5-second timeout, and does not close the body on 200 responses | `ReplyMessage` implementation | Violates the "no redirects" convention and leaks connections |

Stage F uses only the verified, side-effect-free parts of the SDK:

- `payload.ConnectionEndpointRequest/Response` to obtain the access point (changed to a self-built request during implementation: the SDK's `GetConnectionEndpoint` hangs off `StreamClient` and uses the default transport and redirect policy, which does not match this section's HTTP conventions);
- the `payload` package to parse DataFrames and build ack frames;
- `chatbot.BotCallbackDataModel` to parse events.

The WebSocket read/write loop, heartbeat and reconnection are implemented by the adapter on top of the main module's existing `gorilla/websocket v1.5.3`, consistent with the WeCom connection lifecycle.

Session Webhooks and proactive sending use a self-built HTTP client: redirects forbidden, explicit timeouts, and a limit on how much of the response is read. If upstream fixes the problems above and publishes a stable release, re-evaluate switching back to the SDK loop.

**Credential validation.** The SDK does not provide an access token API, so Verify calls the official `POST https://api.dingtalk.com/v1.0/oauth2/accessToken` directly. [DingTalk Stream Go SDK](https://github.com/open-dingtalk/dingtalk-stream-sdk-go)

| Step | Implementation convention |
| --- | --- |
| Verify | Validate the Client ID / Secret with the official accessToken API |
| Organization confirmation | Reuse the `tenantState` from section 8.2. The admin must manually enter the organization CorpId, saved as the expected value, with state `awaiting_confirmation`. When the organization field of the first trusted event matches the expected value, it automatically becomes `locked`, recording the event ID and database time, with the confirmer recorded as the admin who entered the CorpId, and `config_version` incremented; on mismatch it becomes `conflict`, business is not processed, and the admin corrects it and restarts discovery. Messages during the confirmation wait get the same notice as Feishu |
| Connect | Self-built Stream read/write loop, registering the bot callback topic; after an event is persisted successfully, reply with a success ack frame, and on persistence failure reply with an error frame |
| Sender | Prefer the verified `senderStaffId`, combined with the current organization scope; when the field is missing, refuse business execution and record a diagnosis |
| Events | `msgId`, `conversationId`, `conversationType`, `chatbotCorpId`, `senderCorpId`, `msgtype`, `text.content` |
| App ownership | Bound to the current app's connection. When the platform's raw event carries `robotCode`, parse and check it; fields not exposed by the SDK model are covered by parsing tests on the raw payload |
| Session reply | Store the `sessionWebhook` ciphertext and `sessionWebhookExpiredTime`; the latter is interpreted in milliseconds and converted to `route_expires_at_us`; leave a safety margin for the timeout before sending |
| Expiry | Save the business result with the reason recorded as "会话回复授权已过期" ("Session reply authorization has expired"), state `reply_failed` (`route_expired`); the result can be viewed on the records page |
| Proactive notifications | Use the official robot one-on-one proactive send API, sending to verified employee targets in this organization, without depending on sessionWebhook |

The public event model in `v0.9.1` does not define `robotCode`, so app ownership validation is implemented based on the actual connection context and the raw event contract. The correspondence between the `chatbotCorpId` format and the CorpId in the configuration is recorded in the channel manual after real pilot verification. [DingTalk pinned-version event model](https://github.com/open-dingtalk/dingtalk-stream-sdk-go/blob/v0.9.1/chatbot/model.go)

Session Webhooks accept only platform HTTPS addresses given by trusted Stream events: validate the officially allowed hosts and paths, forbid redirects, and fix the request method and content. Neither user input nor model results can supply this address. After the send reaches a terminal state, the authorization URL is cleaned up per the data retention policy.

## 9. Assistant and proactive notifications

### 9.1 Assistant integration

In the first round, new channels enter the existing assistant through `generateBotReply`, reusing `openAssistantToolSession`, `botReplyMessages` and the platform tool gateway. Channel adapters are responsible only for transport; project and user permissions are still determined by the server.

**Write policy:**

- The `auto` policy of old WeCom Bots is read through a compatibility branch.
- Newly created Bots always use `readonly`.
- Stage G adds an optional `confirm` policy for WeCom: after a write draft is saved, an operation summary and a `/bot-approve.html#draft=<id>` link are returned in IM.

**Web confirmation.** Requires sign-in, and checks the bound user, Bot configuration, project permissions, draft validity and frozen parameters.

- Drafts use random IDs. The confirmation request (POST) atomically changes the state from `pending` to `executing` and passes the draft's execution key to the actual business write.
- Drafts whose execution is interrupted go to pending reconciliation; when the user clicks again, the current execution state is returned.
- Unbinding, deactivating or deleting the Bot, or revoking permissions, all invalidate drafts in `pending` state.
- Draft execution reuses the existing `resolveAssistantDrafts` and pre-check logic. Changes related to web confirmation go into `AssistantRepo` and `assistantHandlers`.
- The `confirm` mode for Feishu and DingTalk will be opened later after acceptance under the same contract.

### 9.2 Proactive LOOP notifications

`notification.Service` keeps the existing delivery tasks, report generation and `lease_token`. Feishu and DingTalk send through `PushSender`, and also work with a configuration that enables only notifications without conversations.

1. Record target metadata in trusted private chats where the user is already bound; the admin page selects targets from the conversations known to this Bot.
2. After the server's trial send succeeds, `target_verified_at` is written, bound to the configuration version at that time and the actual platform target.
3. The LOOP generates notifications from the existing state events, covering all values of the existing enum `succeeded`, `failed`, `waiting`.
4. Before sending, re-read the Bot and target, keep the project, target and key frozen in the delivery record, and classify the result per the rules in section 7. Unknown delivery results for notifications use `send_unknown`.
5. When handling node-waiting notifications, reuse `waitingNodeStale` and the existing round checks; if the node has already moved on, cancel the stale notification.

**Target maintenance:**

- After the Bot's Secret is replaced, the original app identity is re-verified, and the target verification state is updated together with the rotation result.
- When switching targets, old pending tasks are either explicitly cancelled or migrated by manual choice, and the operation is recorded either way.

**Additional DingTalk restrictions:**

- DingTalk notification configuration can only be enabled after the separate proactive send API has been verified for real.
- The admin page shows receiving-connection health, session reply capability and proactive send permission separately.

**DingTalk expired replies resent via proactive one-on-one chat (Stage G).** The prerequisite is that this Bot's proactive one-on-one sending has passed real verification, i.e. `target_verified_at` is valid. When the prerequisite is met, for DingTalk private-chat replies in `reply_failed` state with reason `route_expired`, an admin can **explicitly choose** "改用主动单聊发送" ("Send via proactive one-on-one chat instead") on the records page. The server re-validates the following within a transaction:

- the operator's management permission on this Bot;
- the original sender's binding is still valid and still has permission on the project;
- the target is a verified one-on-one chat target of this Bot belonging to the original sender, within the same organization scope.

After validation passes, it is handled by the manual resend rules: `delivery_generation += 1`, a new send key is generated; the reply route switches to proactive sending, and only the saved result is delivered; the operator, reason and route switch are recorded. When there is no verified target, the button is not shown and the API returns `409 push_target_unverified`.

### 9.3 Stage G implementation notes (differences from the above)

- **Target verification is recorded on the binding.** Section 5.1 put `target_verified_at` on `bot_conversations`. The implementation puts it on `bot_user_bindings`: the notification target for Feishu and DingTalk is the member bound in this Bot's one-on-one chat (Feishu open_id, DingTalk staffId), and unbinding or rebinding clears the verification, which is more direct than recording per conversation. The configuration's `target` stores only the selected member, and the verification state is read from the binding for display.
- **Verification is not bound to the credential version.** The app identifier cannot be changed after creation, and replacing the Secret first validates the same app, so verification stays valid after rotation and does not expire with the credential version.
- **Business writes have no idempotency key.** Section 9.1 requires passing the execution key to the business write; the platform write APIs currently have no idempotency parameter. In the implementation the execution key is only recorded on the draft, "execute only once" is guaranteed by the locked `pending → executing` state transition, and drafts whose execution is interrupted move to pending reconciliation and are not executed again.
- **Recipient-switch handling covers only Feishu and DingTalk.** WeCom's behavior when switching the receiving conversation is unchanged, so as not to change how existing configurations are used.

## 10. Stage task list

| Stage | Concrete changes | Verification that must pass |
| --- | --- | --- |
| A | Define the channel contract, wrap WeCom, connect the simulated channel, extract the shared inbound entry, classify send results; verify the pinned SDK versions with the probe module | All existing WeCom cases pass; the simulated channel can control receiving, acks and disconnects; the probe records SDK lifecycle, ack behavior and vulnerability scan results |
| B | Domain fields and identifier methods, physical columns (including enabled state and versions), the `dbNowUS` dialect function, credential encryption, lifecycle transactions, the CLI session mapping table and pre-start writes, the maintenance switch, manual SQL, configuration UI | Historical key values are byte-for-byte equal; concurrent saves enable only one receive configuration; SQLite and MySQL database time comparison tests pass; native CLI runs of new Bots are traceable; key rotation and migration re-entry pass |
| C | epoch, lock order and ownership conditions, send key, two-step sending, short send lease, two kinds of retry, deactivation and deletion semantics, state enums, manual operations | An old owner cannot save results after losing ownership; `sending` recovery respects the window; unknown states are never mistakenly recorded as success; exhausted retries move to failed; deactivation keeps `ready`; no deadlock when deletion and write-back run concurrently |
| D | Two-phase binding metadata and rate limiting, project permission re-checks, read-only tool policy | Someone else clicking the link cannot complete the original sender's binding; revocation takes effect; write tools and native writes are rejected |
| E | Feishu Verify / Connect / Reply, organization confirmation (including the organization info assist query), Bot configuration form, official event fixtures; add the dependency | Before locking, only candidates are collected; after locking, binding, status queries, same-message deduplication and restart recovery are completed in a real tenant |
| F | DingTalk self-built Stream loop, organization confirmation (manually entered CorpId), session route ciphertext and expiry; add the dependency | A real organization passes the same cases as Feishu; results of expired replies can be checked on the records page; connection anomalies do not make the process exit |
| G | Separate proactive sending, the three LOOP notification types, WeCom confirm, identity revocation linkage, DingTalk expired replies resent via proactive one-on-one chat | A notifications-only Bot sends successfully; stale waiting notifications are cancelled; repeated confirmation executes only once; switching to proactive sending re-validates and uses a new key |
| H | Batched cleanup, installation configuration, migration and rollback manual, final test record | Actual acceptance results for all three channels are traceable; CI, API and frontend docs match the final implementation |

**Data retention.** Provisionally, bodies are kept for 90 days and terminal-state metadata for 180 days, adjustable via configuration. Cleanup runs in batches once an hour, 1000 records per batch, filtered by a terminal-state allow list and actual completion time. `running`, `ready`, `sending` and pending-reconciliation records are kept until manual handling or explicit business expiry.

**CLI session logs: Stage B creates the mapping table and keeps writing it; Stage H implements cleanup.** One logical Bot conversation may correspond to multiple message rounds and multiple native sessions, so the mapping is stored per "interaction + requested session", supporting one-to-many.

- **Pre-start write.** After `generateBotReply` generates the `cliSessionID` and before `runAssistantCLI` starts the process, `config_id`, `project_id`, `user_id`, `conversation_id`, `bot_session_id`, `interaction_id`, `engine` and `requested_session_id` are atomically written to `bot_native_sessions`. If the write fails, the CLI is not started for this round, and the tracking error is noted in the interaction record.
- **Filling in the actual session.** Through the existing native event parsing logic and the return value of `runAssistantCLI`, update the actual session ID; on reaching a terminal state, fill in the completion time.
  - If a retry resumed the same native session, reuse the original mapping; if a new session was actually created, add a new mapping.
  - Mappings whose native session is not yet confirmed, or whose process was interrupted, keep their tracking state.
- **Cleanup scope.** Store the server-determined storage scope and relative log path, resolve them against the current user's actual CLI HOME, and verify ownership. Cleanup only handles Bot native logs that satisfy all of: terminated, past the retention period, and precisely locatable via the mapping. Cleanup results and errors are recorded per file.
- **Historical logs.** For native logs produced before the upgrade, historical mappings are generated only for sessions with trustworthy records that can be precisely associated; the rest go into the `legacy_unmapped` list for manual review. Logs from the web assistant and other sources under a shared HOME are handled according to their own ownership.

Stage B verification covers: the mapping persisted before start, mapping write failure, the actual session differing from the requested ID, multi-round conversations of the same Bot, and crash records. Stage H builds mixed-source logs in a temporary directory and verifies that only expired Bot files pointed to by the mapping are deleted.

### 10.1 Stage H implementation notes (differences from the above)

- **Cleanup scope includes existing WeCom data.** Retention rules apply to all terminal-state records in `bot_interactions`, `notification_deliveries` and `bot_pending_drafts` regardless of channel, so the first cleanup round after the upgrade will process historical WeCom records. Step 7 of section 2 of the manual requires confirming the retention settings first.
- **Completion time of notification records.** `notification_deliveries` has no completion time column, so "created time, last attempt time and sent time are all earlier than the cutoff" is used; recently retried records are not cleaned up early.
- **Per-round batch cap.** At most 10 batches per category per round (1000 records per batch), to avoid a backlog after the upgrade occupying the database for a long time in the first round.
- **Web confirmation opened for Feishu and DingTalk.** Section 9.1 originally made Feishu and DingTalk read-only; on 2026-11-20, at the acceptance owner's request, Feishu and DingTalk can also choose "网页确认" ("Web confirmation"), so that requirements can be created and LOOPs dispatched or started in one-on-one chat. The mechanism is the same as WeCom, with the confirmation link on its own line in plain text; "自动执行" ("Auto-execute") remains available only for WeCom.
- **Native logs matched by file name.** The mapping does not record log paths at runtime; at cleanup time, files are looked up in the user's CLI HOME by the requested and reported session IDs (CodeBuddy, Claude Code, Codex), and after deletion the relative path is written back to `log_path`. Other CLIs are recorded as `unsupported` and left for manual review.

## 11. Testing and acceptance

### 11.1 Automation

| Layer | Coverage |
| --- | --- |
| Adapter | Official fixtures, message fields, rejection on app or organization mismatch, non-text and over-long input, reply key, send-phase classification, WebSocket/Stream lifecycle; the DingTalk self-built loop does not panic on heartbeat timeout, disconnect or shutdown |
| Repo | Original WeCom primary keys unchanged, same-named IDs across Bots, one-time binding, multi-replica preemption, epoch, 0-row updates, deletion transactions, unique index conflicts, `dbNowUS` time comparison, lock order |
| Service | Repeated delivery of the same message; crashes before, during and after sending; generated results saved only once; `sending` recovery; races between deletion and late receipts; `ready` held after deactivation and restored; explicit non-delivery retries exhausted; manual resend back to `ready`; Feishu window boundaries under the database clock; DingTalk route expiry; notifications-only configuration |
| HTTP | Unauthorized Bot access, using interaction IDs across projects, credential validation failure, configuration CAS, organization confirmation CAS, same-origin binding, permissions and idempotency of manual resend, draft confirmation |
| Frontend | Channel switching, Secret status, display of connection and send capabilities, organization pending confirmation and conflict, binding confirmation, resend button, input kept after errors |
| Real CLI | Platform tools, external MCP, native commands and file-write constraints in read-only mode; Bot native session mapping and cleanup of mixed-source logs; contract tests using the existing gateway |

MySQL tests verify concurrent updates and unique indexes; SQLite tests cover shared business logic. Lease race tests use a controllable database clock and a send barrier to reproduce this sequence: the old process pauses after `sending`, the new process takes over, then the old process resumes.

Development uses the repository's current Go version: `go.mod` requires `1.26.11`. First run the packages touched by the change and the related frontend tests, then complete the full checks per the contribution requirements and the `platform` CI. [Contribution requirements](../../CONTRIBUTING.zh-CN.md) · [Platform CI](../../.github/workflows/platform.yml)

```bash
# Run in the IM development directory
go test -p=2 ./internal/botinteraction ./internal/notification ./internal/repo ./internal/httpapi -count=1 -timeout=600s
go vet ./...
npm --prefix webtest test
python3 scripts/check-public.py

# Build the embedded frontend, then run everything
bash scripts/build-chatbot.sh
go test -p=2 ./... -count=1 -timeout=600s

# One-off local MySQL test database
make test-mysql

# SDK probe (standalone module)
(cd scripts/im-sdk-probe && go test -count=1 ./... && go run golang.org/x/vuln/cmd/govulncheck@v1.9.0 ./...)

# Linux CI runs the repository's scanning and coverage flow
bash scripts/scan-secrets.sh
```

`scan-secrets.sh` currently downloads a Linux x64 binary and runs in the corresponding CI environment. Coverage and real browser tests follow the grouping and gates in `platform.yml`. When dependencies change, update the third-party notices and run CI's vulnerability check.

### 11.2 Real acceptance checklist

| ID | Scenario | Pass criteria |
| --- | --- | --- |
| IM-01 | Create and rotate Bot | Channel field, credential validation, organization confirmation state, connection and send capabilities are all visible; the original configuration is kept on failure |
| IM-02 | Two-phase binding | Takes effect only after both platform sign-in and the original IM sender confirm; expired confirmation codes or cross-Bot use are rejected |
| IM-03 | Query in the original conversation | An ordinary member queries the current project status and receives, in the original conversation, a reply executed under the correct identity |
| IM-04 | Duplicate inbound | Repeated pushes of the same business message produce only one interaction, and the model and business run only one round |
| IM-05 | Restart and ownership change | `queued` resumes execution; `ready` sends only the saved result; `running` can be checked after interruption; an old owner cannot overwrite the result |
| IM-06 | Send result unknown | When the platform actually received it but the local side timed out, the state is correct and handled according to the channel's idempotency capability |
| IM-07 | Read-only and revocation | Write tools are blocked; unbinding and project permission revocation take effect on the next tool execution |
| IM-08 | WeCom regression | Old bots, old bindings, group chat, streaming progress, cards and proactive notifications all pass; the change to fallback sending is accepted by the dedicated items below |
| IM-09 | DingTalk reply expiry | After authorization expires the reason is recorded, the generated result can be viewed, and the resend button follows the route validity; from Stage G it can explicitly be resent via proactive one-on-one chat instead |
| IM-10 | Proactive notifications | All three channels receive `succeeded`, `failed` and `waiting` notifications, and stale waiting notifications are cancelled |
| IM-11 | Manual resend | `reply_unknown` and `reply_failed` atomically return to `ready`, generation increments and the key is updated; the saved business result is reused, the operator is recorded, and the same action key is deduplicated |
| IM-12 | Data upgrade and rollback | Old records are readable, keys can be rotated, migrations are re-entrant; the maintenance window follows "stop old replicas first, then start the new version with workers turned off"; every CLI session added from Stage B onward has a mapping; the historical unmapped list is kept; rollback follows version and data capabilities |

**IM-08 fallback sending dedicated items**, with evidence saved separately:

1. When it is confirmed before transmission that nothing was sent, or the platform explicitly rejected it with an error that allows the fallback path: verify that proactive sending resends at most once, and record the results of the original and fallback paths.
2. When the streaming reply was received by the platform but the local ack timed out: verify that the record goes to `reply_unknown`, the platform send call is counted only once, and the page clearly shows "送达结果待核对" ("Delivery result pending reconciliation").
3. In the previous scenario, simulate that the user did not actually receive it: verify that an admin can view the saved reply from the records page and can confirm or manually resend. The resend uses a new generation and warns that it may duplicate.
4. Delete the Bot during sending: verify `sending → reply_unknown`, the old worker's late result cannot overwrite it, project admins can reconcile, and the resend operation returns `bot_deleted`.
5. Deactivate the Bot during sending: verify `sending → reply_unknown`, records in `ready` are kept as held, and after re-enabling those with valid routes are sent normally.

**Feishu window dedicated items**: use a controllable database clock to simulate the following — 54 minutes 59 seconds after the first send, 55 minutes, an instance restart, and local wall clocks of two replicas being skewed. Check that the first send time is not reset; when the limit is reached, or the remaining time is less than one request timeout, it moves to pending reconciliation.

For each platform, save a set of redacted evidence from a test organization, test project and ordinary member, recording the configuration version, message ID, interaction ID, platform receipt, actual result and test time. Reports use four states: "通过 / 失败 / 未运行 / 阻塞" (Passed / Failed / Not run / Blocked).

## 12. Rollout execution and hand-off

**The release notes and `CHANGELOG.md` must state three user-visible changes:**

1. **WeCom fallback sending.** The old behavior was to proactively send again after a streaming failure; the new behavior performs fallback sending only for errors confirmed as not delivered, and shows "待核对" ("Pending reconciliation") when the delivery result is unknown. Users may need to view the saved reply on the records page and then choose to resend manually. The release notes attach the IM-08 dedicated results, the records page entry and support handling steps.
2. **New WeCom Bots default to read-only.** Newly created WeCom Bots default to `writeApproval=readonly` and no longer auto-execute write operations; existing WeCom Bots keep their original policy. Projects that need write operations have an admin explicitly choose it in the Bot configuration (`confirm` is available from Stage G).
3. **Handling of deactivated Bots.** On deactivation, running tasks are cancelled; generated replies are held and sent after re-enabling; records in the middle of sending go to pending reconciliation.

**Pilot order.** Enable in turn: the WeCom-compatible version → Feishu for one project → DingTalk for one project → proactive notifications. Migration follows section 5.4, and all replicas sync the configuration key and the new lease protocol. The public address keeps using `AGENTFLOW_PUBLIC_URL`, ensuring users can open the binding page and run pages from IM.

```dotenv
AGENTFLOW_PUBLIC_URL=https://loopforge.example.com
AGENTFLOW_CREDENTIAL_KEYS=<current-kid>:<base64-encoded-32-byte-key>
AGENTFLOW_BOT_WORKERS_ENABLED=true
AGENTFLOW_BOT_MESSAGE_RETENTION_DAYS=90
AGENTFLOW_BOT_METADATA_RETENTION_DAYS=180
```

**Operations and observability:**

- The bot's App ID, Secret and organization scope are saved via the admin page.
- Logs are correlated by project, channel, internal Bot ID, and interaction or delivery ID, recording safe error codes, send phase and platform receipts.
- Establish the following observability metrics: connection anomalies, oldest `queued` message, `ready` backlog, unknown send results, credential failures.

**Hand-off deliverables:** this plan, `docs/im-channels.md`, the API docs and OpenAPI, manual migration scripts, configuration samples, third-party dependency notes, the SDK probe, test results, and acceptance records for the real channels. The final PR lists the status of IM-01 to IM-12 item by item and keeps each stage's commits for review.

**External conditions to verify:**

| Condition | Verification action | Stage | Status |
| --- | --- | --- | --- |
| SDK versions and close/ack interfaces | Compile the probe against pinned tags; check source code and actual behavior | A | Done. Feishu is usable; the DingTalk connection loop is not, so only part of the SDK is used (section 8.3); reproduction steps and call stacks in `scripts/im-sdk-probe/README.md` |
| Feishu organization info API | Check the official docs and the pinned SDK model | A | Done. API and fields confirmed; required permissions verified in the app console |
| Feishu organization scope and permissions | Prepare a custom app, complete trusted event discovery and admin confirmation of the tenant key, then one-on-one send/receive | E | Code complete; the minimal permission list is in `docs/im-channels.md` 4.1; real tenant pending verification |
| DingTalk organization identifier and robot fields | Save redacted raw events and confirm the correspondence between CorpId, app and sender | F | To be prepared |
| DingTalk proactive send permission | Complete one in-organization one-on-one notification with the actual robot API | G | To be prepared |
| WeCom historical binding ownership | Run the read-only SQL list and check duplicate Bots, orphaned bindings and existing notification configurations | B, before rollout | To be executed |
| Target baseline changes | Before merging, re-check the files and migration numbers listed here against the target branch | Every stage | Checked against `e89cda9` |

This plan targets integration of three channels, with Feishu piloted first and new channels read-only in the first round. Implementation of each stage and real tenant acceptance results are filled in by later commits on this branch.
