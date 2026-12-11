# Stage G Acceptance Record: Proactive Notifications, DingTalk Expired-Reply Resend, WeCom Web Confirmation

Corresponds to sections 9 and 10 (Stage G) of the proposal `docs/proposals/enterprise-im.md`, and section 8 of the operations manual `docs/im-channels.md`. Status values: Passed, Failed, Not run, Blocked. All times are Beijing time.

## 1. Pinned acceptance commits

| Item | Value |
| --- | --- |
| Branch | `feature/enterprise-im` |
| Code commits | `32e8eea` (proactive notifications), `03f9541` (DingTalk expired-reply resend), `74bbc34` (WeCom web confirmation), `f86881a` (confirmation page embedded in the binary) |
| Acceptance commit | `f86881a`; only documentation commits are appended afterwards |
| Upgrade | No manual migration script; the incremental DDL at startup adds columns and creates `bot_pending_drafts`, see manual section 8.4 |

## 2. Automated results (2026-11-19)

| Scope | Environment | Result |
| --- | --- | --- |
| Feishu proactive send: open_id, `uuid` pass-through, rejection and missing target | Local, `-race` | Passed |
| DingTalk proactive send: token caching and re-fetch after rotation, 401 clears the cache, `invalidStaffIdList`, `flowControlledStaffIdList`, 429, 5xx, unrecognized responses, rejected credentials | Local, `-race` | Passed |
| Notification service: trial-send verification (an unknown result does not count as verified), the three LOOP notification types delivered with a notifications-only configuration, Feishu unknown results retried with the same key, DingTalk unknown results stop at `send_unknown`, re-claim after interruption (DingTalk does not resend, Feishu resends within the window), undelivered notifications keep no start time, sending stops and verification is cleared after unbinding, stale waiting notifications are not sent, manual confirmation and resend (new generation, new key), migrate or cancel when switching recipients | Local, `-race` | Passed |
| HTTP: unbound members cannot be selected, an unknown trial-send result is not saved, re-saving the same recipient does not trial-send again, pending notifications require an explicit choice, confirm receipt, the test button trial-sends again | Local | Passed |
| DingTalk expired reply switched to proactive one-on-one chat: unverified and different accounts rejected, new generation and new key, goes through PushSender instead of the Webhook, repeated clicks do not resend; availability flag and 409 at the HTTP layer | Local, `-race` | Passed |
| WeCom web confirmation: nothing executes before confirmation, others cannot view or confirm, cross-origin requests rejected, confirmation executes only once, repeated clicks return the current state, cancel, invalidated after permission revocation, unbinding and mode switch, DingTalk cannot choose web confirmation | Local, `-race` | Passed |
| Draft state machine: of 8 concurrent confirmations only 1 succeeds, an interrupted execution moves to pending reconciliation and cannot execute again, expiry, rejection after parameters are changed | Local SQLite; MariaDB | Passed |
| Stage G statement integration test `TestMySQLStageGPushAndDrafts` | MariaDB (local) | Passed |
| All MySQL cases in `internal/repo` | MariaDB (local) | New cases pass; `TestMySQLReadsObserveExternalChangesWithoutReload` fails the same way as the baseline; `TestMySQLAssistantParticipantProjectionReadOnly` uses `CAST(? AS JSON)`, which MariaDB does not support, unrelated to this stage's changes |
| MySQL 8.4 re-run | MySQL 8.4.13 (re-run 2026-11-20) | `TestMySQLStageGPushAndDrafts`, F1–F6, D1–D5 pass; across all MySQL cases in `internal/repo` only `TestMySQLReadsObserveExternalChangesWithoutReload` fails, the same as the baseline. Initially recording it as "Not run" was a mistake: the local MySQL 8.4 had not been cleaned up, see the [final test record](im-final-test-record.md) |
| `internal/httpapi`, `internal/notification`, `internal/botinteraction`, `internal/repo`, `internal/domain` | Local | Passed |
| Frontend `webtest` | Node 22.23.5 | 213 passed, coverage 87.63% (threshold 85%) |
| `go vet ./...`, `gofmt`, `check-public.py` | Local | Passed |

