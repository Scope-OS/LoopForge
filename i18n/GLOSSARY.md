# Glossary

Recurring terms and the English to use. **Matched by** says which code compares the text: there, use the English form exactly (it is one of the aliases the validator already accepts, or a form the English build's bilingual matchers accept).

## Artifact section headings

Source: `content_concepts` in `local/skills/devflow/templates/manifest.json` (validated by `validate_artifacts.py`), and the hand-off headings in `build_stage_prompt.py` `HANDOFF_HEADINGS`. Use the first English alias as the heading.

| Chinese | English heading | Other accepted aliases | Matched by |
|---|---|---|---|
| 范围 | Scope |  | validate_artifacts, HANDOFF_HEADINGS |
| 计划 | Plan |  | validate_artifacts, HANDOFF_HEADINGS |
| 变更 | Changes |  | validate_artifacts, HANDOFF_HEADINGS |
| 自审 | Self review |  | validate_artifacts, HANDOFF_HEADINGS |
| 测试 | Tests |  | validate_artifacts, HANDOFF_HEADINGS |
| API 接口文档 | API documentation |  | validate_artifacts, HANDOFF_HEADINGS |
| 剩余风险 | Remaining risks |  | validate_artifacts, HANDOFF_HEADINGS |
| 目标与背景 | Outcome and context |  | validate_artifacts, HANDOFF_HEADINGS |
| 排除项 | Out of scope |  | validate_artifacts, HANDOFF_HEADINGS |
| 决策与理由 | Decisions and rationale |  | validate_artifacts, HANDOFF_HEADINGS |
| 验收标准 | Acceptance criteria |  | validate_artifacts, HANDOFF_HEADINGS |
| 假设与证据 | Assumptions and evidence |  | validate_artifacts, HANDOFF_HEADINGS |
| 未决问题 | Open questions |  | validate_artifacts, HANDOFF_HEADINGS |
| 背景与目标 | Context |  | validate_artifacts, HANDOFF_HEADINGS |
| 证据与约束 | Evidence and constraints |  | validate_artifacts, HANDOFF_HEADINGS |
| 方案 | Approach |  | validate_artifacts, HANDOFF_HEADINGS |
| 影响范围 | Impact |  | validate_artifacts, HANDOFF_HEADINGS |
| 风险与对策 | Risks |  | validate_artifacts, HANDOFF_HEADINGS |
| 回滚方案 | Rollback |  | validate_artifacts, HANDOFF_HEADINGS |
| 目标与完成定义 | Purpose |  | validate_artifacts, HANDOFF_HEADINGS |
| 上下文与范围 | Context and scope |  | validate_artifacts, HANDOFF_HEADINGS |
| 执行任务 | Tasks |  | validate_artifacts, HANDOFF_HEADINGS |
| 验证与验收 | Validation and acceptance |  | validate_artifacts, HANDOFF_HEADINGS |
| 风险、恢复与回滚 | Risks and recovery |  | validate_artifacts, HANDOFF_HEADINGS |
| 设计来源与目标 | Source and goals |  | validate_artifacts, HANDOFF_HEADINGS |
| 页面结构 | Structure |  | validate_artifacts, HANDOFF_HEADINGS |
| 响应式与状态 | Responsive |  | validate_artifacts, HANDOFF_HEADINGS |
| 验收视口 | Viewports |  | validate_artifacts, HANDOFF_HEADINGS |
| 组件清单 | Components |  | validate_artifacts, HANDOFF_HEADINGS |
| 复用策略 | Reuse |  | validate_artifacts, HANDOFF_HEADINGS |
| 视觉令牌 | Tokens |  | validate_artifacts, HANDOFF_HEADINGS |
| 资源 | Assets |  | validate_artifacts, HANDOFF_HEADINGS |
| 变更摘要 | Summary |  | validate_artifacts, HANDOFF_HEADINGS |
| 修改文件 | Files changed |  | validate_artifacts, HANDOFF_HEADINGS |
| 验证结果 | Validation |  | validate_artifacts, HANDOFF_HEADINGS |
| 计划偏差 | Deviations |  | validate_artifacts, HANDOFF_HEADINGS |
| 审查结论 | Verdict |  | validate_artifacts, HANDOFF_HEADINGS |
| 问题清单 | Findings |  | validate_artifacts, HANDOFF_HEADINGS |
| 严重级别 | Severity | priority | validate_artifacts, HANDOFF_HEADINGS |
| 证据 | Evidence |  | validate_artifacts, HANDOFF_HEADINGS |
| 测试范围 | Scope |  | validate_artifacts, HANDOFF_HEADINGS |
| 项目测试能力 | Test capabilities |  | validate_artifacts, HANDOFF_HEADINGS |
| 风险与覆盖矩阵 | Coverage matrix | test matrix | validate_artifacts, HANDOFF_HEADINGS |
| 测试命令 | Commands |  | validate_artifacts, HANDOFF_HEADINGS |
| 测试结果 | Results |  | validate_artifacts, HANDOFF_HEADINGS |
| 未运行项与剩余风险 | Not run | remaining risks | validate_artifacts, HANDOFF_HEADINGS |
| 事实 | Facts |  | validate_artifacts, HANDOFF_HEADINGS |
| 决策 | Decisions |  | validate_artifacts, HANDOFF_HEADINGS |
| 经验 | Lessons |  | validate_artifacts, HANDOFF_HEADINGS |
| 来源 | Sources |  | validate_artifacts, HANDOFF_HEADINGS |
| 交付结果 | Outcome |  | validate_artifacts, HANDOFF_HEADINGS |
| 产物 | Artifacts |  | validate_artifacts, HANDOFF_HEADINGS |
| 验证 | Validation |  | validate_artifacts, HANDOFF_HEADINGS |

Heading matching is case-insensitive and ignores numbering and punctuation, so `## 2. Scope` matches `scope`.

## Execution plan markers

Matched by `validate_plan.py` (bilingual in the English build).

| Chinese | English |
|---|---|
| `### 任务 <ID>：<名称>` | `### Task <ID>: <name>` |
| `- 目标文件：` | `- Target file: ` |
| `- 状态：` | `- Status: ` |

## Review verdict words

Matched by `validate_artifacts.py` (already bilingual upstream): use `pass` / `approved` / `no blockers`, or `fail` / `changes requested` / `not approved`; for no API changes write `no API changes`.

## Roles and stages

| Role id (keep) | Stage (keep) | English name |
|---|---|---|
| devflow-solo-developer | SOLO | Solo developer |
| devflow-requirement-owner | REQUIREMENT | Requirement owner |
| devflow-architect | DESIGN | Architect |
| devflow-developer | IMPLEMENT | Developer |
| devflow-code-reviewer | REVIEW | Code reviewer |
| devflow-test-engineer | TEST | Test engineer |
| devflow-knowledge-engineer | KNOWLEDGE | Knowledge engineer |
| devflow-summarizer / leader | SUMMARY | Summarizer (leader in Classic) |
| devflow-code-explorer | helper | Code explorer |
| devflow-knowledge-retriever | helper | Knowledge retriever |

## Common terms

| Chinese | English |
|---|---|
| 需求 | requirement |
| 方案 / 技术方案 | design / technical design |
| 执行计划 | execution plan |
| 验收 | acceptance |
| 验收标准 | acceptance criteria |
| 门禁 | gate |
| 阶段 | stage |
| 产物 | artifact |
| 交接 / 移交 | hand-off |
| 沉淀 | capture (knowledge) |
| 宿主 | host |
| 回滚 | rollback |
| 越界变更 | out-of-scope change |
| 自审 | self-review |
| 阻断 | blocker |
| 兜底 | fallback |
