export interface ReferenceTypeOption {
  type: "agent" | "skill" | "issue" | "sop" | "run" | "repository";
  label: string;
  hint: string;
}

export interface MentionReference {
  id?: string | null;
  name?: string | null;
}

export interface MentionSpan {
  start: number;
  end: number;
}

export interface MentionRange extends MentionSpan {
  query: string;
}

export interface InsertMentionResult {
  text: string;
  caret: number;
}

export const referenceTypes: ReadonlyArray<ReferenceTypeOption> = [
  { type: "agent", label: "角色", hint: "派给角色去做" },
  { type: "skill", label: "技能", hint: "用这个技能来做" },
  { type: "issue", label: "需求", hint: "查找需求与验收条件" },
  { type: "sop", label: "LOOP", hint: "引用工作流程" },
  { type: "run", label: "运行", hint: "查看任务执行情况" },
  { type: "repository", label: "仓库", hint: "添加代码仓库上下文" },
];

export function mentionAt(
  text: string,
  caret: number,
  references: ReadonlyArray<MentionReference> = [],
): MentionRange | null {
  const before = text.slice(0, caret);
  const match = before.match(/@([^@\n]*)$/);
  if (
    !match ||
    match.index === undefined ||
    /[a-z0-9_.+-]/i.test(before[match.index - 1] || "")
  )
    return null;
  if (references.some((ref) => match[1].startsWith((ref.name || ref.id) + " ")))
    return null;
  return { start: match.index, end: caret, query: match[1] };
}

export function insertMention(
  text: string,
  range: MentionSpan,
  reference: MentionReference,
): InsertMentionResult {
  const token = `@${reference.name || reference.id} `;
  return {
    text: text.slice(0, range.start) + token + text.slice(range.end),
    caret: range.start + token.length,
  };
}
