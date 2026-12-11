# R1 Acceptance Record: Feishu Private Chat Closed Loop

Corresponds to Stages A–E of the proposal `docs/proposals/enterprise-im.md` and the operations manual `docs/im-channels.md`. Status values: Passed, Failed, Not run, Blocked. All times are Beijing time.

## 1. Pinned acceptance commit

| Item | Value |
| --- | --- |
| Branch | `feature/enterprise-im` |
| Acceptance commit | `57c54503c0f25658a043128b00b8cdce1fd82db5` |
| Baseline | `origin/main@e89cda9` |
| Build | `bash scripts/build-chatbot.sh && go build -o bin/agentflow ./cmd/agentflow` (Go 1.26.11, Node 22) |

Only documentation commits are appended after this commit; you can check with `git diff 57c5450 HEAD --stat -- . ':!docs'`, whose output should be empty. If code fixes are needed during acceptance, a new acceptance commit is produced and a row is appended to this table.

## 2. Automated results (2026-11-18)

| Scope | Environment | Result |
| --- | --- | --- |
| Full `go test ./...` | Local | 28 packages pass. `cmd/agentflow` (Unix socket path too long) and `internal/runtime` (no Docker) fail the same way on the unmodified baseline |
| `go vet`, `check-public.py`, Go dependency license inventory | Local | Passed |
| `internal/repo` MySQL integration cases | MySQL 8.4.13 | 361 passed. `TestMySQLReadsObserveExternalChangesWithoutReload` fails, and fails on the baseline as well (analytics-related, unrelated to IM) |
| MySQL cases that need a dedicated database (6 groups) | MySQL 8.4.13 | 41 passed |
| 036/037 migration cases | MySQL 8.4.13, MariaDB 10.11 | Passed. The first run on 8.4 found that 037 violated `ONLY_FULL_GROUP_BY`; fixed in the acceptance commit |
| Feishu multi-process fault tests F1–F6 | MySQL 8.4.13 | Passed, see section 5 |
| Frontend `webtest` | Node 22.23.5, production build output | 208 passed, coverage 87.58% (threshold 85%). The acceptance commit did not change the frontend |
| Dependency vulnerability scan | govulncheck v1.9.0 | No vulnerabilities in new dependencies; one in `golang.org/x/crypto` already exists on the baseline and is not reachable |

## 3. Staging upgrade and rollback drill

Environment: MySQL 8.4.13 in a local sandbox (official Debian 12 package, default `sql_mode`). The old version is a binary built from `origin/main@e89cda9`; the new version is a binary built from the acceptance commit. Time 2026-11-18 15:28–15:33.

**Pre-upgrade data**: all written through the old version's API.

- 4 WeCom configurations:
  - conversation A, conversation C;
  - notification B1, B2, sharing the same Bot ID;
  - plus one duplicate enablement rejected by the old version (409).
- 4 bindings:
  - 1 normal;
  - 1 with a shared Bot ID;
  - 1 orphaned;
  - 1 incomplete.
- 4 interactions: one each of replied, reply failed, generated pending send, and executing.
- Backup: `mysqldump --single-transaction`, size 81 KB.

| Step (manual section 2) | Actual result |
| --- | --- |
| 3. Start the new version with `AGENTFLOW_BOT_WORKERS_ENABLED=false` | Logs say the worker is off; both connections are `offline` and not claimed; saving a configuration returns `503 bot_maintenance`; reading configurations works |
| 4. 036, executed twice | All 15 new columns are `present=1`. 4 `wecom` configurations, 2 receive placeholders, 0 not backfilled; 0 interactions missing a project. Both runs produce identical output |
| 5. 037, executed twice | The shared-Bot-ID binding and the orphaned binding are listed (1 each), left for manual handling; the 2 with unique ownership have `config_id` backfilled; `legacy_unmapped` lists 2. Both runs produce identical output |
| 6. `-credential-action` | First `status` shows `plaintext=4`, `reencrypt` rewrites 4; a second `reencrypt` skips 4; a final `status` shows `plaintext=0 kid_pre1=4`. All prefixes in the database are `lf1:pre1:`, and no plaintext can be found |
| 7. Restart with the worker enabled | Both receiving connections are claimed, `epoch=1`; credentials can be decrypted; executing interactions change to "上一轮处理已中断……" ("The previous round of processing was interrupted..."); generated replies pending send stay as they are; all 4 interactions have a project snapshot |
| Post-upgrade API | Old configurations read back show `credentialFormat=encrypted`, and the write policy is treated as auto-execute as in the old version; an old `configVersion` returns `409 config_changed`; a newly created WeCom Bot defaults to `readonly` with the Secret encrypted; enabling the same app again returns `409 receive_slot_taken`; DingTalk returns `409 channel_not_ready`; Feishu validates a fictitious App ID against the **real Feishu Open Platform**, returning `400 credential_invalid` (error code 10003), and the configuration is not saved; the pending-reconciliation list can be queried by project |
| Rollback A: run the old version directly on the migrated database | It starts, can read configurations and also claims connections; but the Secret is already ciphertext, so the old version cannot use it. **This rollback is not supported** |
| Rollback B: restore the backup, then start the old version | Row counts in the 4 tables match pre-upgrade, Secrets are plaintext, and the database has no new columns; the old version reads the 4 Bots normally and claims connections |

