# SQL and data-change rules

1. Value parameters must be parameterized; dynamic table names, column names and sort fields must use an explicit allowlist; never concatenate untrusted input directly.
2. Check indexes, N+1 queries, unbounded reads, deep pagination and lock scope against real query patterns; do not apply generic thresholds detached from project evidence, such as "a fixed number of indexes".
3. Keep transaction scope minimal, and make commit, rollback, timeout and retry-on-failure semantics explicit; external calls inside a transaction or cross-resource consistency must have their risks stated.
4. Migrations must account for forward compatibility, existing data, repeated execution, old and new versions coexisting during gradual rollout, and an executable rollback; destructive operations require an explicit risk and recovery plan.
5. Review and tests must cover constraints, null values, duplicate data, concurrent writes, failure rollback and sensitive-data handling; draw conclusions only from the actual schema, queries and execution evidence.
