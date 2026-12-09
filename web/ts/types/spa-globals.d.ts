interface WorkflowNode {
  id: string;
  name?: string;
  type?: string;
  notifications?: NotificationBinding[];
  [key: string]: unknown;
}

interface WorkflowEdge {
  from?: string;
  to?: string;
  [key: string]: unknown;
}

interface WorkflowDefinition {
  id: string;
  name?: string;
  status?: string;
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
  preview?: unknown;
  notifications?: NotificationBinding[];
  [key: string]: unknown;
}

interface AgentRecord {
  id: string;
  name?: string;
  [key: string]: unknown;
}

interface McpServerRecord {
  id: string;
  name?: string;
  [key: string]: unknown;
}

interface RevisionRecord {
  id: string;
  name: string;
  summary?: string;
  version?: number | string;
  revision?: number | string;
  createdAt: string | number;
  payload: string | Record<string, unknown>;
}

interface NotificationMentions {
  userIds?: string[];
  mobiles?: string[];
  all?: boolean;
}

interface NotificationBinding {
  botId: string;
  events: string[];
  template: string;
  scope: string;
  contentMode: string;
  aiInstruction?: string;
  waitingPolicy?: string;
  mentions?: NotificationMentions;
}

interface NotificationBotTarget {
  type?: string;
  name?: string;
}

interface NotificationBot {
  id: string;
  name: string;
  channel?: string;
  enabled?: boolean;
  target?: NotificationBotTarget | null;
}

interface RunNodeState {
  status?: string;
  attempt?: number;
  reworkCount?: number;
  [key: string]: unknown;
}

interface RunRecord {
  id: string;
  nodes?: Record<string, RunNodeState>;
  [key: string]: unknown;
}

interface RunWorkspaceState {
  runId?: string;
  restoring?: boolean;
  [key: string]: unknown;
}

interface AppDataStore {
  workflows: WorkflowDefinition[];
  agents: AgentRecord[];
  mcpServers: McpServerRecord[];
  [key: string]: unknown;
}

interface AppState {
  workflow: WorkflowDefinition | null;
  selectedNode: string | null;
  connectFrom: string | null;
  connectCursor: unknown;
  assetType: string;
  selectedAsset: string | null;
  revisionKind: string | null;
  revisionEntity: string | null;
  revisionSelected: string | null;
  revisionItems: RevisionRecord[];
  runWorkspace: RunWorkspaceState | null;
  runDetailTab: string;
  data: AppDataStore;
  [key: string]: unknown;
}

interface ApiRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  silent?: boolean;
}

interface ConfirmDialogOptions {
  title?: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
}

declare var state: AppState;
declare function $<T extends HTMLElement = HTMLElement>(selector: string): T | null;
declare function $$<T extends HTMLElement = HTMLElement>(selector: string): T[];
declare function api<T = Record<string, unknown>>(path: string, opts?: ApiRequestOptions): Promise<T>;
declare function toast(message?: string): void;
declare function escapeHTML(value: unknown): string;
declare function clone<T>(value: T): T;
declare function afConfirm(options: ConfirmDialogOptions): Promise<boolean>;
declare function renderMarkdown(source: string): string;
declare function renderCanvas(): void;
declare function renderProperties(): void;
declare function dirty(): void;
declare function renderAssets(): void;
declare function workflowVersionLabel(workflow: WorkflowDefinition | null | undefined): string;
declare function markWorkflowClean(): void;
declare function renderAll(): void;
declare function selectAgent(agent: AgentRecord, keepTab?: boolean): void;
declare function cachedRun(id: string): RunRecord | null | undefined;
declare function switchView(view: string): void;
