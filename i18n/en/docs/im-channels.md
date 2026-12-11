# Enterprise IM channel configuration and integration testing handbook

This handbook corresponds to `docs/proposals/enterprise-im.md` and records each channel's configuration steps, required permissions, rollout order and real-environment verification methods. Currently configurable channels: **WeCom, Feishu (direct chat, group chat @ Bot), DingTalk (direct chat, group chat @ Bot)**; all three channels support proactive LOOP notifications, and write operations are executed after confirmation on the platform via "web confirmation" (WeCom can optionally auto-execute instead). For data retention see section 9; for upgrade and rollback see sections 2 and 10; the final test record is at [testing/im-final-test-record.md](testing/im-final-test-record.md).

## 1. Platform-side prerequisites

| Setting | Description |
| --- | --- |
| `AGENTFLOW_PUBLIC_URL` | The public address used when a user opens the binding page from IM; must be `http(s)://host` |
| `AGENTFLOW_CREDENTIAL_KEYS` | `kid:base64(32字节)[,kid:base64(32字节)]` (32 bytes each); the first is the current write key. All replicas must be configured with the same value. When unset, existing old plaintext Secrets can still be read, and saving a new Secret returns `503 credential_key_missing` |
| `AGENTFLOW_BOT_WORKERS_ENABLED` | Default `true`. Set to `false` during a maintenance window: conversation receiving, notification sending and data-retention cleanup do not start, and Bot configuration write endpoints return `503 bot_maintenance` |
| `AGENTFLOW_BOT_BODY_RETENTION_DAYS` | Default `90`. The bodies of finished conversations, notifications and web-confirmation drafts, as well as the native CLI logs of Bot turns, are cleared this many days after they finish. `0` means never clear |
| `AGENTFLOW_BOT_RECORD_RETENTION_DAYS` | Default `180`. Finished records themselves are deleted after this many days. `0` means never delete; a value smaller than the body retention period is treated as the body retention period |

**Compose deployment** (`./start.sh`, `./start.sh dev`, `scripts/install.sh`): `scripts/configure.sh` generates `AGENTFLOW_CREDENTIAL_KEYS` in `.env`, and also adds it automatically when an old `.env` lacks it; `compose.yaml` passes it, `AGENTFLOW_PUBLIC_URL` (falling back to `LOOPFORGE_PUBLIC_URL` when unset) and `AGENTFLOW_BOT_WORKERS_ENABLED` to the platform container. **Keep the keys in `.env` together with the database backups**; once the keys are lost, saved Secrets cannot be decrypted and must be re-entered. To confirm it took effect: the platform startup log contains `bot credential keyring current_kid=...`; if the log shows `AGENTFLOW_CREDENTIAL_KEYS is not set`, the container did not receive this variable.

Generate a key:

```bash
echo "k$(date +%Y%m):$(openssl rand -base64 32)"
```

Credential operations subcommands (do not start the service; output only counts and kids, never Secrets):

```bash
agentflow -credential-action status
agentflow -credential-action reencrypt   # can be run repeatedly
```

Key rotation: put the new key first in the list, keep the old key, restart all replicas and then run `reencrypt`; once `status` shows a count of 0 for the old kid, remove the old key from the list.

## 2. Upgrade maintenance window

1. Back up the database and the current binary.
2. **Stop all old-version replicas.** Old versions do not recognize `AGENTFLOW_BOT_WORKERS_ENABLED`, so you cannot rely on it to pause them.
3. Start one new-version instance with `AGENTFLOW_BOT_WORKERS_ENABLED=false`. The incremental DDL at startup adds the new columns, indexes and the `bot_native_sessions` table.
4. Run `migrations/036_enterprise_im_channels.sql`:
   - Section 1 checks that all new columns have `present = 1`;
   - Section 2 lists duplicate enabled configurations that would share a receiving slot; handle them one by one first (disable or delete the duplicates);
   - Sections 3 and 4 backfill the physical columns and the project snapshots of interactions, and can be run repeatedly;
   - Section 5 records the number of configurations per channel and the number not backfilled; `not_backfilled` must be 0.
5. Run `migrations/037_bot_binding_ownership.sql`: sections 1 and 2 list WeCom bindings shared by multiple configurations and orphaned ones, section 3 backfills unique ownership, and section 4 lists historical Bot native sessions (`legacy_unmapped`, for inspection only, not deleted).
6. Configure `AGENTFLOW_CREDENTIAL_KEYS`, run `agentflow -credential-action reencrypt`, then use `status` to confirm `plaintext=0`.
7. **Confirm the data retention settings.** The first cleanup round after enabling the workers immediately processes historical data from before the upgrade: by default, bodies of records finished more than 90 days ago are cleared, and records finished more than 180 days ago are deleted, including WeCom's existing conversation records and send records. To keep data longer, first set the two variables from section 9 in `.env` (or set them to `0` to skip cleanup for now) before the next step. The database backup is the only way to recover.
8. Restart all new-version replicas with `AGENTFLOW_BOT_WORKERS_ENABLED=true`. Verify WeCom first, then enable Feishu, DingTalk and proactive notifications in turn. A `bot retention: …` line appears in the startup log listing the counts cleaned up this round; nothing is printed when there is nothing to clean up.

Configurations for which 036 has not been run (`config_version = 0`) do not establish receiving connections, and the startup log reports how many there are.

Versions after stage C (G, H, etc.) have no new manual scripts: the incremental DDL at startup adds the `bot_pending_drafts` table and the new columns. To upgrade from any pre-release version (stages B to G) to the final version, just stop the old replicas, start the new version, and confirm the retention settings per step 7.

**Database versions**: 036/037 have each been run twice in a row on MySQL 8.4.13 (default `sql_mode` includes `ONLY_FULL_GROUP_BY`) and MariaDB 10.11, with identical results. Identifier comparisons uniformly use `BINARY`, to avoid error 1267 when `information_schema` and the business tables have different collations.

