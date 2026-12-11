import {
  confirmationCaption,
  isProposalTimeout,
  parseReply,
  visibleText,
} from "./api.js";
import {
  activityForReply,
  finalReply,
  hasTextSegments,
  streamingAnswerOpen,
  type ActivityStep,
} from "./activity.js";
import { actionName, draftName, type PlatformDraftLike } from "./platform.js";
import { knowledgeCitePattern } from "./knowledge-citations.js";
import { uiText } from "./display-copy.js";

export interface TurnMessageLike {
  role?: string;
  content?: unknown;
  attachments?: Array<{ name?: string | null }>;
  references?: Array<{ name?: string | null; id?: string | null }>;
  failure?: { summary?: string; message?: string } | null;
  unfinished?: string | null;
}

export interface TurnSummaryTextResult {
  text: string;
  fallback: boolean;
}

interface ReplySummaryResult extends TurnSummaryTextResult {
  isProse: boolean;
}

export interface TurnLiveReplyLike {
  activity?: ActivityStep[];
  draftMessage?: string;
  answer?: string;
}

export interface TurnGenerationLike {
  status?: string;
}

export interface ConversationTurn {
  id: string;
  turnNumber: number;
  localIndex: number;
  messageIndex: number;
  endMessageIndex: number;
  promptText: string;
  promptFallback: boolean;
  replyPreview: string;
  replyFallback: boolean;
  replyPending: boolean;
}

export interface ExtractConversationTurnsOptions {
  messageBase?: number;
  live?: TurnLiveReplyLike | null;
  busy?: boolean;
  generation?: TurnGenerationLike | null;
}

export interface TurnPosition {
  top: number;
}

export interface FindActiveTurnIndexOptions {
  scrollTop?: number;
  scrollHeight?: number;
  clientHeight?: number;
}

interface ParsedTurnDraft extends PlatformDraftLike {
  proposal?: boolean;
  decision?: string;
}

interface ParsedReplyPayloadResult {
  message: string;
  drafts: ParsedTurnDraft[];
  stopped: boolean;
}

const MAX_PROMPT_CHARS = 220;
const MAX_PREVIEW_CHARS = 320;

function truncateChars(text: string, limit: number): string {
  const chars = Array.from(text);
  if (chars.length <= limit) return text;
  return `${chars.slice(0, limit).join("")}…`;
}

function collapseWhitespace(text?: string | null): string {
  return String(text || "").replace(/\s+/g, " ").trim();
}

export function stripMarkdownForPreview(source = ""): string {
  let text = String(source || "");
  if (!text.trim()) return "";
  text = text
    .replace(knowledgeCitePattern, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\)/g, "")
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, (_, body: string) => ` ${body} `)
    .replace(/\[([^\]]+)\]\((?:[^()\s]+|\([^)]*\))*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(^|[\s(「『（【])\*([^*\n]+)\*(?=[\s).,!?:;」』）】]|$)/g, "$1$2")
    .replace(/(^|[\s(「『（【])_([^_\n]+)_(?=[\s).,!?:;」』）】]|$)/g, "$1$2");
  return collapseWhitespace(text);
}

export function summarizeUserPrompt(
  message: TurnMessageLike | null | undefined,
): TurnSummaryTextResult {
  const cleaned = collapseWhitespace(
    typeof message?.content === "string" ? message.content : String(message?.content || ""),
  );
  if (cleaned) return { text: truncateChars(cleaned, MAX_PROMPT_CHARS), fallback: false };

  const attachmentNames = (message?.attachments || [])
    .map((item) => collapseWhitespace(item?.name))
    .filter(Boolean);
  if (attachmentNames.length) {
    return { text: truncateChars(attachmentNames.join("、"), MAX_PROMPT_CHARS), fallback: false };
  }
  if (message?.attachments?.length) return { text: "上传的文件", fallback: true };

  const referenceNames = (message?.references || [])
    .map((ref) => collapseWhitespace(ref?.name || ref?.id))
    .filter(Boolean)
    .map((name) => `@${name}`);
  if (referenceNames.length) {
    return { text: truncateChars(referenceNames.join(" "), MAX_PROMPT_CHARS), fallback: false };
  }

  return { text: "（空消息）", fallback: true };
}

function parseReplyPayload(message: TurnMessageLike): ParsedReplyPayloadResult {
  const raw = typeof message?.content === "string" ? message.content.trim() : "";
  if (raw.startsWith("{")) {
    try {
      const value: unknown = JSON.parse(raw);
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const record = value as { message?: unknown; drafts?: unknown; stopped?: unknown };
        return {
          message: typeof record.message === "string" ? record.message : "",
          drafts: Array.isArray(record.drafts) ? (record.drafts as ParsedTurnDraft[]) : [],
          stopped: !!record.stopped,
        };
      }
    } catch {
      // Malformed JSON falls through to parseReply's plain-text fallback.
    }
  }
  return parseReply(message) as ParsedReplyPayloadResult;
}

