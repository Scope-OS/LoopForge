import { uiText } from "./display-copy.js";

export interface ReplyStatusInfo {
  state: string;
  label: string;
  icon?: string;
  busy?: boolean;
  dot?: boolean;
}

export interface SessionGenerationLike {
  sessionId?: string | null;
  status?: string | null;
}

export interface SessionStatusLike {
  id?: string;
  generationStatus?: string | null;
  shared?: boolean | null;
  runId?: string | null;
  runStatus?: string | null;
  runStatusLabel?: string | null;
  title?: string | null;
  displayTitle?: string | null;
  titleEdited?: boolean | null;
  parentSessionId?: string | null;
  sopName?: string | null;
}

export interface SessionReplyStatusOptions {
  generation?: SessionGenerationLike | null;
  busy?: boolean;
  approvalCount?: number;
}

export interface RunSessionStateInfo {
  state: string;
  label: string;
}

export interface SessionTooltipOptions {
  projectName?: string;
  replyLabel?: string;
}

const states: Record<string, ReplyStatusInfo> = {
  running: { state: "running", label: "正在回复", icon: "arc-spinner", busy: true },
  // An external write is paused until the speaker answers: a still clock, not
  // a spinner, because nothing is running while the turn waits for a person.
  waiting_approval: { state: "waiting_approval", label: "待审批", icon: "pending-approval" },
  // 回复结束不再画勾：侧栏只提示进行中、异常和待接话的状态，
  // 避免每行都挂一个表示“已回复”的对勾。
  completed: { state: "completed", label: "回复完成" },
  failed: { state: "failed", label: "回复失败", icon: "alert" },
  // 手动停止和回复完成一样是结束状态：侧栏不再挂停止方块，
  // 否则被停过的会话会一直留着一个像“还能再点一次”的停止图标。
  cancelled: { state: "cancelled", label: "已停止回复" },
  interrupted: { state: "interrupted", label: "回复已中断", icon: "warning" },
  idle: { state: "idle", label: "当前没有生成中的回复", icon: "chat" },
};

// A generation describes a model reply, never the completion of a project/task.
// Only the selected session supplies live generation/submission information.
// Pending external writes only count while a turn is still running: once it
// ends there is nothing left to approve.
export function sessionReplyStatus(
  session: SessionStatusLike,
  { generation, busy = false, approvalCount = 0 }: SessionReplyStatusOptions = {},
): ReplyStatusInfo {
  const matching = generation && (!generation.sessionId || generation.sessionId === session.id);
  const value = busy
    ? approvalCount > 0
      ? "waiting_approval"
      : "running"
    : (matching && generation.status) || session.generationStatus;
  const key = value === "canceled" ? "cancelled" : value;
  return (key && states[key]) || states.idle;
}

// A completed reply the reader has not opened yet carries a blue dot, as in
// Codex; once read, a completed row is quiet again.
const unreadState: ReplyStatusInfo = { state: "unread", label: "有新回复未读", dot: true };

export function sidebarReplyStatus(
  status: ReplyStatusInfo,
  unread = false,
): ReplyStatusInfo {
  return unread && status.state === "completed" ? unreadState : status;
}

// Run sessions only earn a chip while something needs the reader: a running
// LOOP, a run waiting for a person, or a failure. Finished runs stay quiet; the
// title already says which LOOP they belong to.
const runStates: Record<string, RunSessionStateInfo> = {
  running: { state: "running", label: "运行中" },
  waiting: { state: "waiting", label: "待处理" },
  failed: { state: "failed", label: "失败" },
};

export function runSessionState(
  session?: SessionStatusLike | null,
): RunSessionStateInfo | null {
  if (!session?.shared || !session?.runId) return null;
  const state = session.runStatus ? runStates[session.runStatus] : undefined;
  if (!state) return null;
  return { ...state, label: session.runStatusLabel || state.label };
}

// The title someone gave the conversation, or "" while it still carries the
// default 新对话 the server stores on creation. Only a given title is user text.
export function sessionName(session?: SessionStatusLike | null): string {
  const title = session?.displayTitle || session?.title || "";
  if (session?.parentSessionId && !session.titleEdited && title.startsWith("分支 · ")) {
    return `${uiText("分支", "Branch")}${title.slice("分支".length)}`;
  }
  return title === "新对话" && !session?.displayTitle && !session?.titleEdited ? "" : title;
}

// The hover text of a history row. A run conversation's title says what the
// run does, so its LOOP and run state are named here instead of in the row.
export function sessionTooltip(
  session?: SessionStatusLike | null,
  { projectName = "", replyLabel = "" }: SessionTooltipOptions = {},
): string {
  const run = Boolean(session?.shared && session?.runId);
  const title = sessionName(session) || "新对话";
  const sop = run && session?.sopName && !title.includes(session.sopName) ? session.sopName : "";
  return [title, projectName, sop, run ? session?.runStatusLabel || replyLabel : replyLabel]
    .filter(Boolean)
    .join(" · ");
}
