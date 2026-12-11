# Enterprise IM Integration Final Test Record (Stages A–H)

Corresponds to sections 10 and 11 of the proposal `docs/proposals/enterprise-im.md` and the operations manual `docs/im-channels.md`. Status values: Passed, Failed, Not run, Blocked; items that the acceptance owner confirmed as a whole without reporting item by item are marked separately. All times are Beijing time.

## 1. Versions and stages

| Item | Value |
| --- | --- |
| Branch | `feature/enterprise-im`, baseline `origin/main@e89cda9`, merged with `origin/main@6f606cf` on 2026-11-20 |
| Final code commit | `6df93df` (merge commit; only documentation commits afterwards) |
| Channels | WeCom (conversations, notifications, web confirmation), Feishu (read-only private chat, notifications), DingTalk (read-only private chat, notifications) |

| Stage | Main commits | Content | Acceptance |
| --- | --- | --- | --- |
| A | `e8f24e3`, `edd060a`, `386a7b1`, `addcaa1` | Channel contract, wrapping WeCom, SDK probe (standalone module) | Automated |
| B–D | `7fc24c1` | Configuration scopes, physical columns, credential encryption, lease epoch, two-step sending, two-phase binding, read-only Bot, migrations 036/037 | Automated; staging upgrade drill (R1 record section 3) |
| E (R1) | `5d52656`, `57c5450`, `b533691`, `e148fe1` | Feishu private chat closed loop | Acceptance passed 2026-11-18, [R1 record](im-r1-acceptance.md) |
| F (R2) | `f9c94e0`, `64e1619` | DingTalk Stream private chat closed loop | Acceptance passed 2026-11-19, [R2 record](im-r2-acceptance.md) |
| G | `32e8eea`, `03f9541`, `74bbc34`, `f86881a` | Feishu and DingTalk proactive notifications; DingTalk expired replies switched to proactive one-on-one chat; WeCom web confirmation | Acceptance passed 2026-11-20 (not reported item by item), [Stage G record](im-stage-g-acceptance.md) |
| H | `859e0bf`, `96efdf8`, `6df93df` | Data retention and native log cleanup, installation configuration, merge into trunk, migration and rollback manual | This record |

## 2. Automated results for the final code (`6df93df`, 2026-11-20)

| Scope | Environment | Result |
| --- | --- | --- |
| `go build ./...`, `go vet ./...` | Go 1.26.11 | Passed |
| `gofmt -l internal cmd` | — | All files changed on this branch pass; the listed `internal/domain/workflow.go` and `internal/runtime/workspace_preparation_test.go` are equally unformatted on `origin/main` and were not changed by this branch |
| `go test -p=2 ./...` (run `scripts/build-chatbot.sh` first) | Local SQLite | All pass except the two items below |
| ↳ `cmd/agentflow` `TestSDNotifySendsReadyAndMainPID` | Local | Fails, environment-related: the local temp directory path is too long and binding the unix socket reports `invalid argument`; fails the same way on `origin/main@6f606cf` |
| ↳ `internal/runtime` 7 Docker cases | Local | Fail, no Docker locally; fail the same way on `origin/main@6f606cf` |
| All MySQL cases in `internal/repo` | MySQL 8.4.13 | All pass except `TestMySQLReadsObserveExternalChangesWithoutReload`, which fails on the baseline as well |
| This branch's MySQL cases: lease contention, Stage G statements, data retention | MySQL 8.4.13; MariaDB 10.11 | Passed |
| Feishu fault tests F1–F6, DingTalk fault tests D1–D5 | MySQL 8.4.13 | Passed (123 seconds, 65 seconds) |
| Data retention: retention period boundaries, only terminal states are cleaned, body cleanup does not change the update time, no resend or retry after cleanup, expired drafts, batching | SQLite; MySQL 8.4.13; MariaDB | Passed |
| Native log cleanup: in a mixed-source directory only expired files pointed to by the mapping are deleted; files of other users, the web assistant, not-yet-expired files, and symlinks pointing outside HOME are all kept; Codex is matched by thread ID and its thread index is cleaned; unregistered CLIs are recorded as `unsupported`; shared sessions are skipped | Local temp directory | Passed |
| Frontend `webtest` (`npm run coverage`) | Node 22.23.5 | 222 passed, line coverage 87.89% (threshold 85%) |
| `scripts/test-install.py` | Local | 50 passed |
| `scripts/check-public.py`, `scripts/collect-go-notices.py` | Local | Passed (95 modules) |
| `govulncheck ./...` | Local | Code not affected (1 vulnerability in dependencies, not called) |
| SDK probe `scripts/im-sdk-probe`: tests and `govulncheck` | Local | Passed; no vulnerabilities |
| OpenAPI | Local | YAML parses; every `/api/notification*` and `/api/bot*` route in `server.go` has an entry |
| Go coverage gate, real browser cases, `scan-secrets.sh`, Playwright e2e | — | Not run: they depend on CI's Linux environment and browsers, and are executed by the PR's `platform` and `e2e` workflows |

