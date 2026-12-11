# R2 Acceptance Record: DingTalk Private Chat Closed Loop

Corresponds to Stage F of the proposal `docs/proposals/enterprise-im.md` and section 4A of the operations manual `docs/im-channels.md`. Status values: Passed, Failed, Not run, Blocked. All times are Beijing time.

## 1. Pinned acceptance commit

| Item | Value |
| --- | --- |
| Branch | `feature/enterprise-im` |
| Acceptance commit | `f9c94e07b87c4de8aaaa19e421cd8fd30f62b86e` |
| Build | `bash scripts/build-chatbot.sh && go build -o bin/agentflow ./cmd/agentflow` (Go 1.26.11, Node 22); Compose deployment works as before |
| Upgrade | No new database migration when upgrading from the R1 version: the new `tenantExpected` is stored in the configuration payload, and the session reply address uses the existing `reply_route` column, so simply replace the version |

Only documentation commits are appended after this commit. If code fixes are needed during acceptance, a new acceptance commit is produced and a row is appended to this table.

| Fix acceptance commit | Reason |
| --- | --- |
| `64e1619` | In real DingTalk the binding link would not open: Feishu and DingTalk messages are plain text, so the closing parenthesis of a Markdown link was picked up as part of the URL. Changed to put the link on its own line, and the binding page now extracts the token tolerantly |

## 2. Automated results (2026-11-18)

| Scope | Environment | Result |
| --- | --- | --- |
| DingTalk adapter unit tests: event mapping, credential validation, ping/ack/persistence timeouts, `disconnect`, heartbeat timeout and late frames, frames during shutdown, cancellation, reply classification, redirects forbidden | Local, `-race` run 3 times in a row | Passed |
| Service-layer closed loop: organization auto-confirmation, cross-organization discard, route encryption and clearing after reply, unknown results not automatically resent, session reply expiry | Local | Passed |
| Repo: expected-organization locking, conflict retention, correcting the CorpId, cannot be changed after locking, route ciphertext bound to the interaction | Local | Passed |
| HTTP: missing CorpId, failed credential validation is not saved, automatic execution forbidden, changing the CorpId after locking is rejected | Local | Passed |
| Full `go test ./...` | Local | Only the same environment-related failures as the baseline remain (the Unix socket path in `cmd/agentflow`, Docker in `internal/runtime`) |
| `internal/repo` MySQL integration cases | MySQL 8.4.13 | 362 passed; `TestMySQLReadsObserveExternalChangesWithoutReload` fails on the baseline as well |
| Feishu fault tests F1–F6 | MySQL 8.4.13 | Passed; the route-clearing change did not affect Feishu |
| DingTalk fault tests D1–D5 | MySQL 8.4.13 | Passed twice in a row, see section 3 |
| Frontend `webtest` | Node 22.23.5 | 209 passed, coverage 87.61% (threshold 85%) |
| `go vet`, `check-public.py`, dependency license inventory (92 modules), govulncheck | Local | Passed; the newly added DingTalk SDK has no vulnerabilities |

## 3. Fault tests (simulated DingTalk gateway + real MySQL 8.4 + real receiving process)

`internal/botinteraction/dingtalk_fault_mysql_test.go`. The parent process simulates DingTalk's access point, Stream frames and session Webhook, and also simulates the model. The receiver is a child process running production code; SIGKILL is used to simulate a crash.

| ID | Scenario | Result | Model runs | Webhook calls |
| --- | --- | --- | --- | --- |
| D1 | While the model is running, the same message is delivered with 3 frame IDs; it is also the first message | replied; all 3 acks are 200; organization auto-confirmed, `config_version` incremented | 1 | 1 |
| D2 | Database writes locked for 4 seconds | Ack 500 at 2.507 seconds; processed normally after redelivery | 1 | 1 |
| D3 | While the model is running the gateway stops answering pong, and 3 seconds later a late frame arrives on the old connection (the scenario that would crash the SDK) | The receiving process did not exit and reconnected automatically; the reply was sent normally, and new messages after reconnecting were also processed normally | 1 | 1 |
| D4 | The receiving process crashes after the reply request was sent but before the response came back | After a new process takes over it is recorded as `reply_unknown` and not automatically resent; after a manual resend it becomes generation 2 and is sent | 1 | 2 (the second is the manual resend) |
| D5 | Before the reply is generated, the session Webhook has less than 10 seconds of validity left | `reply_failed / route_expired`; the reply content is kept, the route is cleared, and the Webhook is not called | 1 | 0 |

## 4. R2 real-environment acceptance (item by item)

