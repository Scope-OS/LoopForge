import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  write,
  sessionPath,
  messageOffset,
  newId,
  mergeEvents,
  projectChange,
  canChatInProject,
  restoreStream,
  confirmationCaption,
  parseReply,
  type ApiAttachmentLike,
  type ApiMessageLike,
  type ApiProjectLike,
  type ApiSessionLike,
  type ApiUserLike,
  type LiveToolItem,
  type MergedStreamState,
  type StreamSnapshot,
} from "./api";
import type { KnowledgeRead } from "./knowledge-citations.js";
import type { ReferenceItem } from "./ReferenceInput";
import {
  reviewedOperation,
  operationError,
  sameDraftHistory,
  type OperationDraftLike,
  type OperationReviewOptions,
} from "./operations.js";
import { displayProjectName, uiText } from "./display-copy.js";
import { credentialHint, credentialFieldConfigured, type CredentialUserLike } from "./credentials.js";
import { cliFailureSettles, isCLIInstallNotice } from "./cli-install.jsx";
import { useExecutionMachines, type ExecutionMachineLike } from "./useExecutionMachines.js";
import { executionLocked, type ExecutionTargetSession } from "./execution-target.js";
import { knownEffort, modelEffort, type EffortModelLike } from "./effort.js";
import {
  EXECUTORS,
  concreteModel,
  conversationEngine,
  engineModels,
  engineOfModel,
  personalEngineConfigured,
  validCustomModelID,
  type EngineUserLike,
  type ExecutorInfo,
} from "./engines.js";
import { readComposerPreference, useComposerOptions, writeComposerPreference } from "./composer-preferences.js";
import {
  enqueue,
  holdQueue,
  nextQueued,
  queuedApproval,
  queuedMessage,
  readQueues,
  removeQueued,
  restoreQueued,
  writeQueues,
  type QueueMap,
  type QueuedMessage,
} from "./message-queue.js";
import type { ActivityEventData, ActivityEventEnvelope, ActivityStep } from "./activity.js";

export interface ChatUser extends ApiUserLike, EngineUserLike, CredentialUserLike {
  id: string;
  loginName?: string;
  chineseName?: string;
  codeBuddyApiKeyConfigured?: boolean;
}

export interface ChatProject extends ApiProjectLike {
  name: string;
  workflowId?: string;
  defaultRepositoryId?: string;
}

export interface ChatSandbox {
  id: string;
  name?: string;
  [key: string]: unknown;
}

export interface RunnerModelRaw {
  id: string;
  name?: string;
  reasoningEfforts?: string[];
  discoveredReasoningEfforts?: string[];
  efforts?: Record<string, string>;
}

export interface ChatModelEntry extends EffortModelLike {
  id: string;
  engine?: string;
  name?: string;
  disabled?: boolean;
  unavailable?: boolean;
  efforts?: string[];
  effortModelIds?: Record<string, string>;
}

export interface CatalogEngineEntry {
  id: string;
  name?: string;
  configured?: boolean;
  serverMissing?: boolean;
  serverInstallable?: boolean;
}

export interface AccountDefaults {
  executor?: string;
  model?: string;
  effort?: string;
  approval?: string;
}

export interface ModelCatalogResponse {
  preferences?: AccountDefaults | null;
  models?: ChatModelEntry[];
  engines?: CatalogEngineEntry[];
  default?: string;
  defaultEfforts?: string[];
  sponsoredModels?: string[];
  sponsoredModel?: string;
  cursorModelsPending?: boolean;
  error?: string;
}

export interface ProviderCatalog {
  models?: ChatModelEntry[];
  default?: string;
  customModel?: boolean;
  error?: string;
}

export interface ChatMessage extends ApiMessageLike {
  role: string;
  content: unknown;
  generationId?: string;
  activityRef?: string | null;
  activity?: ActivityEventData[];
  unfinished?: string | null;
  failure?: { message?: string; summary?: string } | null;
  authorId?: string | number;
  authorName?: string;
  startedAt?: string;
  createdAt?: string;
  attachments?: ApiAttachmentLike[];
  references?: ReferenceItem[];
  knowledgeReads?: KnowledgeRead[] | null;
}

export interface ChatSessionTitleFields {
  title?: string;
  displayTitle?: string;
  titleEdited?: boolean;
  titleGenerated?: boolean;
}

export interface ChatSession
  extends Omit<ApiSessionLike, "runId" | "workspaceRunId" | "ownWorkspaceRunIds">,
    ExecutionTargetSession,
    ChatSessionTitleFields {
  id: string;
  projectId?: string;
  issueId?: string;
  issueUnavailable?: boolean;
  executor?: string;
  model?: string;
  effort?: string;
  readOnly?: boolean;
  runtimeMode?: string;
  sandboxProfileId?: string;
  knowledgeRestricted?: boolean;
  knowledgeRefs?: unknown[];
  projectName?: string;
  taskId?: string;
  source?: string;
  runStatusLabel?: string;
  archived?: boolean;
  createdAt?: string;
  participants?: Array<{ id: string | number; name?: string }>;
  executionTarget?: { pool?: string; runnerId?: string };
  executionTargetLocked?: boolean;
  historyRevision?: number;
  updatedAt?: string;
  recentClientRequestIds?: string[];
  messages?: ChatMessage[];
}

export interface ChatGeneration {
  id: string;
  status: string;
  sessionId?: string;
  startedAt?: string;
  updatedAt?: string;
  error?: string;
  failure?: { message?: string } | null;
  sessionUpdatedAt?: string;
  stream?: (StreamSnapshot & { sequence: number }) | null;
  events?: Array<ActivityEventEnvelope & { sequence: number }>;
  runtimeMode?: string;
  workspaceRunId?: string;
  cancelRequested?: boolean;
  steer?: boolean;
  clientRequestId?: string;
  executionTarget?: { pool?: string; runnerId?: string };
  issueUnavailable?: boolean;
}

export interface ChatSelectionState {
  executor: string;
  model: string | null;
  effort: string | null;
}

export interface ChatLiveState {
  answer: string;
  thinking: string;
  tools: LiveToolItem[];
  plainAnswer?: string;
  draftBuffer?: string;
  draftMessage?: string;
  activity?: ActivityStep[];
}

export interface ChatMachine extends ExecutionMachineLike {
  ownerUserId?: string;
  runtimes?: Array<{ provider?: string; authMode?: string; status?: string }>;
  loginModels?: Record<string, RunnerModelRaw[]>;
}

interface LoadedWorkspaceState {
  id: string;
  workflow?: {
    sandboxSnapshot?: { profile?: ChatSandbox };
    sandboxProfileId?: string;
  };
  execution?: Record<string, unknown>;
  error?: string;
}

interface StopRequestState {
  sessionId: string;
  generationId: string;
}

interface SteeringRequest {
  sessionId: string;
  generationId: string;
  item: QueuedMessage;
  pending: boolean;
  endedAt?: number;
}

interface ComposerChoice {
  executor: string;
  model: string | null;
  effort: string;
}

interface PendingDraftState {
  projectId: string;
  issueId: string;
  isActive?: () => boolean;
  choice: ComposerChoice | null;
}

interface ResolvedComposerModel {
  personalMachineId: string;
  agyAccountKey: string;
  catalogToLoad: string;
  codeBuddy: boolean;
  executorModels: ChatModelEntry[];
  canEnterCustomModel: boolean;
  sponsored: boolean;
  activeModelEntry: ChatModelEntry | undefined;
  activeModel: string;
  activeEffort: string;
  unavailableAgyVariant: string | false;
}

export interface ChatSendOptions {
  text: string;
  attachments?: ApiAttachmentLike[];
  references?: ReferenceItem[];
  approvalMode?: string;
  approvalUserId?: string | number;
  approvalProjectId?: string;
  onSessionCreated?: (session: ChatSession) => void;
  isDraftActive?: () => boolean;
  messagesOverride?: ChatMessage[] | null;
  expectedSessionUpdatedAt?: string;
  fromQueue?: boolean;
}

function errorMessage(e: unknown): string {
  return e instanceof Error
    ? e.message
    : typeof e === "object" && e !== null && "message" in e
      ? String((e as { message?: unknown }).message ?? "")
      : String(e ?? "");
}

function errorStatus(e: unknown): number | undefined {
  return typeof e === "object" &&
    e !== null &&
    "status" in e &&
    typeof (e as { status?: unknown }).status === "number"
    ? (e as { status: number }).status
    : undefined;
}

function knownExecutor(id?: string | null): string {
  if (id === "claude") return "claude-code";
  return id && EXECUTORS.some((item) => item.id === id) ? id : "codebuddy";
}
function storedExecutor(): string {
  return knownExecutor(readComposerPreference("executor"));
}

// A CLI's fallback list uses bare model IDs, while the personal catalog
// prefixes them with the CLI. Both spellings share the same preference.
function unprefixedModel(executor: string, model?: string | null): string | null | undefined {
  const prefix = executor + ":";
  return model?.startsWith(prefix) ? model.slice(prefix.length) : model;
}

function findExecutorModel(
  list: ReadonlyArray<ChatModelEntry>,
  executor: string,
  model?: string | null,
): ChatModelEntry | undefined {
  const id = unprefixedModel(executor, model);
  if (!id) return undefined;
  return list.find((item) => unprefixedModel(executor, item.id) === id) ??
    list.find((item) => item.efforts?.some((level) => item.effortModelIds?.[level] === id));
}

function effortPreference(executor: string, model?: string | null): string {
  return `effort.${executor}.${unprefixedModel(executor, model)}`;
}

const runnerLoginExecutors = ["codex", "claude-code", "agy"];
const historyPendingMessage = "正在补齐更早的对话，请稍候再操作。";

// A CLI the owner unchecked on the machine is reported as "disabled" and the
// server refuses it, so it must not be offered as a login-backed executor.
function usesRunnerLogin(machine: ChatMachine | undefined, executor: string): boolean {
  return Boolean(
    runnerLoginExecutors.includes(executor) &&
      machine?.runtimes?.some(
        (runtime) =>
          runtime.provider === executor &&
          runtime.status !== "disabled" &&
          runtime.authMode !== "personal",
      ),
  );
}

function runnerModelEntries(models: ReadonlyArray<RunnerModelRaw> | undefined, executor: string): ChatModelEntry[] {
  return (models || []).filter((model) => concreteModel(model, executor)).map((model) => ({
    id: `${executor}:${model.id}`,
    engine: executor,
    name: model.name || model.id,
    efforts: model.reasoningEfforts ?? model.discoveredReasoningEfforts,
    effortModelIds: model.efforts,
  }));
}

// Use the first requested preference that is available for this executor.
function preferredModel(
  list: ReadonlyArray<ChatModelEntry>,
  executor: string,
  allowCustom: boolean,
  ...preferences: Array<string | null | undefined>
): string {
  const available = list.filter((model) => !model.disabled && !model.unavailable);
  for (const id of preferences) {
    if (!id || !concreteModel({ id }, executor)) continue;
    const listed = findExecutorModel(available, executor, id);
    if (listed) return id;
    if (allowCustom && !EXECUTORS.some((other) => other.id !== executor && id.startsWith(other.id + ":"))) {
      const bare = unprefixedModel(executor, id);
      if (bare && validCustomModelID(bare)) return executor + ":" + bare;
    }
  }
  return available[0]?.id || "";
}

