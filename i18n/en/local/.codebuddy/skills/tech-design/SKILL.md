---
name: tech-design
description: General technical design writing skill. Automatically generates a complete, well-structured technical design Markdown document from the requirement input (a requirement analysis report or a verbal description). Use this skill when the user says "help me write a technical design", "produce a technical design document", "write a design doc" or "come up with a design for this requirement".
---

# Technical design writing skill

## Workflow

### Step 1: Parse the requirement input

Handle it according to the input type:

- **Requirement analysis report**: read the report file and extract the requirement background, features and constraints
- **Verbal description**: understand the user's description directly; if the information is not enough to write a design, ask for the following key information:
  - What is the core functionality?
  - Which systems/modules are involved?
  - Are there any special performance/security requirements?
  - What is the expected data volume?

### Step 2: Load the design template

Read the general technical design template: [references/general.md](references/general.md)

### Step 3: Write the technical design

Generate the technical design following the template's structure, noting that:

- Architecture diagrams, flowcharts and sequence diagrams are all drawn with Mermaid syntax
- Delete sections that do not apply (such as the gradual rollout strategy or third-party dependencies) rather than forcing content into them
- If a section lacks information, mark it "To be completed" and state what information is needed
- Estimates in the design (performance metrics, data volumes, etc.) must cite their source or the assumptions behind them

### Step 4: Save the document

Save the generated technical design as a Markdown file:

- If the user specified an output path, save it there
- If the user did not specify a path, ask where to save it
- Suggested file name: `tech-design-[requirement-name].md`

## Notes

- The design should be concrete and actionable; avoid vague descriptions
- Key technical decisions must explain "why this one, and why not that one"
- Prefer diagrams for complex designs, with text as support
