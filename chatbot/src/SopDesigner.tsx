import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, write, sessionPath, newId, mergeEvents, restoreStream, parseReply, type ApiMessageLike } from "./api.js";
import { RichContent } from "./RichContent";
import { ReplyTimeline } from "./ActivityTrace";
import ModelPicker, { type ModelPickerModel } from "./ModelPicker";
import PermissionPicker from "./PermissionPicker";
import ModelProviderIcon, { hasProviderLogo } from "./ModelProviderIcon";
import HarnessIcon from "./HarnessIcon";
import { readThemePreference, resolveTheme } from "./theme.js";
import {
  conversationEngine,
  defaultEngine,
  engineBrand,
  engineModels,
  engineOfModel,
} from "./engines.js";
import { credentialHint } from "./credentials.js";
import { displayCopy } from "./display-copy.js";
import type { ActivityEventData, ActivityEventEnvelope, ActivityStep } from "./activity.js";
import {
  CONFIGURE_ROLE, CONTEXT, DRAFT, END, MODEL_KEY, NEW_CONVERSATION, PLACE, READY, REPLY, RESET, SURFACE,
  beginOnCanvas, designerParams, draftSummary, latestSession, postToCanvas, replyDraft, scenarioPage,
  type DesignerDraft,
} from "./sop-designer.js";
import "./sop-designer.css";

interface DesignerContext {
  projectId: string;
  workflowId: string;
}

interface DesignerExecutionTarget {
  pool?: string;
  runnerId?: string;
}

interface DesignerEngineEntry {
  id: string;
  name: string;
  configured?: boolean;
  executionMachine?: string;
  unavailableReason?: string;
  executionTarget?: DesignerExecutionTarget;
}

interface DesignerCatalog {
  models?: ModelPickerModel[];
  engines?: DesignerEngineEntry[];
  default?: string;
  preferences?: {
    executor?: string;
    model?: string;
  };
}

interface DesignerMessage extends ApiMessageLike {
  role: string;
  content: unknown;
  createdAt?: string;
  startedAt?: string;
  activity?: ActivityStep[];
}

interface DesignerSession {
  id: string;
  projectId?: string;
  workflowId?: string;
  updatedAt?: string;
  executor?: string;
  executionTarget?: DesignerExecutionTarget | null;
  messages?: DesignerMessage[];
}

interface DesignerGeneration {
  id: string;
  status: string;
  startedAt?: string;
  error?: string;
  cancelRequested?: boolean;
  stream?: {
    sequence: number;
    answer?: string;
    plainAnswer?: string;
    thinking?: string;
    tools?: unknown[];
    activity?: ActivityEventData[];
  };
  events?: Array<ActivityEventEnvelope & { sequence: number }>;
}

interface DesignerLiveState {
  answer: string;
  plainAnswer?: string;
  draftBuffer?: string;
  draftMessage?: string;
  thinking: string;
  tools: unknown[];
  activity: ActivityStep[];
}

export interface SopDesignerProps {
  search?: string;
  canvas?: Window | null;
}

const empty: DesignerLiveState = { answer: "", thinking: "", tools: [], activity: [] };
const sopText = (zh: string, en: string): string =>
  globalThis.document?.documentElement?.dataset?.lang === "en" ? en : zh;

const errorStatus = (e: unknown): number | undefined =>
  e && typeof e === "object" && "status" in e && typeof (e as { status?: unknown }).status === "number"
    ? (e as { status: number }).status
    : undefined;

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function readModel(): string {
  try {
    return localStorage.getItem(MODEL_KEY) || localStorage.getItem("agentflow.assistantModel") || "";
  } catch {
    return "";
  }
}

function rememberModel(id: string, engine: string): void {
  try {
    localStorage.setItem(MODEL_KEY, id);
    localStorage.setItem(`${MODEL_KEY}.${engine}`, id);
  } catch {}
}

function rememberedModel(engine: string): string {
  try {
    return localStorage.getItem(`${MODEL_KEY}.${engine}`) || "";
  } catch {
    return "";
  }
}

