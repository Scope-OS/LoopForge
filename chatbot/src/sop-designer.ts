// LOOP designer surface of the chatbot. The LOOP canvas (web/orchestrate.js)
// embeds /chatbot/?surface=sop-designer in its side panel. The canvas owns the
// graph and its build animation; this surface owns the conversation and talks
// to the canvas only through the window messages below.
import { parseReply } from "./api.js";
import { uiText } from "./display-copy.js";

export type DesignerScenario = [string, string];

export interface DesignerParams {
  surface: string;
  projectId: string;
  workflowId: string;
}

export interface DesignerSessionLike {
  projectId?: string;
  workflowId?: string;
  updatedAt?: string;
}

export interface DesignerDraftBody {
  name?: string;
  nodes?: unknown[];
  edges?: unknown[];
  [key: string]: unknown;
}

export interface DesignerDraft {
  tool: string;
  body: DesignerDraftBody;
  warnings: unknown[];
}

export interface BeginOnCanvasResult {
  ok: boolean;
  canvas?: unknown;
  error?: string;
  requestId?: string;
  projectId?: string;
  workflowId?: string;
}

export const SURFACE = "sop-designer";
export const MODEL_KEY = "agentflow.orchestratorModel";

// Canvas → chat
export const CONTEXT = "agentflow-sop-designer-context"; // {projectId, workflowId}
export const BEGUN = "agentflow-sop-designer-begun"; // {requestId, ok, error, canvas, projectId, workflowId}
export const NEW_CONVERSATION = "agentflow-sop-designer-new";
// Chat → canvas
export const READY = "agentflow-sop-designer-ready";
export const BEGIN = "agentflow-sop-designer-begin"; // {requestId}
export const DRAFT = "agentflow-sop-designer-draft"; // {buffer}
export const REPLY = "agentflow-sop-designer-reply"; // {generationId, message, draft}
export const END = "agentflow-sop-designer-end"; // {error}
export const CONFIGURE_ROLE = "agentflow-sop-designer-role";
export const PLACE = "agentflow-sop-designer-place"; // {draft}
export const RESET = "agentflow-sop-designer-reset";

export const SCENARIOS: DesignerScenario[] = [
  ["需求交付 · 澄清到放行", "搭一条需求交付流程：需求澄清、方案设计、编码实现、代码评审、人工放行，按顺序连起来"],
  ["缺陷修复 · 定位到确认", "搭一条缺陷修复流程：定位问题、修改代码、跑单测和 lint、人工确认"],
  ["发布前检查 · 变更清单", "搭一条发布前检查：整理变更说明、回归检查、人工批准发布"],
  ["PR 评审 · 自动预审", "搭一条 PR 评审流程：读取变更、AI 预审给出问题清单、人工复核"],
  ["前后端并行开发", "搭一条流程：需求拆解后，前端实现和后端实现并行，再汇合做联调测试和人工验收"],
  ["技术方案评审", "搭一条技术方案流程：调研现状、输出方案文档、架构评审、人工拍板"],
  ["线上问题复盘", "搭一条复盘流程：收集日志与时间线、根因分析、改进项整理、人工确认"],
  ["文档与测试补齐", "搭一条流程：阅读代码、补充单元测试、补充接口文档、评审"],
];

export function scenarioPage(page: number, size = 4): DesignerScenario[] {
  const pages = Math.ceil(SCENARIOS.length / size);
  const start = (((page % pages) + pages) % pages) * size;
  return SCENARIOS.slice(start, start + size);
}

export function designerParams(search?: string | null): DesignerParams {
  const params = new URLSearchParams(search || "");
  return {
    surface: params.get("surface") || "",
    projectId: params.get("projectId") || "",
    workflowId: params.get("workflowId") || "",
  };
}

export const isDesignerSurface = (search?: string | null): boolean =>
  designerParams(search).surface === SURFACE;

// The newest conversation of this LOOP continues; the list is sorted by the
// server, newest first, but sort again so a cached list cannot reorder it.
export function latestSession<TRow extends DesignerSessionLike>(
  rows: TRow[] | null | undefined,
  projectId: string,
  workflowId: string,
): TRow | null {
  return (rows || [])
    .filter((row) => row.projectId === projectId && row.workflowId === workflowId)
    .sort((a, b) => Date.parse(String(b.updatedAt || 0)) - Date.parse(String(a.updatedAt || 0)))[0] || null;
}

// The LOOP or role draft, with its body as an object.
export function replyDraft(message: unknown): DesignerDraft | null {
  const reply = parseReply(message || { content: "" }) as {
    drafts?: Array<{ tool?: string; body?: unknown; warnings?: unknown[] }>;
  };
  const draft = (reply.drafts || []).find(
    (item) => item?.tool && ["workflows_save", "agents_save"].includes(item.tool) && item.body,
  );
  if (!draft || !draft.tool) return null;
  let body = draft.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!body || typeof body !== "object") return null;
  return { tool: draft.tool, body: body as DesignerDraftBody, warnings: draft.warnings || [] };
}

export function draftSummary(draft: DesignerDraft): string {
  if (draft.tool === "agents_save") return uiText("角色草稿 · " + draft.body.name, "Role draft · " + draft.body.name);
  const nodes = Array.isArray(draft?.body?.nodes) ? draft.body.nodes.length : 0;
  const edges = Array.isArray(draft?.body?.edges) ? draft.body.edges.length : 0;
  return uiText(
    `${draft?.body?.name || "LOOP 草稿"} · ${nodes} 个节点 · ${edges} 条连线`,
    `${draft?.body?.name || "LOOP draft"} · ${nodes} ${nodes === 1 ? "step" : "steps"} · ${edges} ${edges === 1 ? "edge" : "edges"}`,
  );
}

export function requestId(): string {
  return `begin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Ask the canvas to prepare a build and hand over its current graph. Without
// a canvas (the page opened on its own) the turn runs without a snapshot.
export function beginOnCanvas(
  target: Window | null | undefined,
  self: Window = window,
  timeout = 3000,
): Promise<BeginOnCanvasResult> {
  if (!target || target === self) return Promise.resolve({ ok: true, canvas: null });
  const id = requestId();
  return new Promise<BeginOnCanvasResult>((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const done = (value: BeginOnCanvasResult): void => {
      clearTimeout(timer);
      self.removeEventListener("message", onMessage);
      resolve(value);
    };
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== target || event.origin !== self.location.origin) return;
      const data = event.data as BeginOnCanvasResult & { type?: unknown } | null | undefined;
      if (data?.type === BEGUN && data.requestId === id) done(data);
    };
    timer = setTimeout(() => done({ ok: false, error: "画布没有响应，请刷新页面后重试" }), timeout);
    self.addEventListener("message", onMessage);
    target.postMessage({ type: BEGIN, requestId: id }, self.location.origin);
  });
}

export function postToCanvas(
  type: string,
  payload: Record<string, unknown> = {},
  target: Window | null | undefined = window.parent,
  self: Window = window,
): void {
  if (!target || target === self) return;
  target.postMessage({ type, ...payload }, self.location.origin);
}
