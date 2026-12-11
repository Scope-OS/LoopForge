#!/usr/bin/env python3
import argparse
import json
import shlex
from pathlib import Path
from typing import List

from agent_registry import ROLES, STAGE_ROLES, role_body
from rule_registry import applicable_rules, stage_rule
from template_registry import ARTIFACTS, required_artifacts
from validate_artifacts import find_section, sections


SKILL_ROOT = Path(__file__).resolve().parent.parent
RULES_PATH = SKILL_ROOT / "rules/core.md"
HANDOFF_HEADINGS = {
    "DESIGN": {
        "01-requirement/requirement-report.md": [
            "范围", "Scope", "排除项", "Out of scope", "决策与理由", "Decisions and rationale",
            "验收标准", "Acceptance criteria", "假设与证据", "Assumptions and evidence",
            "未决问题", "Open questions",
        ],
    },
    "IMPLEMENT": {
        "02-design/tech-design.md": [
            "方案", "Approach", "影响范围", "Impact", "风险与对策", "Risks", "回滚方案", "Rollback",
        ],
        "02-design/execution-plan.md": [
            "目标与完成定义", "Purpose", "上下文与范围", "Context and scope", "执行任务", "Tasks",
            "验证与验收", "Validation and acceptance", "风险、恢复与回滚", "Risks and recovery",
        ],
    },
    "REVIEW": {
        "01-requirement/requirement-report.md": [
            "范围", "Scope", "排除项", "Out of scope", "验收标准", "Acceptance criteria",
        ],
        "02-design/execution-plan.md": [
            "目标与完成定义", "Purpose", "执行任务", "Tasks", "验证与验收", "Validation and acceptance",
        ],
        "03-code/change-report.md": [
            "变更摘要", "Summary", "修改文件", "Files changed", "验证结果", "Validation",
            "计划偏差", "Deviations", "API 接口文档", "API documentation", "剩余风险", "Remaining risks",
        ],
    },
    "TEST": {
        "01-requirement/requirement-report.md": ["验收标准", "Acceptance criteria"],
        "02-design/execution-plan.md": ["验证与验收", "Validation and acceptance"],
        "03-code/review-report.md": ["审查结论", "Verdict", "问题清单", "Findings", "证据", "Evidence"],
    },
    "KNOWLEDGE": {
        "02-design/tech-design.md": ["方案", "Approach", "风险与对策", "Risks"],
        "03-code/review-report.md": ["问题清单", "Findings"],
        "04-test/test-report.md": [
            "项目测试能力", "Test capabilities", "风险与覆盖矩阵", "Coverage matrix",
            "测试结果", "Results", "未运行项与剩余风险", "Not run",
        ],
    },
    "SUMMARY": {
        "01-solo/solo-report.md": ["变更", "Changes", "测试", "Tests", "剩余风险", "Remaining risks"],
        "03-code/change-report.md": [
            "变更摘要", "Summary", "修改文件", "Files changed", "API 接口文档", "API documentation",
            "剩余风险", "Remaining risks",
        ],
        "03-code/review-report.md": ["审查结论", "Verdict", "问题清单", "Findings"],
        "04-test/test-report.md": [
            "风险与覆盖矩阵", "Coverage matrix", "测试结果", "Results", "未运行项与剩余风险", "Not run",
        ],
        "05-knowledge/knowledge-report.md": ["事实", "Facts", "决策", "Decisions"],
    },
}


def upstream_artifacts(state: dict, role: dict) -> List[str]:
    requested_artifacts = role.get("input_artifacts")
    if requested_artifacts is not None:
        available = set()
        for stage_state in state.get("stages", {}).values():
            if isinstance(stage_state, dict):
                available.update(stage_state.get("artifacts", []))
        return [relative for relative in requested_artifacts if relative in available]
    requested = role.get("input_stages", [])
    if requested == ["*"]:
        requested = [name for name in state.get("route", []) if name != role.get("stage")]
    result = []
    for stage_name in requested:
        stage = state.get("stages", {}).get(stage_name, {})
        for relative in stage.get("artifacts", []):
            if relative not in result:
                result.append(relative)
    return result


def compact_handoff(stage: str, artifact_root: Path, upstream: List[str]) -> List[str]:
    blocks = []
    selection = HANDOFF_HEADINGS.get(stage, {})
    for relative in upstream:
        path = artifact_root / relative
        headings = selection.get(relative, [])
        if not headings or not path.is_file():
            continue
        items = sections(path.read_text(encoding="utf-8"))
        selected = []
        for heading in headings:
            found = find_section(items, [heading])
            if found is not None and found[1].strip():
                selected.append(f"### {found[0]}\n\n{found[1].strip()}")
        if selected:
            blocks.append(f"## Source: `{relative}`\n\n" + "\n\n".join(selected))
    return blocks


