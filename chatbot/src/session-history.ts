export interface SessionProjectLike {
  id: string;
  name?: string | null;
}

export interface SessionHistoryItem {
  id: string;
  title?: string | null;
  displayTitle?: string | null;
  sopName?: string | null;
  projectId?: string | null;
  updatedAt?: string | null;
  archived?: boolean | null;
  shared?: boolean | null;
  runId?: string | null;
  messageCount?: number | null;
  runStatus?: string | null;
  source?: string | null;
}

export interface SessionHistoryGroup<
  T extends SessionHistoryItem = SessionHistoryItem,
> {
  projectId: string;
  name: string;
  sessions: T[];
}

export interface GroupSessionHistoryOptions {
  archived?: boolean | null;
  query?: string;
  pinned?: ReadonlyArray<string>;
  messageMatches?: ReadonlySet<string> | null;
}

export function sessionProjectName(
  projectId?: string | null,
  projects?: ReadonlyArray<SessionProjectLike> | null,
): string {
  return projectId
    ? projects?.find((project) => project.id === projectId)?.name || projectId
    : "个人对话";
}

// What a history search matches: the names shown for the row, the LOOP a run
// conversation belongs to and its project.
export function sessionSearchText(
  session: SessionHistoryItem,
  projectName: string,
): string {
  return `${session.title || ""} ${session.displayTitle || ""} ${session.sopName || ""} ${projectName}`.toLocaleLowerCase();
}

// An untouched LOOP run conversation: the platform created it with the run and
// nobody has written to it since.
export function emptyRunConversation(
  session?: SessionHistoryItem | null,
): boolean {
  return Boolean(
    session?.shared &&
      session?.runId &&
      session?.messageCount === 0 &&
      !String(session.id || "").startsWith("sop-branch-"),
  );
}

const FINISHED_RUN = new Set(["succeeded", "cancelled"]);

// A finished run nobody ever talked in is a run record, not a conversation:
// the 运行 page lists it, so the history leaves it out. Runs still going,
// waiting for a person or failed stay, as does any run with an unknown state.
export function idleRunConversation(
  session?: SessionHistoryItem | null,
): boolean {
  return emptyRunConversation(session) && FINISHED_RUN.has(session?.runStatus ?? "");
}

// A scheduled task conversation, marked by the backend source or, for rows
// written before the marker existed, by its historical title prefix.
export function scheduledSession(
  session?: SessionHistoryItem | null,
): boolean {
  if (session?.source) return session.source === "scheduled";
  return !session?.shared && /^定时 · /.test(String(session?.title || ""));
}

// Project groups keep one fixed order, the order the project list itself comes
// in: 个人对话 first, projects next, leftover IDs (a project the reader can no
// longer see) last. Opening a conversation, or a reply finishing in it, must
// not move a project up the sidebar, so nothing here looks at recency.
function compareProjectGroups<T extends SessionHistoryItem>(
  a: SessionHistoryGroup<T>,
  b: SessionHistoryGroup<T>,
  rank: (projectId: string) => number,
): number {
  return (
    Number(!b.projectId) - Number(!a.projectId) ||
    rank(a.projectId) - rank(b.projectId) ||
    a.projectId.localeCompare(b.projectId)
  );
}

export function groupSessionHistory<
  T extends SessionHistoryItem = SessionHistoryItem,
>(
  sessions: ReadonlyArray<T>,
  projects?: ReadonlyArray<SessionProjectLike> | null,
  {
    archived = null,
    query = "",
    pinned = [],
    messageMatches = null,
  }: GroupSessionHistoryOptions = {},
): SessionHistoryGroup<T>[] {
  const groups = new Map<string, SessionHistoryGroup<T>>();
  const needle = query.trim().toLocaleLowerCase();
  const pinIds = new Set(pinned);
  const updated = (session: T): number => Date.parse(session.updatedAt || "") || 0;
  const known = new Map((projects || []).map((project, index) => [project.id, index]));
  const rank = (projectId: string): number => {
    const index = known.get(projectId);
    return index === undefined ? Number.MAX_SAFE_INTEGER : index;
  };
  for (const session of sessions) {
    if (archived !== null && !!session.archived !== archived) continue;
    const projectId = session.projectId || "";
    const name = sessionProjectName(projectId, projects);
    if (needle && !messageMatches?.has(session.id) && !sessionSearchText(session, name).includes(needle))
      continue;
    let group = groups.get(projectId);
    if (!group) {
      group = {
        projectId,
        name,
        sessions: [],
      };
      groups.set(projectId, group);
    }
    group.sessions.push(session);
  }
  for (const group of groups.values()) {
    group.sessions.sort(
      (a, b) =>
        Number(pinIds.has(b.id)) - Number(pinIds.has(a.id)) ||
        updated(b) - updated(a),
    );
  }
  return [...groups.values()].sort((a, b) => compareProjectGroups(a, b, rank));
}
