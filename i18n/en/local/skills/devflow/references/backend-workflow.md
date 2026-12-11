# Backend workflow

1. Identify the service entry points, API/event contracts, data stores, migration tooling, callers and observability conventions, going by the project's existing implementation.
2. When an HTTP API is added, changed or removed, you must generate this task's API documentation from `templates/api-docs.md`: for IMPLEMENT it is always `03-code/api-docs.md`, for SOLO always `01-solo/api-docs.md`. The document covers routes, methods, permissions, requests, responses, errors and compatibility, and follows the actual code.
3. For data changes, check constraints, transactions, indexes, existing data, coexistence of old and new versions, and an executable rollback; for concurrent paths, check races, cancellation, resource release and duplicate requests.
4. Tests reuse the project's existing layers first: unit logic, and integration/contract tests at real dependency boundaries. If the project already has API/async-pipeline E2E tests and this change falls within their coverage, you must add or update them; if none are configured, do not force them in. Handler unit tests alone cannot replace the project's existing persistence, queue or cross-service tests.

The general workflow, batching, Git protection and reporting rules come from the core and stage rules; this profile does not repeat them.
