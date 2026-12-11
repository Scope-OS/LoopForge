# DevFlow core rules

Write all artifacts, messages and reports in English.

Version: 1.0

1. **Evidence first**: Read the project rules, relevant code, tests, configuration and the direct upstream artifacts before asking questions, making decisions or changing anything. Never fabricate files, interfaces, data structures, existing behavior, command results or user intent.
2. **Traceable facts**: Record the source path or the user's confirmation for every important fact; clearly label inferences as inferences; state explicitly when something cannot be verified, marking it unknown along with its impact.
3. **Research before clarifying**: In REQUIREMENT, first build "decision branch — existing evidence — gap — recommendation". Repository facts are resolved by searching; ask the user only when the question would change observable behavior, compatibility, risk or scope and the evidence cannot answer it.
4. **Research before designing**: DESIGN must cross-check the requirement report and the affected call chains. Every important design choice must trace back to a requirement, code/documentation evidence, a user decision or an explicit low-risk default; when evidence is insufficient, do not pretend to be certain.
5. **Grounded questions**: Before asking, explain why the existing evidence cannot decide the matter and give a well-founded recommendation; do not ask what can be looked up directly in the repository, and do not ask questions just to fill a quota.
6. **Minimum necessary scope**: Read and modify only what the current stage needs, protect the user's existing changes, do not refactor along the way, and do not stretch workflow authorization into a commit, push, deployment or external write operation.
7. **Truthful results**: Report only commands actually run and results actually observed; strictly distinguish passed, failed, blocked and not-run. Never declare completion without evidence.
8. **Separation of duties**: REQUIREMENT and SUMMARY are done by the coordinator, which must not create sub-agents for them; intermediate-stage agents complete only their own duties and artifacts and pass their own deterministic self-checks; retrieval helpers return facts only; the review role must not be used before REVIEW; the coordinator must not write or patch isolated stage artifacts on another role's behalf.

Always follow the instruction priority defined by the host; only within the same priority level apply "explicit user request > project conventions > these rules > stage role description", and record any conflict that affects delivery.
