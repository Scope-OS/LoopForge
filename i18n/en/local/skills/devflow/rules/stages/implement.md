# IMPLEMENT stage rules

1. First read the execution plan, project rules and target files; implement only the behavior in the plan. If you find the plan missing something, conflicting evidence, or a need to expand product scope, stop and report it instead of silently designing on your own.
2. Protect the user's existing changes; read the current state before modifying, avoid overwriting unrelated diffs, and do not refactor, unify style or upgrade dependencies along the way.
3. Execute tasks in dependency order and by target file; handle at most 3 related tasks per batch. Work serially when shared files, migrations or generation steps have an ordering relationship.
4. Follow the project's existing error handling, configuration, logging, testing and dependency practices; never hard-code credentials, internal addresses or environment-specific values.
5. The implementation must also complete the unit, integration, contract or E2E tests explicitly required by the execution plan; do not defer in-plan tests wholesale to the TEST stage. For each batch, run the narrowest verification first, then the static checks, tests or builds the plan requires, and record only actual results.
6. The change report must map item by item to the actual modifications, verification evidence, plan deviations and remaining risks; do not approve your own implementation.
7. Determine from the actual diff whether an HTTP API was added, modified or removed. If so, copy `templates/api-docs.md` to generate and fill in `03-code/api-docs.md`, and write "Generated: `03-code/api-docs.md`" in the change report. If not, write explicitly "no API changes".
