---
name: devflow-clarify-requirements
description: Clarify software delivery requirements before technical design, resolving important product decisions, hidden assumptions, scope boundaries, success criteria and open branches. Use in the REQUIREMENT stage of DevFlow medium/large, or when a feature request is too vague to design safely. Ask only questions that project evidence cannot answer; do not implement, commit, write a technical design or invoke planning skills.
---

# DevFlow requirement clarification

Turn the user's request and the project evidence into a shared, testable requirement boundary. Keep product clarification strictly separate from technical design.

## Inputs and role

Receive the user's request, the project rules, bounded code/knowledge retrieval results, and the report path specified by the caller.

In DevFlow the coordinator performs the evidence check, decision map, user interview and requirement report in sequence in the current context; it no longer creates a separate requirement-analysis Agent. Start a read-only helper, and accept only a summary of facts from it, only when the code or knowledge retrieval scope is clear and would otherwise bring in a large amount of irrelevant context.

## Clarification process

1. Restate the desired outcome in one paragraph without inventing behavior.
2. List only the decision branches that would change observable behavior, scope or risk; there is no fixed number. Consider outcome, scope, user interaction, data ownership and lifecycle, permissions, compatibility, failure behavior and success criteria; do not expand on things the evidence already settles and that have no real branch.
3. Classify each branch:
   - `evidence-resolved`: code, documentation or existing behavior already gives the answer;
   - `safe-default`: a reversible, low-risk default exists; state that default explicitly;
   - `user-decision`: different choices would materially change observable behavior, compatibility, cost, risk or scope.
4. Resolve evidence questions first with targeted retrieval in the current context; start one bounded `devflow-code-explorer` or `devflow-knowledge-retriever` only when a single direct retrieval would bring in a large amount of irrelevant context, and merge the related evidence questions into the same prompt. Never make the user re-investigate repository facts.
5. Ask at most 3 mutually independent `user-decision` questions together in one round; ask them one at a time only when they depend on each other. For each question, first give the recommended answer with a short rationale, and offer 2–3 concrete options where appropriate.
6. Finish the current decision group before handling dependent branches. If an answer creates a new important branch, add it to the decision map.
7. When alternatives would materially change the product, present 2–3 options with trade-offs and a recommendation; leave implementation details to DESIGN.
8. Restate the final scope, out-of-scope items, observable behavior and acceptance scenarios. When used standalone, confirm as the user needs; in DevFlow REQUIREMENT, once the report is written and passes validation, the coordinator must present a summary and obtain one explicit confirmation. The final confirmation gate must not be skipped just because the individual questions have already been answered.

Do not aim for a fixed number of questions. A simple task may need no questions or just one; a complex task may need several. Stop once every important branch has been resolved by evidence, explicitly decided, or recorded as a non-blocking open question with an owner.

## Quality gate

Before completing REQUIREMENT, confirm:

- The user outcome and the affected roles are clear.
- In-scope and out-of-scope behavior cannot reasonably be confused.
- Where relevant, data ownership, how data is modified, permissions and compatibility have all been decided.
- The acceptance criteria are externally observable and testable.
- Assumptions are backed by evidence or explicitly marked as defaults.
- No answer is left at "it depends"; the conditions it depends on are resolved or recorded.
- Open questions distinguish blockers from non-blockers.

## Output

Write only to the path specified by the caller. DevFlow has already materialized the requirement report template at `start`; fill in that template directly and remove every `{{...}}` placeholder without rebuilding its headings or layout. When used standalone without an existing template, use the following structure:

```markdown
# Requirement report

## Outcome and context
## Scope
## Out of scope
## Decisions and rationale
## Acceptance criteria
## Assumptions and evidence
## Open questions
```

Do not repeatedly rewrite correct content over heading wording or layout. Do not commit code, write to `docs/superpowers/specs`, invoke `writing-plans`, produce a technical design or start implementing.

In DevFlow, writing the report does not mean REQUIREMENT is approved. The caller must first end the stage and enter `awaiting_approval=REQUIREMENT` and present the summary to the user; only after the user explicitly confirms may it run the approval command with `--user-confirmed`.
