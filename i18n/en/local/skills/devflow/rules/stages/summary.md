# SUMMARY stage rules

1. Summarize only stage artifacts and actual results that the state machine has verified; do not re-implement, patch upstream artifacts or create a summary sub-agent.
2. Explicitly list the delivery outcome, artifact paths, actual verification, items not run, remaining risks and blockers; do not declare overall completion if any required stage has not passed.
3. Do not rewrite planned items, inferences or a stage's self-reported claims as verified facts.