There are no real WeCom or Feishu callbacks locally, so the WeCom connection stayed at "重连中" ("Reconnecting") throughout. This is expected; real WeCom send/receive is to be verified in R1-12.

## 4. Behavior change test: natural-language answers

Baseline comparison: on `origin/main`, when the model answers a query in plain natural language without calling the terminal tool, the model is run 3 times and finally "助手未提交回复" ("The assistant did not submit a reply") is returned.

All 9 cases in `internal/httpapi/bot_natural_reply_test.go` pass:

| Case | Model runs | Result |
| --- | --- | --- |
| Natural-language answer (old WeCom, auto-execute) | 1 | Accepted |
| Natural-language answer (read-only) | 1 | Accepted |
| First round has only progress ("我先查询一下" ("Let me look that up first")), second round gives the answer | 2 | Second round's answer accepted |
| First round has empty output, second round gives the answer | 2 | Second round's answer accepted |
| Protocol JSON with a draft | 3 | Not accepted, fails |
| Protocol JSON without a draft, second round gives the answer | 2 | JSON not accepted, second round's answer accepted |
| CLI exits with failure (after outputting an answer) | 3 | Not accepted, fails |
| No output in all three runs | 3 | Fails |
| Answer contains personal credentials | 1 | Accepted, credentials replaced with `[redacted]` |

This test set found and fixed one problem: after the draft in a protocol JSON was filtered out during parsing, the remaining "将创建需求" ("Will create a requirement") used to be sent as the reply. Now only plain text is accepted.

## 5. Fault tests (simulated Feishu platform + real MySQL 8.4 + real receiving process)

`internal/botinteraction/feishu_fault_mysql_test.go`. The parent process simulates the Feishu Open Platform, including the long connection, protobuf frames, Message Reply and one-hour `uuid` deduplication, and also simulates the model. The receiver is a child process running production code, killed with SIGKILL to simulate a crash. After the fix it was run 2 times in total (the 2nd on the acceptance commit), with identical results.

| ID | Scenario | Interaction state | Model runs | Reply requests | User received | Other |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | While the model is running, the same message is delivered with 3 different event IDs | replied | 1 | 1 | 1 | All 3 deliveries acked with 200 |
| F2 | Database writes locked for 4 seconds (`FLUSH TABLES WITH READ LOCK`), exceeding the 3-second ack window | replied | 1 | 1 | 1 | Ack 500 at 2.501 seconds; redelivery acked 200. Before the fix this scenario got no ack at all and the test failed |
| F3 | Long connection drops while the model is running | replied | 1 | 1 | 1 | Reconnects automatically; new messages afterwards are processed normally |
| F4 | Receiving process crashes while the model is running | replied | 1 | 1 | 1 | Another process takes over after 46 seconds, `epoch=2`; sends an "interrupted" notice without re-running the model |
| F5 | Receiving process crashes after the reply request was delivered but before the response came back | replied | 1 | 2 (same `uuid`) | 1 | The new process retries with the original key; the platform deduplicates |
| F6 | Reply response lost (no response for 12 seconds) | replied | 1 | 2 (same `uuid`) | 1 | Retried with the original key after 5 seconds |

Final check: all 7 interactions are `replied`, with no leftover `sending` or `reply_unknown`.

## 6. R1 real-environment acceptance (item by item)

Real environment means a real Feishu tenant and pilot accounts. Real-environment deployment: the user's staging instance, `feature/enterprise-im@e148fe1`, completed around 2026-11-18 17:55. "Status" in the table below is filled in according to the real-environment pass criteria; "Existing evidence" is results obtained in drills or simulated environments and cannot replace real acceptance.