// Mirrors errAssistantSponsoredModel in internal/httpapi/assistant_sponsor.go;
// credentialHint turns it into a "去配置" button.
export function sponsoredModelMessage(models: ReadonlyArray<string> = []): string {
  return `平台共享 CodeBuddy 支持以下模型（${models.join("、")}）。使用其他模型时，请选择已配置个人凭据的执行器`;
}

// The models a user without their own key may chat with, the default first.
export function sponsoredModelList(catalog: ModelCatalogResponse | null | undefined): string[] {
  const listed = Array.isArray(catalog?.sponsoredModels) ? catalog.sponsoredModels.filter(Boolean) : [];
  if (listed.length) return listed;
  return catalog?.sponsoredModel ? [catalog.sponsoredModel] : [];
}
const PROJECT_LIST_TOOLS = new Set([
  "projects_save",
  "projects_delete",
  "projects_restore",
]);
const initialProject =
  new URLSearchParams(location.search).get("projectId") || "";

class ComposerModelError extends Error {}

function withSessionTitle<TSession extends ChatSessionTitleFields>(
  session: TSession,
  source: ChatSessionTitleFields,
): TSession {
  const { title, displayTitle, titleEdited, titleGenerated } = source;
  if (session.title === title && session.displayTitle === displayTitle &&
      session.titleEdited === titleEdited && session.titleGenerated === titleGenerated) return session;
  return { ...session, title, displayTitle, titleEdited, titleGenerated };
}

