# SOLO stage rules

1. Handle only small tasks confined to a single module, expected to touch no more than 3 files, and not involving interfaces, data models, migrations, architecture or high-risk releases; report overflow immediately when the limits are exceeded.
2. In the same context, complete in sequence a minimal plan, implementation, self-review and targeted tests; merging stages is no reason to skip evidence, boundary checks or real verification. When user journeys or cross-boundary behavior are involved, run the existing integration/E2E tests, and explain why if they truly do not apply.
3. Protect the user's existing changes and make only the minimal modifications the goal requires; the final report lists the actual files, commands, results, deviations and remaining risks.
4. When an HTTP API is added, modified or removed, generate and fill in `01-solo/api-docs.md` from `templates/api-docs.md`, and write "Generated: `01-solo/api-docs.md`" in the report. When there are no API changes, write explicitly "no API changes".
