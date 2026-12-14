import { uiText } from "./display-copy.js";

export interface ExecutorInfo {
  id: string;
  icon: string;
  label: string;
  detail: string;
}

export interface ExecutorLoginSummary {
  connected?: boolean;
  accountLabel?: string;
  authSource?: string;
  activeMode?: string;
}

export interface EngineUserLike {
  codeBuddyApiKeyConfigured?: boolean;
  codexApiKeyConfigured?: boolean;
  claudeCodeApiKeyConfigured?: boolean;
  agentCliCredentials?: Record<string, { apiKeyConfigured?: boolean } | undefined>;
  executorLogins?: Record<string, ExecutorLoginSummary | undefined>;
}

export interface EngineModelLike {
  id?: string;
  engine?: string;
}

export interface EngineCatalogInfo {
  id: string;
  name: string;
  configured?: boolean;
}

export interface EngineMessageLike {
  role?: string;
  speakerAgentId?: string | null;
  model?: string | null;
}

// CLIs that AI 对话 can run on. The list comes from GET /api/assistant/models
// (`engines`); models without `engine` run on CodeBuddy.
export const defaultEngine = "codebuddy";

// Main Bot can run on any configured agent CLI.
export const EXECUTORS: ExecutorInfo[] = [
  { id: "codebuddy", icon: "sparkles", label: "CodeBuddy", detail: "可使用平台启用的共享模型，或配置自己的 CodeBuddy API Key。" },
  { id: "codex", icon: "terminal", label: "Codex", detail: "使用 Codex CLI 与个人 Codex API Key。" },
  { id: "claude-code", icon: "brain", label: "Claude Code", detail: "使用 Claude Code CLI 与个人 Claude Code API Key。" },
  { id: "opencode", icon: "terminal", label: "OpenCode", detail: "使用 OpenCode 与个人 API Key。" },
  { id: "cursor", icon: "terminal", label: "Cursor", detail: "使用 Cursor CLI 与个人 API Key。" },
  { id: "agy", icon: "sparkles", label: "Antigravity", detail: "使用 Antigravity 与个人 API Key。" },
  { id: "kimi", icon: "sparkles", label: "Kimi Code", detail: "使用 Kimi Code 与个人 API Key。" },
  { id: "pi", icon: "terminal", label: "Pi", detail: "使用 Pi 与个人 API Key。" },
  { id: "dsh", icon: "terminal", label: "DeepSeek Harness", detail: "使用 DeepSeek Harness 与个人 API Key。" },
  { id: "zcode", icon: "terminal", label: "ZCode", detail: "使用 ZCode 与个人 API Key。" },
];

// Bundled logo per CLI; an unknown CLI falls back to its model's brand.
const brands: Record<string, string> = {
  codebuddy: "codebuddy", codex: "codex", "claude-code": "claude",
  opencode: "opencode", cursor: "cursor", agy: "antigravity", kimi: "kimi-code", pi: "pi", dsh: "deepseek", zcode: "zhipu",
};

export const engineBrand = (id?: string | null): string =>
  id && Object.hasOwn(brands, id) ? brands[id] : "";

export function personalEngineConfigured(
  user?: EngineUserLike | null,
  engine = "",
): boolean {
  if (user?.executorLogins?.[engine]?.connected) return true;
  switch (engine) {
    case "codebuddy": return Boolean(user?.codeBuddyApiKeyConfigured);
    case "codex": return Boolean(user?.codexApiKeyConfigured);
    case "claude-code": return Boolean(user?.claudeCodeApiKeyConfigured);
    default: return Boolean(user?.agentCliCredentials?.[engine]?.apiKeyConfigured);
  }
}

export const modelEngine = (model?: EngineModelLike | null): string =>
  model?.engine || defaultEngine;

const modelEnginePrefix = (id?: string | null): string | undefined =>
  /^([a-z][a-z0-9-]*):./.exec(id || "")?.[1];

/** The CLI an ID runs on: the catalog entry, else the "cli:model" prefix. */
export function engineOfModel(
  id?: string | null,
  models: ReadonlyArray<EngineModelLike> = [],
): string {
  const listed = models.find((m) => m.id === id);
  if (listed) return modelEngine(listed);
  return modelEnginePrefix(id) || defaultEngine;
}

