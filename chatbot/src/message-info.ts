import { elapsedSeconds, formatElapsed } from "./api.js";
import { replyEngineLabel } from "./engines.js";

export type MessageTimestampInput = string | number | Date | null | undefined;

export interface MessageTimestampItem {
  role?: string;
  createdAt?: MessageTimestampInput;
  startedAt?: MessageTimestampInput;
}

export interface MessageUsageLike {
  inputTokens?: number | string | null;
  outputTokens?: number | string | null;
  cacheReadTokens?: number | string | null;
  cacheWriteTokens?: number | string | null;
  totalTokens?: number | string | null;
}

export interface MessageInfoInput {
  startedAt?: MessageTimestampInput;
  createdAt?: MessageTimestampInput;
  model?: string | null;
  speakerAgentId?: string | null;
  speakerName?: string | null;
  usage?: MessageUsageLike | null;
}

export interface MessageInfoRow {
  key: string;
  label: string;
  value: string;
  missing: boolean;
}

export interface MessageTokenPart {
  key: string;
  label: string;
  value: number;
  text: string;
  zero: boolean;
}

export interface MessageInfoResult {
  rows: MessageInfoRow[];
  tokens: MessageTokenPart[];
  total: number | null;
  totalText: string;
}

export const NOT_REPORTED = "未上报";

const pad = (n: number): string => String(n).padStart(2, "0");

function validDate(value?: MessageTimestampInput): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getFullYear() > 1970
    ? date
    : null;
}

export function fullTime(value?: MessageTimestampInput): string {
  const date = validDate(value);
  return date
    ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    : NOT_REPORTED;
}

/**
 * When a message was sent. Questions saved before the server stamped them
 * fall back to the moment their reply started, which is when they were sent.
 */
export function messageSentAt(
  messages: ReadonlyArray<MessageTimestampItem | null | undefined> | null | undefined,
  index: number,
): Date | null {
  const message = messages?.[index];
  if (!message) return null;
  const own = validDate(message.createdAt);
  if (own) return own;
  if (message.role !== "user") return null;
  const reply = messages[index + 1];
  return reply?.role === "assistant" ? validDate(reply.startedAt) : null;
}

/** Short label: 14:05 today, 10-31 14:05 this year, 2025-12-01 14:05 before. */
export function messageTimeLabel(
  date?: Date | null,
  now: Date = new Date(),
): string {
  if (!date) return "";
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  )
    return time;
  const day = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return date.getFullYear() === now.getFullYear()
    ? `${day} ${time}`
    : `${date.getFullYear()}-${day} ${time}`;
}

export const formatTokens = (n?: number | string | null): string =>
  Math.max(0, Number(n) || 0).toLocaleString("en-US");

const tokenParts: ReadonlyArray<readonly [string, string, keyof MessageUsageLike]> = [
  ["input", "输入", "inputTokens"],
  ["output", "输出", "outputTokens"],
  ["cacheRead", "缓存读", "cacheReadTokens"],
  ["cacheWrite", "缓存写", "cacheWriteTokens"],
];

/** Card fields for one saved assistant reply; missing data reads 「未上报」. */
export function messageInfo(
  message: MessageInfoInput = {},
  sessionExecutor = "",
): MessageInfoResult {
  const seconds = elapsedSeconds(message.startedAt, message.createdAt);
  const model = String(message.model || "").trim();
  const tool = replyEngineLabel(model, sessionExecutor, message.speakerAgentId);
  const rows = [
    {
      key: "time",
      label: "时间",
      value: fullTime(message.startedAt || message.createdAt),
    },
    {
      key: "agent",
      label: "Agent",
      value: String(message.speakerName || "").trim() || "主 Bot",
    },
    { key: "tool", label: "编码工具", value: tool || NOT_REPORTED },
    { key: "model", label: "模型", value: model || NOT_REPORTED },
    {
      key: "elapsed",
      label: "用时",
      value: seconds === null ? NOT_REPORTED : formatElapsed(seconds),
    },
  ].map((row) => ({ ...row, missing: row.value === NOT_REPORTED }));
  const usage =
    message.usage && typeof message.usage === "object" ? message.usage : null;
  const tokens = usage
    ? tokenParts.map(([key, label, field]) => {
        const value = Math.max(0, Number(usage[field]) || 0);
        return {
          key,
          label,
          value,
          text: formatTokens(value),
          zero: value === 0,
        };
      })
    : [];
  const total = usage
    ? tokens.reduce((sum, part) => sum + part.value, 0)
    : null;
  return {
    rows,
    tokens,
    total,
    totalText: total === null ? NOT_REPORTED : formatTokens(total),
  };
}