def build_prompt(
    state: dict,
    stage: str,
    request: str,
    extra_inputs: List[Path],
    explicit_profiles: List[str] = None,
) -> str:
    role_id = STAGE_ROLES.get(stage)
    if role_id is None:
        raise ValueError(f"No registered role for stage: {stage}")
    role = ROLES[role_id]
    stage_state = state.get("stages", {}).get(stage, {})
    if not stage_state.get("prepared_at"):
        raise ValueError(f"Run workflow_state.py prepare --stage {stage} first")
    artifact_root = Path(state["artifacts_dir"])
    include_design = bool(state.get("requires_design_artifacts", False))
    outputs = required_artifacts(stage, include_design)
    upstream = upstream_artifacts(state, role)
    upstream_paths = [artifact_root / relative for relative in upstream]
    handoff = compact_handoff(stage, artifact_root, upstream)
    project_root = Path(state["project_root"])
    project_instructions = [
        project_root / name for name in ("AGENTS.md", "CLAUDE.md", ".cursorrules")
        if (project_root / name).is_file()
    ]
    lines = [
        f"# DevFlow stage task: {stage}",
        "",
        f"- Role: `{role_id}`",
        f"- Executor: `{role.get('execution', 'agent')}`",
        f"- Write access: `{role['access']}`",
        f"- Project root: `{state['project_root']}`",
        f"- State file: `{artifact_root / 'workflow-state.json'}`",
        f"- Artifact root: `{artifact_root}`",
    ]
    # Downstream stages use the approved upstream artifacts as their compact handoff.
    # The raw request still participates in profile selection, but repeating it in
    # every prompt wastes context and can conflict with later confirmed decisions.
    if request.strip() and not upstream:
        lines.extend(["", "## User goal", "", request.strip()])
    lines.extend(["", "## Mandatory rules", "", RULES_PATH.read_text(encoding="utf-8").strip()])
    lines.extend(["", "## Current stage rules", "", stage_rule(stage)])
    profile_rules = applicable_rules(
        state, stage, request, upstream_paths, explicit_profiles or []
    )
    if profile_rules:
        lines.extend(["", "## Automatically selected specialist rules", ""])
        for profile_id, title, body, reasons in profile_rules:
            lines.extend([
                f"### {title}", "",
                f"- Rule ID: `{profile_id}`",
                f"- Selected because: {'; '.join(reasons)}", "", body, "",
            ])
    lines.extend(["", "## Role boundaries", "", role_body(role_id)])
    if handoff:
        lines.extend([
            "", "## Compact upstream hand-off", "",
            "The content below was extracted deterministically by a script from the required sections of validated artifacts. Use it directly by default and do not re-read whole upstream reports; open a source file only if you find something missing or contradictory, or need to check a reference.", "",
            *handoff,
        ])
    lines.extend(["", "## Allowed inputs", ""])
    if upstream:
        lines.extend(
            f"- `{artifact_root / relative}` (read only if the compact hand-off is not enough)"
            for relative in upstream
        )
    lines.extend(f"- `{path}` (project instructions)" for path in project_instructions)
    lines.extend(f"- {item}" for item in role.get("workspace_evidence", []))
    for path in extra_inputs:
        lines.append(f"- `{path}`")
    if not upstream and not role.get("workspace_evidence") and not extra_inputs:
        lines.append("- The user goal, project rules, and the minimum project evidence needed to answer the current stage's questions")
    lines.extend(["", "## Required outputs", ""])
    for relative in outputs:
        spec = ARTIFACTS[relative]
        lines.append(
            f"- `{artifact_root / relative}` (template: `{SKILL_ROOT / 'templates' / spec['template']}`)"
        )
    lines.extend([
        "",
        "## Execution requirements",
        "",
        "1. Start from the compact hand-off; research only the points that still lack evidence, then make judgements or write artifacts.",
        "2. Fill in the templates `prepare` already generated directly, remove every `{{...}}` placeholder, and do not rebuild the layout.",
        "3. Keep key evidence, unknowns and actual validation results in the artifacts; do not modify the workflow state.",
        "4. `report` roles may write only the required outputs above, `read` roles must not write files, `write` roles may modify the business files in the plan; `test-write` may modify only tests, test fixtures and the test report above, never production code.",
        "5. Do not replace the Markdown task blocks in the templates with YAML, JSON or a structure of your own.",
        "6. When done, run the deterministic self-check below first; if it fails, the current executor fixes the artifacts and retries, rather than handing format fixes to the coordinator.",
    ])
    validation_command = [
        "python3",
        str(SKILL_ROOT / "scripts" / "validate_artifacts.py"),
        str(artifact_root),
    ]
    for relative in outputs:
        validation_command.extend(["--path", relative])
    lines.extend([
        "", "## Self-check before finishing", "", "```bash",
        " ".join(shlex.quote(item) for item in validation_command),
    ])
    if stage == "DESIGN":
        lines.append(
            " ".join(shlex.quote(item) for item in [
                "python3", str(SKILL_ROOT / "scripts" / "validate_plan.py"),
                str(artifact_root / "02-design/execution-plan.md"), "--require-pending",
            ])
        )
        if include_design:
            lines.append(
                " ".join(shlex.quote(item) for item in [
                    "python3", str(SKILL_ROOT / "scripts" / "validate_design_artifacts.py"),
                    str(artifact_root / "02-design/design-context"),
                ])
            )
    lines.extend([
        "```", "", "## Context and tool budget", "",
        "- Combine file discovery, searches and status checks that serve the same purpose; do not reopen full upstream documents when the compact hand-off already answers the question.",
        "- Keep only matching files, key results and failure evidence from tool output; do not pass back full logs, full diffs or the exploration process.",
        "- Stop widening the search once the evidence is enough for the current responsibility; independent verification in REVIEW/TEST is not limited by this.",
        "", "Once the self-check passes, report artifact paths, conclusions, evidence and blockers to the coordinator in at most 8 bullet points.",
    ])
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Build a deterministic DevFlow stage agent prompt")
    parser.add_argument("--state", type=Path, required=True)
    parser.add_argument("--stage", required=True)
    parser.add_argument("--request", default="")
    parser.add_argument("--input", type=Path, action="append", default=[])
    parser.add_argument(
        "--profile", action="append", default=[],
        help="Explicitly add a specialist rule; repeatable, e.g. backend, sql",
    )
    args = parser.parse_args()
    state = json.loads(args.state.read_text(encoding="utf-8"))
    if args.stage not in state.get("route", []):
        raise SystemExit("Stage is not in the current route")
    print(build_prompt(state, args.stage, args.request, args.input, args.profile), end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