export function useChat() {
  const stopRequestRef = useRef<StopRequestState | null>(null);
  const accountDefaultsRef = useRef<AccountDefaults | null>(null);
  const draftExecutorPicked = useRef(false);
  const userRead = useRef(0);
  const [identity, setIdentity] = useState<ChatUser | null>(null),
    [projects, setProjects] = useState<ChatProject[]>([]),
    [sandboxes, setSandboxes] = useState<ChatSandbox[]>([]),
    [draftKnowledgeRefs, setDraftKnowledgeRefs] = useState<unknown[]>([]),
    [sandboxProfileId, setSandboxProfileId] = useState(""),
    [sandboxBusy, setSandboxBusy] = useState(false),
    [loadedWorkspace, setLoadedWorkspace] = useState<LoadedWorkspaceState | null>(null),
    [users, setUsers] = useState<ChatUser[]>([]),
    [draftIssueId, setDraftIssueId] = useState(
      new URLSearchParams(location.search).get("issueId") || "",
    ),
    [models, setModels] = useState<ChatModelEntry[]>([]),
    [catalogEngines, setCatalogEngines] = useState<CatalogEngineEntry[]>([]),
    [accountDefaults, setAccountDefaults] = useState<AccountDefaults | null>(null),
    [modelCatalogRefresh, requestModelCatalogRefresh] = useState(0),
    [sessions, setSessions] = useState<ChatSession[]>([]),
    [session, setSession] = useState<ChatSession | null>(null),
    [activeId, setActiveId] = useState<string | null>(
      new URLSearchParams(location.search).get("session") || null,
    ),
    // The last conversation reached by opening it rather than by creating it;
    // the header reveals that conversation's title once it has loaded.
    [revealId, setRevealId] = useState<string | null>(activeId),
    [projectId, setProjectId] = useState(initialProject),
    [selection, setSelection] = useState<ChatSelectionState>(() => ({ executor: storedExecutor(), model: null, effort: null })),
    [codeBuddyDefault, setCodeBuddyDefault] = useState<ChatModelEntry>({ id: "default", name: "默认" }),
    [sponsoredModels, setSponsoredModels] = useState<string[]>([]),
    [providerCatalogs, setProviderCatalogs] = useState<Record<string, ProviderCatalog>>({}),
    [generation, setGeneration] = useState<ChatGeneration | null>(null),
    [stopRequest, setStopRequest] = useState<StopRequestState | null>(null),
    [live, setLive] = useState<ChatLiveState>({ answer: "", thinking: "", tools: [] }),
    [error, setError] = useState(""),
    [ready, setReady] = useState(false),
    [submitting, setSubmitting] = useState(false),
    [steerOnSend, setSteerOnSend] = useState(false),
    // Messages sent while a reply runs, per conversation (see message-queue.js).
    [queues, setQueues] = useState<QueueMap>(readQueues),
    // The generation whose final transcript has been loaded. A queued message
    // waits for it, so it is sent after the finished (or unfinished) reply.
    [settledId, setSettledId] = useState<string | null>(null),
    // The conversation whose reply status has been fetched since it was
    // opened. Until then a reply may still be running there, so queued
    // messages must not go out (they would be rejected and get lost).
    [generationKnown, setGenerationKnownState] = useState<string | null>(null),
    // A queued message sent with "send now": it interrupts the running reply
    // and stays on screen until the server's follow-up turn has started.
    [steering, setSteering] = useState<{ sessionId: string; item: QueuedMessage } | null>(null);
  // The users endpoint returns a complete snapshot. Credentials omitted
  // after deletion must not survive in the authenticated user's profile.
  const user: ChatUser | null = useMemo(
    () => (identity ? { ...identity, ...users.find((row) => row.id === identity.id) } : null),
    [identity, users],
  );
  const generationKnownRef = useRef<string | null>(null);
  const generationRevision = useRef(0);
  const setGenerationKnown = useCallback((id: string | null): void => {
    generationKnownRef.current = id;
    setGenerationKnownState(id);
  }, []);
  const { readOptions, saveOptions } = useComposerOptions(user?.isGuest ? "guest" : user?.id);
  const executionMachines = useExecutionMachines(
    user?.isGuest ? null : user?.id,
    submitting || generation?.status === "running",
    !!session?.readOnly,
    setError,
    bindExecutionMachine,
    session?.executionTarget,
    projectId,
  );
  const currentId = useRef<string | null>(activeId),
    sessionRef = useRef<ChatSession | null>(session),
    projectRef = useRef(projectId),
    globalProject = useRef(initialProject),
    submittingRef = useRef(false),
    savingDraft = useRef<PendingDraftState | null>(null),
    catalogRequests = useRef(new Map<string, Promise<ProviderCatalog>>()),
    sandboxBusyRef = useRef(false),
    applyingRef = useRef(new Set<string>()),
    dispatchingRef = useRef(false),
    steeringRef = useRef<SteeringRequest | null>(null),
    selectRef = useRef<((id: string, opts?: { external?: boolean }) => Promise<void>) | null>(null);
  currentId.current = activeId;
  sessionRef.current = session;
  projectRef.current = projectId;
  const renamedTitles = useRef(new Map<string, ChatSessionTitleFields>());
  const mergeRenamedTitle = useCallback(
    <T extends ChatSessionTitleFields & { id?: string }>(
      stored: T,
      titlesAtRequest: Map<string, ChatSessionTitleFields>,
    ): T => {
      const renamed = stored?.id ? renamedTitles.current.get(stored.id) : undefined;
      return renamed && stored?.id && renamed !== titlesAtRequest.get(stored.id)
        ? withSessionTitle(stored, renamed)
        : stored;
    },
    [],
  );
  const readSession = useCallback(async (id: string, { recent = false, view = "" }: { recent?: boolean; view?: string } = {}): Promise<ChatSession> => {
    const titlesAtRequest = renamedTitles.current;
    const mode = recent ? "recent" : view;
    const path = sessionPath(id) + (mode ? `?view=${mode}` : "");
    return mergeRenamedTitle(await api<ChatSession>(path), titlesAtRequest);
  }, [mergeRenamedTitle]);
  const activityRequests = useRef(new Map<string, Promise<unknown>>());
  const loadActivity = useCallback((
    id: string,
    index: string | number,
    ref: string,
    cursor: string | number = 0,
    dispatch = "",
  ): Promise<unknown> => {
    const query = new URLSearchParams({
      view: "activity",
      index: String(index),
      ref,
      cursor: String(cursor),
    });
    if (dispatch) query.set("dispatch", dispatch);
    const path = `${sessionPath(id)}?${query}`;
    const pending = activityRequests.current.get(path);
    if (pending) return pending;
    const request = api(path).then(page => Array.isArray(page) ? { events: page } : page)
      .finally(() => activityRequests.current.delete(path));
    activityRequests.current.set(path, request);
    return request;
  }, []);
  const refreshSessions = useCallback(async (): Promise<void> => {
    const titlesAtRequest = renamedTitles.current;
    const rows = (await api<ChatSession[] | null>("/api/assistant/sessions") || [])
      .map((row) => mergeRenamedTitle(row, titlesAtRequest));
    setSessions(rows);
    const row = rows.find((item) => item.id === currentId.current);
    if (row?.title) {
      setSession((prev) =>
        prev?.id === row.id && (!prev.titleEdited || row.titleEdited)
          ? withSessionTitle(prev, row)
          : prev,
      );
    }
  }, [mergeRenamedTitle]);
  const changeURL = useCallback((id: string | null): void => {
    const url = new URL(location.href);
    url.searchParams.delete("issueId");
    if (id) url.searchParams.set("session", id);
    else url.searchParams.delete("session");
    history.replaceState({}, "", url);
    window.parent !== window &&
      window.parent.postMessage(
        { type: "agentflow-chat-session", sessionId: id || "" },
        location.origin,
      );
  }, []);
  const syncProject = useCallback((id: string): void => {
    globalProject.current = id;
    window.parent !== window &&
      window.parent.postMessage(
        { type: "agentflow-chat-project", projectId: id },
        location.origin,
      );
  }, []);
  const open = useCallback(
    (id: string | null): void => {
      if (id === currentId.current && sessionRef.current?.id === id) return;
      setError("");
      generationRevision.current++;
      setGeneration(null);
      setGenerationKnown(null);
      setSettledId(null);
      setLive({ answer: "", thinking: "", tools: [] });
      sessionRef.current = null;
      setSession(null);
      executionMachines.resetMachine();
      draftExecutorPicked.current = false;
      setSelection((options) => ({ executor: id ? options.executor : accountDefaultsRef.current?.executor || storedExecutor(), model: null, effort: null }));
      setSandboxProfileId("");
      setDraftKnowledgeRefs([]);
      currentId.current = id;
      setActiveId(id);
      if (id) setRevealId(id);
      changeURL(id);
    },
    [changeURL, executionMachines.resetMachine, setGenerationKnown],
  );
  const newChat = useCallback((): void => {
    setDraftIssueId("");
    open(null);
  }, [open]);
  function restoreConversationModel(
    stored: ChatSession,
    { running = false, preserveChoice = false }: { running?: boolean; preserveChoice?: boolean } = {},
  ): ComposerChoice {
    const picked = readOptions(`model.${stored.id}`) as Partial<ComposerChoice>;
    const recordedExecutor = knownExecutor(stored.executor || engineOfModel(stored.model, models));
    const locked = conversationEngine(stored.messages, models, recordedExecutor) ||
      (running ? recordedExecutor : "");
    const engine = knownExecutor(locked || picked.executor || recordedExecutor);
    const chosenSource = picked.executor === engine ? picked : stored;
    const choice: ComposerChoice = {
      executor: engine,
      model: chosenSource.model || null,
      effort: chosenSource.effort ?? "",
    };
    setSelection((current) => {
      if (!preserveChoice || (locked && current.executor !== engine) ||
          (current.executor === engine && picked.executor !== engine)) return choice;
      return current;
    });
    return choice;
  }
  // History can arrive before the model catalog. Use the current catalog even
  // for a read that started during boot, and restore older unprefixed models
  // once the catalog becomes available.
  const restoreReceivedModel = useRef<typeof restoreConversationModel | null>(null);
  restoreReceivedModel.current = ready ? restoreConversationModel : null;
  useEffect(() => {
    if (ready && sessionRef.current) restoreReceivedModel.current?.(sessionRef.current);
  }, [ready]);
  function receiveSession(stored: ChatSession | null | undefined, running = false): void {
    if (!stored || currentId.current !== stored.id) return;
    // A tail that arrives after the full transcript must not hide earlier turns.
    if (sessionRef.current?.id === stored.id && !sessionRef.current.messagesPartial && stored.messagesPartial) return;
    const opening = sessionRef.current?.id !== stored.id;
    restoreReceivedModel.current?.(stored, { running, preserveChoice: !opening });
    if (opening) {
      changeURL(stored.id);
      setProjectId(stored.projectId || "");
      syncProject(stored.projectId || "");
    }
    sessionRef.current = stored;
    setSession(stored);
  }
  const applyModelCatalog = useCallback((catalog: ModelCatalogResponse): void => {
    accountDefaultsRef.current = catalog.preferences || null;
    setAccountDefaults(accountDefaultsRef.current);
    setModels(catalog.models || []);
    setCatalogEngines(catalog.engines || []);
    setCodeBuddyDefault({ id: catalog.default || "default", name: "默认", efforts: catalog.defaultEfforts });
    setSponsoredModels(sponsoredModelList(catalog));
  }, []);
  useEffect(() => {
    if (!user?.id || user.isGuest) {
      setSteerOnSend(false);
      return;
    }
    let current = true, revision = 0;
    const refreshPrefs = (): Promise<void> => {
      const requested = ++revision;
      return api<{ steerOnSend?: boolean } | null>("/api/assistant/preferences")
        .then((prefs) => {
          if (current && requested === revision) setSteerOnSend(!!prefs?.steerOnSend);
        })
        .catch(() => {});
    };
    const onMessage = (event: MessageEvent): void => {
      if (event.source === window.parent && event.origin === location.origin &&
          (event.data as { type?: unknown } | null)?.type === "agentflow-assistant-preferences-changed")
        void refreshPrefs();
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState === "visible") void refreshPrefs();
    };
    void refreshPrefs();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("message", onMessage);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("message", onMessage);
    };
  }, [user?.id, user?.isGuest]);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let connectionError = "";
    async function load(): Promise<void> {
      try {
        const [, projectRows, catalog, userRows, sandboxRows] = await Promise.all([
          api<{ user: ChatUser }>("/api/auth/current").then((auth) => {
            if (current) setIdentity(auth.user);
          }),
          api<ChatProject[] | null>("/api/projects"),
          api<ModelCatalogResponse>("/api/assistant/models"),
          api<ChatUser[] | null>("/api/users"),
          api<ChatSandbox[] | null>("/api/sandboxes"),
        ]);
        if (!current) return;
        setUsers(userRows || []);
        setProjects(projectRows || []);
        setSandboxes(sandboxRows || []);
        applyModelCatalog(catalog);
        if (catalog.cursorModelsPending) requestModelCatalogRefresh((revision) => revision + 1);
        if (!current) return;
        const recovered = connectionError;
        setError((old) => (old === recovered ? "" : old));
        setReady(true);
        // The history list fills the sidebar. It must not sit in front of the
        // open conversation or the signal that the workbench can be shown.
        void refreshSessions().catch(() => {});
      } catch (e) {
        if (!current) return;
        const status = errorStatus(e);
        const retry = !status || status >= 500;
        connectionError = retry ? "连接暂时中断，正在重连…" : errorMessage(e);
        setError(connectionError);
        if (retry) timer = setTimeout(load, 2000);
      }
    }
    void load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [applyModelCatalog, refreshSessions]);
  const identityKnown = !!identity;
  useEffect(() => {
    if (!identityKnown || !activeId) return;
    const requestedId = activeId;
    // send/edit already supplied this session. Reloading it here can return an
    // older empty snapshot and erase the optimistic message during generation.
    if (sessionRef.current?.id === requestedId) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let connectionError = "";
    async function load(): Promise<void> {
      try {
        if (sessionRef.current?.id !== requestedId) {
          const preview = await readSession(requestedId, { recent: true });
          if (!current || currentId.current !== requestedId) return;
          if (sessionRef.current?.id !== requestedId) {
            receiveSession(preview);
            const recovered = connectionError;
            setError((old) => (old === recovered ? "" : old));
          }
        }
        if (!current || currentId.current !== requestedId || !sessionRef.current?.messagesPartial) return;
        const stored = await readSession(requestedId, { view: "transcript" });
        if (!current || currentId.current !== requestedId) return;
        // This read only completes the tail. A write made meanwhile (binding a
        // project, sandbox, knowledge, linked issue) already replaced the tail
        // with the complete conversation it saved; the server may have served
        // this read before that write, so it must not undo it.
        if (sessionRef.current?.id === requestedId && !sessionRef.current.messagesPartial) return;
        receiveSession(stored);
        const recovered = connectionError;
        setError((old) => (old === recovered ? "" : old));
      } catch (e) {
        if (!current || currentId.current !== requestedId) return;
        // The tail is already on screen. A failed full read still has to retry,
        // otherwise the composer stays blocked on messagesPartial.
        if (sessionRef.current?.id === requestedId && !sessionRef.current.messagesPartial) return;
        const status = errorStatus(e);
        const retry = !status || status >= 500;
        if (!retry && sessionRef.current?.id === requestedId) {
          // The server refused the full transcript (deleted, access revoked).
          // Drop the tail too: it cannot be completed, so it must not stay on
          // screen as a conversation that only waits for its history.
          sessionRef.current = null;
          setSession(null);
        }
        connectionError = retry ? "连接暂时中断，正在重连…" : errorMessage(e);
        setError(connectionError);
        if (retry) timer = setTimeout(load, 2000);
      }
    }
    void load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [activeId, identityKnown, readSession, syncProject]);
  useEffect(() => {
    if (!ready) return;
    const timer = setInterval(
      () => void refreshSessions().catch(() => {}),
      10000,
    );
    return () => clearInterval(timer);
  }, [ready, refreshSessions]);
  const titlePromptContent = (session?.messages || []).find((message) => message.role === "user")?.content;
  const titlePrompt = typeof titlePromptContent === "string" ? titlePromptContent : String(titlePromptContent || "");
  useEffect(() => {
    if (!ready || !session?.id || session.titleEdited || session.titleGenerated) return;
    if (!titlePrompt.trim()) return;
    const targetSessionId = session.id;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const stored = await readSession(targetSessionId, { view: "title" });
        if (cancelled || currentId.current !== targetSessionId || !stored?.title) return;
        if (stored.title === sessionRef.current?.title && !stored.titleGenerated && !stored.titleEdited) return;
        setSession((prev) =>
          prev && prev.id === stored.id && !prev.titleEdited
            ? withSessionTitle(prev, stored)
            : prev,
        );
        setSessions((rows) =>
          (rows || []).map((item) =>
            item.id === stored.id
              ? withSessionTitle(item, stored)
              : item,
          ),
        );
      } catch {
        // The next tick retries. The prompt title stays until a summary arrives.
      }
    }, 2000);
    const stopTimer = setTimeout(() => clearInterval(timer), 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(stopTimer);
    };
  }, [readSession, ready, session?.id, session?.title, session?.titleEdited, session?.titleGenerated, titlePrompt]);
  const openedId = session?.id;
  useEffect(() => {
    if (!ready || !activeId || openedId !== activeId) return;
    const targetId = activeId;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let source: EventSource | null = null;
    let cursor = 0;
    let genId: string | null = null;
    let loaded: string | null = null;
    let connectionError = "";
    let accumulated: MergedStreamState | ChatLiveState = { answer: "", thinking: "", tools: [] };
    const isCurrent = (revision: number): boolean =>
      !cancelled && currentId.current === targetId && generationRevision.current === revision;
    const schedulePoll = (delay: number): void => {
      if (cancelled || currentId.current !== targetId) return;
      clearTimeout(timer);
      timer = setTimeout(poll, delay);
    };
    const consume = async (g: ChatGeneration, revision: number): Promise<void> => {
      if (!isCurrent(revision)) return;
      if (connectionError) {
        const recovered = connectionError;
        connectionError = "";
        setError((current) => (current === recovered ? "" : current));
      }
      const running = g.status === "running";
      const staleTranscript = !!g.sessionUpdatedAt && sessionRef.current?.updatedAt !== g.sessionUpdatedAt;
      const needsTranscript = running ? genId !== g.id : loaded !== g.id || staleTranscript;
      const sameTranscript = !running && !!g.sessionUpdatedAt && !staleTranscript &&
        sessionRef.current?.messages?.at(-1)?.generationId === g.id;
      if (needsTranscript) {
        // Pause sends until the transcript and CLI for this turn are loaded.
        // A new turn can come from steering or from another member.
        setGenerationKnown(null);
        if (!running) {
          source?.close();
          source = null;
        }
        if (!sameTranscript) {
          const stored = await readSession(targetId, { view: "transcript" });
          if (!isCurrent(revision)) return;
          receiveSession(stored, running);
        }
        if (!running) {
          loaded = g.id;
          setSettledId(g.id);
        }
      }
      if (genId !== g.id) {
        genId = g.id;
        cursor = 0;
        accumulated = { answer: "", thinking: "", tools: [] };
      }
      if (g.stream) {
        accumulated = restoreStream(g.stream);
        cursor = g.stream.sequence;
      }
      const events = (g.events || []).filter((e) => e.sequence > cursor);
      // Old persisted generations can lack a snapshot; use their surviving tail
      // once instead of polling the same missing beginning forever.
      cursor = Math.max(cursor, ...events.map((e) => e.sequence));
      accumulated = mergeEvents(accumulated, events);
      setLive(accumulated);
      setGeneration(g);
      setGenerationKnown(targetId);
      if (!running) setStopRequest((old) => old?.generationId === g.id ? null : old);
      if (running && g.runtimeMode && ["platform", "workspace"].includes(g.runtimeMode)) {
        setSession((stored) => {
          if (stored?.id !== targetId) return stored;
          const workspaceRunId = g.workspaceRunId || stored.workspaceRunId;
          if (stored.runtimeMode === g.runtimeMode && workspaceRunId === stored.workspaceRunId) return stored;
          return { ...stored, runtimeMode: g.runtimeMode, workspaceRunId };
        });
      }
      if (!running && needsTranscript) {
        if (!sameTranscript) await refreshSessions();
        if (isCurrent(revision) && g.error && !["canceled", "cancelled"].includes(g.status))
          setError(g.error);
      }
    };
    const connect = (revision: number): boolean => {
      if (source || cancelled || typeof EventSource === "undefined")
        return false;
      source = new EventSource(`${sessionPath(targetId)}/generation?stream=1`);
      const stream = source;
      const close = (): void => {
        if (source !== stream) return;
        stream.close();
        source = null;
      };
      let updates = Promise.resolve();
      stream.addEventListener("generation", (e) => {
        const g = JSON.parse((e as MessageEvent<string>).data) as ChatGeneration;
        updates = updates
          .then(async () => {
            if (cancelled || source !== stream) return;
            await consume(g, revision);
            if (!isCurrent(revision)) {
              close();
              schedulePoll(200);
            } else if (g.status !== "running") schedulePoll(2000);
          })
          .catch((error) => {
            if (cancelled || (source && source !== stream)) return;
            close();
            if (isCurrent(revision)) setError(errorMessage(error));
            schedulePoll(2000);
          });
      });
      stream.onerror = () => {
        stream.close();
        void updates.then(() => {
          if (cancelled || source !== stream) return;
          close();
          schedulePoll(500);
        });
      };
      return true;
    };
    const poll = async (): Promise<void> => {
      let generationFound = false;
      const revision = generationRevision.current;
      try {
        if (submittingRef.current) {
          schedulePoll(500);
          return;
        }
        // Older replies may have their only surviving trace in /generation.
        // Ask for just the status when this exact reply already owns a trace.
        const reply = sessionRef.current?.messages?.at(-1);
        const saved = reply?.role === "assistant" && (reply.activityRef || reply.activity?.length)
          ? reply.generationId : "";
        const condition = saved ? "&savedReply=" + encodeURIComponent(saved) : "";
        const g = await api<ChatGeneration>(
          `${sessionPath(targetId)}/generation?after=${cursor}${condition}`,
        );
        if (!isCurrent(revision)) return schedulePoll(200);
        generationFound = true;
        await consume(g, revision);
        if (!isCurrent(revision)) return schedulePoll(200);
        if (g.status === "running" && connect(revision)) return;
        schedulePoll(g.status === "running" ? 200 : 2000);
      } catch (e) {
        if (!isCurrent(revision)) return schedulePoll(200);
        // No reply was ever started here: nothing can be running.
        const status = errorStatus(e);
        if (status === 404 && !generationFound) setGenerationKnown(targetId);
        else {
          connectionError = status ? errorMessage(e) : "连接暂时中断，正在重连…";
          setError(connectionError);
        }
        schedulePoll(2000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      source?.close();
    };
  }, [activeId, openedId, readSession, ready, refreshSessions, setGenerationKnown]);
  const selectProject = useCallback(
    async (id: string, { external: _external = false }: { external?: boolean } = {}): Promise<void> => {
      const current = sessionRef.current;
      const strategy = projectChange(current, id);
      setError("");
      if (strategy === "bind" && current) {
        if (generation?.status === "running" || submittingRef.current) {
          setError("请先停止当前生成，再绑定项目。");
          return;
        }
        try {
          const saved = await write<ChatSession>(
            sessionPath(current.id),
            // Another device may have renamed the session since this one read it.
            // Binding changes metadata only. Without messages the server keeps
            // the stored transcript, so a recent-only view or a copy that missed
            // newer turns cannot overwrite it.
            {
              ...current, projectId: id,
              title: undefined, titleEdited: undefined, titleGenerated: undefined,
              messages: undefined, messagesPartial: undefined, messagesOffset: undefined,
            },
            "PUT",
          );
          if (currentId.current === current.id) sessionRef.current = saved;
          setSession(saved);
          setProjectId(id);
          syncProject(id);
          await refreshSessions();
        } catch (e) {
          setError(errorMessage(e));
        }
        return;
      }
      if (strategy === "new") newChat();
      if (id !== projectRef.current) {
        setSandboxProfileId(""); setDraftKnowledgeRefs([]);
        setDraftIssueId("");
        const url = new URL(location.href);
        url.searchParams.delete("issueId");
        history.replaceState({}, "", url);
      }
      setProjectId(id);
      syncProject(id);
    },
    [generation?.status, newChat, refreshSessions, syncProject],
  );
  selectRef.current = selectProject;
  // Starts a new conversation in a project without binding or leaving the
  // conversation that is open now (selectProject would bind a personal one).
  const startProjectDraft = useCallback(
    (id: string): void => {
      newChat();
      if (id === projectRef.current) return;
      setSandboxProfileId(""); setDraftKnowledgeRefs([]);
      setProjectId(id);
      syncProject(id);
    },
    [newChat, syncProject],
  );
  // The page's project switcher defaults to the first project, which a new
  // user usually has not joined. Start their new chats as personal chats
  // instead of failing on the first message. The parent page keeps its
  // project; only this draft drops it.
  useEffect(() => {
    if (!ready || activeId || !projectId) return;
    const project = projects.find((p) => p.id === projectId);
    if (project && !canChatInProject(project, user)) setProjectId("");
  }, [ready, activeId, projectId, projects, user]);
  useEffect(() => {
    const listener = (e: MessageEvent): void => {
      if (
        e.source !== window.parent ||
        e.origin !== location.origin ||
        !e.data ||
        typeof e.data !== "object"
      ) return;
      const data = e.data as {
        type?: unknown;
        sessionId?: unknown;
        projectId?: unknown;
        initial?: unknown;
      };
      if (data.type === "agentflow-environments-changed" && ready) {
        void Promise.all([api("/api/sandboxes"), api("/api/projects")])
          .then(([sandboxRows, projectRows]) => {
            if (Array.isArray(sandboxRows)) setSandboxes(sandboxRows as ChatSandbox[]);
            if (Array.isArray(projectRows)) setProjects(projectRows as ChatProject[]);
          }).catch(() => {});
        return;
      }
      if (data.type === "agentflow-chat-open-session") {
        const sid = typeof data.sessionId === "string" ? data.sessionId.trim() : "";
        if (!sid) return;
        const pid = typeof data.projectId === "string" ? data.projectId.trim() : "";
        if (pid) globalProject.current = pid;
        setRevealId(sid);
        setActiveId(sid);
        setError("");
        void api("/api/assistant/sessions")
          .then((rows) => {
            if (Array.isArray(rows)) setSessions(rows as ChatSession[]);
          })
          .catch(() => {});
        return;
      }
      if (data.type !== "agentflow-project-context") return;
      // A restored shell default is only a default for a new conversation.
      if (data.initial && currentId.current) return;
      const id = typeof data.projectId === "string" ? data.projectId : "";
      if (id === globalProject.current) return;
      globalProject.current = id;
      void selectRef.current?.(id, { external: true });
    };
    window.addEventListener("message", listener);
    if (ready)
      window.parent !== window &&
        window.parent.postMessage(
          { type: "agentflow-chat-ready" },
          location.origin,
        );
    return () => window.removeEventListener("message", listener);
  }, [ready]);
  // The composer can restore this user's draft once their identity is known.
  // The chat already renders its own loading state for a pending transcript.
  useEffect(() => {
    if (identityKnown && window.parent !== window)
      window.parent.postMessage({ type: "agentflow-chat-visible" }, location.origin);
  }, [identityKnown]);
  const missingKey = !!user && !user.codeBuddyApiKeyConfigured;
  // Without their own key users chat on the platform's shared key, limited to
  // the models the administrator allowed (the first is the default).
  const sponsoredModel = sponsoredModels[0] || "";
  function composerRunnerId(conversation: ChatSession | null | undefined): string {
    if (!executionLocked(conversation)) return executionMachines.defaultRunnerId;
    return conversation?.executionTarget?.pool === "runner" ? (conversation.executionTarget.runnerId || "") : "";
  }
  const runnerId = composerRunnerId(session);
  const runner = (executionMachines.machines as ChatMachine[]).find(
    (machine) => machine.id === runnerId && machine.ownerUserId === user?.id,
  );
  const checkServerCLI = executionMachines.machinesReady && !runnerId &&
    !(session?.executionTarget?.pool === "cloud" && session.executionTarget.runnerId) &&
    !session?.runId && session?.runtimeMode !== "workspace";
  const availableExecutors = EXECUTORS.flatMap((item): ExecutorInfo[] => {
    if (usesRunnerLogin(runner, item.id)) return [{ ...item, detail: "使用执行机器上的本机登录态。" }];
    const option = catalogEngines.find(engine => engine.id === item.id);
    const configured = option?.configured ?? personalEngineConfigured(user, item.id);
    if (!configured && !(item.id === "codebuddy" && sponsoredModel)) return [];
    return [checkServerCLI && option?.serverMissing
      ? { ...item, detail: "平台服务器未安装 CLI" }
      : item];
  });
  // Drafts can use any available executor. A recorded conversation keeps its
  // executor even if its authentication changes.
  const availableExecutor = (id?: string | null): ExecutorInfo | undefined =>
    availableExecutors.find(item => item.id === id);
  const preferred = !activeId && !draftExecutorPicked.current ? availableExecutor(accountDefaults?.executor) : undefined;
  const keepSessionExecutor = activeId && (session?.id !== activeId || submitting ||
    generation?.status === "running" || conversationEngine(session?.messages, models, session?.executor) ||
    (session?.executionTarget?.pool === "runner" && !executionMachines.machinesReady));
  const executor = keepSessionExecutor || !user || user.isGuest ? selection.executor :
    (preferred || availableExecutor(selection.executor) || availableExecutors[0])?.id || "";
  const missingServerCLI = checkServerCLI
    ? catalogEngines.find(item => item.id === executor && item.serverMissing)
    : undefined;
  const { model, effort } = executor === selection.executor ? selection : { model: null, effort: null };
  function resolveComposerModel(
    { executor, model, effort }: ChatSelectionState,
    conversation: ChatSession | null | undefined,
    draft: boolean,
    catalogs = providerCatalogs,
    machines: ChatMachine[] = executionMachines.machines as ChatMachine[],
  ): ResolvedComposerModel {
    const personalMachineId = composerRunnerId(conversation);
    const personalMachine = machines.find(
      (machine) => machine.id === personalMachineId && machine.ownerUserId === user?.id,
    );
    const useLogin = usesRunnerLogin(personalMachine, executor);
    const agyAccountKey = useLogin && executor === "agy" && user && personalMachine
      ? `agy-account:${user.id}:${personalMachine.id}` : "";
    const codeBuddy = executor === "codebuddy";
    const runnerCatalog = useLogin && executor !== "agy";
    const catalogKey = agyAccountKey || (runnerCatalog ? `builtin:${executor}` : executor);
    const providerCatalog = catalogs[catalogKey];
    const listed = runnerCatalog && personalMachine
      ? runnerModelEntries(personalMachine.loginModels?.[executor], executor)
      : engineModels(models, executor);
    const usesProviderCatalog = !!executor && !codeBuddy && (!!agyAccountKey || !listed.length);
    const catalogToLoad = usesProviderCatalog && !providerCatalog ? catalogKey : "";
    const executorModels = usesProviderCatalog
      ? (providerCatalog?.models || []).filter((item) => concreteModel(item, executor))
      : listed;
    const canEnterCustomModel = usesProviderCatalog && !useLogin && !!providerCatalog?.customModel && !executorModels.length;
    const sponsored = Boolean(codeBuddy && missingKey && !user?.isGuest && !!sponsoredModel);
    const listedModel = findExecutorModel(executorModels, executor, model);
    const concrete = concreteModel({ id: model || "" }, executor);
    const changedDraftRunner = conversation?.executionTarget?.pool === "runner" &&
      conversation.executionTarget.runnerId !== personalMachineId;
    const keepConversationModel = conversation &&
      (executionLocked(conversation) || (!runnerCatalog && !changedDraftRunner));
    const hasSelectedModel = Boolean(concrete && !listedModel?.disabled && !listedModel?.unavailable &&
      (keepConversationModel || !executorModels.length || listedModel));
    const inheritsDefault = !!conversation && !concrete;
    const saved = (draft || inheritsDefault) && !sponsored && accountDefaults?.executor === executor ? accountDefaults : null;
    const savedModel = saved ? findExecutorModel(executorModels, executor, saved.model) : null;
    const selectedModel = hasSelectedModel && model ? model : preferredModel(
      executorModels, executor, canEnterCustomModel,
      savedModel?.id ?? saved?.model,
      inheritsDefault ? (codeBuddy ? codeBuddyDefault.id : providerCatalog?.default) : null,
      draft && (!saved || canEnterCustomModel) ? readComposerPreference(`model.${executor}`) : null,
    );
    const availableModel = sponsored && !sponsoredModels.includes(selectedModel) ? sponsoredModel : selectedModel;
    const catalogEntry = findExecutorModel(executorModels, executor, availableModel);
    const activeModel = catalogEntry?.id ?? availableModel;
    const requestedModelId = unprefixedModel(executor, availableModel);
    const unavailableAgyVariant = Boolean(agyAccountKey && providerCatalog && !catalogEntry &&
      /-(?:low|medium|high|xhigh|max)$/.test(requestedModelId || ""));
    // Older sessions and preferences stored the ID of the selected effort variant.
    const legacyEffort = requestedModelId !== unprefixedModel(executor, activeModel)
      ? catalogEntry?.efforts?.find((level) => catalogEntry.effortModelIds?.[level] === requestedModelId)
      : undefined;
    // null follows the browser preference, while "" is the CLI's default level.
    const preferredEffort = (!inheritsDefault && (model === null || hasSelectedModel) ? effort : null) ??
      (savedModel?.id === availableModel && saved ? saved.effort ?? "" :
        draft ? readComposerPreference(effortPreference(executor, availableModel)) : null);
    // Custom models can remain usable without a picker entry. Keep their
    // saved effort visible and let the server validate it on send.
    const historical = Boolean(conversation && activeModel && !unavailableAgyVariant && availableModel === selectedModel);
    const activeModelEntry: ChatModelEntry | undefined = catalogEntry ?? (historical
      ? { id: activeModel, efforts: [knownEffort(preferredEffort)] }
      : undefined);
    const activeEffort = modelEffort(activeModelEntry, preferredEffort || legacyEffort);
    return {
      personalMachineId, agyAccountKey, catalogToLoad, codeBuddy, executorModels, canEnterCustomModel,
      sponsored, activeModelEntry, activeModel, activeEffort, unavailableAgyVariant: unavailableAgyVariant ? "unavailable" : false,
    };
  }
  const composerModel = resolveComposerModel({ executor, model, effort }, session, !activeId);
  const {
    personalMachineId, agyAccountKey, catalogToLoad, codeBuddy, executorModels, canEnterCustomModel,
    sponsored, activeModelEntry, activeModel, activeEffort,
  } = composerModel;
  let modelCredentialSource = "";
  if (sponsored) modelCredentialSource = "平台共享模型";
  else if (usesRunnerLogin(runner, executor)) modelCredentialSource = "执行机器本机登录";
  else if (executor && personalEngineConfigured(user, executor)) {
    modelCredentialSource = codeBuddy ? "个人 API Key" : "个人凭据";
  }
  const loadProviderCatalog = useCallback((
    key: string,
    executorId: string,
    targetRunnerId: string,
  ): Promise<ProviderCatalog> => {
    const existing = catalogRequests.current.get(key);
    if (existing) return existing;
    const request = targetRunnerId
      ? write<ProviderCatalog & { models?: RunnerModelRaw[] }>(
          `/api/runners/${encodeURIComponent(targetRunnerId)}/models/probe`,
          { provider: executorId, useSaved: true },
        )
      : api<ProviderCatalog>(
          `/api/assistant/models?executor=${encodeURIComponent(executorId)}${key.startsWith("builtin:") ? "&builtin=1" : ""}`,
        );
    const loading: Promise<ProviderCatalog> = request
      .then((catalog) => {
        if (catalogRequests.current.get(key) !== loading)
          throw new ComposerModelError("模型目录已更新，请重新发送。");
        if (catalog.error) throw new Error(catalog.error);
        const result: ProviderCatalog = targetRunnerId
          ? { models: runnerModelEntries(catalog.models as RunnerModelRaw[] | undefined, executorId) }
          : (catalog as ProviderCatalog);
        setProviderCatalogs((old) => ({ ...old, [key]: result }));
        return result;
      })
      .catch((err) => {
        if (catalogRequests.current.get(key) === loading) catalogRequests.current.delete(key);
        throw err;
      });
    catalogRequests.current.set(key, loading);
    return loading;
  }, []);
  useEffect(() => {
    if (!catalogToLoad) return;
    let current = true;
    void loadProviderCatalog(catalogToLoad, executor, agyAccountKey ? personalMachineId : "")
      .catch((e) => { if (current) setError(errorMessage(e)); });
    return () => {
      current = false;
    };
  }, [agyAccountKey, catalogToLoad, executor, personalMachineId, providerCatalogs, loadProviderCatalog]);

  function composerModelError(resolved: ResolvedComposerModel): string {
    if (resolved.unavailableAgyVariant) return "当前模型已不在该执行机器的账号目录，请重新选择模型。";
    if (!resolved.activeModel) return "当前 CLI 暂无可用模型，请在个人配置中获取或添加模型。";
    return "";
  }
  async function modelForRequest(
    selectionArg: ChatSelectionState,
    conversation: ChatSession | null | undefined,
    resolved: ResolvedComposerModel,
  ): Promise<{ model: string; effort: string }> {
    const visibleModel = resolved.activeModel;
    const visibleEffort = resolved.activeEffort;
    let machines: ChatMachine[] = executionMachines.machines as ChatMachine[];
    if (runnerLoginExecutors.includes(selectionArg.executor) && resolved.personalMachineId && !executionMachines.machinesReady) {
      const rows = await api<ChatMachine[]>("/api/runners?mine=1");
      machines = Array.isArray(rows) ? rows : [];
      resolved = resolveComposerModel(selectionArg, conversation, false, providerCatalogs, machines);
    }
    const key = resolved.catalogToLoad;
    if (key) {
      const targetRunnerId = resolved.agyAccountKey ? resolved.personalMachineId : "";
      const catalog = await loadProviderCatalog(key, selectionArg.executor, targetRunnerId);
      resolved = resolveComposerModel(selectionArg, conversation, false, { ...providerCatalogs, [key]: catalog }, machines);
    }
    if (visibleModel) {
      const catalogModel = findExecutorModel(resolved.executorModels, selectionArg.executor, visibleModel);
      if (unprefixedModel(selectionArg.executor, catalogModel?.id ?? visibleModel) !==
          unprefixedModel(selectionArg.executor, resolved.activeModel) ||
          (visibleEffort && visibleEffort !== resolved.activeEffort)) {
        throw new ComposerModelError("当前执行环境不支持所选的模型或思考强度，请重新选择。");
      }
    }
    const err = composerModelError(resolved);
    if (err) throw new ComposerModelError(err);
    return { model: resolved.activeModel, effort: resolved.activeEffort };
  }
  function sessionLoading(): boolean {
    return !!currentId.current && sessionRef.current?.id !== currentId.current;
  }
  // A recent view holds only the tail of the transcript. Its message indices
  // are not transcript indices, and writing it back would drop earlier turns,
  // so every index-based or whole-transcript write waits for the full read.
  function historyPending(): boolean {
    return !!sessionRef.current?.messagesPartial && sessionRef.current.id === currentId.current;
  }
  function replyStatePending(): boolean {
    const id = currentId.current;
    if (!id) return false;
    return generationKnown !== id || generationKnownRef.current !== id ||
      (!!generation && generation.status !== "running" && settledId !== generation.id);
  }

  function chooseExecutor(id: string): void {
    if (id === "claude") id = "claude-code";
    if (sessionLoading() || replyStatePending() || submittingRef.current || generation?.status === "running" ||
        !availableExecutor(id) || id === executor) return;
    const current = sessionRef.current;
    const locked = conversationEngine(current?.messages, models, current?.executor);
    writeComposerPreference("executor", id);
    if (locked && locked !== id) open(null);
    else if (current?.id === activeId) saveOptions(`model.${activeId}`, { executor: id });
    draftExecutorPicked.current = true;
    setSelection({ executor: id, model: null, effort: null });
  }

  function isDraftVisible(draft: PendingDraftState | null): draft is PendingDraftState {
    return Boolean(
      draft && !currentId.current && projectRef.current === draft.projectId &&
      (!draft.isActive || draft.isActive()),
    );
  }

  function rememberModelChoice(id: string, level: string): void {
    writeComposerPreference("executor", executor);
    writeComposerPreference(`model.${executor}`, id);
    writeComposerPreference(effortPreference(executor, id), level);
    const choice: ComposerChoice = { executor, model: id, effort: level };
    const draft = savingDraft.current;
    if (sessionRef.current?.id === activeId) saveOptions(`model.${activeId}`, { ...choice });
    else if (isDraftVisible(draft) && draft.issueId === draftIssueId)
      draft.choice = choice;
  }

  function chooseModel(id: string): boolean {
    if (sessionLoading() || replyStatePending()) return false;
    if (sponsored && !sponsoredModels.includes(id)) {
      setError(sponsoredModelMessage(sponsoredModels));
      return false;
    }
    const entry = executorModels.find((item) => item.id === id);
    const manual = canEnterCustomModel && id?.startsWith(executor + ":") && validCustomModelID(unprefixedModel(executor, id) || "");
    if ((!entry && !manual) || entry?.disabled || entry?.unavailable) return false;
    const savedLevel = readComposerPreference(effortPreference(executor, id));
    const level = id === activeModel ? activeEffort : modelEffort(entry, savedLevel ?? activeEffort);
    setSelection({ executor, model: id, effort: level });
    rememberModelChoice(id, level);
    return true;
  }

  function chooseEffort(value: string): void {
    if (sessionLoading() || replyStatePending()) return;
    const level = modelEffort(activeModelEntry, value);
    setSelection({ executor, model: activeModelEntry ? activeModel : model, effort: level });
    if (activeModelEntry) {
      rememberModelChoice(activeModel, level);
    }
  }
  const refreshUser = useCallback(async (): Promise<void> => {
    const read = ++userRead.current;
    try {
      const rows = await api<ChatUser[] | null>("/api/users");
      if (read !== userRead.current) return;
      setUsers(rows || []);
      const fresh = rows?.find(row => row.id === identity?.id);
      // Drop a "please configure X" error once X is configured.
      setError(old => {
        const hint = credentialHint(old);
        return hint && credentialFieldConfigured(fresh, hint.field) ? "" : old;
      });
    } catch {}
  }, [identity?.id]);
  const refreshCredentials = useCallback((): void => {
    catalogRequests.current.clear();
    setProviderCatalogs({});
    requestModelCatalogRefresh((revision) => revision + 1);
  }, []);
  useEffect(() => {
    const onMessage = (e: MessageEvent): void => {
      if (
        e.source === window.parent &&
        e.origin === location.origin &&
        (e.data as { type?: unknown } | null)?.type === "agentflow-credentials-changed"
      ) {
        refreshCredentials();
      }
    };
    const onFocus = (): void => requestModelCatalogRefresh(revision => revision + 1);
    window.addEventListener("message", onMessage);
    if (ready && !user?.isGuest) window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("focus", onFocus);
    };
  }, [ready, user?.isGuest, refreshCredentials]);
  useEffect(() => {
    if (!ready || !modelCatalogRefresh) return;
    void refreshUser();
    const request = new AbortController();
    // Cursor discovery can run for up to 30 seconds in the background.
    const deadline = Date.now() + 40000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refreshModels(): Promise<void> {
      try {
        const catalog = await api<ModelCatalogResponse>("/api/assistant/models", { signal: request.signal });
        if (request.signal.aborted) return;
        applyModelCatalog(catalog);
        if (!catalog.cursorModelsPending) return;
      } catch (err) {
        const status = errorStatus(err);
        if (status && status >= 400 && status < 500) return;
      }
      if (!request.signal.aborted && Date.now() < deadline) timer = setTimeout(refreshModels, 1500);
    }
    void refreshModels();
    return () => {
      request.abort();
      clearTimeout(timer);
    };
  }, [ready, modelCatalogRefresh, refreshUser, applyModelCatalog]);
  useEffect(() => writeQueues(queues), [queues]);
  useEffect(() => {
    const s = steeringRef.current;
    if (!s) return;
    const done = (): void => {
      steeringRef.current = null;
      setSteering(null);
    };
    // Another conversation is open (the server still follows up there), or
    // the follow-up turn has started and owns the conversation now.
    if (s.sessionId !== activeId || (generation?.id && generation.id !== s.generationId))
      return done();
    if (generation?.id !== s.generationId || generation.status === "running") return;
    if (settledId !== s.generationId) return;
    if (!generation.steer) {
      // The POST can still reject the message after the reply finishes.
      if (s.pending) return;
      // The reply ended before the message was taken: send it next instead.
      done();
      setQueues((old) => restoreQueued(old, s.sessionId, s.item, false));
      return;
    }
    s.endedAt ||= Date.now();
    if (Date.now() - s.endedAt > 30000) {
      done();
      setError("插入的消息已记录，但新一轮回复没有开始，请重新发送。");
    }
  });
  useEffect(() => {
    const id = activeId;
    const next = nextQueued(queues, id);
    if (!next || !id || dispatchingRef.current || submittingRef.current) return;
    if (steeringRef.current) return;
    if (generation?.status === "running" || sessionRef.current?.id !== id) return;
    if (replyStatePending()) return;
    dispatchingRef.current = true;
    setQueues((old) => removeQueued(old, id, next.id));
    void send({
      ...next,
      attachments: next.attachments as ApiAttachmentLike[],
      references: next.references as ReferenceItem[],
      fromQueue: true,
    })
      .then((ok) => {
        if (!ok) setQueues((old) => restoreQueued(old, id, next));
      })
      .catch(() => setQueues((old) => restoreQueued(old, id, next)))
      .finally(() => {
        dispatchingRef.current = false;
      });
  });
  const removeQueuedMessage = useCallback(
    (itemId: string) => setQueues((old) => (currentId.current ? removeQueued(old, currentId.current, itemId) : old)),
    [],
  );
  const resumeQueue = useCallback(() => {
    setError("");
    setQueues((old) => (currentId.current ? holdQueue(old, currentId.current, false) : old));
  }, []);
  // "Send now" on a queued message. Like Codex, it interrupts the running
  // reply: what that reply already wrote stays in the conversation and the
  // assistant continues with this message. The rest of the queue keeps
  // waiting. Without a running reply the message is simply sent first.
  async function sendNow(itemId: string): Promise<boolean> {
    const id = currentId.current;
    const item = id ? queues[id]?.items.find((m) => m.id === itemId) : null;
    if (!id || !item || replyStatePending() || steeringRef.current || dispatchingRef.current) return false;
    if (generation?.status !== "running" || !generation.id) {
      if (submittingRef.current) return false;
      dispatchingRef.current = true;
      setQueues((old) => removeQueued(old, id, item.id));
      try {
        const ok = await send({
          ...item,
          attachments: item.attachments as ApiAttachmentLike[],
          references: item.references as ReferenceItem[],
          fromQueue: true,
        });
        if (!ok) setQueues((old) => restoreQueued(old, id, item));
        return ok;
      } catch {
        setQueues((old) => restoreQueued(old, id, item));
        return false;
      } finally {
        dispatchingRef.current = false;
      }
    }
    return steerMessage(id, item);
  }
  async function steerMessage(id: string, item: QueuedMessage): Promise<boolean> {
    const from = generation!.id;
    const conversation = sessionRef.current;
    const request: SteeringRequest = { sessionId: id, generationId: from, item, pending: true };
    steeringRef.current = request;
    setSteering({ sessionId: id, item });
    setQueues((old) => removeQueued(old, id, item.id));
    setError("");
    try {
      const chosen = await modelForRequest({ executor, model, effort }, conversation, composerModel);
      await write(
        `${sessionPath(id)}/generation/steer?generationId=${encodeURIComponent(from)}`,
        {
          content: item.text || "请阅读本轮附件并回答。",
          attachments: item.attachments || [],
          references: item.references || [],
          requireExactModel: true,
          ...chosen,
          ...queuedApproval(item, user?.id, conversation?.projectId || ""),
        },
      );
      request.pending = false;
      if (steeringRef.current === request) setSteering({ sessionId: id, item });
      return true;
    } catch (e) {
      if (steeringRef.current === request) {
        steeringRef.current = null;
        setSteering(null);
      }
      const status = errorStatus(e);
      const msg = errorMessage(e);
      const turnEnded = status === 409 &&
        /^(当前没有进行中的回复|这一轮已经结束，请重新发送|生成已结束或不存在)$/.test(msg);
      const held = e instanceof ComposerModelError || (!turnEnded && Boolean(status && status >= 400 && status < 500));
      setQueues((old) => restoreQueued(old, id, item, held));
      if (!turnEnded && currentId.current === id) setError(msg);
      return false;
    }
  }
  async function send({
    text,
    attachments = [],
    references = [],
    approvalMode = "confirm",
    approvalUserId,
    approvalProjectId,
    onSessionCreated,
    isDraftActive,
    messagesOverride = null,
    expectedSessionUpdatedAt,
    fromQueue = false,
  }: ChatSendOptions): Promise<boolean> {
    if (!text.trim() && !attachments.length) return false;
    if (sessionLoading() || replyStatePending()) {
      setError("会话仍在加载，请稍候再发送。");
      return false;
    }
    if (historyPending()) {
      setError("正在补齐更早的对话，请稍候再发送。");
      return false;
    }
    if (!executor || missingServerCLI) return false;
    const currentProjectId = sessionRef.current?.projectId || "";
    const approval = fromQueue
      ? queuedApproval({ approvalMode, approvalUserId, approvalProjectId }, user?.id, currentProjectId)
      : { approvalMode, approvalUserId: user?.id };
    if (
      submittingRef.current ||
      generation?.status === "running" ||
      steeringRef.current?.sessionId === currentId.current
    ) {
      const modelError = composerModelError(composerModel);
      if (modelError) {
        setError(modelError);
        return false;
      }
      // Internal follow-ups (confirmed drafts) never queue or interrupt.
      if (messagesOverride || fromQueue || !currentId.current) {
        setError("当前回复仍在生成，请稍后再试。");
        return false;
      }
      const id = currentId.current;
      const item = queuedMessage({ text, attachments, references, ...approval, approvalProjectId: currentProjectId });
      if (steerOnSend && generation?.status === "running" && generation.id &&
          !submittingRef.current && !steeringRef.current && !dispatchingRef.current &&
          !stopRequestRef.current) {
        // Failed steering restores the message to the queue, so the composer
        // can clear without losing it. Further sends wait for this handoff.
        await steerMessage(id, item);
        return true;
      }
      setQueues((old) => enqueue(old, id, item));
      setError("");
      return true;
    }
    if (sandboxBusyRef.current) { setError("运行环境仍在保存，请稍后发送。"); return false; }
    if (executionMachines.machineSavingRef.current) { setError("执行机器仍在保存，请稍后发送。"); return false; }
    if (!executionLocked(sessionRef.current) && !executionMachines.machinesReady) {
      setError(executionMachines.machineError || "执行机器仍在加载，请稍后发送。");
      return false;
    }
    // Claim the send and its target before a credential check can yield.
    let s: ChatSession | null = sessionRef.current?.id === currentId.current ? sessionRef.current : null;
    const draft: PendingDraftState | null = s ? null : {
      projectId: projectRef.current, issueId: draftIssueId, isActive: isDraftActive, choice: null,
    };
    savingDraft.current = draft;
    const viewingTarget = (): boolean => (s ? currentId.current === s.id : isDraftVisible(draft));
    generationRevision.current++;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    const previousGeneration = generation?.id;
    let clientRequestId: string | undefined;
    setGeneration(null);
    try {
      // Recheck credentials before creating the session in case the user
      // configured a key elsewhere after this tab loaded.
      const account = users.find((u) => u.id === user?.id) ?? user;
      if (codeBuddy && user && !user.isGuest && !sponsoredModel && !account?.codeBuddyApiKeyConfigured) {
        const read = userRead.current;
        const rows = await api<ChatUser[] | null>("/api/users").catch(() => null);
        if (rows && read === userRead.current) setUsers(rows);
        const fresh = rows?.find((u) => u.id === user.id) ?? account;
        if (!fresh?.codeBuddyApiKeyConfigured) {
          if (viewingTarget()) setError("请先在个人配置中配置自己的 CodeBuddy API Key");
          return false;
        }
        requestModelCatalogRefresh((revision) => revision + 1);
        if (!composerModel.activeModel) {
          if (viewingTarget()) setError("CodeBuddy 凭证已更新，正在刷新模型列表，请稍后重试。");
          return false;
        }
      }
      const chosen = await modelForRequest({ executor, model, effort }, s, composerModel);
      if (!s) {
        const id = newId();
        s = await write<ChatSession>(
          sessionPath(id),
          {
            id,
            projectId: draft!.projectId,
            issueId: draft!.issueId,
            knowledgeRefs: draftKnowledgeRefs,
            sandboxProfileId,
            executionTarget: { pool: executionMachines.defaultRunnerId ? "runner" : "cloud", runnerId: executionMachines.defaultRunnerId || "" },
            ...chosen,
            executor,
            title: text.trim().slice(0, 36) || "图片与文件",
            approvalUserId: approval.approvalUserId,
            messages: [],
          },
          "PUT",
        );
        onSessionCreated?.(s);
        if (draft!.choice) saveOptions(`model.${s.id}`, { ...draft!.choice });
        if (isDraftVisible(draft)) {
          setSelection(draft.choice ?? { executor, ...chosen });
          currentId.current = s.id;
          setActiveId(s.id);
          changeURL(s.id);
        }
      }
      const content = text.trim() || "请阅读本轮附件并回答。";
      const pending: ChatMessage = {
        role: "user",
        authorId: user?.id,
        authorName: user?.loginName,
        content,
        // Shown until the stored transcript (stamped by the server) arrives.
        createdAt: new Date().toISOString(),
        ...(attachments.length ? { attachments: attachments as ChatMessage["attachments"] } : {}),
        ...(references.length ? { references } : {}),
      };
      const messages = [...(messagesOverride || s.messages || []), pending];
      if (viewingTarget()) {
        setSession({
          ...s,
          messages,
          participants:
            user &&
            !confirmationCaption(pending, messages.at(-2)) &&
            !s.participants?.some((p) => p.id === user.id)
              ? [...(s.participants || []), { id: user.id, name: user.loginName }]
              : s.participants,
        });
        setLive({ answer: "", thinking: "", tools: [] });
      }
      const executionTarget = executionLocked(s) ? s.executionTarget : {
        pool: executionMachines.defaultRunnerId ? "runner" : "cloud",
        runnerId: executionMachines.defaultRunnerId || "",
      };
      clientRequestId = newId();
      if (currentId.current === s.id) setGenerationKnown(null);
      const g = await write<ChatGeneration>("/api/assistant/generations", {
        clientRequestId,
        requireExactModel: true,
        sessionId: s.id,
        ...(expectedSessionUpdatedAt ? { expectedSessionUpdatedAt } : {}),
        projectId: s.projectId || "",
        runId: s.runId || "",
        executor,
        ...chosen,
        ...approval,
        executionTarget,
        messages,
      });
      if (currentId.current === s.id) {
        setSession((old) => old?.id === s!.id ? {
          ...old, executionTargetLocked: true,
          executionTarget: g.executionTarget || executionTarget,
          issueUnavailable: g.issueUnavailable ?? old.issueUnavailable,
        } : old);
        setGeneration(g);
        setGenerationKnown(s.id);
      }
      void refreshSessions().catch(() => {});
      return true;
    } catch (e) {
      if (clientRequestId && s) {
        const status = errorStatus(e);
        const mayHaveReachedServer = !status || status >= 500;
        const g = await api<ChatGeneration | null>(`${sessionPath(s.id)}/generation`).catch(() => null);
        if (g && g.id !== previousGeneration && currentId.current === s.id) {
          setGeneration(g);
          setGenerationKnown(null);
        }
        // The generation itself can acknowledge the send even when loading
        // the transcript fails. The session keeps receipts for earlier turns.
        if (mayHaveReachedServer && g?.clientRequestId === clientRequestId) return true;
        try {
          const stored = await readSession(s.id);
          receiveSession(stored, g?.status === "running");
          if (g?.status === "running" && currentId.current === s.id) setGenerationKnown(s.id);
          if (mayHaveReachedServer && stored?.recentClientRequestIds?.includes(clientRequestId)) return true;
        } catch {}
      }
      if (viewingTarget()) setError(errorMessage(e));
      return false;
    } finally {
      if (savingDraft.current === draft) savingDraft.current = null;
      submittingRef.current = false;
      setSubmitting(false);
    }
  }
  async function stop(): Promise<void> {
    if (!activeId || generation?.status !== "running" || generation.cancelRequested ||
      (stopRequestRef.current?.sessionId === activeId && stopRequestRef.current.generationId === generation.id)) return;
    const targetId = activeId;
    const request: StopRequestState = { sessionId: targetId, generationId: generation.id };
    stopRequestRef.current = request;
    setStopRequest(request);
    // Stopping means "wait for me": queued messages stay, but do not go out.
    setQueues((old) => holdQueue(old, targetId, true));
    try {
      await write(
        `${sessionPath(targetId)}/generation/cancel?generationId=${encodeURIComponent(generation?.id || "")}`,
        {},
      );
      if (currentId.current === request.sessionId) setError("");
    } catch (e) {
      if (stopRequestRef.current === request) stopRequestRef.current = null;
      setStopRequest((old) => old === request ? null : old);
      if (currentId.current === request.sessionId) setError(errorMessage(e));
    }
  }
  async function rename(id: string, title: string): Promise<boolean> {
    const saved = await write<ChatSessionTitleFields>(`${sessionPath(id)}/title`, { title }, "PUT");
    // Requests started before this rename can still return an older title.
    renamedTitles.current = new Map(renamedTitles.current).set(id, saved);
    setSession((current) => current?.id === id ? withSessionTitle(current, saved) : current);
    setSessions((rows) => rows.map((row) => row.id === id ? withSessionTitle(row, saved) : row));
    return true;
  }
  async function archive(id: string, archived: boolean): Promise<void> {
    try {
      await write(`${sessionPath(id)}/archive`, { archived });
      if (id === currentId.current) newChat();
      await refreshSessions();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function remove(id: string): Promise<void> {
    try {
      await api(sessionPath(id), { method: "DELETE" });
      saveOptions(`model.${id}`, null);
      if (id === currentId.current) newChat();
      await refreshSessions();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function edit(index: number, content: string, fork = false): Promise<ChatSession | null> {
    if (historyPending()) {
      setError(historyPendingMessage);
      return null;
    }
    if (!activeId) return null;
    try {
      const stored = await write<ChatSession>(
        `${sessionPath(activeId)}/${fork ? "fork" : "edit"}`,
        { messageIndex: index, content, updatedAt: session?.updatedAt },
      );
      open(stored.id);
      setSession(stored);
      restoreConversationModel(stored);
      await refreshSessions();
      return stored;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    }
  }
  // An edit to a shared branch can return its main conversation. Resolve
  // the generation from that session even before React renders it.
  async function regenerate(stored: ChatSession, approvalMode = "confirm"): Promise<boolean> {
    try {
      generationRevision.current++;
      submittingRef.current = true;
      setSubmitting(true);
      open(stored.id);
      setSession(stored);
      const chosenSelection = restoreConversationModel(stored);
      const resolved = resolveComposerModel(chosenSelection, stored, false);
      const chosen = await modelForRequest(chosenSelection, stored, resolved);
      if (currentId.current === stored.id) setGenerationKnown(null);
      const g = await write<ChatGeneration>("/api/assistant/generations", {
        sessionId: stored.id,
        requireExactModel: true,
        projectId: stored.projectId || "",
        runId: stored.runId || "",
        executor: chosenSelection.executor,
        ...chosen,
        messages: stored.messages,
        approvalMode: ["confirm", "assisted", "auto"].includes(approvalMode) ? approvalMode : "confirm",
        approvalUserId: user?.id,
      });
      if (currentId.current === stored.id) {
        setSession((old) => old?.id === stored.id ? {
          ...old, issueUnavailable: g.issueUnavailable ?? old.issueUnavailable,
        } : old);
        setGeneration(g);
        setGenerationKnown(stored.id);
      }
      await refreshSessions();
      return true;
    } catch (e) {
      if (currentId.current === stored.id) setError(errorMessage(e));
      return false;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }
  async function applyDraft(
    messageIndex: number,
    draftIndex: number,
    review: OperationReviewOptions = {},
  ): Promise<(OperationDraftLike & { saved?: boolean; decision?: string; proposal?: boolean; savedResult?: unknown }) | null> {
    if (historyPending()) throw Error(historyPendingMessage);
    const id = activeId;
    if (!id) return null;
    const key = `${id}:${messageIndex}:${draftIndex}`;
    if (applyingRef.current.has(key)) throw Error("这项操作正在执行，请稍候。");
    applyingRef.current.add(key);
    let executed = false;
    try {
      // The first read may already include another client's turn. We can
      // still record the operation, but must not resume that client's goal.
      const clicked = sessionRef.current;
      let stored = await readSession(id);
      let canContinue = sameDraftHistory(clicked, stored);
      let reply = JSON.parse(String(stored.messages?.[messageIndex]?.content || "")) as {
        drafts: Array<OperationDraftLike & { proposal?: boolean; decision?: string; saved?: boolean; savedResult?: unknown }>;
      };
      let draft = reply.drafts[draftIndex];
      if (draft.saved || draft.inherited || draft.decision === "rejected") return null;
      if (generation?.status === "running")
        throw Error("请等待回复结束后再确认操作。");
      // A pending card already accepted on another device belongs to that
      // device's execution. An explicitly retried, already accepted card is different.
      const clickedMsg = clicked?.messages?.[messageIndex];
      const acceptedElsewhere = Boolean(draft.proposal) && draft.decision === "accepted" &&
        (parseReply((clickedMsg || {}) as ApiMessageLike).drafts?.[draftIndex]?.decision !== "accepted");
      if (draft.proposal && !draft.decision) {
        // Accept before running it: once the timeout has handed the work to
        // the assistant, the accept fails and the operation must not run.
        const before = stored;
        const proposal = { messageIndex, draftIndex, decision: "accepted" };
        try {
          stored = (
            await write<{ session: ChatSession }>(`${sessionPath(id)}/proposals`, proposal)
          ).session;
        } catch (error) {
          void readSession(id)
            .then((latest) => currentId.current === id && setSession(latest))
            .catch(() => {});
          throw error;
        }
        canContinue = canContinue && sameDraftHistory(before, stored, proposal);
        reply = JSON.parse(String(stored.messages?.[messageIndex]?.content || "")) as typeof reply;
        draft = reply.drafts[draftIndex];
        if (draft.saved || draft.inherited) {
          if (currentId.current === id) setSession(stored);
          return null;
        }
      }
      if (acceptedElsewhere || (draft.proposal && draft.decision !== "accepted")) {
        if (currentId.current === id) setSession(stored);
        throw Error("这条建议已经处理过，不能执行。");
      }
      try {
        Object.assign(draft, reviewedOperation(draft, review));
      } catch (error) {
        if (typeof error === "object" && error !== null && (error as { draftChanged?: unknown }).draftChanged && currentId.current === id)
          setSession(stored);
        throw error;
      }
      // The session header lets a confirmed LOOP continue in this
      // conversation's workspace.
      const result = await api<{
        error?: { message?: string };
        result?: { isError?: boolean; content?: Array<{ text?: string }>; structuredContent?: { data?: unknown } };
      }>("/mcp", {
        method: "POST",
        headers: { "x-agentflow-chat-session": id },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: Date.now(),
          method: "tools/call",
          params: {
            name: draft.tool,
            arguments: {
              ...(draft.path ? { path: draft.path } : {}),
              ...(draft.query ? { query: draft.query } : {}),
              ...(draft.body ? { body: draft.body } : {}),
            },
          },
        }),
      });
      if (result.error || result.result?.isError || !result.result)
        throw Error(
          operationError(
            result.error?.message ||
              result.result?.content?.[0]?.text ||
              "操作失败",
          ),
        );
      executed = true;
      draft.saved = true;
      (draft as { savedResult?: unknown }).savedResult = result.result.structuredContent?.data || null;
      if (draft.tool && PROJECT_LIST_TOOLS.has(draft.tool)) {
        // A project created or removed here must show up in both project
        // pickers right away, not after a hard refresh of the page.
        void api("/api/projects")
          .then((rows) => Array.isArray(rows) && setProjects(rows as ChatProject[]))
          .catch(() => {});
        window.parent !== window &&
          window.parent.postMessage(
            { type: "agentflow-projects-changed" },
            location.origin,
          );
      }
      const original = stored.messages?.[messageIndex];
      const saveReceipt = async (sess: ChatSession): Promise<ChatSession> => {
        const messages = (sess.messages || []).slice();
        messages[messageIndex] = { ...messages[messageIndex], content: JSON.stringify(reply) };
        const receipt: ChatSession = {
          ...sess, messages, title: undefined, titleEdited: undefined, titleGenerated: undefined,
        };
        const saved = await write<ChatSession>(sessionPath(id), receipt, "PUT");
        // PUT returns a fresh read, possibly including another write.
        canContinue = canContinue && sameDraftHistory(receipt, saved);
        return saved;
      };
      let saved: ChatSession;
      try {
        saved = await saveReceipt(stored);
      } catch (error) {
        const errObj = error as { status?: number; code?: string };
        if (errObj?.status !== 409 || errObj?.code !== "session_version_conflict") throw error;
        // The tool already ran. Retry only the receipt, once, and only if
        // the original assistant message is still in the same place.
        const latest = await readSession(id);
        const message = latest.messages?.[messageIndex];
        if (
          message?.role !== "assistant" || message.content !== original?.content ||
          message.createdAt !== original?.createdAt || message.generationId !== original?.generationId ||
          latest.historyRevision !== stored.historyRevision
        ) throw error;
        canContinue = canContinue && sameDraftHistory(stored, latest);
        saved = await saveReceipt(latest);
      }
      if (currentId.current === id) {
        sessionRef.current = saved;
        setSession(saved);
        if (!canContinue || !saved.updatedAt) return draft;
        // Confirmation resumes the original goal, while subsequent writes still
        // require their own confirmation. A failed receipt must never be replayed.
        await send({
          text: `已确认并执行 ${draft.tool}。请核对这条草稿的保存回执，继续完成原始请求；不要重复刚才的写入，下一项需要确认时提交草稿，全部完成时总结实际结果。`,
          messagesOverride: saved.messages,
          expectedSessionUpdatedAt: saved.updatedAt,
          approvalMode: "confirm",
        });
      }
      return draft;
    } catch (e) {
      setError(
        (executed
          ? "操作已执行，但回执保存失败，请先核对结果，不要重复执行。"
          : "") + errorMessage(e),
      );
      throw Object.assign(e instanceof Error ? e : Error(errorMessage(e)), { executed });
    } finally {
      applyingRef.current.delete(key);
    }
  }
  // Answers an assistant proposal card. Declining work the assistant had not
  // started continues with the turn the server returns.
  async function decideProposal(
    messageIndex: number,
    draftIndex: number,
    decision: string,
    approvalMode = "confirm",
  ): Promise<void> {
    if (historyPending()) throw Error(historyPendingMessage);
    const id = activeId;
    if (!id) return;
    if (generation?.status === "running")
      throw Error("请等待回复结束后再处理建议。");
    const key = `${id}:${messageIndex}:${draftIndex}`;
    if (applyingRef.current.has(key)) throw Error("这条建议正在处理，请稍候。");
    applyingRef.current.add(key);
    try {
      const result = await write<{ session: ChatSession; followUp?: { text: string } }>(`${sessionPath(id)}/proposals`, {
        messageIndex,
        draftIndex,
        decision,
      });
      if (currentId.current !== id) return;
      setSession(result.session);
      if (result.followUp)
        await send({
          text: result.followUp.text,
          messagesOverride: result.session.messages,
          expectedSessionUpdatedAt: result.session.updatedAt,
          approvalMode,
        });
    } catch (e) {
      setError(errorMessage(e));
      throw e;
    } finally {
      applyingRef.current.delete(key);
    }
  }
  async function linkIssue(issueId: string): Promise<boolean> {
    if (submittingRef.current || generation?.status === "running") {
      setError("请等待回复结束或停止生成，再关联需求。");
      return false;
    }
    const s = sessionRef.current;
    if (currentId.current && s?.id !== currentId.current) {
      setError("会话仍在加载，请稍后关联需求。");
      return false;
    }
    setError("");
    if (!s) {
      setDraftIssueId(issueId);
      const url = new URL(location.href);
      if (issueId) url.searchParams.set("issueId", issueId);
      else url.searchParams.delete("issueId");
      history.replaceState({}, "", url);
      return true;
    }
    try {
      const saved = await write<ChatSession>(
        `${sessionPath(s.id)}/issue`,
        { issueId, updatedAt: s.updatedAt },
        "PUT",
      );
      if (currentId.current === s.id) {
        sessionRef.current = saved;
        setSession(saved);
      }
      await refreshSessions();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  }
  async function bindExecutionMachine(runnerIdValue: string): Promise<{ runnerId: string }> {
    if (submittingRef.current || executionLocked(sessionRef.current)) throw new Error("会话执行机器已固定，请新建对话。");
    if (currentId.current && !sessionRef.current) throw new Error("会话仍在加载，请稍后选择。");
    return { runnerId: runnerIdValue };
  }
  async function selectSandbox(id: string): Promise<boolean> {
    const current = sessionRef.current;
    if (submittingRef.current || sandboxBusyRef.current || generation?.status === "running") return false;
    if (current?.runId) {
      setError("任务会话使用任务的运行环境，不能切换。"); return false;
    }
    if (!currentId.current) { setSandboxProfileId(id); return true; }
    if (!current || current.id !== currentId.current) return false;
    sandboxBusyRef.current = true;
    setSandboxBusy(true);
    setError("");
    try {
      const saved = await write<ChatSession>(`${sessionPath(current.id)}/sandbox`, { sandboxProfileId: id }, "PUT");
      if (currentId.current === current.id) { sessionRef.current = saved; setSession(saved); }
      return true;
    } catch (e) { setError(errorMessage(e)); return false; }
    finally { sandboxBusyRef.current = false; setSandboxBusy(false); }
  }
  const workspaceRunId = session?.workspaceRunId || session?.runId;
  useEffect(() => {
    if (!workspaceRunId) return;
    let current = true;
    void api<{ workflowSnapshot?: LoadedWorkspaceState["workflow"]; executionContext?: Record<string, unknown> }>(
      `/api/runs/${encodeURIComponent(workspaceRunId)}`,
    ).then((run) => {
      if (!current) return;
      setLoadedWorkspace({
        id: workspaceRunId,
        workflow: run.workflowSnapshot,
        execution: run.executionContext || {},
      });
    }).catch(() => {
      if (current) setLoadedWorkspace({ id: workspaceRunId, error: "无法加载工作区执行机器" });
    });
    return () => { current = false; };
  }, [workspaceRunId]);
  const workspace = loadedWorkspace?.id === workspaceRunId ? loadedWorkspace : null;
  const sandboxSnapshot = workspace?.workflow?.sandboxSnapshot?.profile;
  const workspaceSandboxId = sandboxSnapshot?.id || workspace?.workflow?.sandboxProfileId;
  const workspaceSandbox = workspaceSandboxId ? (
    sandboxSnapshot
      ? { ...sandboxSnapshot, id: workspaceSandboxId }
      : sandboxes.find((row) => row.id === workspaceSandboxId) || { id: workspaceSandboxId }
  ) : null;
  async function refresh(): Promise<void> {
    await executionMachines.refreshMachines();
    const sandboxRows = await api("/api/sandboxes").catch(() => null);
    if (Array.isArray(sandboxRows)) setSandboxes(sandboxRows as ChatSandbox[]);
    const projectRows = await api("/api/projects").catch(() => null);
    if (Array.isArray(projectRows)) setProjects(projectRows as ChatProject[]);
    if (activeId) {
      const stored = await readSession(activeId);
      if (currentId.current === activeId) setSession(stored);
    }
    await refreshSessions();
  }
  const adoptCLIInstall = useCallback((message: string, engine: string): void => {
    const usesEngine = (stored: ChatSession | null | undefined): boolean => Boolean(
      stored && knownExecutor(stored.executor || engineOfModel(stored.model)) === engine,
    );
    const sameEngine = usesEngine(sessionRef.current);
    setCatalogEngines((current) => current.map((item) =>
      item.id === engine && item.serverMissing ? { ...item, serverMissing: false } : item,
    ));
    refreshCredentials();
    setError((current) =>
      !current || isCLIInstallNotice(current) || cliFailureSettles(current, engine, sameEngine)
        ? message : current,
    );
    setGeneration((current) =>
      current &&
      current.status !== "running" &&
      (cliFailureSettles(current.error, engine, sameEngine) ||
        cliFailureSettles(current.failure?.message, engine, sameEngine))
        ? { ...current, error: message, failure: null }
        : current,
    );
    setSession((current) => {
      if (!current?.messages?.length) return current;
      const matches = usesEngine(current);
      const nextMessages = current.messages.map((item) =>
        cliFailureSettles(item.unfinished, engine, matches) ||
        cliFailureSettles(item.failure?.message, engine, matches)
          ? { ...item, unfinished: message, failure: null }
          : item,
      );
      return nextMessages.some((item, index) => item !== current.messages![index])
        ? { ...current, messages: nextMessages } : current;
    });
  }, [refreshCredentials]);
  const visibleProjects = useMemo(() => projects.map((project) => {
    const name = displayProjectName(project.id, project.name);
    return name === project.name ? project : { ...project, name };
  }), [projects]);
  return {
    user,
    loadActivity,
    defaultApproval: accountDefaults?.approval,
    refreshCredentials,
    users,
    issueId: session?.issueId || (!activeId ? draftIssueId : ""),
    linkIssue,
    projects: visibleProjects,
    sandboxes,
    sandboxProfileId: activeId ? session?.sandboxProfileId || "" : sandboxProfileId,
    sandboxLocked: !!session?.runId,
    sandboxBusy,
    workspaceSandbox: workspaceSandbox || null,
    workspaceExecution: workspace?.execution || null,
    workspaceExecutionError: workspace?.error || "",
    ...executionMachines,
    selectSandbox,
    knowledgeRefs: activeId ? session?.knowledgeRefs || [] : draftKnowledgeRefs,
    async saveKnowledgeRefs(refs: unknown[]) {
      const id = activeId;
      if ((id || "") !== (currentId.current || "") || projectId !== projectRef.current)
        throw new Error(uiText("会话已切换，请重新选择知识库", "Conversation changed; please re-select knowledge bases"));
      if (!id) { setDraftKnowledgeRefs(refs); return; }
      const saved = await write<ChatSession>(sessionPath(id) + "/knowledge", { knowledgeRefs: refs }, "PUT");
      if (currentId.current === id) { sessionRef.current = saved; setSession(saved); }
    },
    models: executorModels,
    modelCredentialSource,
    canEnterCustomModel,
    executor,
    executors: user ? availableExecutors : [],
    missingServerCLI,
    setExecutor: chooseExecutor,
    sessions,
    session,
    activeId,
    revealId,
    projectId,
    model: activeModel,
    modelDetails: activeModelEntry,
    effort: activeEffort,
    setEffort: chooseEffort,
    sponsored,
    sponsoredModel,
    sponsoredModels,
    generation,
    live,
    error,
    ready,
    replyStatePending: replyStatePending(),
    submitting,
    busy: submitting || generation?.status === "running",
    stopping: generation?.status === "running" && (generation.cancelRequested ||
      (stopRequest?.sessionId === activeId && stopRequest.generationId === generation.id)),
    queue: (activeId && queues[activeId]?.items) || [],
    queueHeld: !!(activeId && queues[activeId]?.held),
    removeQueued: removeQueuedMessage,
    resumeQueue,
    sendNow,
    steering: (steering?.sessionId === activeId && steering.item) || null,
    readOnly: !!session?.readOnly,
    setError,
    adoptCLIInstall,
    setModel: chooseModel,
    setSession,
    open,
    newChat,
    selectProject,
    startProjectDraft,
    send,
    stop,
    rename,
    archive,
    remove,
    edit,
    regenerate,
    applyDraft,
    decideProposal,
    refresh,
    refreshSessions,
  };
}