Real environment means a real DingTalk organization and pilot accounts. On 2026-11-19, after deploying `64e1619` on the staging instance, the acceptance owner completed the passed items below; the other items were not executed individually in the real environment. "Existing evidence" is results from automation or simulated environments and cannot replace real acceptance.

| ID | Scenario | Steps and pass criteria | Status | Existing evidence |
| --- | --- | --- | --- | --- |
| R2-01 | Credential validation | Save with a wrong Client Secret: `credential_invalid` is shown and nothing is saved; after entering the correct one, the save succeeds and the status is "企业待确认" ("Organization pending confirmation") | Passed (correct path) | HTTP tests |
| R2-02 | Organization auto-confirmation | Fill in the correct CorpId and have a pilot member send the first one-on-one message: the organization is auto-confirmed, **this message gets a normal reply**, and the connection is not interrupted | Passed | D1, service-layer tests |
| R2-03 | Organization conflict | Deliberately enter a wrong CorpId and send a message: the status is "企业冲突" ("Organization conflict") and only the "正在完成企业确认" ("Completing organization confirmation") notice is received; after correcting the CorpId and sending again, things return to normal | Not run | Repo tests |
| R2-04 | Two-phase binding | Same as R1-03: member B sending A's confirmation code fails; A sending it themselves succeeds | Passed (single-person path, after `64e1619`) | Binding tests (shared with Feishu) |
| R2-05 | Read-only queries | Query project status, LOOP progress and one's own to-dos; replies are all received in the original conversation | Not run | Read-only policy tests |
| R2-06 | Write requests | Ask to create a requirement: told to do it on the platform page; no new data on the platform | Not run | Read-only policy tests; R1-05 already passed in the real Feishu environment |
| R2-07 | Duplicate delivery | Send a message during a 4-second `FLUSH TABLES WITH READ LOCK` on the test database: only one reply is received and only one interaction is created | Not run | D1, D2 |
| R2-08 | Restart recovery | Restart the container while the model is processing: one reply saying "上一轮处理已中断" ("The previous round of processing was interrupted") is received; Stream reconnects automatically | Not run | D3, D4 |
| R2-09 | Session reply expiry | Record the real length of `sessionWebhookExpiredTime`; after expiry the record page shows the result as "会话回复授权已过期" ("Session reply authorization has expired") and it cannot be resent | Not run | D5 |
| R2-10 | Non-text and group chat | Sending an image gets the "只支持文字" ("Only text is supported") notice; @-mentioning the bot in a group gets no reply, and the connection's group message count increases | Not run | Service-layer tests |
| R2-11 | Revocation and unbinding | Same as R1-08 | Not run | Revocation tests |
| R2-12 | Regression | Feishu and WeCom Bots send and receive normally on the same version | Not run | F1–F6, full regression |

### Acceptance conclusion

On 2026-11-19 20:06, the acceptance owner confirmed R2 had no problems and work continued with Stage G; deployed version `feature/enterprise-im@64e1619`.

- Passed in the real environment: R2-01 (correct path), R2-02, R2-04 (single-person binding).
- The other items were not executed individually in the real environment and were waived by the acceptance owner; evidence is in the table above and the fault tests in section 3. Results of extra tests during the pilot are appended to this table and do not change this conclusion.
- Real-environment facts: the first one-on-one message auto-confirmed the organization, showing that `chatbotCorpId` matches the CorpId in the admin console; replies were delivered normally, showing that sessionWebhook is in the allow list (`oapi.dingtalk.com/robot/sendBySession`); whether `robotCode` equals the Client ID was not recorded. Stage G's proactive one-on-one chat sends using the Client ID, and DingTalk's error code is shown if the trial send fails.

**Facts to record in the real environment**:
- Whether the format of `chatbotCorpId` exactly matches the CorpId shown in the admin console, which decides whether R2-02 can auto-confirm;
- Whether the raw event contains `robotCode`, and whether it equals the Client ID;
- The domain and path of sessionWebhook. If it is not `oapi.dingtalk.com/robot/sendBySession`, messages are recorded as `untrusted_webhook` and discarded; report this back to me so the allow list can be adjusted.

## 5. Prerequisites for real acceptance

1. **DingTalk internal enterprise app**: enable the robot capability, choose Stream as the message receiving mode, and publish it to the pilot members. Provide the Client ID, Client Secret and organization CorpId; see manual section 4A.1 for configuration.
2. **Deployment**: deploy acceptance commit `f9c94e0` or a later documentation commit; the machine must be able to reach `api.dingtalk.com` and `oapi.dingtalk.com`. Stream is an outbound connection, so no inbound port needs to be opened.
3. **Pilot accounts**: two ordinary project members, each with their own personal model credentials configured.