function modelsFor(catalog: DesignerCatalog, engine: string): ModelPickerModel[] {
  const models = catalog.models || [];
  return (engine === defaultEngine ? models.filter((m) => !m.engine || m.engine === defaultEngine) : engineModels(models, engine)) as ModelPickerModel[];
}

function sameDesignerTarget(
  previous: DesignerExecutionTarget | null | undefined,
  selected: DesignerExecutionTarget | null | undefined,
): boolean {
  const pool = selected?.pool || "cloud";
  return (previous?.pool || "cloud") === pool && (pool !== "runner" || previous?.runnerId === selected?.runnerId);
}

function DraftNote({
  draft,
  onPlace,
  onConfigureRole,
}: {
  draft: DesignerDraft;
  onPlace?: ((draft: DesignerDraft) => void) | null;
  onConfigureRole?: ((draft: DesignerDraft) => void) | null;
}): React.JSX.Element {
  return (
    <div className="sop-designer-draft">
      <div className="sop-designer-draft-title">
        <HarnessIcon name="workflow" size={14} aria-hidden="true" />
        <span data-i18n-skip="">{draftSummary(draft)}</span>
      </div>
      {draft.warnings.length ? (
        <ul className="sop-designer-warnings">
          {draft.warnings.map((warning) => <li key={String(warning)}>{String(warning)}</li>)}
        </ul>
      ) : null}
      {onConfigureRole ? (
        <button type="button" className="sop-designer-place" onClick={() => onConfigureRole(draft)}>
          配置并创建角色
        </button>
      ) : null}
      {onPlace ? (
        <button type="button" className="sop-designer-place" onClick={() => onPlace(draft)}>
          重新放到画布
        </button>
      ) : null}
    </div>
  );
}

