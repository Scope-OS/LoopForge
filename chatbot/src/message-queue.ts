// Messages sent while a reply is still running wait here, per conversation,
// and go out one by one once the running turn has ended (like Codex and other
// agent harnesses). Stopping a reply holds the queue instead of sending it.
import { localId } from "./local-id.js";

export interface QueuedMessageInput<
  TAttachment = unknown,
  TReference = unknown,
> {
  text?: string;
  attachments?: TAttachment[];
  references?: TReference[];
  approvalMode?: string;
  approvalUserId?: string | number;
  approvalProjectId?: string;
}

export interface QueuedMessage<
  TAttachment = unknown,
  TReference = unknown,
> {
  id: string;
  text: string;
  attachments: TAttachment[];
  references: TReference[];
  approvalMode: string;
  approvalUserId?: string | number;
  approvalProjectId?: string;
  queuedAt: string;
}

export interface QueueEntry<
  TAttachment = unknown,
  TReference = unknown,
> {
  items: Array<QueuedMessage<TAttachment, TReference>>;
  held: boolean;
}

export type QueueMap<
  TAttachment = unknown,
  TReference = unknown,
> = Record<string, QueueEntry<TAttachment, TReference>>;

export interface QueuedApprovalInput {
  approvalMode?: string;
  approvalUserId?: string | number;
  approvalProjectId?: string;
}

export interface QueuedApprovalResult {
  approvalMode: string;
  approvalUserId: string | number | undefined;
}

export const QUEUE_STORAGE_KEY = "agentflow.native-chat.queue.v1";

const entryOf = (queues: QueueMap, sessionId: string): QueueEntry =>
  queues[sessionId] || { items: [], held: false };

function withEntry(queues: QueueMap, sessionId: string, entry: QueueEntry): QueueMap {
  const next: QueueMap = { ...queues };
  if (entry.items.length) next[sessionId] = entry;
  else delete next[sessionId];
  return next;
}

export function queuedMessage<TAttachment = unknown, TReference = unknown>({
  text = "",
  attachments = [],
  references = [],
  approvalMode = "confirm",
  approvalUserId,
  approvalProjectId,
}: QueuedMessageInput<TAttachment, TReference>): QueuedMessage<TAttachment, TReference> {
  return {
    id: localId("queued"),
    text: text.trim(),
    attachments,
    references,
    approvalMode,
    approvalUserId,
    approvalProjectId,
    queuedAt: new Date().toISOString(),
  };
}

export function queuedApproval(
  { approvalMode, approvalUserId, approvalProjectId }: QueuedApprovalInput,
  userId?: string | number,
  projectId = "",
): QueuedApprovalResult {
  return {
    // A message queued before its approval scope was recorded, or before
    // the conversation changed projects, needs confirmation when resumed.
    approvalMode: approvalUserId && approvalProjectId === projectId ? approvalMode || "confirm" : "confirm",
    approvalUserId: approvalUserId ?? userId,
  };
}

export function enqueue(queues: QueueMap, sessionId: string, item: QueuedMessage): QueueMap {
  const entry = entryOf(queues, sessionId);
  return withEntry(queues, sessionId, { ...entry, items: [...entry.items, item] });
}

export function removeQueued(queues: QueueMap, sessionId: string, itemId: string): QueueMap {
  const entry = entryOf(queues, sessionId);
  const items = entry.items.filter((item) => item.id !== itemId);
  return withEntry(queues, sessionId, { ...entry, items, held: items.length ? entry.held : false });
}

// A queued message that could not be sent goes back to the front. By default
// the queue then waits for the user instead of retrying in a loop; a message
// that only missed its chance to interrupt goes out next as usual.
export function restoreQueued(
  queues: QueueMap,
  sessionId: string,
  item: QueuedMessage,
  held = true,
): QueueMap {
  const entry = entryOf(queues, sessionId);
  const items = [item, ...entry.items.filter((old) => old.id !== item.id)];
  return withEntry(queues, sessionId, { items, held: held || entry.held });
}

export function holdQueue(queues: QueueMap, sessionId: string, held: boolean): QueueMap {
  const entry = entryOf(queues, sessionId);
  if (!entry.items.length || entry.held === held) return queues;
  return withEntry(queues, sessionId, { ...entry, held });
}

// The next message to send, or null while the queue must keep waiting.
export function nextQueued(queues: QueueMap, sessionId?: string | null): QueuedMessage | null {
  const entry = sessionId ? queues[sessionId] : null;
  return entry && !entry.held && entry.items.length ? entry.items[0] : null;
}

export function readQueues(
  storage: Pick<Storage, "getItem"> | null | undefined = globalThis.localStorage,
): QueueMap {
  try {
    const value: unknown = JSON.parse(storage?.getItem(QUEUE_STORAGE_KEY) || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: QueueMap = {};
    for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
      const rawItems =
        entry && typeof entry === "object" && !Array.isArray(entry)
          ? (entry as { items?: unknown }).items
          : undefined;
      const items: ReadonlyArray<QueuedMessage> = Array.isArray(rawItems)
        ? rawItems.filter(
            (item): item is QueuedMessage =>
              Boolean(item && typeof item === "object") &&
              Boolean((item as { id?: unknown }).id) &&
              typeof (item as { text?: unknown }).text === "string",
          )
        : [];
      // A page reload must not fire queued messages behind the user's back.
      if (items.length) out[id] = { items: [...items], held: true };
    }
    return out;
  } catch {
    return {};
  }
}

export function writeQueues(
  queues: QueueMap,
  storage: Pick<Storage, "setItem" | "removeItem"> | null | undefined = globalThis.localStorage,
): void {
  try {
    if (Object.keys(queues).length)
      storage?.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queues));
    else storage?.removeItem(QUEUE_STORAGE_KEY);
  } catch {}
}
