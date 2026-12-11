import {
  groupSessionHistory,
  idleRunConversation,
  scheduledSession,
  sessionProjectName,
  sessionSearchText,
  type SessionHistoryGroup,
  type SessionHistoryItem,
  type SessionProjectLike,
} from "./session-history.js";
import { executionLocked } from "./execution-target.js";
import {
  sessionReplyStatus,
  sidebarReplyStatus,
  type SessionGenerationLike,
  type SessionStatusLike,
} from "./session-status.js";
import { unreadReply, type UnreadSessionLike } from "./session-unread.js";

export interface SessionSectionParticipant {
  id?: string | number | null;
}

export interface SessionSectionItem
  extends SessionHistoryItem,
    SessionStatusLike,
    UnreadSessionLike {
  id: string;
  unread?: boolean | null;
  generationId?: string | null;
  participants?: SessionSectionParticipant[] | null;
  userId?: string | number | null;
  taskId?: string | null;
  executionTargetLocked?: boolean;
  archived?: boolean;
  updatedAt?: string;
}

export interface ScheduledJobLike {
  id: string;
  name?: string;
  projectId?: string;
  sessionMode?: string;
  skipDispatch?: boolean;
  enabled?: boolean;
  intervalSec?: number;
  cron?: string;
  lastStatus?: string;
  lastSessionId?: string;
}

export interface VisibleSessionsOptions {
  archived?: boolean;
  mineOnly?: boolean;
  currentUserId?: string | number;
  query?: string;
  pinned?: string[];
  activeId?: string;
  hideIdleRuns?: boolean;
  bucket?: "all" | "personal" | "scheduled" | string;
}

export interface SplitSidebarSectionsResult<
  TSession extends SessionSectionItem = SessionSectionItem,
> {
  pinnedSessions: TSession[];
  groups: Array<SessionHistoryGroup<TSession>>;
}

export interface GroupScheduledSessionsOptions {
  jobs?: ScheduledJobLike[];
  archived?: boolean;
  mineOnly?: boolean;
  currentUserId?: string | number;
  query?: string;
  pinned?: string[];
  activeId?: string;
  readReplies?: Record<string, string> | null;
  activeGeneration?: SessionGenerationLike | null;
  activeBusy?: boolean;
}

export interface ScheduledSessionGroup<
  TSession extends SessionSectionItem = SessionSectionItem,
> {
  key: string;
  taskId: string;
  title: string;
  projectId: string;
  projectName: string;
  job: ScheduledJobLike | null;
  fixedSession: boolean;
  sessions: TSession[];
  latestAt: number;
  running: boolean;
  failed: boolean;
  unread: number;
}

export interface SummarizeSidebarTabBadgesOptions {
  activeId?: string;
  archived?: boolean;
  mineOnly?: boolean;
  currentUserId?: string | number;
  readReplies?: Record<string, string> | null;
  activeGeneration?: SessionGenerationLike | null;
  activeBusy?: boolean;
}

export interface SidebarTabBadges {
  personal: {
    unread: number;
    running: number;
  };
  scheduled: {
    total: number;
    running: number;
    failed: number;
    unread: number;
  };
}

function isSessionUnread(
  session: SessionSectionItem | null | undefined,
  activeId: string,
  readReplies: Record<string, string> | null | undefined,
): boolean {
  if (!session?.unread || session.id === activeId) return false;
  if (session.generationId) {
    return unreadReply(session, { activeId, read: readReplies || {} });
  }
  return !(readReplies && typeof readReplies === "object" && readReplies[session.id]);
}

export const PROJECT_PREVIEW_LIMIT = 6;
export const SCHEDULED_TASK_PREVIEW_LIMIT = 5;

// "仅我参与的对话" keeps the conversations whose transcript names the reader.
// Shared project conversations list every human who wrote in them, so this is
// the only filter that tells a colleague's conversation from one the reader
// joined. Rows saved before participants were cached, and chats nobody has
// written in yet, carry no list at all: ownership decides for those, so the
// reader's own empty conversation does not disappear.
export function sessionIncludesUser(
  session: SessionSectionItem | null | undefined,
  userId?: string | number | null,
): boolean {
  const me = String(userId ?? "").trim();
  if (!me) return false;
  const participants: ReadonlyArray<SessionSectionParticipant> = Array.isArray(session?.participants)
    ? session.participants
    : [];
  if (participants.length)
    return participants.some(
      (participant) => String(participant?.id ?? "").trim() === me,
    );
  return String(session?.userId ?? "").trim() === me;
}