export default function SopDesigner({
  search = location.search,
  canvas = window.parent,
}: SopDesignerProps): React.JSX.Element {
  const initial = useMemo(() => designerParams(search), [search]);
  const [context, setContext] = useState<DesignerContext>({ projectId: initial.projectId, workflowId: initial.workflowId });
  const currentContext = useRef<DesignerContext>(context);
  const [catalog, setCatalog] = useState<DesignerCatalog>({ models: [], engines: [] });
  const [catalogState, setCatalogState] = useState<{ loading: boolean; error: string }>({ loading: false, error: "" });
  const [catalogRefresh, setCatalogRefresh] = useState<number>(0);
  const [model, setModel] = useState<string>(readModel);
  const [menu, setMenu] = useState<"engine" | "model" | null>(null);
  const [sessionId, setSessionId] = useState<string>("");
  const [session, setSession] = useState<DesignerSession | null>(null);
  const [generation, setGeneration] = useState<DesignerGeneration | null>(null);
  const [live, setLive] = useState<DesignerLiveState>(empty);
  const [text, setText] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [starting, setStarting] = useState<boolean>(false);
  const [page, setPage] = useState<number>(0);
  const owned = useRef<Set<string>>(new Set());
  const pendingText = useRef<string>("");
  const scroll = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const busy = starting || generation?.status === "running";

  // Same appearance as the studio around the panel.
  useEffect(() => {
    const apply = (): void => {
      document.documentElement.dataset.theme = resolveTheme(readThemePreference(localStorage), window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
    };
    apply();
    window.addEventListener("storage", apply);
    return () => window.removeEventListener("storage", apply);
  }, []);

  // The canvas tells us which LOOP it shows; a different LOOP has its own
  // conversation.
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== canvas || event.origin !== location.origin) return;
      const data = event.data as { type?: string; projectId?: string; workflowId?: string } | null | undefined;
      if (data?.type === CONTEXT) {
        const next = { projectId: data.projectId || "", workflowId: data.workflowId || "" };
        const old = currentContext.current;
        if (old.projectId !== next.projectId || old.workflowId !== next.workflowId) {
          currentContext.current = next;
          setContext(next);
        }
      }
      if (data?.type === NEW_CONVERSATION) startOver();
    };
    window.addEventListener("message", onMessage);
    postToCanvas(READY, {}, canvas);
    return () => window.removeEventListener("message", onMessage);
  }, [canvas]);

  useEffect(() => {
    setCatalog({});
    setMenu(null);
    setCatalogState({ loading: !!context.projectId, error: "" });
    if (!context.projectId) return;
    let current = true;
    let revision = 0;
    const load = (): void => {
      const requested = ++revision;
      const query = new URLSearchParams({ surface: SURFACE, projectId: context.projectId });
      setCatalogState({ loading: true, error: "" });
      api<DesignerCatalog | null>(`/api/assistant/models?${query}`)
        .then((data) => {
          if (!current || requested !== revision) return;
          setCatalog(data || {});
          setCatalogState({ loading: false, error: "" });
        })
        .catch((e: unknown) => {
          if (current && requested === revision) setCatalogState({ loading: false, error: errorMessage(e) });
        });
    };
    const onCredentialsChanged = (event: MessageEvent): void => {
      const data = event.data as { type?: string } | null | undefined;
      if (event.source !== canvas || event.origin !== location.origin ||
          data?.type !== "agentflow-credentials-changed") return;
      setCatalog({});
      setMenu(null);
      load();
    };
    const onVisible = (): void => { if (document.visibilityState === "visible") load(); };
    load();
    window.addEventListener("message", onCredentialsChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      current = false;
      window.removeEventListener("message", onCredentialsChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [canvas, context.projectId, catalogRefresh]);

  const engine = engineOfModel(model, catalog.models);
  const engineList = useMemo(() => (catalog.engines || []).filter((item) =>
    item.configured && modelsFor(catalog, item.id).length), [catalog]);
  const engineChoice = engineList.find((item) => item.id === engine);
  const models = engineChoice ? modelsFor(catalog, engine) : [];
  const modelAvailable = models.some((item) => item.id === model);
  // Fall back to an available model when the saved model is no longer selectable.
  useEffect(() => {
    if (busy || modelAvailable || !engineList.length) return;
    const preferredEngine = catalog.preferences?.executor;
    const preferredModel = catalog.preferences?.model;
    const preferred = preferredEngine && engineList.some((item) => item.id === preferredEngine)
      ? modelsFor(catalog, preferredEngine).find((m) => m.id === preferredModel || m.id === preferredEngine + ":" + preferredModel)
      : undefined;
    setModel(preferred?.id || modelsFor(catalog, engineList[0].id)[0].id);
  }, [busy, catalog, engineList, modelAvailable]);

  useEffect(() => {
    let current = true;
    setSession(null);
    setSessionId("");
    setGeneration(null);
    setLive(empty);
    setStarting(false);
    setError("");
    owned.current.clear();
    pendingText.current = "";
    if (!context.projectId || !context.workflowId) return;
    const query = `?surface=${SURFACE}&workflowId=${encodeURIComponent(context.workflowId)}&projectId=${encodeURIComponent(context.projectId)}`;
    api<DesignerSession[]>(`/api/assistant/sessions${query}`)
      .then((rows) => {
        const latest = current ? latestSession(rows, context.projectId, context.workflowId) : null;
        if (latest?.id) setSessionId(latest.id);
      })
      .catch((e: unknown) => current && setError(errorMessage(e)));
    return () => {
      current = false;
    };
  }, [context.projectId, context.workflowId]);

  useEffect(() => {
    if (!sessionId) return;
    let current = true;
    api<DesignerSession | null>(sessionPath(sessionId))
      .then((stored) =>
        current &&
        setSession((old) =>
          old?.id === stored?.id && (old?.messages?.length || 0) > (stored?.messages?.length || 0)
            ? old
            : (stored ?? null),
        ),
      )
      .catch((e: unknown) => current && errorStatus(e) !== 404 && setError(errorMessage(e)));
    return () => {
      current = false;
    };
  }, [sessionId]);

  // Follow the conversation's generation: the stream while it runs, then the
  // saved transcript. Only a turn started here builds on the canvas, so
  // reopening the panel never replays an old draft.
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false,
      timer: ReturnType<typeof setTimeout> | undefined,
      source: EventSource | null = null,
      cursor = 0,
      genId: string | null = null,
      settled: string | null = null,
      lastBuffer = "";
    let accumulated: DesignerLiveState = empty;
    const consume = async (g: DesignerGeneration | null | undefined): Promise<void> => {
      if (cancelled || !g) return;
      if (genId !== g.id) {
        genId = g.id;
        cursor = 0;
        accumulated = empty;
      }
      if (g.stream) {
        accumulated = restoreStream(g.stream as never) as DesignerLiveState;
        cursor = g.stream.sequence;
      }
      const events = (g.events || []).filter((e) => e.sequence > cursor);
      cursor = Math.max(cursor, ...events.map((e) => e.sequence));
      accumulated = mergeEvents(accumulated as never, events) as DesignerLiveState;
      setLive(accumulated);
      setGeneration(g);
      const mine = owned.current.has(g.id);
      if (mine && g.status === "running" && accumulated.draftBuffer && accumulated.draftBuffer !== lastBuffer) {
        lastBuffer = accumulated.draftBuffer;
        postToCanvas(DRAFT, { buffer: lastBuffer }, canvas);
      }
      if (g.status === "running" || settled === g.id) return;
      settled = g.id;
      source?.close();
      source = null;
      const stored = await api<DesignerSession | null>(sessionPath(sessionId)).catch((e: unknown) => {
        if (errorStatus(e) !== 404) throw e;
        return null;
      });
      if (cancelled) return;
      if (!stored) {
        startOver();
        return;
      }
      setSession(stored);
      setLive(empty);
      if (!mine) return;
      owned.current.delete(g.id);
      const last = stored.messages?.at(-1);
      if (g.status === "completed" && last?.role === "assistant") {
        postToCanvas(REPLY, { generationId: g.id, message: parseReply(last).message, draft: replyDraft(last) }, canvas);
      } else {
        const failed = !["canceled", "cancelled"].includes(g.status);
        if (failed && g.error) {
          setError(g.error);
          setText((value) => value || pendingText.current);
        }
        postToCanvas(END, { error: failed ? g.error || "生成失败" : "" }, canvas);
      }
    };
    const connect = (): boolean => {
      if (source || cancelled || typeof EventSource === "undefined") return false;
      source = new EventSource(`${sessionPath(sessionId)}/generation?stream=1`);
      source.addEventListener("generation", (e: MessageEvent) => {
        void consume(JSON.parse(String(e.data)) as DesignerGeneration).catch((err: unknown) => !cancelled && setError(errorMessage(err)));
      });
      source.onerror = () => {
        source?.close();
        source = null;
        if (!cancelled) timer = setTimeout(poll, 500);
      };
      return true;
    };
    const poll = async (): Promise<void> => {
      try {
        const g = await api<DesignerGeneration>(`${sessionPath(sessionId)}/generation?after=${cursor}`);
        if (cancelled) return;
        await consume(g);
        if (g.status === "running" && !connect()) timer = setTimeout(poll, 300);
      } catch (e: unknown) {
        if (cancelled || errorStatus(e) === 404) return;
        setError(errorMessage(e));
        timer = setTimeout(poll, 2000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      source?.close();
    };
  }, [sessionId, generation?.id, canvas]);

  useEffect(() => {
    scroll.current?.scrollTo?.({ top: scroll.current.scrollHeight });
  }, [session?.messages?.length, live.answer, live.activity?.length]);

  function startOver(): void {
    owned.current.clear();
    setSession(null);
    setSessionId("");
    setGeneration(null);
    setLive(empty);
    setError("");
    postToCanvas(RESET, {}, canvas);
  }

  const selectEngine = useCallback((id: string): void => {
    const list = modelsFor(catalog, id);
    const next = list.find((m) => m.id === rememberedModel(id)) || list.find((m) => m.id === catalog.default) || list[0];
    if (!next) return;
    rememberModel(next.id, id);
    setModel(next.id);
  }, [catalog]);

  async function send(value = text): Promise<void> {
    const content = value.trim();
    if (!content || busy) return;
    if (!context.projectId) {
      setError("先在顶栏选择项目");
      return;
    }
    if (!modelAvailable || !engineChoice) {
      setError("请选择可用的执行器与模型，或在个人配置中添加模型。");
      return;
    }
    setError("");
    setStarting(true);
    let canvasRequested = false;
    try {
      let stored: DesignerSession | null = null;
      if (sessionId) {
        stored = await api<DesignerSession | null>(sessionPath(sessionId)).catch((e: unknown) => {
          if (errorStatus(e) !== 404) throw e;
          return null;
        });
        if (currentContext.current !== context) return;
        if (!stored) startOver();
      }
      canvasRequested = true;
      const begun = await beginOnCanvas(canvas);
      if (currentContext.current !== context) return;
      if (!begun.ok) throw new Error(begun.error || sopText("画布暂时不能编排", "Canvas is not ready for editing"));
      // A conversation stays on one CLI; another CLI starts a new one and
      // keeps the canvas.
      const locked = stored ? conversationEngine(stored.messages, catalog.models, stored.executor) : "";
      const target = engineChoice.executionTarget;
      const base = stored && (!locked || locked === engine) && sameDesignerTarget(stored.executionTarget, target) ? stored : null;
      const id = base?.id || newId();
      const message: DesignerMessage = { role: "user", content, createdAt: new Date().toISOString() };
      const g = await write<DesignerGeneration>("/api/assistant/generations", {
        surface: SURFACE,
        projectId: begun.projectId || context.projectId,
        sessionId: id,
        model,
        ...(target ? { executionTarget: target } : {}),
        approvalMode: "confirm",
        requireExactModel: !!model,
        workflowId: begun.workflowId ?? context.workflowId,
        canvas: begun.canvas ?? null,
        messages: [message],
      });
      if (currentContext.current !== context) return;
      owned.current.add(g.id);
      pendingText.current = content;
      setText("");
      setSession({ ...(base || { id, messages: [] }), messages: [...(base?.messages || []), message] });
      setLive(empty);
      setGeneration(g);
      if (id !== sessionId) setSessionId(id);
    } catch (e: unknown) {
      if (currentContext.current !== context) return;
      const msg = errorMessage(e);
      setError(msg);
      if (canvasRequested) postToCanvas(END, { error: msg }, canvas);
    } finally {
      if (currentContext.current === context) setStarting(false);
    }
  }

  async function stop(): Promise<void> {
    if (generation?.status !== "running") return;
    try {
      await write(`${sessionPath(sessionId)}/generation/cancel?generationId=${encodeURIComponent(generation.id)}`, {});
    } catch (e: unknown) {
      setError(errorMessage(e));
    }
  }

  const messages = session?.messages || [];
  const running = generation?.status === "running";
  const config = credentialHint(error);
  const configPath = config && config.field !== "executors" ? `/#/settings/credential/${encodeURIComponent(config.field)}` : "/#/settings/executors";
  return (
    <div className="sop-designer">
      <div className="sop-designer-scroll" ref={scroll}>
        {!messages.length && !running ? (
          <div className="sop-designer-intro">
            <h3>您好，我是 <em>AI 编排助手</em></h3>
            <p>描述要创建的流程，或指出现有流程中需要调整的步骤。</p>
            <div className="sop-designer-suggest-head">
              <span>可以试试这些场景：</span>
              <button type="button" onClick={() => setPage((n) => n + 1)}>换一批</button>
            </div>
            <div className="sop-designer-suggest">
              {scenarioPage(page).map(([label, prompt]) => (
                <button key={label} type="button" onClick={() => { setText(displayCopy(prompt)); input.current?.focus(); }}>{label}</button>
              ))}
            </div>
          </div>
        ) : null}
        {messages.map((message, index) => {
          if (message.role === "user") {
            return <div key={index} className="sop-designer-message user"><div className="user-bubble" data-i18n-skip="">{String(message.content ?? "")}</div></div>;
          }
          const draft = replyDraft(message);
          return (
            <div key={index} className="sop-designer-message assistant">
              <ReplyTimeline steps={message.activity || []} startedAt={message.startedAt} finishedAt={message.createdAt} />
              <RichContent message={message} projectId={context.projectId} />
              {draft ? <DraftNote
                draft={draft}
                onPlace={!busy && draft.tool === "workflows_save" ? (d) => postToCanvas(PLACE, { draft: d.body }, canvas) : null}
                onConfigureRole={!busy && draft.tool === "agents_save" ? (d) => postToCanvas(CONFIGURE_ROLE, { ...context, role: d.body }, canvas) : null}
              /> : null}
            </div>
          );
        })}
        {running && generation ? (
          <div className="sop-designer-message assistant live">
            <ReplyTimeline steps={live.activity || []} startedAt={generation.startedAt} live />
            {live.answer ? <RichContent message={live.answer} projectId={context.projectId} /> : null}
          </div>
        ) : null}
        {error ? <p role="alert" className="sop-designer-error">{error}{config ? <> <a href={configPath} target="_blank" rel="noopener noreferrer">检查凭据</a></> : null}</p> : null}
      </div>
      <form className="sop-designer-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <div className="composer">
          <textarea
            ref={input}
            rows={3}
            maxLength={2000}
            aria-label="描述要编排的流程"
            placeholder={messages.length ? "直接说要改哪里，例如：在实现后面加一个人工评审" : "告诉我你的目标，我来搞定…"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <footer className="composer-toolbar">
            {catalog.engines?.length ? <PermissionPicker
              label="CLI"
              placeholder="选择 CLI"
              disabled={busy}
              options={catalog.engines.map((item) => {
                const brand = engineBrand(item.id);
                const available = engineList.some(({ id }) => id === item.id);
                return {
                  ...item,
                  disabled: !available,
                  icon: "terminal",
                  label: item.name,
                  detail: available ? (item.executionMachine ? sopText(`${item.executionMachine} · 本机账号模型`, `${item.executionMachine} · Local account models`) : sopText(`使用 ${item.name} 模型`, `Use ${item.name} models`))
                    : item.unavailableReason || sopText("没有可用的模型，去个人配置添加。", "No models available. Add credentials in Personal settings."),
                  glyph: hasProviderLogo(brand) ? <ModelProviderIcon brand={brand} size={16} /> : null,
                };
              })}
              value={engineChoice ? engine : ""}
              onSelect={(id) => { if (!busy) selectEngine(id); }}
              open={menu === "engine"}
              onOpenChange={(open) => setMenu(open && !busy ? "engine" : null)}
            /> : null}
            {models.length ? <ModelPicker
              models={models}
              value={model}
              label={models.find((m) => m.id === model)?.name || "模型"}
              disabled={busy}
              open={menu === "model"}
              onOpenChange={(open) => setMenu(open && !busy ? "model" : null)}
              onSelect={(id) => {
                rememberModel(id, engine);
                setModel(id);
                input.current?.focus();
              }}
            /> : null}
            <span className="toolbar-spacer" />
            {running && generation ? (
              <button type="button" className="send-button stop" aria-label="停止生成" disabled={generation.cancelRequested} onClick={stop}>
                <HarnessIcon name="chat-stop" size={14} />
              </button>
            ) : (
              <button type="submit" className="send-button" aria-label="发送编排要求" disabled={busy || !text.trim() || !modelAvailable}>
                <HarnessIcon name="chat-send" size={20} />
              </button>
            )}
          </footer>
        </div>
        <small>
          {catalogState.loading ? "正在读取可用模型…" : catalogState.error ? <span role="alert">{catalogState.error} <button type="button" className="sop-designer-place" onClick={() => setCatalogRefresh((n) => n + 1)}>重试</button></span>
            : !context.projectId ? "先在顶栏选择项目" : !engineList.length ? <span>当前没有可用模型。<a href={configPath} target="_blank" rel="noopener noreferrer">去添加模型</a> · <button type="button" className="sop-designer-place" onClick={() => setCatalogRefresh((n) => n + 1)}>刷新模型</button></span>
              : <span>{engineChoice?.executionMachine ? sopText(`${engineChoice.executionMachine} · 本机账号 · `, `${engineChoice.executionMachine} · Local account · `) : ""}
                  仅生成草稿，确认后在画布上保存
                  {(catalog.engines?.length || 0) > engineList.length ? <> · <a href={configPath} target="_blank" rel="noopener noreferrer">配置执行器</a></> : null}
                </span>}
        </small>
      </form>
    </div>
  );
}