export const concreteModel = (
  model?: EngineModelLike | null,
  engine = modelEngine(model),
): boolean =>
  !!model?.id && model.id !== "default" && model.id !== `${engine}:default` &&
  (engine !== "codebuddy" || (model.id !== "default-model" && model.id !== "codebuddy:default-model"));

// Match assistantValidEngineModel and reserve the platform default sentinel.
export function validCustomModelID(id?: string | null): boolean {
  return !!id && id !== "default" && new TextEncoder().encode(id).length <= 128 &&
    !id.startsWith("-") && !/[\x00-\x20\x7f"'\x60\\]/u.test(id);
}

export const engineModels = <T extends EngineModelLike>(
  models: ReadonlyArray<T> | null | undefined,
  engine: string,
): T[] =>
  (models || []).filter((m) => modelEngine(m) === engine && concreteModel(m, engine));

const SUBSCRIPTION_ENGINES = new Set(["codex", "claude-code", "agy"]);

// Mirrors assistantEngineMissingKey in internal/httpapi/assistant_engines.go;
// credentialHint turns it into a "去配置" button.
export function engineMissingKeyMessage(engine: EngineCatalogInfo): string {
  if (engine.id === defaultEngine) return uiText("请先在个人配置中配置自己的 CodeBuddy API Key", "Configure your CodeBuddy API Key in Personal settings first");
  if (SUBSCRIPTION_ENGINES.has(engine.id)) {
    return uiText(`请先在个人配置中登录 ${engine.name} 订阅账号或配置 API Key 后再使用 ${engine.name} 模型`, `Sign in to ${engine.name} or configure an API Key in Personal settings before using ${engine.name} models`);
  }
  return uiText(`请先在个人配置中配置 ${engine.name} API Key 后再使用 ${engine.name} 模型`, `Configure your ${engine.name} API Key in Personal settings before using ${engine.name} models`);
}

const executorLabels = new Map<string, string>(
  EXECUTORS.map(({ id, label }) => [id, label]),
);

function legacyEngine(id?: string | null): string {
  const normalized = String(id ?? "").trim().toLowerCase();
  if (normalized === "claude") return "claude-code";
  return normalized !== defaultEngine && executorLabels.has(normalized) ? normalized : "";
}

/** CLI label for a saved reply, including messages from before model prefixes. */
export function replyEngineLabel(
  model?: string | null,
  legacyExecutor?: string | null,
  speakerAgentId?: string | null,
): string {
  const prefix = modelEnginePrefix(model);
  const label = prefix ? executorLabels.get(prefix) : undefined;
  if (label) return label;
  if (!model || speakerAgentId) return "";
  return executorLabels.get(legacyEngine(legacyExecutor) || defaultEngine) || "";
}

/**
 * The CLI that wrote a conversation's latest own reply, "" before the first.
 * Mirrors assistantConversationEngine: a conversation stays on that CLI,
 * because its native session holds tool calls another CLI cannot resume.
 * An unprefixed model falls back to the session's stored executor.
 */
export function conversationEngine(
  messages?: ReadonlyArray<EngineMessageLike | null | undefined> | null,
  models: ReadonlyArray<EngineModelLike> = [],
  legacyExecutor = "",
): string {
  for (let i = (messages?.length || 0) - 1; i >= 0; i--) {
    const m = messages?.[i];
    if (m?.role !== "assistant" || m.speakerAgentId || !m.model) continue;
    const prefix = modelEnginePrefix(m.model);
    if (prefix && executorLabels.has(prefix)) return engineOfModel(m.model, models);
    const legacy = legacyEngine(legacyExecutor);
    if (legacy) return legacy;
    return engineOfModel(m.model, models);
  }
  return "";
}

export function engineDetail(
  engine: EngineCatalogInfo,
  models?: ReadonlyArray<EngineModelLike> | null,
): string {
  if (!engine.configured) return uiText(`未配置 ${engine.name} API Key，选择后去个人配置填写`, `No ${engine.name} API Key configured — select to set it in Personal settings`);
  const count = engineModels(models, engine.id).length;
  return count ? uiText(`${count} 个可用模型`, `${count} available ${count === 1 ? "model" : "models"}`) : uiText("暂无可用模型", "No available models");
}
