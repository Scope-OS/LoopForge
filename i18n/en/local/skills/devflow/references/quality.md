# Review, test and knowledge-capture rule entry point

The following files are the single source of truth for each stage's rules. `build_stage_prompt.py` injects them automatically according to the current stage; the coordinator does not need to copy or paraphrase them:

- REVIEW: [rules/stages/review.md](../rules/stages/review.md)
- TEST: [rules/stages/test.md](../rules/stages/test.md)
- KNOWLEDGE: [rules/stages/knowledge.md](../rules/stages/knowledge.md)

Profile checks for frontend, backend, Go, SQL and so on are layered on by [rules/manifest.json](../rules/manifest.json) according to the project and requirement evidence. When adding or adjusting quality rules, modify the rule sources above; do not maintain a duplicate copy in this file.