| ID | Status | Existing evidence | Still needed |
| --- | --- | --- | --- |
| R1-01 Credential validation | Passed | Error path: the real Feishu Open Platform returned 10003 → `credential_invalid`, not saved (section 3). Correct path: on 2026-11-18, after the user deployed `e148fe1` (Go code identical to `57c5450`), saving with the real app succeeded and the admin page health status was "消息权限可用" ("Message permissions available") (user screenshot) | — |
| R1-02 Organization confirmation | Passed | On 2026-11-18 the admin page showed the organization confirmed and the connection normal (user screenshot); the fixed notice before confirmation and no disconnect after confirmation were checked by the user, who confirmed "验证没问题" ("verification is fine") | — |
| R1-03 Two-phase binding | Not run (acceptance waived) | Single-person binding works end to end: a pilot member got a model reply after binding (R1-05). Cross-person confirmation rejection passes in tests; not reported in the real environment | Member B sends A's confirmation code in their own one-on-one chat; the result should be failure |
| R1-04 Read-only queries | Not run (acceptance waived) | A bound member got a normal natural-language reply (R1-05), so model credentials work; results for the three query types (status, LOOP progress, to-dos) not reported | Reply screenshots or interaction records for the three query types |
| R1-05 Write requests | Passed | On 2026-11-18 a request to "创建标题为 R1 写测试的需求" ("create a requirement titled R1 写测试 (R1 write test)") got a bot answer that read-only mode cannot create it and to create it on the platform page; the user confirmed the platform did not add that requirement. "Directly accept natural-language answers" (section 4) was also verified in the real environment | — |
| R1-06 Duplicate delivery | Not run (acceptance waived) | F1, F2 pass | Real platform redelivery |
| R1-07 Restart recovery | Not run (acceptance waived) | F4, F5, and staging step 7 pass | Staging instance |
| R1-08 Revocation and unbinding | Not run (acceptance waived) | Tests: revocation and unbinding take effect on the next round | Pilot member |
| R1-09 Non-text and group chat | Not run (acceptance waived) | Service-layer tests: images get a notice; group chats are counted then ignored | Feishu app |
| R1-10 Cross-organization | Not run (acceptance waived) | Service-layer tests: events from other organizations are discarded and recorded as `tenant_mismatch` | A second organization, or use the test organization's publishing scope instead |
| R1-11 Delivery unknown | Not run (acceptance waived) | F5, F6 pass; the 55-minute window boundary has a unit test | Egress network control on the staging instance |
| R1-12 WeCom regression | Not run (acceptance waived) | Unit tests pass; in staging the old Bot can be read, credentials can be decrypted and the connection can be claimed | A real existing WeCom Bot |
| R1-13 Upgrade migration | Passed (drill environment) | Section 3: 036/037 consistent across two runs, `plaintext=0`, rollback B passes | Run once more against the team's staging database per manual section 2 |

### Acceptance conclusion

On 2026-11-18 21:48, the acceptance owner confirmed **R1 acceptance passed**, deployed version `feature/enterprise-im@e148fe1` (Go code identical to acceptance commit `57c5450`).

- Passed in the real environment: R1-01, R1-02, R1-05.
- Passed in the drill environment: R1-13.
- The other items were not executed individually in the real environment and were waived by the acceptance owner; the evidence for the corresponding capabilities is the automated tests in the table above and the fault tests in section 5.
- If these items are tested later during the pilot, results are appended to this table and do not change this conclusion.

## 7. Prerequisites for real acceptance

1. **Feishu app**: a custom enterprise app with the bot capability enabled, subscribing to `im.message.receive_v1` over the long connection, with the permissions in section 4.1 of `docs/im-channels.md` enabled, published to the pilot members.
2. **Staging instance**:
   - deploy acceptance commit `57c5450`;
   - can reach `open.feishu.cn` (the long connection is outbound, so no inbound port is needed);
   - `AGENTFLOW_PUBLIC_URL` must open from the pilot members' browsers; the binding page depends on it;
   - configure `AGENTFLOW_CREDENTIAL_KEYS`;
   - use MySQL 8.4.
3. **Pilot accounts**: two ordinary project members, each with their own personal model credentials configured.
4. **WeCom regression**: a WeCom Bot already in use.
