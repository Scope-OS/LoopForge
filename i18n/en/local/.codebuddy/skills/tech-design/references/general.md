# General technical design template

## Design structure

```markdown
## 1. Context and goals

### 1.1 Context
[Describe the business context, the current problems or pain points, and why this design is needed]

### 1.2 Goals

**Core goals**:
- [Goal 1]
- [Goal 2]

**Non-goals (Out of Scope)**:
- [State clearly what this design does not solve, to avoid scope creep]

### 1.3 Glossary

| Term | Meaning |
|------|------|
| XXX | ... |

---

## 2. Current state analysis

### 2.1 Current approach/process
[Describe the current implementation or business process; a flowchart can help]

\`\`\`mermaid
flowchart LR
    A[Current state] --> B[...]
\`\`\`

### 2.2 Problems

| Problem | Impact | Priority |
|------|------|--------|
| Problem 1 | Description of impact | High/Medium/Low |

---

## 3. Design

### 3.1 Overview
[Describe the overall approach in 2-3 sentences]

### 3.2 Comparison of approaches (optional)

| Approach | Pros | Cons | Conclusion |
|------|------|------|------|
| Approach A (recommended) | ... | ... | ✅ Adopted |
| Approach B | ... | ... | ❌ Rejected |

**Why approach A was chosen**: [explain the basis for the decision]

### 3.3 Detailed design

#### 3.3.1 Overall flow

\`\`\`mermaid
flowchart TD
    A[Start] --> B[Step 1]
    B --> C{Condition}
    C -->|Yes| D[Handle A]
    C -->|No| E[Handle B]
    D --> F[End]
    E --> F
\`\`\`

#### 3.3.2 Core logic
[Describe the key business logic, algorithms or rules; use pseudocode or examples where needed]

#### 3.3.3 Data structures/models (if applicable)
[Describe the key data structures or model design]

#### 3.3.4 Key interfaces/protocols (if applicable)
[Describe the key interface definitions or communication protocols]

#### 3.3.5 Third-party dependencies (if applicable)

| Dependency | Purpose | Integration method |
|--------|------|---------|
| System/service A | Description of purpose | API/SDK/message queue |

---

## 4. Impact analysis

### 4.1 Modules/systems involved

| Module/system | Change type | Change description |
|---------|---------|---------|
| Module A | Add/Modify/Delete | Specific changes |

### 4.2 Compatibility

| Compatibility dimension | Conclusion | Notes |
|---------|------|------|
| Backward compatibility | Compatible/Incompatible | Notes |
| Data compatibility | Compatible/Needs migration | Notes |

---

## 5. Risks and mitigations

| Risk | Probability | Impact | Mitigation |
|------|------|------|---------|
| Risk 1 | High/Medium/Low | High/Medium/Low | Specific measures |

---

## 6. Test plan

| Test type | What is tested | Pass criteria |
|---------|---------|---------|
| Functional testing | Core functionality verification | All cases pass |
| Boundary testing | Abnormal input/boundary values | No crashes or exceptions |
| Performance testing (if needed) | Load test scenarios | Performance targets met |

---

## 7. Release plan

### 7.1 Release steps

1. [Step 1]
2. [Step 2]
3. [Step 3: verify]

### 7.2 Rollback plan
[Describe how to roll back quickly if problems occur after release]

### 7.3 Gradual rollout strategy (if needed)
[Describe the gradual rollout strategy: by percentage/user group/region, etc.]

---

## 8. Schedule

| Phase | Content | Duration | Owner |
|------|------|------|--------|
| Design review | Confirm the design | X days | TBD |
| Development | Implement features | X days | TBD |
| Testing | Functional/performance testing | X days | TBD |
| Release | Gradual/full rollout | X days | TBD |
| **Total** | | **X days** | |

---

## 9. Open issues

| Issue | Status | Owner | Deadline |
|------|------|--------|---------|
| Issue 1 | To discuss/Decided | TBD | - |
```

## Writing guidelines

- **Conclusion first**: put the core conclusion of each section at the front, details after
- **Use diagrams**: prefer Mermaid diagrams for complex flows, with text as support
- **Quantify**: quantify goals, risks and impact with numbers where possible; avoid vague statements
- **Make decisions explicit**: after comparing approaches, state clearly why one was chosen and record the basis for the decision
- **Out of Scope**: state clearly what is outside the scope of this design to prevent scope creep
- **Open issues**: record unresolved items explicitly so nothing is missed
- **Trim as needed**: sections that do not apply (such as third-party dependencies or the gradual rollout strategy) can simply be deleted rather than filled in for the sake of it
