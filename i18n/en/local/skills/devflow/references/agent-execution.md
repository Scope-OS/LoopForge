# Execution context model

## Required topology

medium/large uses `isolated` by default: REQUIREMENT is completed by the coordinating context; DESIGN, IMPLEMENT, REVIEW and TEST each create a new independent execution context on demand. After TEST, a knowledge-value gate runs first, and a KNOWLEDGE Agent is created only when there is new reusable knowledge; SUMMARY is completed by the coordinator. The coordinator must not produce intermediate isolated stage artifacts itself, and the same Agent must not take on several stages in succession. small uses `single-context` by default.

| Stage | Required role | Responsibility boundary |
|---|---|---|
| REQUIREMENT | `devflow-requirement-owner` | The coordinator researches the necessary evidence, invokes `$devflow-clarify-requirements` to complete the interaction and writes the requirement report; no stage Agent is created |
| DESIGN | `devflow-architect` | Designs the approach and plan from the requirement report |
| IMPLEMENT | `devflow-developer` | Implements only the changes in the plan and writes the change report |
| REVIEW | `devflow-code-reviewer` | Reviews only the completed implementation and the actual diff |
| TEST | `devflow-test-engineer` | Independently adds the necessary tests and runs risk-tiered validation; writes only tests, does not change production code |
| KNOWLEDGE | `devflow-knowledge-engineer` | Conditional: distills new knowledge that is reusable across tasks from the final evidence |
| SUMMARY | `devflow-summarizer` | The coordinator takes on this logical role, summarizes the verified artifacts and completes the final gate; no leader/summarizer Agent is created |

The names in the table are the workflow's logical roles; the host does not need Agent definitions with the same names. The REQUIREMENT logical role is bound to the coordinator; adapters should use a small number of generic host executors and inject the logical role into the other stages through `build_stage_prompt.py`. DESIGN and the later stages must still create brand-new instances on demand; roles for stages not yet entered are not pre-created at initialization. CodeBuddy instances must be independent members with `team_name` in the same workflow Team; plain task subagents must not be used.

Coordinator stages run: `prepare --emit-prompt` → `start` → the coordinator fills in the artifact → `finish`. Other isolated stages run: `prepare --emit-prompt` → create an Agent through the adapter → `assign` with the host's real ID and executor type → `start` → wait for the artifacts → `finish`. Stage Agents must first run the self-check commands in the prompt and fix their artifacts themselves; template or formatting fixes must not be handed to the coordinator. Do not hand-write, guess or reuse IDs across stages.

medium/large may use `single-context` only when the host explicitly does not support independent Agents; initialization must provide a concrete `--fallback-reason` and tell the user that isolation has been degraded; do not degrade silently. IMPLEMENT runs at most 3 tasks in parallel whose file sets do not overlap; when there are shared files, ordering dependencies or migration dependencies, run them serially.

## Retrieval helpers

Stage executors or the coordinator may start helper Agents for bounded read-only research, but they may be registered only as:

- `devflow-code-explorer`: locates code, call chains, data structures, APIs and tests; gives no review conclusions, does not modify code, does not write the stage's main artifacts.
- `devflow-knowledge-retriever`: retrieves project documentation, historical decisions and the knowledge base; does not modify code, does not write the stage's main artifacts.

Create a new instance with the adapter's generic read-only executor and register it with `devflow-code-explorer` or `devflow-knowledge-retriever` as the audit role; do not copy a host definition for each logical helper, and do not substitute a stage role.

Do not start a helper for a simple `rg`, a single-file read, or a question the current Agent can already answer. When a large amount of retrieval context needs to be isolated, first merge the related questions in the same scope into one helper; start a second one only when the two scopes truly do not overlap and parallelism helps. Use `scripts/build_helper_prompt.py --role ... --purpose ... [--scope ...]` to generate a prompt containing the scope and stop conditions. Using `devflow-code-reviewer` for any research before REVIEW is forbidden.

## Context hand-off

Upstream inputs are defined by the exact artifact list in `agents/manifest.json`. The prompt generator extracts only the sections the current role needs as a condensed hand-off, and downstream stages by default no longer open the full reports; SUMMARY receives only the final delivery, review, test and optional knowledge evidence. Pass only the code, diff or helper fact summaries the current stage needs in addition; do not pass the full conversation, full tool logs or irrelevant reasoning.

`executor_role`, `executor_type`, `executor_id`, `executor_topology`, `team_name` and `helpers` in `workflow-state.json` are the isolation audit evidence. When a field is missing, the logical role, host type or topology does not match, the Team name is inconsistent, or the same executor ID is reused across stages, the isolated state must not start or pass.
