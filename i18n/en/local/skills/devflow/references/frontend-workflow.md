# Frontend workflow

1. Identify the framework, package manager, design system and real scripts from the manifests and lock files, going by the project's existing conventions.
2. Cover loading, empty, error, disabled, permission and async-race states; for interactive components, check keyboard operation, focus, semantics and the necessary accessible names.
3. Responsive changes state the key breakpoints, overflow, long text and touch behaviour; for tasks from a design file, also re-check the visual evidence per [design-implementation.md](design-implementation.md).
4. Choose component/DOM, routing or data-integration tests according to the project's existing capabilities and the risk. If the project already has E2E tests and the change affects their key user journeys, update them in step; if no E2E is configured, do not force it in. Reuse the project's existing type-check, lint, test and build commands.

The general workflow, batching, Git protection and reporting rules come from the core and stage rules; this profile does not repeat them.