// The first rows of a project group, plus the open conversation when it sits
// further down: opening an older conversation (from a link or search) must not
// leave the sidebar without a trace of where the reader is.
export function previewSessions<T extends { id?: string }>(
  sessions: T[] | null | undefined,
  limit: number,
  activeId = "",
): T[] {
  const list = sessions || [];
  if (list.length <= limit) return list;
  const head = list.slice(0, limit);
  const active = activeId && list.slice(limit).find((session) => session.id === activeId);
  return active ? [...head, active] : head;
}

// Extract a clean task label from a scheduled session's title when no schedule
// job record is loaded yet.
export function scheduledTaskTitle(
  session: SessionSectionItem | null | undefined,
  jobsById: Map<string, ScheduledJobLike> | null = null,
): string {
  const taskId = String(session?.taskId || "").trim();
  if (taskId && jobsById && jobsById.has(taskId)) {
    const jobName = String(jobsById.get(taskId)?.name || "").trim();
    if (jobName) return jobName;
  }
  const raw = String(session?.displayTitle || session?.title || "").trim();
  const stripped = raw.replace(/^定时\s*·\s*/, "").trim();
  return stripped || "定时任务";
}

function visibleSessions<TSession extends SessionSectionItem>(
  sessions: TSession[] | null | undefined,
  projects: SessionProjectLike[] | null | undefined,
  {
    archived = false,
    mineOnly = false,
    currentUserId = "",
    query = "",
    pinned = [],
    activeId = "",
    hideIdleRuns = false,
    bucket = "all",
  }: VisibleSessionsOptions = {},
): TSession[] {
  const needle = query.trim().toLocaleLowerCase();
  const pinIds = new Set(pinned);
  return (sessions || []).filter((session) => {
    // Old versions persisted a blank conversation when choosing a machine.
    if (session.executionTargetLocked === false && !executionLocked(session)) return false;
    if (!!session.archived !== !!archived) return false;
    if (bucket === "personal" && scheduledSession(session)) return false;
    if (bucket === "scheduled" && !scheduledSession(session)) return false;
    if (mineOnly && !sessionIncludesUser(session, currentUserId)) return false;
    if (!needle) {
      // Finished runs nobody talked in are left to the 运行 page; a search,
      // a pin or opening one still shows it.
      return !(
        hideIdleRuns &&
        session.id !== activeId &&
        !pinIds.has(session.id) &&
        idleRunConversation(session)
      );
    }
    const name = sessionProjectName(session.projectId, projects);
    return sessionSearchText(session, name).includes(needle);
  });
}

// Splits the sidebar into the two blocks it renders: 置顶 and the per-project
// history. A pinned session only ever belongs to 置顶, so the same conversation
// cannot be listed twice. A running or newly finished reply stays in its own
// project group: the project tree is the only place a conversation lives.
// Pass bucket="personal" or bucket="scheduled" to scope to one sidebar tab;
// leaving bucket unset ("all") preserves the legacy combined view.
export function splitSidebarSections<TSession extends SessionSectionItem>(
  sessions: TSession[] | null | undefined,
  projects: SessionProjectLike[] | null | undefined,
  options: VisibleSessionsOptions = {},
): SplitSidebarSectionsResult<TSession> {
  const {
    archived = false,
    pinned = [],
  } = options;
  // The archive has no pinned section. Keep archived pins in their project
  // group so their owner can find and restore them.
  const pinIds = new Set(archived ? [] : pinned);
  const visible = visibleSessions(sessions, projects, options);

  const pinnedSessions = visible
    .filter((session) => pinIds.has(session.id))
    .sort(
      (a, b) =>
        (Date.parse(b.updatedAt || "") || 0) - (Date.parse(a.updatedAt || "") || 0),
    );

  const rest = visible.filter((session) => !pinIds.has(session.id));

  return {
    pinnedSessions,
    groups: groupSessionHistory(rest, projects, { archived }),
  };
}

