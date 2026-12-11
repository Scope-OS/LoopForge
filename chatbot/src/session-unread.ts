import { useEffect, useRef, useState } from "react";
import { sessionPath, write } from "./api.js";

export interface UnreadSessionLike {
  id: string;
  unread?: boolean | null;
  generationId?: string | null;
}

export interface UnreadReplyOptions {
  activeId?: string | null;
  read?: Record<string, string>;
}

export interface UnreadGenerationLike {
  id?: string | null;
  status?: string | null;
  sessionId?: string | null;
}

export interface UseReadRepliesOptions {
  enabled?: boolean;
  sessions?: ReadonlyArray<UnreadSessionLike> | null;
  activeId?: string | null;
  generation?: UnreadGenerationLike | null;
}

// The history list marks a reply that completed after the reader last opened
// its conversation with a blue dot, as Codex does. The server keeps which
// reply each reader has seen and flags the rest `unread` in the list, so a
// conversation that finished while nobody had the page open is dotted too,
// on every device.
export function unreadReply(
  session?: UnreadSessionLike | null,
  { activeId = "", read = {} }: UnreadReplyOptions = {},
): boolean {
  if (!session?.unread || !session.generationId || session.id === activeId)
    return false;
  // Read on this page; the next list refresh agrees.
  return read[session.id] !== session.generationId;
}

// The completed reply on screen: the open conversation's live generation, or
// the unread reply its list row names.
function openReply(
  sessions: ReadonlyArray<UnreadSessionLike> | null | undefined,
  activeId: string | null | undefined,
  generation: UnreadGenerationLike | null | undefined,
): string {
  if (!activeId) return "";
  if (
    generation?.id &&
    generation.status === "completed" &&
    (!generation.sessionId || generation.sessionId === activeId)
  )
    return generation.id;
  const row = (sessions || []).find((session) => session.id === activeId);
  return row?.unread && row.generationId ? row.generationId : "";
}

// Reports the open conversation's completed reply as read, once per reply,
// and returns the replies read on this page so their dots clear at once.
export function useReadReplies({
  enabled = true,
  sessions,
  activeId = "",
  generation = null,
}: UseReadRepliesOptions): Record<string, string> {
  const [read, setRead] = useState<Record<string, string>>({});
  const reported = useRef<Set<string>>(new Set());
  const replyId = enabled ? openReply(sessions, activeId, generation) : "";
  useEffect(() => {
    if (!replyId || !activeId) return;
    const key = `${activeId}\n${replyId}`;
    if (reported.current.has(key)) return;
    reported.current.add(key);
    setRead((old) =>
      old[activeId] === replyId ? old : { ...old, [activeId]: replyId },
    );
    write(`${sessionPath(activeId)}/read`, { generationId: replyId }).catch(
      () => {
        // Opening the conversation again retries.
        reported.current.delete(key);
      },
    );
  }, [activeId, replyId]);
  return read;
}
