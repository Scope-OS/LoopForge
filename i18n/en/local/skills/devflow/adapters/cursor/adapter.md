# Cursor adapter

Use only when the current Cursor session actually provides `Task`. If `Task` is missing because of the Cursor version, model or team policy, stop and explain; do not mark the isolated state as executed.

1. Run `python3 <SKILL_ROOT>/scripts/install_adapter.py --adapter cursor --project-root . --refresh-managed` and confirm that `.cursor/agents/` contains only the two DevFlow-managed executors and that `.cursor/skills/` points to the same canonical Skill; if the current session has not discovered the new definitions, reopen the session.
2. For medium/large, initialize with `--execution-mode isolated --host-adapter cursor`.
3. REQUIREMENT runs `prepare --emit-prompt → start`; the main Agent invokes `devflow-clarify-requirements` and fills in the requirement report, then runs `finish`. Starting a requirement-analysis subagent is forbidden.
4. For the other Agent stages in the route, after generating the prompt with `prepare --emit-prompt`, create a new foreground subagent with `Task(subagent_type="devflow-stage-executor", prompt=<complete prompt>)`; do not let the stage executor dispatch further nested work. Register the real ID with `assign --executor-type devflow-stage-executor --dispatch-tool task`, then complete the lifecycle.
5. For read-only research, use `devflow-research-helper` and register it with `helper --executor-type devflow-research-helper --dispatch-tool task`. SUMMARY is executed by the main Agent and does not create a subagent.

Different stages must not reuse the same Task ID. When a Task returns asynchronously, use the host's waiting capability to obtain the final result before running `finish`.
