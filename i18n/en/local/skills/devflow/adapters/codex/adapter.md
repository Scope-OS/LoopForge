# Codex adapter

Use when Codex provides `spawn_agent`, `send_message` and `wait_agent`.

1. Confirm that `devflow-clarify-requirements` is discoverable; if it is missing, stop and report, and do not invent a substitute interview.
2. REQUIREMENT runs `prepare --emit-prompt → start`; the main Agent invokes `devflow-clarify-requirements` and fills in the requirement report, then validates and runs `finish`. Do not create a requirement-analysis Agent.
3. For the other Agent stages in the route, first use `prepare --emit-prompt` to prepare and generate the prompt in one go, then create a brand-new generic Agent; the logical role is injected by the prompt, and the host does not need an Agent definition with the same name.
4. Register the real ID returned by `spawn_agent` with `assign --executor-type dynamic --dispatch-tool spawn_agent` and call `start`; wait for the hand-off, validate, then call `finish`. The coordinator must not write the artifacts on the stage's behalf.
5. Different stages use different IDs; retries of the same stage may reuse the original Agent. Do not use `devflow-code-reviewer` before REVIEW.

For a read-only retrieval helper, first generate a bounded prompt, then create it and register it with `helper --executor-type dynamic --dispatch-tool spawn_agent`.

When the collaboration tools are unavailable, report the limitation first; degrade to `single-context` only with explicit authorization.