**Rollback**: the full rollback matrix is in section 10. After step 6 (`reencrypt`), the Secrets in the database are `lf1:` ciphertext, which an old version would use as the Secret itself, so WeCom connections cannot authenticate. The old version can still start and read the configuration, but it does not recognize the lease epoch and would contend for connections with the new version under two different protocols. Rollback must therefore be: stop all new-version replicas → restore the backup from step 1 → start the old version. Conversations and configuration produced after the maintenance window must be reconciled manually for the downtime period. Pre-release drill results are in the [R1 acceptance record](testing/im-r1-acceptance.md#3-预发升级与回退演练).

## 3. WeCom

Configuration is the same as before the upgrade. Changes:

- Newly created WeCom Bots default to "只读查询" (Read-only queries); existing Bots keep "自动执行" (Auto-execute). This can be switched in step ① "执行权限" (Execution permission).
- Stage G adds "网页确认" (Web confirmation): when platform data needs to be written, the Bot does not execute directly but replies with an operation summary and a confirmation link (`/bot-approve.html#draft=…`, valid for 30 minutes); see section 8.3.
- Re-sending after a streaming reply fails happens only once, and only when it is confirmed that nothing was sent (streaming unavailable, request not written, explicitly rejected by the platform); one that was written but got no receipt is recorded as "送达待核对" (Delivery pending verification), and on the records page you can choose "确认已收到" (Confirm received) or "再次发送" (Send again).

### 3.1 WeCom group robot (Webhook): @ members in notifications

The proactive send endpoint of WeCom smart robots (`aibot_send_msg`) supports only Markdown and template cards and has no field for mentioning members, so notifications sent by a smart robot cannot @ anyone. When you need mentions, create a Bot whose channel is "企业微信群机器人" (WeCom group robot):

1. In the WeCom group, click "添加群机器人" (Add group robot) → "新创建一个机器人" (Create a new robot), and copy the Webhook address.
2. On the platform's "Bot" page create a Bot, choose the channel "企业微信群机器人" (WeCom group robot), and paste the Webhook address (or just the part after `key=`). The platform stores only the key, encrypted; requests always go to `https://qyapi.weixin.qq.com/cgi-bin/webhook/send`.
3. In step ② send a test to confirm the message reaches the group. The test message mentions nobody.
4. Who to @ is not set on the Bot but travels with the notification: after choosing this Bot in the notification settings of a LOOP (for example the LOOP used by a requirement) or a scheduled task, "提醒成员（选填）" (Mention members (optional)) appears, where you fill in member UserIDs or phone numbers, or check "@所有人" (@all). Every trigger of this notification (success, failure, awaiting action) mentions these members; leave everything blank to mention nobody. At most 20 UserIDs and phone numbers in total. A LOOP's node-failure and awaiting-manual-action reminders by default reuse the members filled in the LOOP notification.
5. When different nodes need to @ different people, select the node in the LOOP designer and fill in "提醒成员" (Mention members) in the properties panel separately (shown only when the LOOP notification uses a WeCom group robot). When this node fails or awaits manual action, only the members here are mentioned; leave it blank to reuse the members in the LOOP notification. LOOP completion reports always @ the members in the LOOP notification.

A UserID is the member's account in the WeCom directory: an administrator opens "通讯录" (Contacts) → member details in the WeCom admin console, and the "账号" (Account) field is the UserID; if you don't know the account, just fill in the phone number. The same group robot can be reused by multiple notifications, each mentioning its own members.

Limits and behavior:

- Send only: no conversations, web confirmation or approval; there is no enterprise confirmation or receiving-conversation selection, and messages always go to the group where the Webhook was created.
- With only UserIDs filled in, it sends Markdown and appends `<@userid>` at the end; when phone numbers are filled in or @all is checked, it switches to plain text (WeCom supports these two kinds of mention only in text messages), truncated beyond 2048 bytes.
- WeCom limits each Webhook to 20 messages per minute; exceeding it (45009) is treated as not delivered and retried later; a deleted Webhook (93000) is recorded as a send failure, and the address must be replaced in step ①. Requests with no explicit receipt are recorded as "送达待核对" (Delivery pending verification) and are not resent automatically.
- UserIDs in smart robot callbacks are encrypted by default and cannot be used here directly; use the plaintext account from the directory or the phone number.

## 4. Feishu (custom enterprise app)

### 4.1 Open platform app configuration

1. On the Feishu Open Platform, create a **custom enterprise app** (企业自建应用) and note the App ID (starting with `cli_`) and App Secret.
2. Add the app capability: **Bot** (机器人).
3. Events and callbacks → choose **receive events through persistent connection** (使用长连接接收事件) as the subscription method, and add the event `im.message.receive_v1` (receive messages). To approve directly on notification cards, also choose persistent connection under "回调配置" (Callback configuration) and add the callback `card.action.trigger` (card action callback); see section 8.5.
4. In permission management, enable the permissions in the table below, create a version and publish it, with the availability scope set to the pilot members.

| Permission (use the display name in the Open Platform permission list as authoritative) | Purpose | Required |
| --- | --- | --- |
| 读取用户发给机器人的单聊消息 (Read direct messages users send to the bot) | Receive direct-message events | Required |
| 以应用的身份发消息 (Send messages as the app) | Original-message reply (Message Reply); stage G's proactive notifications (sending direct messages to a bound member's open_id) also use this permission | Required |
| 获取企业信息 (Get enterprise information) | The enterprise confirmation page shows the enterprise name and tenant_key, to compare against the candidate value in the event | Optional |
| 获取群组中用户@机器人消息 (Get messages in groups that @ the bot) | Asking the Bot questions with @ in group chats (from 2026-11-20) | Required for group chats |
| 获取群组中所有消息 (Get all messages in groups) | Replying in a group by quoting a node question directly without @-ing the bot (section 8.8) | Optional |

