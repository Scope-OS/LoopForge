# Main Bot flow hand-off and delivery acceptance

> Historical design record: the old role-group collaboration, group roster, automatic follow-up, and the write entry for switching back to LOOP have been removed; do not start or operate anything based on this document. For the current implementation and environment selection, see [Conversation workspaces](conversation-workspaces.md).

In free collaboration, `waiting` means waiting for further instructions; it does not mean there is a human approval gate. Node execution finishing, verification results, and user acceptance are three independent facts.

- `runs_control_get` returns the current mode, the waiting reason, available actions, the nodes from which the original LOOP can continue, and the acceptance record.
- `runs_group_sop` accepts `{nodeId}`, archives the latest group-chat hand-off, and continues from the specified node of the original LOOP; existing files are not rolled back.
- `runs_group_complete` accepts `{reason}` and accepts the collaborative delivery based on the user's explicit acceptance, without re-running the LOOP. It keeps the actual node executions, tests that were not run or failed, and the group members' execution history, and completes the run, task, issue and operation job in the same transaction.
- `runs_group_sop_status` queries a background operation; `runs_group_sop_retry` retries an operation that has failed.

A job returned by an operation only means it has been accepted. The Bot should submit a short reply and end the current round; the background executes after the reply and the workspace save have finished. Do not wait for the job to complete in the same round. The current user message, initiator and generation are bound by the session gateway, and the model cannot forge them through parameters. Cancelled, replaced or unfinished replies cannot advance the flow; an explicit retry binds a new user message. Unattended scheduled tasks cannot call these three control write tools.

The acceptance record is stored in the run's `workflowSnapshot.groupCompletion` and includes the initiator, the basis, the source session/generation/message sequence number and the time; the requirement's operation history also records the initiator and the basis. Acceptance does not turn tests that were not run into passes, nor does it mean the MR has been merged.

Before deployment you can run `migrations/017_bot_sop_controls.sql` manually to add the operation type and message source columns to the original hand-off job table. The script does not create jobs or modify historical data; environments where AutoMigrate has already added the columns do not need to run it again.

Regression tests use an in-memory test database by default; set `AGENTFLOW_BOT_SOP_TEST_MYSQL_DSN` to verify, against a dedicated local Docker MySQL, the full tool calls, transactional closure, duplicate requests, explicit retry after cancellation, and hand-off timing. The test only accepts temporary databases at `127.0.0.1` with the `agentflow_handoff_jobs_test_` prefix, and needs neither production credentials nor model calls.
