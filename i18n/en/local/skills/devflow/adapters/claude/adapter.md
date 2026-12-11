# Claude Code adapter

Use only when the current Claude Code session actually provides the `Agent` tool. Custom subagents do not inherit the main session's history and cannot dispatch further subagents, so the coordinator must provide the complete stage prompt and handle all helper dispatching.

1. Run `python3 <SKILL_ROOT>/scripts/install_adapter.py --adapter claude --project-root . --refresh-managed` and confirm that `.claude/agents/` contains only the two DevFlow-managed executors and that `.claude/skills/` points to the same canonical Skill. Restart Claude Code after the top-level skills directory is created for the first time; you can also check the Agent definitions with `/agents`.
2. For medium/large, initialize with `--execution-mode isolated --host-adapter claude`.
3. REQUIREMENT runs `prepare --emit-prompt → start`; the main Agent invokes `/devflow-clarify-requirements` and fills in the requirement report, then runs `finish`. Starting a requirement-analysis subagent is forbidden.
4. For the other Agent stages in the route, after generating the prompt with `prepare --emit-prompt`, use the `Agent` tool to create a new subagent with `devflow-stage-executor`; explicitly request foreground execution, and if the host still moves it to the background, wait for the completion notification and do not `finish` early. Register the real ID with `assign --executor-type devflow-stage-executor --dispatch-tool agent`, then complete the lifecycle.
5. For read-only research, choose `devflow-research-helper` and register it with `helper --executor-type devflow-research-helper --dispatch-tool agent`. SUMMARY is executed by the main Agent and does not create a subagent.

Different stages must not reuse the same Agent ID. Do not rely on automatic delegation to guess the role, and do not let a stage subagent create helpers in a nested way.
