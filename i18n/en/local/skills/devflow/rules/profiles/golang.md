# Go-specific rules

1. Treat the project's `go.mod`, existing code and project instructions as authoritative; do not upgrade the Go version or dependencies on your own initiative.
2. Use the project's existing formatting/static-analysis tooling on modified Go files; normally run at least `gofmt`, and use `goimports` according to its conventions only if the project already uses it.
3. Errors must be handled or deliberately returned; wrapped errors must preserve the cause chain. Release resources immediately after successful acquisition, and avoid unbounded `defer` inside loops.
4. When goroutines, channels, locks or context are involved, check cancellation, exit, races, leaks and ownership; run `go test` when relevant tests are feasible, and consider `-race` according to risk.
5. Follow the existing package boundaries, naming and test style; do not refactor unrelated code to satisfy generic preferences.
