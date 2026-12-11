# Design-file implementation

1. Collect the accessible design sources, the implementation scope, the target pages and the acceptance viewports.
2. Analyze the page hierarchy, components, layout, responsive rules, fonts, colors and assets before coding.
3. Prefer reusing the project's existing design system and components; keep the real copy, quantities and assets, and do not replace them with placeholder content.
4. Work in batches of "extract, specify, implement, numeric re-check, visual re-check", with at most 3 independently verifiable sections per batch.
5. After initializing with `--require-design-artifacts`, DESIGN's `prepare` automatically generates `overview.md` and `components.md` from `templates/`. Each `sections/*.md` is copied from the `templates/design-context-section.md` blueprint and then filled in; image/PDF visual evidence goes in `02-design/design-context/evidence/`. When done, run `scripts/validate_design_artifacts.py`.
6. When design data, assets or visual tools are unavailable, state what is missing; do not invent hidden structure from screenshots.
