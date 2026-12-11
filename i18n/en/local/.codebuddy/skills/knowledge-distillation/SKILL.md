---
name: knowledge-distillation
description: General knowledge capture capability - provides a standardized methodology for distilling reusable experience, lessons and patterns from the project delivery process, covering information gathering, concise distillation and structured output. Not tied to any specific workflow or storage method. Use this skill when the user says "help me capture knowledge", "summarize the lessons from this requirement", "write down the pitfalls", "capture the technical decisions from this one" or "do a retrospective".
---

# General knowledge capture capability

Provides a standardized knowledge capture methodology that helps systematically distill reusable experience, lessons and patterns from the delivery of a project/requirement. This skill focuses on **the knowledge distillation method itself** and is not tied to any specific storage location, project management tool or workflow.

---

## When to use

- After a requirement/project is delivered, to distill reusable knowledge
- After solving a hard technical problem, to record key decisions and pitfalls
- After reworking code, to capture reusable rework patterns
- In periodic reviews, to organize the team's knowledge assets

---

## Core flow

### Step 1: Gather information

Review the artifacts and records of each stage of the delivery and extract the information worth capturing:

| Information source | What to look for |
|---------|---------|
| Requirement analysis artifacts | Key decisions in understanding the requirement, ambiguities clarified, boundary conditions identified |
| Technical design artifacts | Reasons for architecture decisions, why one approach was chosen over another, technology selection considerations |
| Code implementation artifacts | Pitfalls hit during implementation, key rework patterns, clever solutions |
| Test artifacts | Defect patterns found, error-prone scenarios, how effective the test methods were |
| Audit/review records | Reasons work was sent back, what was revised, key issues raised in review |
| Communication records | Key context added by users/stakeholders |

### Step 2: Filter and distill

Filter and refine the raw information gathered; every knowledge item must meet the following standards:

| Standard | Requirement | Counter-example |
|------|------|------|
| **Reusable** | Useful as a reference for similar future scenarios | "The deadline for this requirement is X" |
| **Specific** | Includes concrete context such as module names, function names and technical terms | "Some module has a pitfall to watch out for" |
| **Conclusion-first** | States the conclusion and practice directly; does not record the discussion process | "After 3 rounds of discussion we finally decided..." |
| **Concise** | 1-3 sentences per item, straight to the point | Large blocks copied and pasted from the original artifacts |

### Step 3: Categorize

Organize the distilled knowledge items by category:

| Category | Scope | Example |
|------|---------|------|
| **Business knowledge** | Business rules, module responsibilities, data flow | "The Y column of table X is written by an external program and is outside this system's control" |
| **Technical decisions** | Architecture choices, trade-offs between approaches and their reasons | "Chose the sequence-table approach over the Redis approach because atomic operations inside a transaction are needed" |
| **Rework patterns** | Reusable code rework paradigms | "Generic function design: accept table_name/id_column parameters to support multiple business types" |
| **Pitfalls** | Error-prone points, traps, things to watch out for | "UTF-8 special characters must not be used in GBK-encoded files, otherwise compilation fails" |
| **Process improvements** | Suggestions for improving the workflow | "Review criteria should add check item X; missing it this time caused rework" |

### Step 4: Structured output

Output the knowledge capture result using the template below and write it to the file path the user specified. If the user did not specify a path, ask where to save it.

---

## Knowledge capture output template

```markdown
## {requirement/project identifier} - {title} ({date})

### Business knowledge
- {Business rules, module responsibilities, data flow, etc. distilled from the requirement analysis}

### Technical decisions
- {Reasons for architecture choices, trade-offs, why A was chosen over B}

### Rework patterns
- {Reusable patterns/paradigms summarized from the code rework}

### Pitfalls
- {Pitfalls, error-prone points and things to watch out for hit during implementation/testing}

### Process improvements
- {Improvement points found while running the workflow this time}
```

> If a category has nothing worth capturing, it can be omitted.
> If this delivery as a whole produced no new knowledge (e.g. a simple configuration change), output a brief record saying so.

---

## Writing rules

1. **Append, never overwrite**: each capture appends a new section; never modify or delete existing entries
2. **Idempotent and safe**: when the same requirement/project is captured more than once, check whether its section already exists to avoid duplicates
3. **Versioned**: capture artifacts should be put under version control so they are traceable

---

## Knowledge quality self-check

After capturing, check the following points:

- [ ] Does every knowledge item meet the four standards "reusable, specific, conclusion-first, concise"?
- [ ] Were any important decision rationales or pitfalls missed?
- [ ] Are the knowledge items categorized correctly?
- [ ] Is there enough context for someone unfamiliar with this requirement to understand it?
- [ ] Are there large blocks copied and pasted from the original artifacts? (They should be distilled into concise conclusions)

---

## Key principles

1. **Quality over quantity**: capture only knowledge with real reuse value; do not pad for the sake of filling
2. **Be specific**: include concrete technical terms, module names and function names so the knowledge is actionable
3. **Conclusions first**: give the conclusion and best practice directly; do not record lengthy discussions
4. **Keep accumulating**: append after every delivery to build up the team's knowledge assets step by step
5. **Searchable**: use clear headings and categories so the knowledge is easy to find and cite later