**You generally do not need to enable "获取群组中所有消息" (Get all messages in groups).** The platform processes only group messages that @ the bot (determined by `mentioned_type=bot` in the event's `mentions`; for old events without this field, any @ is processed), with the only exception being replies that quote a still-unanswered node question sent by the bot in that group. Without it, group members replying to a quoted question must also @ the bot; with it, they don't have to, but the bot receives every message in the group, and the rest are still discarded and counted as "忽略的群消息" (Ignored group messages).

**The minimum permissions are the first two.** "获取企业信息" (Get enterprise information) only affects the auxiliary display on the confirmation page: when not enabled, the confirmation page shows the reason the lookup failed, and enterprise confirmation is still completed via "first trusted event discovery → administrator confirmation". The exact permission names and scope identifiers are as shown in the app console; record the actual values in this table during integration testing.

### 4.2 Platform configuration

1. Project → Bots → Add Bot, choose the channel "飞书" (Feishu), fill in the name, App ID and App Secret, and turn on "启用此 Bot" (Enable this Bot) and "启用对话" (Enable conversations). On save, the platform uses the App ID / Secret to obtain a tenant_access_token to validate the credentials; if that fails, nothing is saved.
2. Go to step ② "企业确认" (Enterprise confirmation). The status is now "企业待确认" (Enterprise pending confirmation).
3. Have a pilot member send the bot a direct message in Feishu. The bot replies "机器人正在完成企业确认，请稍后重发消息。" (The bot is completing enterprise confirmation; please resend your message later.), and the confirmation page shows the candidate enterprise identifier (and whether the platform's lookup result matches).
4. The Bot administrator clicks "确认企业" (Confirm enterprise). The status becomes "企业已确认" (Enterprise confirmed), and from then on only that enterprise's messages are processed. Confirming does not drop the connection.
5. If "企业冲突" (Enterprise conflict) appears (messages from two different enterprises were received), verify the app's publication scope and click "重新发现" (Rediscover).

A Feishu Bot's "执行权限" (Execution permission) can be "只读查询" (Read-only queries; default) or "网页确认" (Web confirmation). With read-only, write requests are told to use the platform pages, the model's write drafts are not executed, and external MCP write calls and workspace tools are rejected. With web confirmation, write operations such as creating requirements or dispatching/starting LOOPs first generate a confirmation card (Feishu) or confirmation link (DingTalk), and are executed only after the sender personally confirms; see section 8.3. Feishu and DingTalk do not offer "自动执行" (Auto-execute).

**Answer model**: step ① "回答模型（CodeBuddy）" (Answer model (CodeBuddy)) determines the model the Bot uses to answer conversations and generate completion reports; it can be chosen at creation, defaults to the platform default model, and can be changed at any time.

**Group chats**: after adding the bot to a group, members just @ the bot to ask questions; group messages without @ are not processed (counted as "忽略的群消息" (Ignored group messages) in the connection status), except replies quoting a node question (section 8.8). Each group has one conversation context, with history shared by group members; each message is executed with the speaker's own bound platform account and project permissions, and unbound members receive a binding link (binding completes only when that person sends back the confirmation code). Confirmation cards for write operations are posted in the group, but only the initiator can confirm, and the result is replied in the group. LOOPs started from a group report back to that group on failure, awaiting action and completion (section 8.6); the group can also clarify requirements together (section 8.7).

### 4.3 User binding

1. An unbound member who sends a message receives a binding link (valid for 15 minutes). While a valid link exists, sending another message prompts them to see the previous link; actively sending "绑定账号" (Bind account) gets a new link, at most once per minute and three times per 10 minutes. WeCom shows it as a Markdown link; Feishu and DingTalk use plain-text messages with the link on its own line, so chat clients don't pull trailing parentheses or text into the link.
2. Open the link and log in to the platform; the page shows the channel, bot, project and the masked Feishu sender, and after confirming you get `/bind <确认码>` (`/bind <confirmation code>`).
3. Send that command in the **direct chat with the same Feishu bot**. Bindings are isolated per bot configuration: the same person needs to bind again in another Feishu bot.
4. After binding succeeds, resend the question. Send `/unbind` or unbind in personal configuration.

### 4.4 Delivery and retries

- Replies use Message Reply, with the persisted send key as the `uuid`. Feishu deduplicates the same `uuid` within one hour.
- When the platform returns no result, it automatically retries with the same key within 55 minutes of the first send (5 seconds, 30 seconds, 2 minutes, then every 2 minutes), and beyond the window it becomes "送达待核对" (Delivery pending verification).
- Definitely not sent (connection failure, rate limiting, token invalid): retried automatically at most 3 times, then "回复失败" (Reply failed) once exhausted.
- Explicitly rejected by the platform (for example the original message was recalled): directly "回复失败" (Reply failed).

### 4.5 Inbound acknowledgement and failure recovery

- After receiving an event, the platform stores it and acknowledges within 2.5 seconds. When the database is slow or unavailable, it acknowledges failure (500) when time is up and Feishu redelivers; the redelivered message is deduplicated by business message ID, producing only one interaction and running the model only once.
- When the persistent connection drops, the receiving service reconnects automatically; replies already in progress go through the Open Platform HTTP API and are unaffected by the persistent connection.
- After the receiving process crashes, another replica takes over once the 45-second connection lease expires: in-progress tasks reply "上一轮处理已中断……" (The previous round of processing was interrupted…) without re-running the model; replies generated but not sent are sent only once; replies being sent are retried with the same `uuid`, so the user receives only one.
- Multi-process failure tests for the above scenarios: `internal/botinteraction/feishu_fault_mysql_test.go`, which needs a dedicated empty database:

```bash
AGENTFLOW_BOT_FAULT_TEST_MYSQL_DSN='user:pass@tcp(127.0.0.1:3306)/bot_fault?parseTime=true' \
  go test -count=1 -run '^TestFeishuFaultMySQL$' -v -timeout 15m ./internal/botinteraction
```

## 4A. DingTalk (internal enterprise app)

### 4A.1 Developer console configuration

1. In the DingTalk developer console, create an **internal enterprise app** (企业内部应用) and note the Client ID (formerly AppKey) and Client Secret (formerly AppSecret).
2. Add the app capability: **Bot** (机器人). Choose **Stream mode** as the message receiving mode (no public callback address needed).
3. Publish the app, with the availability scope set to the pilot members.
4. Note the enterprise's **CorpId** (starting with `ding`, visible in the enterprise information of the developer console or admin console).

Replies in the original conversation use the sessionWebhook carried by each message and need no additional API permission. Stage G's proactive notifications and expired-reply re-sending call `POST /v1.0/robot/oToMessages/batchSend` (bot batch-sends direct messages, `robotCode` uses the Client ID), which requires enabling the "企业内机器人发送消息" (Internal enterprise bot sends messages) related permissions in permission management. The exact names of permissions and fields are as shown in the developer console; record the actual values during integration testing; when not enabled, a test send shows the error code returned by DingTalk, and the recipient is not saved.

### 4A.2 Platform configuration

1. Project → Channel management → Add channel, choose the channel "钉钉" (DingTalk), fill in the name, Client ID, Client Secret and **enterprise CorpId**, and turn on "启用此 Bot" (Enable this Bot) and "启用对话" (Enable conversations). On save, the platform uses the Client ID / Secret to obtain an accessToken to validate the credentials; if that fails, nothing is saved.
2. Step ② "企业确认" (Enterprise confirmation) shows "企业待确认" (Enterprise pending confirmation). Unlike Feishu, **DingTalk does not need a manual confirm click**: when the enterprise of the first direct message (`chatbotCorpId`) matches the CorpId filled in, it is confirmed automatically, and that message is processed normally as well. The confirmer is recorded as the administrator who filled in the CorpId.
3. When they don't match, the status becomes "企业冲突" (Enterprise conflict), and subsequent messages only get the "正在完成企业确认" (Completing enterprise confirmation) notice without business processing. After verifying, correct the CorpId in step ① and save, or click "重新发现" (Rediscover). Once the enterprise is confirmed, the CorpId can no longer be changed; to change enterprises, create a new configuration.

The binding flow and execution permission (read-only queries or web confirmation) are the same as Feishu (sections 4.2 and 4.3). Sender identity uses `senderStaffId`; events lacking it are discarded and `missing_staff_id` is recorded. Messages whose sender enterprise differs from the bot's enterprise are discarded (`sender_corp_mismatch`).

### 4A.3 Connection and delivery

- **Connection**: the platform implements its own Stream connection layer, using only the official SDK's frame and event data structures (for the reason see `scripts/im-sdk-probe/README.md`). It sends a WebSocket ping every 60 seconds, and disconnects and reconnects if no data at all arrives within 70 seconds; it reconnects immediately on receiving a server `disconnect`; reconnection is performed by the receiving service with backoff starting at 1 second, re-reading the credentials each time.
- **Inbound acknowledgement**: after a message is stored, it acknowledges 200; when the database is slow or unavailable, it acknowledges 500 within 2.5 seconds and DingTalk redelivers, with redeliveries deduplicated by `msgId`.
- **Conversation reply**: sessionWebhook accepts only `https://oapi.dingtalk.com/robot/sendBySession`, with redirects forbidden; it is stored as ciphertext, bound to that interaction, and cleared after a successful reply or expiry.
- **Expiry**: if less than 10 seconds remain before `sessionWebhookExpiredTime` at send time, it is recorded as "回复失败 · 会话回复授权已过期" (Reply failed · conversation reply authorization expired); the reply content is kept on the records page and cannot be sent again in the original conversation.
- **Retries**: definitely not sent (connection failure, rate limit 130101, HTTP 429) is retried at most 3 times. DingTalk conversation replies have no idempotency key, so unknown results (timeout, 5xx, system busy -1) are recorded directly as "送达待核对" (Delivery pending verification) without automatic resending, and an administrator confirms or sends again on the records page.

Multi-process failure test `internal/botinteraction/dingtalk_fault_mysql_test.go` (dedicated empty database):

```bash
AGENTFLOW_BOT_FAULT_TEST_MYSQL_DSN='user:pass@tcp(127.0.0.1:3306)/bot_fault_dt?parseTime=true' \
  go test -count=1 -run '^TestDingTalkFaultMySQL$' -v -timeout 15m ./internal/botinteraction
```

### 4A.4 R2 real-environment acceptance checklist (DingTalk direct-chat loop)

For per-item results see the [R2 acceptance record](testing/im-r2-acceptance.md).

## 5. Manual handling on the records page

| Status | Available actions |
| --- | --- |
| 送达待核对 (Delivery pending verification, `reply_unknown`) | Confirm received; send again (new key; the recipient may receive a duplicate message) |
| 回复失败 (Reply failed, `reply_failed`) | Send again; those whose conversation reply authorization expired cannot be sent again in the original conversation. DingTalk additionally offers "改用主动单聊发送" (Send via proactive direct message instead); see section 8.2 |
| 机器人已删除 (Bot deleted) | Can confirm received; sending again returns `bot_deleted` |
| 通知送达待核对 (Notification delivery pending verification, `send_unknown`) | In the send records, "确认已收到" (Confirm received; recorded as manual confirmation) or "再次发送" (Send again; a new generation and a new key) |

When a Bot is disabled, replies generated but not sent are held and sent after it is re-enabled; running tasks are cancelled; records being sent become "送达待核对" (Delivery pending verification).

## 6. R1 real-environment acceptance checklist (Feishu direct-chat loop)

Per-item actual results, evidence levels and the pinned acceptance commit are in the [R1 acceptance record](testing/im-r1-acceptance.md). The table below gives the steps and pass criteria; the status column defers to the acceptance record.

For each item record: test enterprise (masked), configuration ID, configVersion, message ID, interaction ID, platform receipt, actual result, Beijing time. Fill the status with "通过 / 失败 / 未运行 / 阻塞" (Passed / Failed / Not run / Blocked).

| ID | Scenario | Steps | Pass criteria | Status |
| --- | --- | --- | --- | --- |
| R1-01 | Credential validation | Save with a wrong App Secret; then fill in the correct value | When wrong, `credential_invalid` is shown and nothing is saved; when correct, the status is "企业待确认" (Enterprise pending confirmation) | 未运行 (Not run) |
| R1-02 | Enterprise confirmation | Per 4.2 steps 3–4 | Before confirmation only the fixed notice is received and the model is not called; the candidate value matches "获取企业信息" (Get enterprise information) (if enabled); the connection does not drop after confirmation | 未运行 (Not run) |
| R1-03 | Two-phase binding | Member A opens the link, member B sends A's confirmation code in B's own direct chat; then A sends it | B's confirmation fails; A binds successfully, and the page shows channel, bot, project and masked sender | 未运行 (Not run) |
| R1-04 | Read-only queries | An ordinary project member asks about project status, LOOP progress and their own to-dos | Replied to the original message, content per that member's permissions; records page shows `replied` with a platform message ID | 未运行 (Not run) |
| R1-05 | Write request | Ask the bot to "create a requirement" | Told to use the platform pages; no new data on the platform | 未运行 (Not run) |
| R1-06 | Duplicate delivery | Delay storage beyond 3 seconds during processing (or observe platform redelivery) | Only one interaction for the same message; the model runs only once | 未运行 (Not run) |
| R1-07 | Restart recovery | Restart the instance while the model is running; restart when a reply has been generated but not sent | The running record shows "执行已中断" (Execution interrupted); the generated reply is sent only once | 未运行 (Not run) |
| R1-08 | Permission revocation and unbinding | Ask again after removing the member's project permission; ask again after `/unbind` | The next question is no longer executed | 未运行 (Not run) |
| R1-09 | Non-text and group chat | Send an image; add the bot to a group and @ it | The image gets a "只支持文字" (Text only) notice; group messages get no reply and the connection count increases (behavior at R1; from 2026-11-20 @-ing the Bot in a group gets a reply, and messages without @ still don't; see section 4.2) | 未运行 (Not run) |
| R1-10 | Cross-enterprise | A user from another enterprise (if the app is externally available) sends a message | No reply, log shows `tenant_mismatch` | 未运行 (Not run) |
| R1-11 | Unknown delivery | Cut the platform's egress network after the reply request is sent | After recovery it retries with the same uuid and the user receives only one; beyond the window it is "送达待核对" (Delivery pending verification) | 未运行 (Not run) |
| R1-12 | WeCom regression | Old WeCom Bot: direct chat, group chat, streaming progress, cards, proactive notifications | Same as before the upgrade; re-sending after streaming failure behaves per section 3 | 未运行 (Not run) |
| R1-13 | Upgrade migration | Run per section 2 on the pre-release database | 036/037 give identical results on two runs; `plaintext=0`; WeCom Bot receives normally | 未运行 (Not run) |

## 7. Behavior change: the Bot uses natural-language answers directly

**Change**: in Bot conversations (WeCom and Feishu, in both read-only and auto-execute modes), when the model finishes normally without calling the terminal tool, the model's natural-language output is used directly as the reply.

**Reason**: the terminal tool `submit_assistant_reply` accepts only write drafts, and submissions without a draft are rejected. Before the upgrade, when the Bot answered a pure query question it re-ran the terminal step twice and finally failed with "助手未提交回复" (Assistant did not submit a reply). The user received "本次处理未完成" (This processing was not completed), and the model ran three times for nothing. Reproduced on the unmodified baseline code: the same input failed after running the model 3 times.

**Adoption conditions** (adopted only if all are met):

| Condition | When not met |
| --- | --- |
| This CLI run exited successfully | Re-run the terminal step or fail per the original rules |
| The output is plain text without assistant protocol JSON | Re-run the terminal step (protocol JSON represents a write-draft attempt and is not adopted even if the draft is filtered out during parsing) |
| It is not progress-only text like "let me check first" (same check as the web assistant) | Re-run the terminal step |
| The output is non-empty | Re-run the terminal step; fail if there is still no result after three times |

**What stays the same**: write operations can still be executed only through drafts or the platform tool gateway, and write drafts of read-only Bots are not executed; personal credentials in replies are redacted as usual; re-running the terminal step does not re-query.

**Scope of impact**: only the Bot conversation entry `generateBotReply` is affected; the web assistant, LOOP nodes and notification reports are unaffected. It applies to both new and old WeCom Bots and Feishu Bots.

**Remaining risk**: if the model outputs vague text (for example "the results are ready"), that text is sent to the user as is, with no more retries. This is consistent with the web assistant's behavior.

**Tests**: `internal/httpapi/bot_natural_reply_test.go` covers 9 cases (first-round adoption in read-only and auto-execute each, progress only, empty output, protocol JSON with a draft, protocol JSON without a draft, CLI failure, no result after three times, credential redaction), plus a baseline comparison; results are in the [R1 acceptance record](testing/im-r1-acceptance.md#4-行为变更测试自然语言回答).

## 8. Stage G: proactive notifications, expired-reply re-sending and web confirmation

### 8.1 LOOP notifications for Feishu and DingTalk

LOOP completion (`succeeded`), failure (`failed`) and pending (`waiting`) notifications are sent as Bot direct messages to one **notification recipient**. Configurations with only notifications enabled and "启用对话" (Enable conversations) turned off can also send.

1. The recipient must first complete account binding in that Bot's direct chat (section 4.3).
2. After enterprise confirmation, on the configuration page's step ③ "通知接收人" (Notification recipient), click "刷新成员列表" (Refresh member list) to list the members bound to this Bot.
3. After selecting a member, click "试发并保存" (Test send and save): the platform first sends them a test message, and saves only **after the platform confirms delivery**, recording `target_verified_at` on that member's binding. If the test send fails or the result is unknown, nothing is saved and the page shows the reason.
4. When the recipient unbinds or rebinds, the verification is cleared accordingly; subsequent notifications are recorded as "会话不可用" (Conversation unavailable), and a new test send is needed. The binding and project permissions are re-read before each send.
5. When switching recipients, if the original recipient still has pending notifications, the page asks the administrator to choose: redirect them to the new recipient, or cancel them. Either choice is written to the send records. Messages from chat-initiated runs that go back to the original conversation are unaffected and are still sent to the original group or direct chat.

Delivery rules:

| Channel | API | Idempotency | When the result is unknown |
| --- | --- | --- | --- |
| Feishu | `POST /open-apis/im/v1/messages?receive_id_type=open_id`, with the send key as `uuid` | Same `uuid` deduplicated within one hour | Retried automatically with the same key within 55 minutes |
| DingTalk | `POST /v1.0/robot/oToMessages/batchSend` | None | Recorded as "送达待核对" (Delivery pending verification), not resent automatically |

Before sending, the send key, generation and database time are written to the delivery record first, and then the API is called; if the process exits mid-call, the next claim knows it "may have been sent" and handles it per the table above. Message bodies are plain text: the Markdown headings, bold and links used by WeCom are converted to text, with links on their own line. DingTalk's returned `invalidStaffIdList` is recorded as "会话不可用" (Conversation unavailable), and `flowControlledStaffIdList` and 429 are retried later.

When changing the Secret, the App ID / Client ID cannot be modified; the platform first validates the same app with the new Secret, and once that passes, the recipient's verification remains valid.

### 8.2 DingTalk expired replies via proactive direct message

For reply failures caused by an expired conversation Webhook ("回复失败 · 会话回复授权已过期" (Reply failed · conversation reply authorization expired)), in the conversation records you can switch to a proactive direct message to send the saved reply to the original sender:

- When the original sender has already passed a proactive-send test, "改用主动单聊发送" (Send via proactive direct message instead) is shown; otherwise "试发给原发送者" (Test send to original sender) is shown, and after a successful test send you can switch. A test send does not change the notification recipient.
- The server re-validates within a transaction: the reply is still `reply_failed / route_expired`, the Bot is enabled with conversations turned on, and the original sender's binding still belongs to the same platform account and has passed the test send; the HTTP layer additionally re-checks project permissions. If validation fails, it returns `409 push_target_unverified`.
- Once passed, it is sent as a new generation with a new key, recording the operator, the reason and the "主动单聊" (Proactive direct message) route. DingTalk has no idempotency, so an unknown result likewise stops at "送达待核对" (Delivery pending verification).

### 8.3 Web confirmation (WeCom, Feishu, DingTalk)

After "执行权限" (Execution permission) is set to "网页确认" (Web confirmation):

1. Queries are answered directly. When platform data needs to be written, the model only submits a draft; the platform freezes the draft (random ID, parameter hash, valid for 30 minutes) and replies with an operation summary and a "在平台确认这些操作" (Confirm these operations on the platform) link.
2. Only the platform account bound to the chat sender can open the link. On confirmation it re-checks: the Bot still has conversations enabled and is in web confirmation mode, the chat account's binding is unchanged, that account still has project execution permission, the draft has not expired, and the parameters have not been modified. If any of these fails, the draft is voided with the reason stated.
3. Confirmation changes the draft from "等待确认" (Awaiting confirmation) to "执行中" (Executing) in a single locking statement; repeated clicks or confirming in another tab only return the current status and never execute again. Execution reuses the web assistant's pre-check: drafts with dependency warnings are not executed.
4. Drafts whose process exited during execution show "执行中断，待核对" (Execution interrupted, pending verification) after 10 minutes; the platform does not automatically re-execute them; check the results on the platform.
5. Unbinding, deleting the Bot, turning off conversations or changing to another execution permission voids all drafts awaiting confirmation.

**Feishu's confirmation card.** When a Feishu Bot replies with write operations, it sends a card directly: the Bot's explanation at the top, and the list of operations below; when only one requirement is being created, the card has a LOOP drop-down (first item "项目默认 LOOP（名称）" (Project default LOOP (name)), followed by the same LOOP list as the confirmation page, at most 60), where a selection is saved immediately; the buttons are "确认执行" (Confirm and execute), "确认并启动 LOOP" (Confirm and start LOOP; shown when there is a new requirement), "取消" (Cancel) and "在平台确认" (Confirm on the platform; the confirmation page preselects the LOOP chosen on the card). Clicking a button goes through the same checks and state transitions as confirming on the confirmation page, and can only be used by the initiator; when anyone else clicks, only the notice "只有发起人可以确认这份操作" (Only the initiator can confirm this operation) pops up.

After the click, the card updates immediately: the buttons and drop-down are replaced by a status line (for example "已提交「确认并启动 LOOP」，正在执行，结果会回复在会话里" (Submitted "Confirm and start LOOP"; executing; the result will be replied in the conversation)) and can no longer be clicked; the execution result is sent as a reply to that card in the conversation where the request was initiated: if initiated in a group it replies in the group, if in a direct chat it replies in the direct chat. Notification cards (approve, retry, rework, etc.) likewise hide their buttons after a click, and the result is sent to the clicker by direct message; DingTalk templates hide buttons via `show_*` variables and show the state via `status`. Card callbacks need `card.action.trigger` from section 4.1. DingTalk still uses a text explanation plus a confirmation link.

**WeCom's confirmation card** (from 2026-11-20; the Bot must have conversations enabled). After the reply text (the summary and the "在平台确认这些操作" (Confirm these operations on the platform) link), the bot sends another card in the same conversation. WeCom cards cannot hold drop-downs and multiple buttons on the same card, so when creating one requirement the card has three drop-downs plus a "提交" (Submit) button: "仓库" (Repository; shown when the project has repositories), "LOOP" and "提交后" (After submit: 确认执行 / 确认并启动 LOOP / 取消，不执行 (Confirm and execute / Confirm and start LOOP / Cancel, do not execute)). Each drop-down has at most 10 options, the first being the project default, and the currently selected one is always listed; when not everything is listed, a note under the card title says to confirm on the platform. Other write operations use a button card (Confirm and execute, Cancel, plus a "在平台确认" (Confirm on the platform) jump). Only the initiator's submission is valid; when anyone else submits, the bot replies in the conversation "只有发起人可以确认这份操作" (Only the initiator can confirm this operation); if the chosen repository or LOOP is not selectable for this project, nothing in the batch is executed. After submission, the card turns into a grey processed state within the callback time limit and the drop-downs are locked; the execution result is sent in the conversation where the request was initiated.

The business write endpoints themselves have no idempotency key; "execute only once" is guaranteed by the state machine and does not rely on deduplication in the write endpoints. Feishu and DingTalk can likewise choose "网页确认" (Web confirmation) (from 2026-11-20): the mechanism is the same as WeCom, with the confirmation link on its own line in a plain-text message; "自动执行" (Auto-execute) is not offered.

**LOOP for new requirements.** Each new requirement in the draft states the LOOP it will be bound to: when the user named a LOOP in the chat, the model looks it up and writes it into the draft; when not named, the project default LOOP is used (same rule as creating a requirement on the platform). The confirmation page provides a LOOP drop-down for each new requirement, consistent with the platform's new-requirement form: the first item is "项目默认 LOOP（名称）" (Project default LOOP (name)), followed by this project's LOOPs, shared LOOPs and general templates (starting with "通用 · " (General · ); archived ones are not listed); it can be changed, and "创建后立即启动这个 LOOP" (Start this LOOP immediately after creation) can be checked. When the model named a LOOP, that LOOP is selected by default; after changing back to "项目默认" (Project default), the requirement is bound to the project default. Only LOOPs listed on the page are accepted; if a LOOP from another project is chosen, the whole draft is not executed. Unnamed ones are written in the chat summary as "LOOP：项目默认 · 名称" (LOOP: project default · name). The start result is written in the execution result ("已启动：LOOP 名称（运行编号）" (Started: LOOP name (run number)) or "未启动：原因" (Not started: reason)); when the requirement was created but starting failed, it can be started manually on the platform.

**Repository for new requirements.** When the project has code repositories, the summary likewise states the repository the new requirement will be bound to: when the user named a repository, the model looks it up and writes it into the draft; when not named, the project default repository is used (the summary says "仓库：项目默认 · 名称" (Repository: project default · name); when the project has no default repository it says "仓库：不绑定" (Repository: not bound)). The Feishu confirmation card has an extra "仓库" (Repository) drop-down above the LOOP drop-down (first item "项目默认仓库（名称）" (Project default repository (name)), followed by this project's repositories), where a selection is saved immediately and only the initiator can choose; each new requirement on the confirmation page also has a "仓库" (Repository) drop-down, preselecting the repository chosen on the card. Only this project's repositories are accepted; if a repository from another project is chosen, the whole draft is not executed. The execution result states the actually bound repository and LOOP.

### 8.4 Upgrade

Stage G has no migration scripts that need to be run manually. Sections 8.6 and 8.7 (added 2026-11-20) are likewise filled in by the incremental DDL at startup: new tables `bot_chat_origins` and `bot_clarify_sessions` (utf8mb4), and new columns `notification_deliveries.origin` and `bot_interactions.reply_to`. The incremental DDL at new-version startup adds the send key, generation, start time, platform message ID and manual confirmation columns to `notification_deliveries`, plus `bot_user_bindings.target_verified_at` and `bot_interactions.send_route`, and creates `bot_pending_drafts` (utf8mb4). When rolling back to a stage F version, these columns and tables are kept but unused; before rolling back, handle any web confirmation drafts that are "执行中" (Executing). Section 8.8 adds no tables or columns.

For per-item real-environment acceptance see the [stage G acceptance record](testing/im-stage-g-acceptance.md).

### 8.5 Notification cards: approve directly in Feishu and DingTalk

When the Bot **has conversations enabled**, notifications for nodes **awaiting manual confirmation** and **execution failure** are sent to the notification recipient as cards with buttons, the same buttons as WeCom cards: approve, retry, rework, manually approve, continue, don't retry (shown according to the node's current state). Completion notifications are still text. Bots with only notifications and no conversations cannot receive clicks and keep sending text notifications.

After a click:

1. The platform records the click and responds within the callback time limit (Feishu pops up a notice; DingTalk shows "已收到" (Received) in the card status bar), then processes it under the same rules as WeCom cards: the clicker must have a bound platform account and project permission, the node must still be in the state and round it was in at notification time, and the action corresponding to the button must still be available.
2. Only clicks by the notification recipient personally are executed; forwarded cards or clicks by others are recorded as "已过期或已处理" (Expired or already handled). Cards posted to groups (section 8.6) are the exception: any group member with a bound platform account and project execution permission can click.
3. The result is sent to the clicker as a direct message, for example "「人工确认」操作已完成：确认通过，继续流程" ("Manual confirmation" completed: approved, continuing the flow). Clicking the same card again shows that it has already been handled.

**Feishu**: no extra configuration is needed; just add the `card.action.trigger` callback (persistent connection) per section 4.1. Cards use message card JSON 1.0, and button values contain the action and delivery ID.

**DingTalk**: you need to create an interactive card template in the developer console → card platform, and after publishing, fill the template ID into "互动卡片模板 ID" (Interactive card template ID) in step ① of the Bot configuration. When left blank, text notifications continue. You also need to enable the "互动卡片实例写权限" (Interactive card instance write permission). Template conventions:

| Variable | Type | Content |
| --- | --- | --- |
| `title` | Text | e.g. "待人工确认：登录优化" (Awaiting manual confirmation: login optimization) |
| `content` | Markdown | Reason, pending items, requirement, node, LOOP, rework target |
| `detail_url` | Text | Run detail page URL, can be used for a "查看详情" (View details) jump button |
| `status` | Text | Initially empty; after a click the platform writes back "已收到，处理结果会以消息发给你" (Received; the result will be sent to you as a message) |
| `show_approve`, `show_retry`, `show_reject`, `show_pass`, `show_resume`, `show_decline` | Boolean | Whether the button is currently available, used as the button's display condition |
| `text_approve`, etc. | Text | Button text suggested by the platform, optional |

Set the click events of the six buttons to **callback request** (回传请求), with callback parameter `{"action": "approve"}` (the other buttons use `retry`, `reject`, `pass`, `resume`, `decline` respectively). The platform creates cards with `callbackType=STREAM`, and clicks come back over the existing Stream connection (topic `/v1.0/card/instances/callback`); the delivery scene is the bot direct chat (`IM_ROBOT`, `robotCode` uses the Client ID); cards posted to groups are delivered to the group (`dtv1.card//IM_GROUP.<openConversationId>`, `imGroupOpenDeliverModel.robotCode` uses the Client ID). The card instance ID is "delivery ID.first 12 characters of the send key", and sending again generates a new card. Template variable names and permission names are as shown in the card platform and developer console; record the actual values during integration testing.

### 8.6 Runs started from chat report progress back to the originating conversation

When you confirm "确认并启动 LOOP" (Confirm and start LOOP), dispatch or start an existing requirement in Feishu, DingTalk or WeCom, or click "保存并启动 LOOP" (Save and start LOOP) after clarification in chat, the platform records which Bot, which conversation and who initiated the run. Afterwards, key events of this run are automatically sent back to that conversation; **no notification Bot needs to be configured on the LOOP or nodes**:

| Event | Content sent to the conversation |
| --- | --- |
| Node failed | Card: requirement, LOOP, node, failure reason, buttons "重试" (Retry), "手动通过" (Manually approve; script nodes) and "查看详情" (View details) |
| Node awaiting manual action | Card: buttons "通过" (Approve), "重试" (Retry), "返工" (Rework), etc., shown according to the node's current state |
| Node needs more information | The node's question and how to answer; can be answered directly in the conversation (section 8.8) |
| LOOP completed | Text: the LOOP has completed, with a run detail link |
| LOOP failed (with no node failure) | Text: the failure reason; not sent again when a node failure card has already been sent |

Rules:

1. Runs initiated in a group report to that group; runs initiated in a direct chat report to the initiator. A run reports only to the conversation that started it, never to other groups.
2. Cards in a group can be clicked by any group member with a bound platform account and project execution permission; the action is executed with the clicker's own account, and the result is replied in the group naming the operator. After a click the card shows "某某 已提交「重试」" (So-and-so submitted "Retry"), the buttons disappear, and nobody else can click. Clicks by unbound or read-only members only pop up a notice, and the card does not change.
3. Cards need the Bot to have conversations enabled (clicks come back over the persistent connection); DingTalk also needs the card template from section 8.5, and sends text when it is not filled in. Group messages use Feishu's send-by-group `chat_id` and DingTalk's bot group message API (`/v1.0/robot/groupMessages/send`, with `openConversationId` as the conversation ID). DingTalk needs the "企业内机器人发送群聊消息" (Internal enterprise bot sends group messages) permission enabled; the permission name is as shown in the developer console.
4. If the LOOP itself is also configured with node reminders for the same Bot and the same recipient, the same event is sent only once.
5. WeCom sends back over the Bot's persistent connection (not via the notification conversation list), which needs the Bot to have conversations enabled; when not enabled it is recorded as "会话不可用" (Conversation unavailable). Cards in groups can likewise be clicked by any bound member, and after a click the card updates to the result.
6. These messages are visible in "通知记录" (Notification records), with the recipient shown as "发起的群聊" (Originating group chat) or "发起人（单聊）" (Initiator (direct chat)). Group messages need no test-send verification; direct messages to the initiator only require that they are still bound to this Bot and have project permission.

Events in the first few seconds after a run starts can also find the conversation: when started from chat, the starting conversation is saved together with the run, and the run's first event is delivered according to it. Only the run started from chat reports back to the conversation: runs started later on the platform for the same requirement, and requirements created only in chat but started on the platform, are not sent to chat; sub-LOOP runs are not sent separately either.

### 8.7 Clarifying requirements in chat

Requirements can be clarified in direct or group chats in Feishu, DingTalk and WeCom (WeCom needs the Bot to have conversations enabled). Clarification uses the platform's requirement clarification (reading the requirement, code and original ticket, and asking questions), except that the questions and answers happen in chat.

**Start**: send "澄清 LOOP-7" (Clarify LOOP-7) (in a group you must @ the bot). The requirement can be given by ID (`LOOP-7`, `#7`, a TAPD ID) or full title; when you write "澄清这个需求" (Clarify this requirement), the requirement most recently created or started in this conversation is used. A conversation clarifies only one requirement at a time, and a requirement is clarified in only one conversation at a time. The bot replies "已开始澄清……" (Clarification started…); AI analysis usually takes a few minutes and is not subject to the 2-minute chat reply limit.

**Questions**: after each round of analysis completes, the bot proactively sends questions in this conversation, numbered Q1, Q2… (Feishu uses a card with "提交回答，进入下一轮" (Submit answers, go to next round) and "结束澄清" (End clarification) buttons; WeCom first sends the question text, then a card with the same buttons; DingTalk uses text).

**What counts as an answer**:

| Order | Rule | Result |
| --- | --- | --- |
| ① | Replying to (quoting) a clarification question (Feishu decides by the quoted message; WeCom quotes carry only text, so it decides by the requirement ID and "第 n 轮澄清" (clarification round n) in the quoted content) | Always counts as an answer; with only one question it is recorded to Q1, otherwise ②④⑤ determine which question |
| ② | Starts with a number: "Q2：只要手机号" (Q2: phone number only), "2. 不需要" (2. Not needed), "第3题：……" (Question 3: …); multiple questions can be answered at once on separate lines | Recorded to the corresponding question |
| ③ | Commands: 结束澄清 (end clarification), 继续澄清 (continue clarification), 下一轮 (next round), 澄清进度 (clarification progress), 保存澄清 (save clarification), 保存并启动 (save and start), 是 (yes), 不是 (no) | Executed as a command, not counted as an answer |
| ④ | None of the above (group chat) | A cheap model judges whether it answers some question or is chit-chat, and acts on it when confidence is at least 0.75; chit-chat is handed to the bot to answer normally and is not counted toward clarification |
| ⑤ | The model is unsure | Not recorded; the bot asks the speaker "这是对 Q2 的回答吗？" (Is this an answer to Q2?). Feishu and WeCom attach "是，记为 Q2" (Yes, record as Q2) and "不是" (No) buttons (you can also reply "是" or "不是"); on DingTalk reply "是" or "不是". Only the speaker themselves counts |

In direct chat every message counts as an answer: without a number, if there is only one question or only one question left unanswered, it is recorded to that question; otherwise it is recorded as a supplementary note. Each answer records who answered, and is written for the AI as "Q1 …
- 张三：……" (Zhang San: …); when several people's answers disagree, the AI lists the contradictions in the next round and asks again.

**Moving to the next round**: starts automatically once all questions have answers; or when someone clicks "提交回答，进入下一轮" (Submit answers, go to next round) or sends "下一轮" (next round); or 3 minutes after the last answer with no new answer. After 30 minutes without a new answer, clarification pauses; send "继续澄清" (continue clarification) to resume (the current questions are re-sent). When analysis fails, send "下一轮" (next round) to retry.

**Who can take part**: answering questions and moving to the next round: all group members with a bound platform account and project execution permission; unbound members who @ the bot receive a binding link, and what they say is not counted. Saving the clarification result and ending clarification: only the requirement owner (the project Owner when no owner is assigned), the person who started the clarification and project maintainers; when others click the buttons, only a notice pops up.

**Conclusion and saving**: when the AI considers the information sufficient, the bot sends a "澄清结论" (Clarification conclusion) (Feishu and WeCom cards with "保存澄清结果" (Save clarification result), "保存并启动 LOOP" (Save and start LOOP) and "结束澄清" (End clarification)). The conclusion is **not written into the requirement automatically**; this round of analysis is visible in the requirement's clarification records, and the status is still "澄清中" (Clarifying). After someone with permission saves it: the conclusion is appended to the requirement description and the status becomes "已澄清" (Clarified); requirements from TAPD or Gongfeng are also written back as a comment on the original ticket (on failure the reason is stated, and it can be retried in the platform's requirement detail). The same conclusion is saved only once; repeated clicks show that it is already saved. Bots whose execution permission is "只读查询" (Read-only queries) cannot save in chat (both buttons and text commands are judged by the latest configuration at save time) and prompt you to save in the platform's requirement detail; the requirement, original ticket and LOOP are all unchanged. "保存并启动 LOOP" (Save and start LOOP) starts the requirement's LOOP with the clicker's account after saving, and the run's progress is sent back to this conversation per section 8.6. To add more, just state the additional content (in a group, quote the conclusion card) and then send "下一轮" (next round).

**Relationship with the platform**: each round's questions are synced to the clarification panel of the platform requirement; a requirement currently being clarified on the platform cannot start clarification in chat. Analysis interrupted by a service restart automatically re-runs that round after about 12 minutes. Clarification sessions, answers and origin records are cleaned up according to the retention periods in section 9.

### 8.8 Nodes asking questions in the conversation

When any Agent node of a LOOP lacks information, it submits "需要人工确认" (Manual confirmation needed) and states what a person needs to supply (the `human` decision and `actionRequired` of `submit_gate_result`). The node then stops at "等待人工确认" (Awaiting manual confirmation). For runs started from chat, the platform sends this question back to the originating conversation (section 8.6): titled "节点需要补充信息" (Node needs more information), with the requirement, LOOP, node, question and how to answer. The form per channel:

| Channel | Question message | How to answer |
| --- | --- | --- |
| Feishu | Card, with an answer input box and a "提交答案" (Submit answer) button below | Fill it in on the card and submit; the text method below also works |
| DingTalk | A card (no buttons) when the card template is filled in, otherwise text | Text method |
| WeCom | Text message (template cards have no input box) | Text method; replying by quoting this message is most convenient |

The question card no longer has "通过" (Approve) or "重试" (Retry): the node wants an answer; to let it through without supplying anything, or to re-run without an answer, use the platform's run details. After the card is submitted it shows "某某 已提交答案：…" (So-and-so submitted an answer: …), the input box disappears, and it cannot be submitted again.

Text method:

- In a group: @ the bot and send "回答：你的答案" (Answer: your answer). In Feishu and WeCom you can also reply by quoting the question message directly, without adding "回答：" (Answer:). Feishu by default only pushes group messages that @ the bot, so quote replies must also @ the bot; when the app has "获取群组中所有消息" (Get all messages in groups) enabled (section 4.1), the @ is optional. DingTalk provides no quote information, so only "回答：" (Answer:) works.
- WeCom question messages carry a "问题引用" (question reference) marker, which the bot uses to locate the original run, node and attempt number. When quoting an old-version notification or when the quoted content lacks a valid marker, the bot lists the pending questions and asks the user to send "回答 序号：你的答案" (Answer <number>: your answer) to confirm.
- Direct chat: send "回答：你的答案" (Answer: your answer), or reply by quoting the question message.
- When several questions in the same conversation are unanswered, the bot lists their numbers, and you choose with "回答 2：…" (Answer 2: …).

The answer is submitted to **the same node of the same run**: equivalent to "补充信息，重跑当前节点" (Supply information, re-run current node) on the platform. The answer is given to that node as manually supplied context, and the node continues according to the LOOP, without creating a new run. Replies in a group name the answerer; the run record contains "飞书回答节点问题，平台账号：…" (Feishu answered node question, platform account: …) and the original answer text.

Rules:

1. IM and the platform page handle the same pending node. Whichever submits first wins, and a later submission from the other side is rejected with "这个问题已经回答过，或节点已结束" (This question has already been answered, or the node has ended). Submission is likewise impossible when the node has ended or the run has ended or been cancelled.
2. Answers are executed with the speaker's own bound platform account. Unbound members receive a binding link, read-only project members and non-members are rejected, and in none of these cases is the answer submitted.
3. Only questions sent to this conversation can be answered in it: questions in a group can be answered only in that group, and questions in a direct chat only by the initiator.
4. Messages that neither start with "回答：" (Answer:) nor quote a question message are handled as ordinary conversation.
5. When the input box on a Feishu card is submitted empty, the card shows "请先填写答案" (Please fill in an answer first) and nothing is submitted.

## 9. Data retention (stage H)

### 9.1 Rules

Every process running Bot workers cleans up once an hour, in batches of 1000, at most 10 batches per category per round, with time counted from when the record **actually finished**:

| Data | After the body retention period (default 90 days) | After the record retention period (default 180 days) |
| --- | --- | --- |
| Conversation interactions (`bot_interactions`) with status replied, reply failed or cancelled | Clear the message, quote, reply and conversation reply route, record `body_purged_at`; the records page shows "正文已按保留期清理" (Body cleared per retention period) and it cannot be sent again | Deleted |
| Notification send records (`notification_deliveries`) with status sent, failed, cancelled, expired or conversation unavailable | Clear the rendered body and the AI report request, `content_source=purged`, cannot be retried | Deleted |
| Web confirmation drafts (`bot_pending_drafts`) with status executed, failed, expired or cancelled | Clear the draft, summary and execution result | Deleted |
| Native CLI logs of Bot turns | Log files deleted per mapping; see 9.2 | Mappings whose logs have been deleted or confirmed missing are deleted |
| Chat clarification sessions (`bot_clarify_sessions`) with status saved or ended | Clear questions, answers and conclusion | Deleted |
| Chat origins of runs and requirements (`bot_chat_origins`) | — | Deleted by creation time, after which that run no longer reports back to the conversation |

**Data not cleaned up**: queued, executing, pending send, sending, delivery pending verification (`reply_unknown`, `send_unknown`), pending authorization, and web confirmation's "执行中" (Executing) and "执行中断，待核对" (Execution interrupted, pending verification). These records are kept until someone handles them. Drafts awaiting confirmation are first changed to "已过期" (Expired) when they expire, then handled per the table above. Account bindings, Bot configuration, conversation mappings (`bot_conversations`) and connection status are outside the cleanup scope.

How "actually finished" is determined: conversation interactions and drafts use the last update time; notification send records have no end-time column, so the creation time, last attempt time and send time must all be earlier than the cutoff, and records retried recently are not cleaned up early. Clearing the body does not change the update time, so the record retention period still counts from when it finished.

### 9.2 Native CLI logs

Bot turns run in the CLI HOME shared by the user (`AGENTFLOW_ASSISTANT_SESSION_DIR/<用户 ID>/home` (`<user ID>`)), and the same directory also holds logs from other sources. Cleanup only handles files that meet all of the following:

- The corresponding `bot_native_sessions` mapping has finished (completed, failed, interrupted), and its end time is earlier than the body retention period;
- The file name equals the requested session ID recorded in the mapping or the session ID reported by the CLI: CodeBuddy under `.codebuddy/projects` and `.codebuddy/sessions`, Claude Code under `.claude/projects`, and Codex matched by thread ID against `.codex/sessions/**/rollout-*-<线程 ID>.jsonl` (`<thread ID>`), with the corresponding entry deleted from `codex-threads.json`;
- It is inside the CLI HOME of the user who owns that mapping. Symlinks are not followed; when a log directory points outside HOME through a symlink, the whole tree is skipped;
- When the same session is still used by another mapping that has not finished or not yet expired, it is skipped this round.

Each mapping records a result: `removed` (with the deleted relative paths), `missing` (file not found), `error` (retried next round), `unsupported` (the CLI's log location is not registered, for example OpenCode or Kimi Code; kept for manual inspection). To view the statistics:

```sql
SELECT engine, cleanup_status, COUNT(*) FROM bot_native_sessions GROUP BY engine, cleanup_status;
SELECT id, user_id, requested_session_id, native_session_id, cleanup_detail FROM bot_native_sessions WHERE cleanup_status IN ('error', 'unsupported');
```

When multiple API replicas are deployed, `AGENTFLOW_ASSISTANT_SESSION_DIR` must be shared storage; otherwise a replica that did not run the turn cannot find the file, records it as `missing`, and the log stays on the original replica. Mappings with status `started` (the process exited while running) keep their tracking state and are not cleaned up automatically.

**Historical logs from before the upgrade** have no mapping, and cleanup will never touch them. Section 4 of `migrations/037_bot_binding_ownership.sql` lists the `legacy_unmapped` interactions at upgrade time; export and save that list before enabling the workers: once the record retention period expires these interactions are deleted and the list can no longer be generated. Inspect manually against the list before deciding whether to delete the corresponding logs.

### 9.3 Adjusting and pausing

- Changing the retention periods: modify the two variables in `.env` and restart. Shortening a retention period takes effect immediately in the next round; lengthening it cannot recover data already cleaned up.
- Pausing cleanup: set both variables to `0`, or set `AGENTFLOW_BOT_WORKERS_ENABLED=false` during maintenance (which also stops sending and receiving).
- Cleanup results: the log line `bot retention: interaction bodies=… interactions=… notification bodies=… notifications=… drafts expired=… draft bodies=… drafts=… native mappings=… native logs handled=…`; on failure it prints `bot retention: cleanup failed` and retries in the next hour.

## 10. Rollback

| Rollback target | Procedure | Data impact |
| --- | --- | --- |
| Final version → a pre-release version from stage B to G | Stop all new-version replicas and start the target version. New columns and tables are kept but unused | Data retention cleanup stops. The following is inferred from each stage's code: back to stage F or earlier: queued Feishu and DingTalk proactive notifications are cancelled ("该渠道的主动通知尚未开放" (Proactive notifications for this channel are not yet available)), web confirmation links stop working (`/bot-approve.html` does not exist), and drafts awaiting confirmation are no longer executed. Back to stage E or earlier: DingTalk configurations no longer establish connections |
| Final version → a version without IM integration, credentials not re-encrypted | Stop all new-version replicas and start the old version | The old version can read the configuration and use the plaintext Secrets; but it does not recognize the lease epoch, so all new replicas must be stopped first. New columns and tables are kept but unused. The old version does not recognize the channel field, so Feishu and DingTalk configurations would be read as WeCom configurations (inferred from code, not drilled); disable those configurations before rolling back |
| Final version → a version without IM integration, credentials already re-encrypted | **Only** stop all new-version replicas → restore the pre-upgrade backup → start the old version | Conversations, configuration and notifications produced after the maintenance window must be reconciled manually for the downtime period; records already deleted by data retention cleanup are restored with the backup |

Drill results: [R1 acceptance record section 3](testing/im-r1-acceptance.md#3-预发升级与回退演练) (stage B, MySQL 8.4.13) and [final test record section 3](testing/im-final-test-record.md#3-最终版本升级与回退演练) (final version, including the first data-retention cleanup round).