## 3. Real-environment acceptance (item by item)

Real environment means a real Feishu tenant, DingTalk organization and WeCom Bot. "Existing evidence" is automated results and cannot replace real acceptance.

### Acceptance conclusion

On 2026-11-20 00:24, the acceptance owner confirmed on the staging instance that Stage G acceptance had no problems, and work continued with Stage H. Deployed version `feature/enterprise-im@f86881a` (followed only by documentation commits).

The acceptance owner did not report the actual result of each scenario individually, so the statuses in the table below are recorded as "Confirmed passed (not reported item by item)", meaning the acceptance owner confirmed as a whole; it does not mean each item has its own evidence. Item-level results added during the pilot (for example the exact name of the permission needed for DingTalk proactive one-on-one chat, and whether `robotCode` works with the Client ID) are appended to this table and do not change this conclusion.

| ID | Scenario | Steps and pass criteria | Status | Existing evidence |
| --- | --- | --- | --- | --- |
| G-01 | Feishu trial send | Bound member → refresh at step ③ → trial-send and save: the member receives the trial message and the page shows "试发成功" ("Trial send succeeded") | Confirmed passed (not reported item by item) | Notification service, HTTP tests |
| G-02 | DingTalk trial send | Same as G-01. Record: whether extra permissions must be enabled, the permission name, whether `robotCode` works with the Client ID | Confirmed passed (not reported item by item) | DingTalk proactive send unit tests |
| G-03 | Three LOOP notification types | Turn off "启用对话" ("Enable conversations") and run a LOOP bound to this Bot: waiting, failed and completed notifications are all delivered by one-on-one chat, and the send record is "已发送" ("Sent") | Confirmed passed (not reported item by item) | Notification service tests |
| G-04 | Stale waiting notification | While a waiting notification is queued, handle that node on the platform: the notification is not sent and is recorded as "已过期" ("Expired") | Confirmed passed (not reported item by item) | Notification service tests |
| G-05 | Unbind linkage | The recipient sends `/unbind`, then a notification is triggered: recorded as "会话不可用" ("Conversation unavailable"); step ③ shows that a new trial send is required | Confirmed passed (not reported item by item) | Notification service tests |
| G-06 | Switching recipients | Switch recipients while notifications are pending: a choice to redirect or cancel appears, and the result is written to the send record | Confirmed passed (not reported item by item) | HTTP, frontend tests |
| G-07 | DingTalk expired-reply resend | After the session Webhook expires, click "改用主动单聊发送" ("Send via proactive one-on-one chat instead") in the conversation record: the original sender receives the saved reply and the record shows it as replied | Confirmed passed (not reported item by item) | Service layer, HTTP tests |
| G-08 | WeCom web confirmation | Set "执行权限" ("Execution permission") to "网页确认" ("Web confirmation") and ask in WeCom to create a requirement: a summary and link are received; after the person themselves opens and confirms, the requirement is created only once; clicking again only shows the result | Confirmed passed (not reported item by item) | HTTP, page tests |
| G-09 | Web confirmation invalidation | Another account opening the link sees no content; after unbinding the original link shows as invalidated | Confirmed passed (not reported item by item) | HTTP tests |
| G-10 | Regression | Existing WeCom Bot receiving sessions, test notifications and cards work as before; Feishu and DingTalk conversations work as before | Confirmed passed (not reported item by item) | Full regression |

## 4. Prerequisites for real acceptance

1. Deploy `f86881a` or a later documentation commit; `AGENTFLOW_PUBLIC_URL` must be reachable from the pilot members' browsers (web confirmation links depend on it).
2. The Feishu app has "以应用的身份发消息" ("Send messages as the app") enabled; the DingTalk app has the permission for the robot to send one-on-one chat messages enabled (see manual section 4A.1).
3. At least one member who has completed binding in one-on-one chat with the Feishu and DingTalk Bots; one WeCom Bot and one bound member.