// Groups scheduled task conversations by their schedule job (taskId, or title
// fallback for legacy rows) so repeated runs of one task stay tidy.
export function groupScheduledSessionsByTask<TSession extends SessionSectionItem>(
  sessions: TSession[] | null | undefined,
  projects: SessionProjectLike[] | null | undefined,
  {
    jobs = [],
    archived = false,
    mineOnly = false,
    currentUserId = "",
    query = "",
    pinned = [],
    activeId = "",
    readReplies = null,
    activeGeneration = null,
    activeBusy = false,
  }: GroupScheduledSessionsOptions = {},
): Array<ScheduledSessionGroup<TSession>> {
  const jobsById = new Map((jobs || []).map((job) => [job.id, job]));
  const visible = visibleSessions(sessions, projects, {
    archived,
    mineOnly,
    currentUserId,
    query,
    pinned,
    activeId,
    hideIdleRuns: false,
    bucket: "scheduled",
  });
  const updated = (s: SessionSectionItem): number => Date.parse(s.updatedAt || "") || 0;
  const groups = new Map<string, ScheduledSessionGroup<TSession>>();
  for (const session of visible) {
    const taskId = String(session.taskId || "").trim();
    const title = scheduledTaskTitle(session, jobsById);
    const key = taskId ? `task:${taskId}` : `title:${session.projectId || ""}:${title}`;
    const job = taskId ? jobsById.get(taskId) || null : null;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        taskId,
        title,
        projectId: session.projectId || job?.projectId || "",
        projectName: sessionProjectName(session.projectId || job?.projectId || "", projects),
        job,
        fixedSession: job?.sessionMode === "fixed",
        sessions: [],
        latestAt: 0,
        running: false,
        failed: false,
        unread: 0,
      };
      groups.set(key, group);
    }
    group.sessions.push(session);
    const ts = updated(session);
    if (ts > group.latestAt) group.latestAt = ts;
    const isActive = session.id === activeId;
    const unread = isSessionUnread(session, activeId, readReplies);
    const st = sidebarReplyStatus(
      sessionReplyStatus(session, {
        generation: isActive ? activeGeneration : null,
        busy: isActive ? activeBusy : false,
      }),
      unread,
    );
    if (st.state === "running") group.running = true;
    if (st.state === "failed") group.failed = true;
    if (st.state === "unread") group.unread += 1;
  }
  for (const group of groups.values()) {
    group.sessions.sort((a, b) => updated(b) - updated(a));
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.running) - Number(a.running) ||
      b.latestAt - a.latestAt ||
      a.title.localeCompare(b.title),
  );
}

// Computes compact cross-tab indicators for the 2 sidebar tabs (个人 / 定时任务).
export function summarizeSidebarTabBadges(
  sessions: SessionSectionItem[] | null | undefined,
  {
    activeId = "",
    archived = false,
    mineOnly = false,
    currentUserId = "",
    readReplies = null,
    activeGeneration = null,
    activeBusy = false,
  }: SummarizeSidebarTabBadgesOptions = {},
): SidebarTabBadges {
  const personal = { unread: 0, running: 0 };
  const scheduled = { total: 0, running: 0, failed: 0, unread: 0 };
  for (const session of sessions || []) {
    if (session.executionTargetLocked === false && !executionLocked(session)) continue;
    if (!!session.archived !== !!archived) continue;
    if (mineOnly && !sessionIncludesUser(session, currentUserId)) continue;
    const isActive = session.id === activeId;
    const unread = isSessionUnread(session, activeId, readReplies);
    const st = sidebarReplyStatus(
      sessionReplyStatus(session, {
        generation: isActive ? activeGeneration : null,
        busy: isActive ? activeBusy : false,
      }),
      unread,
    );
    if (scheduledSession(session)) {
      scheduled.total += 1;
      if (st.state === "running") scheduled.running += 1;
      else if (st.state === "failed") scheduled.failed += 1;
      else if (st.state === "unread") scheduled.unread += 1;
    } else {
      if (st.state === "running") personal.running += 1;
      else if (st.state === "unread") personal.unread += 1;
    }
  }
  return { personal, scheduled };
}