function summarizeReplyMessage(
  message: TurnMessageLike | null | undefined,
  generation: TurnGenerationLike | null | undefined,
  live: TurnLiveReplyLike | null | undefined,
): ReplySummaryResult {
  if (!message || message.role !== "assistant") {
    return { text: "", fallback: false, isProse: false };
  }
  const reply = parseReplyPayload(message);
  const steps = activityForReply(message, generation, live?.activity);
  const prose: unknown = hasTextSegments(steps)
    ? finalReply(reply.message, steps)
    : visibleText({ ...message, content: reply.message });
  const stripped = stripMarkdownForPreview(typeof prose === "string" ? prose : "");
  if (stripped) {
    return { text: truncateChars(stripped, MAX_PREVIEW_CHARS), fallback: false, isProse: true };
  }

  if (reply.stopped) {
    return { text: "已停止，以上是停止前的内容。", fallback: true, isProse: false };
  }
  const firstDraft = (reply.drafts || []).find(
    (d) => !d.proposal || !["expired", "declined", "muted"].includes(d.decision || ""),
  );
  if (firstDraft) {
    const label =
      draftName(firstDraft) ||
      (firstDraft.tool ? actionName(firstDraft.tool) : "");
    if (label) {
      return {
        text: truncateChars(label, MAX_PREVIEW_CHARS),
        fallback: false,
        isProse: false,
      };
    }
  }
  if (message.failure) {
    const detail = collapseWhitespace(
      message.failure.summary || message.failure.message || "",
    );
    return detail
      ? { text: truncateChars(detail, MAX_PREVIEW_CHARS), fallback: false, isProse: false }
      : { text: "生成失败", fallback: true, isProse: false };
  }
  if (message.unfinished) {
    return {
      text: truncateChars(
        uiText(`本轮未完成 · ${collapseWhitespace(message.unfinished)}`, `Unfinished turn · ${collapseWhitespace(message.unfinished)}`),
        MAX_PREVIEW_CHARS,
      ),
      fallback: false,
      isProse: false,
    };
  }
  return { text: "", fallback: false, isProse: false };
}

function summarizeLiveReply(live: TurnLiveReplyLike | null | undefined): string {
  if (!live) return "";
  const steps = live.activity || [];
  const textual = hasTextSegments(steps);
  const answer =
    live.draftMessage ||
    (textual
      ? streamingAnswerOpen(steps)
        ? (finalReply(live.answer, steps) as string)
        : ""
      : live.answer);
  const stripped = stripMarkdownForPreview(answer || "");
  return stripped ? truncateChars(stripped, MAX_PREVIEW_CHARS) : "";
}

export function extractConversationTurns(
  messages: ReadonlyArray<TurnMessageLike> = [],
  { messageBase = 0, live = null, busy = false, generation = null }: ExtractConversationTurnsOptions = {},
): ConversationTurn[] {
  const turns: ConversationTurn[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i];
    if (message?.role !== "user") continue;
    const prev = messages[i - 1];
    if (isProposalTimeout(message, prev) || confirmationCaption(message, prev)) {
      continue;
    }

    let nextUserIndex = messages.length;
    for (let j = i + 1; j < messages.length; j += 1) {
      const candidate = messages[j];
      if (
        candidate?.role === "user" &&
        !isProposalTimeout(candidate, messages[j - 1]) &&
        !confirmationCaption(candidate, messages[j - 1])
      ) {
        nextUserIndex = j;
        break;
      }
    }

    const assistantParts: ReplySummaryResult[] = [];
    for (let j = i + 1; j < nextUserIndex; j += 1) {
      if (messages[j]?.role === "assistant") {
        const summary = summarizeReplyMessage(messages[j], generation, live);
        if (summary.text) assistantParts.push(summary);
      }
    }

    const prompt = summarizeUserPrompt(message);
    const isLastTurn = nextUserIndex === messages.length;
    const streaming = Boolean(busy || generation?.status === "running");
    const proseParts = assistantParts.filter((part) => part.isProse);
    const replyEntry =
      proseParts.at(-1) ||
      assistantParts.at(-1) ||
      { text: "", fallback: false };
    let replyPreview = replyEntry.text;
    const replyFallback = replyEntry.fallback;
    let replyPending = false;
    if (!replyPreview && isLastTurn && streaming) {
      replyPreview = summarizeLiveReply(live);
      if (!replyPreview) replyPending = true;
    }

    turns.push({
      id: `turn-${messageBase + i}`,
      turnNumber: turns.length + 1,
      localIndex: i,
      messageIndex: messageBase + i,
      endMessageIndex: messageBase + nextUserIndex - 1,
      promptText: prompt.text,
      promptFallback: prompt.fallback,
      replyPreview,
      replyFallback,
      replyPending,
    });
  }
  return turns;
}

export function tickProximity(index: number, focalIndex: number): number {
  if (focalIndex < 0) return 3;
  return Math.min(3, Math.abs(index - focalIndex));
}

export function findActiveTurnIndex(
  turns: ReadonlyArray<Pick<ConversationTurn, "localIndex">> | null | undefined,
  positions: Map<number, TurnPosition>,
  { scrollTop = 0, scrollHeight = 0, clientHeight = 0 }: FindActiveTurnIndexOptions = {},
): number {
  if (!turns?.length) return -1;
  if (turns.length === 1) return 0;

  const rendered: Array<{ turnIndex: number; top: number }> = [];
  for (let i = 0; i < turns.length; i += 1) {
    const pos = positions.get(turns[i].localIndex);
    if (pos && Number.isFinite(pos.top)) {
      rendered.push({ turnIndex: i, top: pos.top });
    }
  }
  if (!rendered.length) return turns.length - 1;

  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  const distanceFromBottom = Math.max(0, maxScroll - scrollTop);
  const bottomBlend =
    maxScroll > 0 && distanceFromBottom < 80
      ? Math.max(0, Math.min(1, 1 - distanceFromBottom / 80))
      : maxScroll === 0
        ? 1
        : 0;

  const baseAnchor = Math.min(180, Math.max(72, clientHeight * 0.34));
  const bottomAnchor = Math.max(baseAnchor, clientHeight - 72);
  const anchorY = baseAnchor + (bottomAnchor - baseAnchor) * bottomBlend;

  let active = rendered[0].turnIndex;
  for (const entry of rendered) {
    if (entry.top <= anchorY) {
      active = entry.turnIndex;
    } else {
      break;
    }
  }
  return active;
}
