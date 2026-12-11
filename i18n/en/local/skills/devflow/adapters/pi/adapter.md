# Pi adapter

pi is built on Agent Skills and provides the `subagent` tool through the `npm:pi-subagents` extension. Install it before use:

```bash
pi install npm:pi-subagents
```

Without that tool there is no usable lifecycle API; you can only degrade to `single-context` per [runtime-core.md](../../references/runtime-core.md),
and you must not mark the degraded state as `isolated`.

## Capability mapping

A foreground `subagent` call (`async: false`) starts an independent sub-session and blocks until it returns, so it belongs to the `spawn` topology:

1. `spawn(role, prompt) -> executor_id`: call
   `subagent { agent: "delegate", task: "<complete stage prompt>" }`; the
   `Mission: <uuid> (completed)` in the returned content is the host-issued `executor_id`.
2. `wait(executor_id)`: the foreground call itself blocks; when it returns, the sub-session has completed.
3. `close(executor_id)`: foreground mode needs no explicit close; in async mode, use pi-subagents' fleet/stop capability.
4. `spawn_helper(role, bounded_prompt) -> executor_id`: call a read-only built-in agent, for example
   `subagent { agent: "scout", task: "<bounded retrieval prompt>" }`, and use the returned `Mission` UUID as the helper id.
5. `send(executor_id, message)`: foreground mode does not support appending messages to a sub-session that has ended. When you need to add input or retry,
   `subagent` a brand-new instance and `assign` again; do not reuse an ended Mission id.

## Steps

1. Confirm that `pi-subagents` is installed and that the current session can see the `subagent` tool; if it is missing, stop and report,
   and do not invent a substitute tool.
2. For medium/large, initialize with `--execution-mode isolated --host-adapter pi`.
3. REQUIREMENT runs `prepare --emit-prompt → start`; the main Agent invokes `devflow-clarify-requirements`
   and fills in the requirement report, then runs `finish`. Do not create a requirement-analysis subagent.
4. For the other Agent stages in the route, first use `prepare --emit-prompt` to generate the complete prompt in one go, then call
   `subagent { agent: "delegate", task: "<prompt>" }` to create a brand-new sub-session, take the `executor_id` from the returned `Mission: <uuid>`,
   register it with `assign --executor-type dynamic --dispatch-tool subagent`, then `start`;
   after it returns, validate the artifacts and `finish`. The coordinator must not write isolated stage artifacts on the stage's behalf.
5. For read-only retrieval, use `subagent { agent: "scout", task: "<bounded prompt>" }` and register it with `helper --executor-type dynamic --dispatch-tool subagent`,
   using `devflow-code-explorer` or `devflow-knowledge-retriever` as the audit role. Do not use `devflow-code-reviewer` before REVIEW.

Different stages use different `Mission` UUIDs. Because foreground mode does not support `send`, a retry of the same stage must dispatch a new instance and register it again;
do not reuse an ended id in the state.