## 3. Final version upgrade and rollback drill

Environment: local MySQL 8.4.13. The old version is a binary built from `origin/main@6f606cf`; the new version is a binary built from `6df93df`. Time 2026-11-20 01:07–01:12.

**Pre-upgrade data** (written through the old version's API, with historical rows added via SQL): 4 WeCom configurations (including a shared Bot ID and one rejected duplicate enablement); 4 bindings (normal, shared, orphaned, incomplete); 6 interactions: one replied 200 days ago and one replied 100 days ago, plus one each of recently replied, reply failed, pending send and executing; 4 notification delivery records: sent 200 days ago, still pending from 200 days ago, failed 100 days ago, recently sent; one pre-upgrade native log file in a user's CLI HOME. Backup `mysqldump --single-transaction`, 84 KB.

| Step (manual section 2) | Actual result |
| --- | --- |
| 3. Start the new version with `AGENTFLOW_BOT_WORKERS_ENABLED=false` | Worker off; connections `offline`; saving a configuration returns `503 bot_maintenance`. **Data retention did not run**: the 6 interactions and 4 notifications were kept as they were, and the logs have no `bot retention` |
| 4. 036, executed twice | 15 new columns `present=1`; 4 `wecom` configurations, 2 receive placeholders, 0 not backfilled; 0 interactions missing a project. Both runs produce identical output. The `updated_at` of the 200-day-old interaction was not changed |
| 5. 037, executed twice | The shared and orphaned bindings are listed (1 each); the 2 with unique ownership are backfilled; `legacy_unmapped` lists 4. Both runs produce identical output |
| 6. Credentials | `plaintext=4` → `reencrypt` rewrites 4 → running again skips 4 → `plaintext=0 kid_h1=4`; no plaintext in the database |
| 8. Restart with the worker enabled (default 90/180 days) | Log `bot retention: interaction bodies=2 interactions=1 notification bodies=2 notifications=1 …`. The replied interaction and the sent notification from 200 days ago are deleted; the 100-day-old interaction has its body cleared, `body_purged_at` recorded, and `updated_at` still the original value; the 100-day-old failed notification has its body cleared, `content_source=purged`, and a retry returns 409; recent records and pending-send and executing interactions stay as they are; the notification still pending from 200 days ago is not deleted (the notification worker handles it as expired by the original rules); the pre-upgrade native log file is still there |
| New structures | `bot_interactions.body_purged_at`, `send_route`, `notification_deliveries.send_key`, `receipt_source`, `bot_native_sessions.cleanup_detail`, `cleaned_at`, `bot_user_bindings.target_verified_at` were added by the startup DDL; `bot_pending_drafts` is `utf8mb4_unicode_ci` |
| Rollback A: run the old version directly on the migrated database | It starts, reads configurations and claims connections, but the Secret is already ciphertext, so the old version cannot use it. **Not supported** |
| Rollback B: restore the backup, then start the old version | Row counts in the 4 tables match pre-upgrade (6 interactions, including the records deleted by retention cleanup), Secrets are plaintext, and the database has no new columns; the old version reads the 4 Bots and claims connections |

There are no real WeCom callbacks locally, so the WeCom connection stayed at "重连中" ("Reconnecting"), consistent with the R1 drill.

## 4. Traceability of the real acceptance checklist (proposal section 11.2)

| ID | WeCom | Feishu | DingTalk | Evidence |
| --- | --- | --- | --- | --- |
| IM-01 Create and rotate Bot | Regression item, not executed separately | Passed (R1-01, R1-02) | Passed (R2-01, R2-02) | R1 and R2 records; rotation not executed in the real environment, covered by automation |
| IM-02 Two-phase binding | Regression item, not executed separately | Single-person path passed (prerequisite of R1-05), cross-person not run (waived) | Single-person path passed (R2-04) | `64e1619` fixed links for plain-text channels |
| IM-03 Query in the original conversation | Regression item, not executed separately | Passed (R1-05 got a natural-language reply) | Passed (R2-02 first message got a reply) | The three query types were not reported item by item |
| IM-04 Duplicate inbound | Not run | Not run (waived), F1 and F2 pass | Not run (waived), D1 and D2 pass | Fault tests |
| IM-05 Restart and ownership change | Drill step 8: executing changed to "已中断" ("Interrupted"), pending send kept | Not run (waived), F4 and F5 pass | Not run (waived), D3 and D4 pass | Fault tests, section 3 of this record |
| IM-06 Send result unknown | Not run | Not run (waived), F5 and F6 pass | Not run (waived) | Automated |
| IM-07 Read-only and revocation | Regression item | Write-request rejection passed (R1-05); revocation not run (waived) | Not run (waived) | Read-only policy and revocation tests |
| IM-08 WeCom regression and fallback sending | Not run (waived, R1-12) | — | — | Unit tests; in staging the old Bot is readable, decryptable and can claim the connection |
| IM-09 DingTalk reply expiry | — | — | G-07 confirmed passed (not reported item by item) | D5, Stage G service-layer tests |
| IM-10 Proactive notifications | G-10 regression confirmed passed (not reported item by item) | G-01, G-03 confirmed passed (not reported item by item) | G-02, G-03 confirmed passed (not reported item by item) | Stage G record |
| IM-11 Manual resend | Not run | Not run | G-07 confirmed passed (not reported item by item) | Automated |
| IM-12 Data upgrade and rollback | Passed (drill environment: R1 section 3, section 3 of this record) | Same as left | Same as left | The team's staging database was run once following the manual as of R1; the final version was only run in the drill environment |

**Data retention (Stage H) has no real-environment acceptance item**: cleanup only starts after 90 days by default, and the staging environment has no data that old. It is recommended to temporarily set `AGENTFLOW_BOT_BODY_RETENTION_DAYS=1` and `AGENTFLOW_BOT_RECORD_RETENTION_DAYS=2` on the staging database, observe one round, then restore the defaults.

## 5. Feishu and DingTalk web confirmation (appended 2026-11-20)

At the acceptance owner's request, "网页确认" ("Web confirmation") was added to the "执行权限" ("Execution permission") setting for Feishu and DingTalk, used for creating requirements and dispatching or starting LOOPs in one-on-one chat. "自动执行" ("Auto-execute") remains available only for WeCom.

Automated: when saving a configuration, Feishu and DingTalk accept "只读" ("Read-only") and "网页确认" ("Web confirmation") and reject "自动执行" ("Auto-execute"); web confirmation was run once each for Feishu and DingTalk: nothing executes before confirmation, the reply is plain text with the link on its own line, after the person themselves confirms it is created only once, and a repeated confirmation does not execute again; the configuration page shows only two options.

| ID | Scenario | Steps and pass criteria | Status |
| --- | --- | --- | --- |
| W-01 | Feishu create requirement | Set execution permission to "网页确认" ("Web confirmation") and ask in one-on-one chat to create a requirement: an operation summary and a link on its own line are received; after the person themselves opens it, signs in and confirms, the requirement is created once; clicking confirm again only shows the result | Not run |
| W-02 | DingTalk create requirement | Same as W-01 | Not run |
| W-03 | Start LOOP | In Feishu or DingTalk, ask to dispatch a requirement to a LOOP or start a run: after confirmation the run appears on the platform, exactly once | Not run |
| W-04 | Invalidation | Another platform account opening the link sees no content; after the sender sends `/unbind`, the original link shows as invalidated | Not run |
| W-05 | Choose LOOP | In one-on-one chat say "建一个需求：xxx" ("Create a requirement: xxx") (without naming a LOOP): the summary states "项目默认 · 名称" ("Project default · name"); the first item in the confirmation page dropdown is "项目默认 LOOP（名称）" ("Project default LOOP (name)") and is selected by default, and generic templates are also listed; switch to another LOOP on the confirmation page and tick start immediately; after confirmation the requirement is bound to the chosen LOOP and the run appears on the platform | Not run |
| W-06 | Named LOOP | In one-on-one chat say "建一个需求：xxx，用 <某 LOOP>" ("Create a requirement: xxx, using <some LOOP>"): the LOOP in the summary is the one named | Not run |
| W-07 | Feishu confirmation card | Ask in Feishu one-on-one chat to create a requirement: a confirmation card is received (no longer just a link); after clicking "确认并启动 LOOP" ("Confirm and start LOOP"), an "操作已执行…已启动" ("Operation executed... started") message is received, and the platform has one requirement and one run; clicking again only says it was already executed | Not run |
| W-08 | Card cancel and clicks by others | Another bound member clicks the same card: only a "只有发起人可以确认" ("Only the initiator can confirm") popup appears; after the initiator clicks "取消" ("Cancel"), the card changes to "已取消，没有执行" ("Cancelled, not executed") and the buttons disappear | Not run |
| W-09 | Choose LOOP in the card | Ask in Feishu to create a requirement: the card has a LOOP dropdown defaulting to "项目默认 LOOP（名称）" ("Project default LOOP (name)"); after switching to another LOOP and clicking "确认并启动 LOOP" ("Confirm and start LOOP"), the requirement is bound to the chosen LOOP and started | Not run |
| W-10 | Confirm in group, reply in group | @-mention the Bot in a group to create a requirement and have the initiator click confirm: the card buttons immediately turn into a status line, and the execution result appears in the group as a reply to the card; those initiated in one-on-one chat are still answered in one-on-one chat | Not run |
| W-11 | Choose repository | The project has two or more repositories with a default repository set: ask in Feishu to create a requirement; the summary and card state "仓库：项目默认 · 名称" ("Repository: project default · name"); after switching the card's "仓库" ("Repository") dropdown to another repository and confirming, the requirement is bound to the chosen repository; the confirmation page also allows switching; when saying "建在 <某仓库>" ("create it in <some repository>"), the summary shows that repository | Not run |
| G-11 | @ Bot in group chat | Add the bot to a group in both Feishu and DingTalk: messages without an @ get no reply; @-mentioning the bot with a question gets a reply, answered according to the speaker's permissions; unbound members who @ it receive a binding link | Not run |
| M-01 | Choose the answer model when creating | Create a new Feishu Bot, open "回答模型" ("Answer model") at step ①, pick a model and save: the list shows that model; conversation replies use that model; it can be changed back to "默认" ("Default") | Not run |

## 5A. Feishu and DingTalk notification cards (appended 2026-11-20)

At the acceptance owner's request, notifications for pending manual confirmation and execution failure are sent in Feishu and DingTalk as cards with buttons, and clicking approves directly (manual section 8.5).

Automated: Feishu cards are interactive messages, button values carry the operation and delivery number, and user text is not rendered as Markdown; DingTalk sends text when no template is filled in, and calls `createAndDeliver` once a template is filled in (STREAM callback, IM_ROBOT scene, button toggle variables); click callbacks from both channels are mapped to card operations, and unknown operations are discarded; a click executes the operation through the generic inbound path and is answered in one-on-one chat, and a click by a non-recipient goes into their own conversation (then handled as expired); Feishu clicks pass end to end through a waiting node, and a second click says it was already handled; a notifications-only Bot sends no cards.

| ID | Scenario | Steps and pass criteria | Status |
| --- | --- | --- | --- |
| C-01 | Feishu card approval | Add the `card.action.trigger` long-connection callback in the developer console; run a LOOP with a manual confirmation node: the recipient receives a card, and after clicking "通过" ("Approve") a toast appears, an "操作已完成" ("Operation completed") message is received, and the node passes on the platform | Not run |
| C-02 | DingTalk card approval | Create the template per the manual and fill in the template ID; same as C-01 | Not run |
| C-03 | Repeated click | Click the same card again: it says expired or already handled, and the node does not change | Not run |
| C-04 | Failed node | A script node fails: the card shows "重试" ("Retry") and "手动通过" ("Approve manually"), and clicking gives the correct result | Not run |
| C-05 | No template | Clear the DingTalk template ID: notifications revert to text | Not run |

## 5B. Run progress back to the initiating conversation, chat clarification (appended 2026-11-20)

At the acceptance owner's request: runs initiated from chat send failure, waiting and completion back to the initiating conversation (manual section 8.6); requirements are clarified in Feishu and DingTalk one-on-one and group chats, where all group members may answer, answers are distinguished from small talk, the model checks with the speaker when unsure, and saving is limited to the requirement owner, the initiator and project maintainers (manual section 8.7).

Automated: after confirming and starting a requirement from a group, the group and initiator are recorded; a run's node failure, waiting and completion are sent to the group or initiator according to the source, one run replies to only one conversation, events in the seconds before start are filled in from the requirement's source, and runs without a source send nothing; any bound member can click group cards, while unbound, read-only and non-project members are rejected, and a click is queued into the group conversation with the operator named on the card; Feishu sends group messages by `chat_id`, DingTalk calls the group message API and `IM_GROUP` cards. Clarification: starting, questions sent to the conversation, numbered answers, the model judging small talk, checking with the speaker when unsure (clicks by others rejected), automatic next round once everything is answered, the answerer written into the next round's input, conclusions not automatically written into the requirement, ordinary members cannot save, the owner saves once, in one-on-one chat every message counts as an answer, automatic next round after 3 minutes, pause and resume after 30 minutes, and commands after it ends say there is no clarification in progress; source and conversation statements on MySQL 8.4.

| ID | Scenario | Steps and pass criteria | Status |
| --- | --- | --- | --- |
| O-01 | Run started in a group fails | In a Feishu group, @-mention the Bot to create a requirement and "确认并启动 LOOP" ("Confirm and start LOOP"), and make a node fail: the group receives a failure card (reason, retry, view details), with no notification Bot configured on the LOOP | Not run |
| O-02 | Group member clicks the card | Another project member with a bound account clicks "重试" ("Retry"): the card shows "某某 已提交「重试」" ("<name> submitted 'Retry'") and the buttons disappear; the result is replied in the group naming the operator; an unbound member's click only shows a toast | Not run |
| O-03 | Waiting and completion | A LOOP with a manual confirmation node: the group receives a pending card, and it continues after clicking "通过" ("Approve"); when the run completes the group receives "LOOP 已完成" ("LOOP completed") | Not run |
| O-04 | Initiated in one-on-one chat | Confirm and start in one-on-one chat: the messages above go to the initiator and not to any group | Not run |
| O-05 | DingTalk group | Same as O-01 to O-03 in a DingTalk group (cards when a card template is filled in, text otherwise) | Not run |
| L-01 | Start clarification in a group | In a Feishu group, @-mention the Bot with "澄清 <需求编号>" ("Clarify <requirement number>"): the reply is "已开始澄清" ("Clarification started"), and a few minutes later the group receives question cards Q1, Q2... | Not run |
| L-02 | Numbered answers and small talk | Two members each @-mention the Bot with "Q1：…" and "Q2：…": each receives "已记录" ("Recorded"); @-mentioning the Bot with an unrelated question gets a normal answer that does not count toward the clarification | Not run |
| L-03 | Confirm when unsure | @-mention the Bot with an ambiguous sentence: the Bot asks "这是对 Qn 的回答吗？" ("Is this an answer to Qn?"); others clicking the button are rejected, and it is recorded after the person themselves clicks "是" ("Yes") | Not run |
| L-04 | Next round | The next round starts automatically once everything is answered; or click "提交回答，进入下一轮" ("Submit answers, go to the next round"); or it starts automatically after a 3-minute pause | Not run |
| L-05 | Save permission | Once a clarification conclusion appears, an ordinary member clicking "保存澄清结果" ("Save clarification result") only gets a toast; after the requirement owner, initiator or a maintainer clicks it, the conclusion is appended to the requirement description, the status becomes clarified, and TAPD/工蜂 (Tencent Gongfeng) requirements are written back to the original ticket; clicking again says it is already saved | Not run |
| L-06 | Save and start | Click "保存并启动 LOOP" ("Save and start LOOP"): the requirement starts, and run progress is sent back to this group as in O-01 | Not run |
| L-07 | One-on-one clarification | Clarify in one-on-one chat: every message counts as an answer, and no confirmation question appears | Not run |
| L-08 | DingTalk | Clarify in a DingTalk group: questions are text, completed with text commands such as "下一轮" ("Next round"), "保存澄清" ("Save clarification") and "是/不是" ("Yes/No") | Not run |
| L-09 | Pause and end | After 30 minutes without answers a pause notice is received; sending "继续澄清" ("Continue clarification") re-sends the questions; after sending "结束澄清" ("End clarification"), sending "下一轮" ("Next round") says there is no clarification in progress | Not run |

## 5D. Nodes asking questions in the conversation (appended 2026-11-20)

At the acceptance owner's request: when any LOOP node needs more information, the question is sent to the Feishu or DingTalk conversation corresponding to the run; an answer in the conversation is submitted to the same node of the same run, which then continues. IM and the platform page handle the same pending-answer node; once it has been answered, the node has ended or the run has been cancelled, nothing more can be submitted, and the speaker's project permissions are checked when answering (manual section 8.8). The project/LOOP toggle for pre-start clarification is not in scope for this round and has been withdrawn.

Automated: for a run initiated in a group, after a node submits a `human` decision the group receives "节点需要补充信息" ("The node needs more information"), the question and how to answer (once each for Feishu and DingTalk; DingTalk does not suggest quoting), and the card's "待处理" ("Pending") is the question; after a member @-mentions the Bot with "回答：…" ("Answer: ..."), the original node of the original run returns to pending execution with the answer, the answer is written into the node feedback and the manual supplementary context, the run count is unchanged, and the card becomes invalid; a second answer to the same question (by quoting or "回答：" ("Answer:")) is rejected, and a group answer after a platform answer is rejected; it is rejected after the run is cancelled; unbound members receive a binding link, read-only members are rejected, and the node is unchanged; in Feishu, quoting the question message without a prefix also counts as an answer, and when there are several questions they are listed with numbers and selected with "回答 1：" ("Answer 1:"); questions from runs initiated in one-on-one chat go to the initiator and can only be answered in their one-on-one chat; ordinary messages do not count as answers. The Feishu question card has only an answer input box and "提交答案" ("Submit answer") (form submission); an empty answer is rejected on the card; after submission the card is locked and shows the answer, the answer is submitted to the original node via the card, and a second submission is rejected; WeCom questions are now text messages (neither the LOOP notification path nor the send-back-to-initiating-conversation path sends a card), and replying by quoting that message answers it.

| ID | Scenario | Steps and pass criteria | Status |
| --- | --- | --- | --- |
| Q-01 | Answer a node question in a group | Start a LOOP in a Feishu group and have a node ask for more information: the group receives the question; a member @-mentions the Bot with "回答：…" ("Answer: ..."): the reply is "已把答案提交给「节点」" ("Answer submitted to '<node>'") naming the answerer, this node of the original run re-executes using the answer, and the run list contains only this one run | Not run |
| Q-02 | Answer by quoting | In a Feishu group, quote the question message and write the answer directly: same as Q-01 | Not run |
| Q-03 | Submit only once | After Q-01 answer again, or first use "补充信息，重跑当前节点" ("Add information, re-run current node") on the platform and then answer in the group: it says it was already answered, and the node is unaffected | Not run |
| Q-04 | Run cancelled | Cancel the run after the node asks, then answer in the group: it says the run has been cancelled | Not run |
| Q-05 | Permissions | An unbound member answering receives a binding link; a read-only member answering is told they lack execution permission; the node is still waiting | Not run |
| Q-06 | DingTalk | @-mention the Bot in a DingTalk group with "回答：…" ("Answer: ..."): same as Q-01; the question message only suggests the "回答：" ("Answer:") method | Not run |
| Q-07 | Feishu card input box | The question card has only the answer input box, "提交答案" ("Submit answer") and "查看详情" ("View details"), with no "通过并继续" ("Approve and continue") or "重新执行" ("Re-run"); submitting empty shows "请先填写答案" ("Please fill in an answer first"); after filling in and submitting, the card shows "某某 已提交答案：…" ("<name> submitted an answer: ...") and the input box disappears; the result is the same as Q-01 | Not run |
| Q-08 | WeCom | Same as Q-01 in a WeCom group: the question is sent as a text message, and replying to that message by quoting it with the answer submits it | Not run |

## 5C. Aligning WeCom with Feishu (appended 2026-11-20)

At the acceptance owner's request, WeCom gained write-operation confirmation cards, run progress back to the initiating conversation and chat clarification, all as cards (manual sections 8.3, 8.6, 8.7).

Automated: confirmation card rendering (the multi-select card has three dropdowns, each with at most 10 items while keeping the default and current selection, with a notice when not all are listed; button cards include a platform link; after handling they lock as a card of the same kind); submission events parse the repository, LOOP and operation, and unknown operations are discarded; submissions by others have no effect, repositories from other projects are rejected, and the initiator's submission saves the selection and is queued into the conversation of the initiating request; end to end over a simulated long connection: the card is sent after the reply, the card is updated within the callback after submission, and the execution result is sent into the group; clarification card task numbers carry the conversation and button reference, and ordinary members cannot end a clarification; WeCom run sources are delivered by conversation ID and queued for sending over the long connection (recorded as conversation unavailable when conversations are not enabled); WeCom quoted text is recognized as an answer to a question.

| ID | Scenario | Steps and pass criteria | Status |
| --- | --- | --- | --- |
| E-01 | Confirmation card | Set the WeCom Bot to "网页确认" ("Web confirmation") and @-mention the Bot in a group to create a requirement: after the text summary a card appears with three dropdowns, "仓库" ("Repository"), "LOOP" and "提交后" ("After submitting"); switch the repository and LOOP, choose "确认并启动 LOOP" ("Confirm and start LOOP") and submit: the card greys out and locks, the group receives the execution result, and the requirement is bound to the chosen repository and LOOP and started | Not run |
| E-02 | Submission by others | Another member submits the same card: the group shows "只有发起人可以确认这份操作" ("Only the initiator can confirm this operation"), and nothing executes | Not run |
| E-03 | Progress back to the group | A run node started by E-01 fails or waits for handling: the group receives a card, and after another bound member clicks "重试" ("Retry") or "通过" ("Approve"), the card updates to the result; when the run completes the group receives "LOOP 已完成" ("LOOP completed") | Not run |
| E-04 | Clarification | @-mention the Bot in a group with "澄清 <需求编号>" ("Clarify <requirement number>"): question text and a card with buttons are received; answer, confirm and save as in L-02 to L-05 | Not run |

## 6. Outstanding items

1. **DingTalk proactive one-on-one chat permission**: the exact permission name and whether `robotCode` works with the Client ID were not reported from the real environment (Stage G record section 3).
2. **Waived items**: the waived items of R1 and R2 and the overall confirmation of Stage G have no item-level real evidence, and remain "Not run" or "Confirmed passed (not reported item by item)" as in the tables above.
3. **Multi-replica deployment**: native log cleanup requires `AGENTFLOW_ASSISTANT_SESSION_DIR` to be shared; otherwise other replicas record `missing` (manual section 9.2).
4. **CLIs without a registered log location**: Bot logs of engines such as OpenCode and Kimi Code are recorded as `unsupported` and need manual cleanup.
5. **CI items**: the Go coverage gate, real browser cases, secret scanning and e2e are executed by the PR's CI; CI results are authoritative.
6. **Personal login name in a commit message**: the message of commit `57adbf2` contains an employee login name; the file was corrected in `c9ea35e`; rewriting the commit message requires a force push and was not done.
