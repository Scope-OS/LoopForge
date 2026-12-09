interface WorkflowNode {
  id: string;
  name?: string;
  type?: string;
  agentId?: string;
  position?: { x: number; y: number };
  rejectTo?: string;
  script?: string;
  taskPrompt?: string;
  approvers?: { userIds?: Array<number | string>; roles?: string[] };
  notifications?: NotificationBinding[];
  [key: string]: unknown;
}

interface WorkflowEdge {
  id?: string;
  from?: string;
  to?: string;
  source?: string;
  target?: string;
  when?: string;
  condition?: unknown;
  [key: string]: unknown;
}

interface WorkflowDefinition {
  id: string;
  name?: string;
  owner?: string;
  description?: string;
  status?: string;
  projectId?: string;
  sourceProjectName?: string;
  shared?: boolean;
  generic?: boolean;
  tags?: string[];
  metricCategory?: string;
  sopLane?: string;
  browserVerification?: boolean;
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
  preview?: { enabled?: boolean; [key: string]: unknown } | null;
  notifications?: NotificationBinding[];
  projectCredentialIds?: string[];
  metrics?: unknown;
  sharing?: { by?: string; at?: string };
  createdAt?: string | number;
  updatedAt?: string;
  sourceTemplateVersion?: number;
  publishedRevision?: number;
  revision?: number;
  version?: number;
  sandboxProfileId?: string;
  autoSelectSandbox?: boolean;
  requirements?: Array<{ key: string; label?: string; hint?: string; nodeId?: string }>;
  [key: string]: unknown;
}

interface AgentGateRecord {
  id?: string;
  name?: string;
  mode?: string;
  stage?: string;
  required?: boolean;
  onFailure?: string;
  commands?: string[];
  executionScope?: string;
}

interface AgentHookRecord {
  id?: string;
  name?: string;
  event?: string;
  matcher?: string;
  language?: string;
  script?: string;
  timeoutSec?: number;
  executionScope?: string;
}

interface AgentArtifactOutput {
  name?: string;
  path?: string;
  mediaType?: string;
  required?: boolean;
}

interface AgentRecord {
  id: string;
  name?: string;
  version?: number;
  description?: string;
  prompt?: string;
  projectId?: string;
  shared?: boolean;
  executionRunnerId?: string;
  executorId?: string;
  model?: string;
  effort?: string;
  rules?: string[];
  skills?: string[];
  mcpServers?: string[];
  platformMcp?: boolean;
  knowledgeBase?: boolean;
  hooks?: AgentHookRecord[];
  loop?: {
    enabled?: boolean;
    maxIterations?: number;
    exitCondition?: string;
    onExhausted?: string;
    feedbackPrompt?: string;
  };
  interventions?: Array<{ id?: string; name?: string; stage?: string; required?: boolean }>;
  artifactOutputs?: AgentArtifactOutput[];
  verification?: AgentGateRecord[];
  [key: string]: unknown;
}

interface McpServerRecord {
  id: string;
  name?: string;
  aliases?: string[];
  description?: string;
  scope?: string;
  projectId?: string;
  marketId?: string;
  ownerUserId?: number | string;
  category?: string;
  url?: string;
  detailUrl?: string;
  transport?: string;
  toolExamples?: string[];
  authType?: string;
  credentialKind?: string;
  headers?: Record<string, string>;
  environment?: Record<string, string>;
  command?: string;
  args?: string[];
  installScript?: string;
  workingDirectory?: string;
  pathEntries?: string[];
  fileRefs?: unknown[];
  official?: boolean;
  iconUrl?: string;
  tags?: string[];
  timeoutSec?: number;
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

interface ArtifactRecord {
  id: string;
  nodeId?: string;
  name?: string;
  path?: string;
  stale?: boolean;
  attempt?: number;
  content?: string;
  [key: string]: unknown;
}

interface RunnerRuntime {
  provider: string;
  status?: string;
  binaryPath?: string;
  version?: string;
  authMode?: string;
  capabilities?: string[];
  [key: string]: unknown;
}

interface RunnerRecord {
  id: string;
  name?: string;
  status?: string;
  os?: string;
  arch?: string;
  ownerUserId?: number | string;
  runLimit?: number;
  canEditLimit?: boolean;
  canUseInProject?: boolean;
  allowPrivilegedSandbox?: boolean;
  runnerVersion?: string;
  lastSeenAt?: string | number;
  sharedProjectIds?: string[];
  cloudPool?: boolean;
  cloudPoolOnline?: number;
  runtimes?: RunnerRuntime[];
  loginModels?: Record<string, unknown[]>;
  load?: { runningRuns?: number; occupiedRuns?: number; queuedRuns?: number };
  [key: string]: unknown;
}

interface RunNodeState {
  status?: string;
  attempt?: number;
  reworkCount?: number;
  error?: string;
  activity?: string;
  feedback?: string;
  finishedAt?: string | number;
  startedAt?: string | number;
  recoveryState?: string;
  failureKind?: string;
  routeDecision?: string;
  output?: string;
  approvers?: { userIds?: Array<number | string>; roles?: string[] };
  gateResult?: {
    decision?: string;
    actionRequired?: string;
    reason?: string;
    summary?: string;
    findings?: Array<{ title?: string; evidence?: string }>;
  };
  [key: string]: unknown;
}

interface RunRepositorySnapshot {
  repositoryId?: string;
  name?: string;
  gongfengProjectId?: string;
  defaultBranch?: string;
  baseBranch?: string;
  workBranch?: string;
  webUrl?: string;
  [key: string]: unknown;
}

interface RunRecord {
  id: string;
  kind?: string;
  status?: string;
  input?: string;
  workflowId?: string;
  workflowSnapshot?: { name?: string; id?: string; nodes?: WorkflowNode[]; edges?: WorkflowEdge[]; collaborationMode?: string; version?: number; revision?: number; [key: string]: unknown };
  usage?: { totalTokens?: number };
  updatedAt?: string | number;
  createdAt?: string | number;
  pauseRequested?: boolean;
  cancelRequested?: boolean;
  artifactCount?: number;
  artifacts?: ArtifactRecord[];
  events?: Array<{ type: string; nodeId?: string; timestamp?: string; message?: string }>;
  durationMs?: number;
  executionContext?: {
    projectId?: string;
    issueId?: string;
    parentRunId?: string;
    responsibleUserId?: number | string;
    traceId?: string;
    clarificationInput?: { status?: string; source?: string; revision?: string };
    [key: string]: unknown;
  };
  repository?: RunRepositorySnapshot;
  repositories?: RunRepositorySnapshot[];
  nodes?: Record<string, RunNodeState>;
  [key: string]: unknown;
}

interface RunWorkspaceState {
  runId?: string;
  restoring?: boolean;
  [key: string]: unknown;
}

interface ProjectJoinRequestItem {
  id: number;
  projectId?: string;
  userId?: number | string;
  role?: string;
  reason?: string;
  status?: string;
  viewerIsProjectMember?: boolean;
  createdAt?: string | number;
  requestedAt?: string | number;
}

interface ProjectMemberRecord {
  userId?: number | string;
  [key: string]: unknown;
}

interface SopPlaybookBinding {
  id?: string;
  workflowId: string;
  order?: number;
  assigneeUserId?: number;
  handoff?: string[];
  dependsOn?: string[];
}

interface SopPlaybookRecord {
  id: string;
  name: string;
  default: boolean;
  bindings: SopPlaybookBinding[];
}

interface ProjectRecord {
  id: string;
  name?: string;
  key?: string;
  ownerId?: number | string;
  restricted?: boolean;
  defaultRepositoryId?: string;
  workflowId?: string;
  sopBindings?: SopPlaybookBinding[];
  sopPlaybooks?: SopPlaybookRecord[];
  description?: string;
  color?: string;
  tapdWorkspaceId?: string;
  tapdIterationId?: string;
  membersVersion?: number;
  members?: ProjectMemberRecord[];
  archivedAt?: string;
  [key: string]: unknown;
}

interface ProjectDraft {
  id?: string;
  key?: string;
  restricted?: boolean;
  defaultRepositoryId?: string;
  name: string;
  description: string;
  color: string;
  workflowId: string;
  ownerId: number | string;
  members: Array<{ userId: number | string; role?: string }>;
  membersVersion?: number;
  tapdWorkspaceId: string;
  tapdIterationId: string;
  tapdClear?: boolean;
  sopPlaybooks?: SopPlaybookRecord[];
  runEval?: Record<string, unknown>;
  [key: string]: unknown;
}

interface WorkBranchNamingConfig {
  mode?: string;
  prefix?: string;
  prompt?: string;
  executorId?: string;
  model?: string;
}

interface RepositoryRecord {
  id: string;
  projectId?: string;
  provider?: string;
  webUrl?: string;
  cloneUrl?: string;
  name?: string;
  defaultBranch?: string;
  integrateBranch?: string;
  preferredSandboxId?: string;
  workBranchNaming?: WorkBranchNamingConfig;
  localPath?: string;
  gongfengProjectId?: string;
  gitToken?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface UserRecord {
  id: number | string;
  loginName?: string;
  chineseName?: string;
  isGuest?: boolean;
  isPlatformAdmin?: boolean;
  gitHubCredentialConfigured?: boolean;
  gitSshKeyConfigured?: boolean;
  gitHttpCredentialsConfigured?: boolean;
  codexApiKeyConfigured?: boolean;
  claudeCodeApiKeyConfigured?: boolean;
  codeBuddyApiKeyConfigured?: boolean;
  agentCliCredentials?: Record<string, { apiKeyConfigured?: boolean }>;
  [key: string]: unknown;
}

interface DeliveryMrRecord {
  url: string;
  state?: string;
  project?: string;
  iid?: number;
  repository?: string;
  repositoryId?: string;
  targetBranch?: string;
}

interface IssueDeletionBlockInfo {
  code?: string;
  reason: string;
  runId?: string;
  taskId?: string;
}

interface IssueClarificationRecord {
  status?: string;
  lastError?: string;
  summary?: string;
  writeBackStatus?: string;
  writeBackError?: string;
  questions?: Array<Record<string, unknown>>;
  history?: Array<{ role?: string; content?: string }>;
  [key: string]: unknown;
}

interface IssueOperationRecord {
  at: string | number;
  action: string;
  actor?: string;
  actorSender?: string;
  actorSenderName?: string;
  actorChannel?: string;
  detail?: string;
  changes?: Array<{ field: string; before?: string; after?: string; truncated?: boolean }>;
}

interface IssueRecord {
  id: string;
  title?: string;
  projectId?: string;
  source?: string;
  kind?: string;
  status?: string;
  closeSource?: string;
  tapdId?: string;
  latestTaskId?: string;
  workflowId?: string;
  sopMode?: string;
  sopBindings?: SopPlaybookBinding[];
  deliveryState?: string;
  deliveryMrUrl?: string;
  deliveryMrState?: string;
  deliveryMrs?: DeliveryMrRecord[];
  conversationSessionId?: string;
  dependsOn?: string[];
  parentId?: string;
  number?: number;
  autoDispatch?: boolean;
  clarification?: IssueClarificationRecord;
  description?: string;
  priority?: string;
  updatedAt?: string | number;
  createdAt?: string | number;
  deliveryUpdatedAt?: string | number;
  operations?: IssueOperationRecord[];
  closureAllowed?: boolean;
  deletionAllowed?: boolean;
  deletionBlock?: IssueDeletionBlockInfo | null;
  externalRef?: { externalId?: string; externalIid?: string | number; externalState?: string; externalUrl?: string; [key: string]: unknown } | null;
  repositoryId?: string;
  repositoryIds?: string[];
  assigneeUserId?: number | string;
  assigneeId?: string;
  assigneeType?: string;
  deletionRequiresForce?: boolean;
  [key: string]: unknown;
}

interface SkillFileRef {
  path: string;
  size?: number;
  sha256?: string;
  mode?: number;
}

interface SkillRecord {
  id: string;
  name?: string;
  description?: string;
  projectId?: string;
  shared?: boolean;
  content?: string;
  files?: Record<string, unknown>;
  fileRefs?: SkillFileRef[];
  source?: {
    provider?: string;
    slug?: string;
    namespace?: string;
    version?: string;
    homepage?: string;
    installedAt?: string | number;
    updatedAt?: string | number;
  };
  [key: string]: unknown;
}

interface TaskRecord {
  id?: string;
  runId?: string;
  issueId?: string;
  [key: string]: unknown;
}

interface ScheduleAssistantReference {
  type: string;
  id: string;
  name?: string;
  missing?: boolean;
}

interface ScheduleJobBlocker {
  alignRunId?: string;
  since?: string | number;
  defaultBranch?: string;
  integrateBranch?: string;
  repositoryName?: string;
  repositoryId?: string;
  conflictFiles?: string[];
  conflictBlocks?: Array<{ file?: string; ours?: string; theirs?: string }>;
}

interface ScheduleJobRecord {
  id: string;
  name?: string;
  projectId?: string;
  enabled?: boolean;
  skipDispatch?: boolean;
  sharedTaskId?: string;
  sharedTaskVersion?: number;
  parameterValues?: Record<string, string>;
  references?: ScheduleAssistantReference[];
  assistantPrompt?: string;
  assistantModel?: string;
  workflowId?: string;
  useIssueWorkflow?: boolean;
  source?: string;
  issueStatuses?: string[];
  maxDispatch?: number;
  cron?: string;
  intervalSec?: number;
  timeoutMinutes?: number;
  sessionMode?: string;
  sessionKeep?: number;
  fixedSessionId?: string;
  lastSessionId?: string;
  lastSessionGone?: boolean;
  lastTraceId?: string;
  lastStatus?: string;
  lastError?: string;
  lastAssistantMessage?: string;
  lastPulled?: number;
  lastDispatched?: number;
  lastRunAt?: string | number;
  nextRunAt?: string | number;
  notifications?: NotificationBinding[];
  blockers?: ScheduleJobBlocker[];
  [key: string]: unknown;
}

interface AppDataStore {
  runs: RunRecord[];
  issues: IssueRecord[];
  tasks: TaskRecord[];
  workflowMetrics: Record<string, unknown>[];
  syncLogs: Record<string, unknown>[];
  agents: AgentRecord[];
  workflows: WorkflowDefinition[];
  projects: ProjectRecord[];
  repositories: RepositoryRecord[];
  users: UserRecord[];
  rules: Array<{
    id: string;
    name?: string;
    description?: string;
    projectId?: string;
    shared?: boolean;
    priority?: number;
    global?: boolean;
    workflowIds?: string[];
    content?: string;
    [key: string]: unknown;
  }>;
  skills: SkillRecord[];
  mcpServers: McpServerRecord[];
  syncConfig?: {
    tapdMcpUrl?: string;
    gongfengMcpUrl?: string;
    gongfengProjectId?: string;
    lastSyncAt?: string | number;
    lastSyncStatus?: string;
    autoSyncIntervalSec?: number;
    autoSyncEnabled?: boolean;
    [key: string]: unknown;
  };
  syncing?: boolean;
  schedulerEnabled?: boolean;
  assistantDefaults?: { executor?: string; model?: string; effort?: string };
  capabilities?: { docker?: boolean; [key: string]: unknown };
  executors: Array<{ id: string; kind?: string; model?: string; name?: string; [key: string]: unknown }>;
  sandboxes: Array<{
    id: string;
    name?: string;
    description?: string;
    shared?: boolean;
    projectId?: string;
    privileged?: boolean;
    driver?: string;
    toolchain?: string;
    dockerfile?: { content?: string; files?: Record<string, string> };
    readOnlyRootFS?: boolean;
    dependencyCache?: boolean;
    cpuMillicores?: number;
    memoryMiB?: number;
    storageMiB?: number;
    environment?: Record<string, string>;
    [key: string]: unknown;
  }>;
  scheduleJobs?: ScheduleJobRecord[];
  [key: string]: unknown;
}

interface AppState {
  data: AppDataStore;
  currentUser: UserRecord | null;
  authRequired: boolean;
  accountDisabled?: boolean;
  appDomain?: string;
  loginUrl?: string;
  currentView: string;
  analytics: ObsAnalyticsSnapshot | null;
  workflow: WorkflowDefinition | null;
  workflowSaved: WorkflowDefinition | null;
  workflowDirty: boolean;
  selectedNode: string | null;
  connectFrom: string | null;
  connectCursor: unknown;
  activeRun: RunRecord | null;
  runModalProjectId?: string;
  runModalDependenciesOnly?: boolean;
  runModalKnowledgeRefs?: KnowledgeRefInput[] | null;
  runners?: RunnerRecord[];
  runnerProjectId?: string;
  defaultRunnerId?: string;
  personalDefaultRunnerId?: string;
  projectDefaultRunnerId?: string;
  projectRunnerMode?: string;
  platformRunner?: RunnerRecord | null;
  cloudPool?: { configured?: boolean; online?: number } | null;
  minRunnerVersion?: string;
  minPrivilegedSandboxRunnerVersion?: string;
  runnerBindCode?: { code?: string; expiresAt?: string | number } | null;
  approvalItems?: RunRecord[];
  approvalSelection?: Set<string>;
  selectedAgent: string | null;
  agentDraft?: AgentRecord | null;
  genericTemplateAgents?: AgentRecord[];
  genericTemplateAgentWorkflowId?: string;
  genericTemplateId?: string;
  templateSourceRoles?: { source: string; ids: string[] } | null;
  agentUsage?: Map<string, number>;
  agentMenuFor?: string;
  agentMenuBound?: boolean;
  agentTabObserver?: ResizeObserver;
  agentModalOpening?: boolean;
  agentExecutionRunnerId?: string;
  agentModalMode?: 'create' | 'edit' | string;
  agentCreatePreset?: string;
  agentIdAuto?: boolean;
  agentIdSuffix?: string;
  agentTab?: string;
  agentWizardStep?: number;
  agentCreateStep?: number;
  agentSaving?: boolean;
  rooms?: {
    items: Array<{ id: string; name: string; members?: Array<{ userId: number | string; name?: string; role?: string }> }>;
    activeId: string;
    sops: string[];
    active: boolean;
    mode: string;
    sopQuery?: string;
    sopExpanded?: boolean;
    threadSignature?: string;
    mention?: {
      open: boolean;
      items: Array<{ kind: string; id: string; name: string; sub?: string }>;
      index: number;
      start: number;
      targetsOnly: boolean;
    };
  };
  selectedRun: string | null;
  selectedRunNode: string | null;
  runFilter: string;
  runQuery: string;
  runWorkflowFilter: string;
  selectedIssue: string | null;
  projectFilter: string;
  projectDraft: ProjectDraft | null;
  requirementIssueId: string | null;
  sourceFilter: string;
  projectAdminDetailId: string | null;
  projectAdminTab: string;
  projectAdminQuery: string;
  projectAdminFilter: string;
  projectDraftFor: string;
  projectDraftBase: ProjectDraft | null;
  projectIdentCustom: boolean;
  projectIdentSeed: string;
  projectAdminErrors: Record<string, boolean | string>;
  projectDirectory?: ProjectRecord[];
  projectDirectoryLoadedAt?: number;
  projectJoinRequests?: ProjectJoinRequestItem[];
  projectJoinRoles?: Record<string, string>;
  projectJoinLoadedAt?: number;
  sopScope: string;
  agentScope: string;
  ruleScope: string;
  skillScope: string;
  sandboxScope: string;
  sopWizardStep?: number;
  issueRunFilter: string;
  issueStatusFilter: string;
  issueAssigneeFilter: string;
  issueQuery: string;
  issueView: string;
  issueSnapshotReady: boolean;
  issueSnapshotError: string;
  assetType: string;
  selectedAsset: string | null;
  assetQuery: string;
  assetDirty: boolean;
  assetCreateDefaults?: Record<string, unknown>;
  assetDetailKey?: string;
  assetTab?: string | null;
  skillTreeCollapsed?: Set<string>;
  skillUploadStatus?: string;
  mcpTab: string;
  mcpScope: string;
  mcpMarket: McpServerRecord[];
  mcpQuery: string;
  editingMCPId: string;
  poll: unknown;
  runStream: unknown;
  obsTab: string;
  obsDeliveryFilter: string;
  obsTraceRunId: string | null;
  obsTraceAdapter: string;
  obsScope: string;
  obsUserFilter: string;
  obsSourceFilter: string;
  obsUserFilterReady: boolean;
  obsTrendGrain: string;
  obsPeriodKey: string;
  obsTrendMetric: string;
  obsCrossProject: unknown;
  drawerOpen: boolean;
  issueDetailTab: string;
  issueProtoIndex?: number;
  issueRunProtoIndex?: number;
  issueSOPOpen?: string;
  propTab: string;
  uiScroll: {
    runId: string;
    nodeId: string;
    graphLeft: number;
    feedTop: number;
    telTop: number;
    feedStick: boolean;
    telStick: boolean;
  };
  runLogs: unknown;
  runTelemetry: unknown;
  runTelemetryAdapter: string;
  runWorkspace: RunWorkspaceState | null;
  accessTokens: unknown[];
  accessTokensStatus: string;
  accessTokensError: string;
  revealedToken: string;
  revealedTokenId: string;
  selectedMcpTokenId: string;
  issueSelectionMode: boolean;
  issueSelection: Set<string>;
  issueSelectionScope: string;
  issueBulkDeleting: boolean;
  issueBulkDeleteProgress: { completed: number; total: number } | null;
  issueBulkDeleteResult: { deleted: number; failures: Array<{ id: string; title?: string; message: string }> } | null;
  issueDetailData: {
    issue?: IssueRecord | null;
    run?: RunRecord | null;
    task?: TaskRecord | null;
    deletionTask?: TaskRecord | null;
    comments?: Array<{ id?: string; authorType?: string; authorId?: string; createdAt: string | number; body: string }>;
    images?: Array<{ id: string; name?: string }>;
    attachments?: Array<{ id: string; kind: string; name: string; size?: number }>;
    requirement?: {
      issue?: IssueRecord | null;
      overall?: { status?: string; runCount?: number; tokens?: number; cycleDurationMs?: number };
      lanes?: IssueLaneRecord[];
      conversation?: {
        sessionId?: string;
        available?: boolean;
        branches?: Array<{ repository?: string; webUrl?: string; baseBranch?: string; workBranch?: string }>;
      };
      [key: string]: unknown;
    } | null;
    [key: string]: unknown;
  } | null;
  gitTokenVerify?: unknown;
  listPages: Record<string, number>;
  revisionKind?: string | null;
  revisionEntity?: string | null;
  revisionSelected?: string | null;
  revisionItems?: RevisionRecord[];
  gongfengReturned?: boolean;
  [key: string]: unknown;
}

interface ApiRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  silent?: boolean;
}

interface ConfirmDialogOptions {
  title?: string;
  titleData?: boolean;
  message?: string;
  messageData?: boolean;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  isDanger?: boolean;
  info?: boolean;
}

interface IssueLaneStage {
  status?: string;
  name?: string;
  nodeId?: string;
  childRunId?: string;
  children?: IssueLaneStage[];
}

interface IssueLaneRecord {
  lane: string;
  label: string;
  workflowId: string;
  workflowName: string;
  status: string;
  started: boolean;
  runCount: number;
  tokens: number;
  assigneeUserId: number;
  bindingId: string;
  handoff: string[];
  order: number;
  dependsOn: string[];
  stages?: IssueLaneStage[];
  latestRunId?: string;
  orphan?: boolean;
}

// Functions/values provided by unconverted web/app/*.js scripts (pruned per batch).
declare function obsRefreshPaged(key: string): void;
declare function renderObservability(): void;
declare function renderIssues(): void;
declare function renderRuns(): void;
declare function openRepositoryModal(): void;
declare var renderCanvas: (() => void) & { aiWrapped?: boolean };
declare function renderEdges(): void;
declare function syncFlowDrawerLayout(): void;
declare function sopSandboxChoices(): Array<{ id: string; [key: string]: unknown }>;
declare function defaultSOPSandbox(choices?: Array<{ id: string }>, preferredId?: string): { id: string } | undefined;
declare var PREVIEW_BUILD_AGENT_ID: string;
declare function renderProperties(): void;
declare function dirty(): void;
declare function markWorkflowClean(): void;
declare function issueSnapshotTicket(): unknown;
declare function applyIssueSnapshot(ticket: unknown, data: { runs: RunRecord[]; tasks: TaskRecord[]; issues: IssueRecord[] }): void;
declare function renderDashboard(): void;
declare function runContext(run: RunRecord | null | undefined): { issue?: IssueRecord | null };
declare function updateApprovalBadge(): void;
declare function listenForGongfengOAuth(): void;
declare function showRunDetail(id: string): void;
declare function showRunList(): void;
declare function evoApplyRoute(): void;
declare function renderThemeToggle(): void;
declare function setSettingsSidebarExpanded(expanded: boolean, focusToggle?: boolean): void;
declare function bindFlowDesigner(): void;
declare function switchFlowWorkflow(id: string): Promise<boolean>;
declare function setSOPSandboxChoice(wf: WorkflowDefinition, sandboxId: string): void;
declare function flowReadOnly(wf?: WorkflowDefinition | null): boolean;
declare function setFlowView(view: string): void;
declare function toggleTheme(): void;
declare function renderThemeSegment(options?: { snap?: boolean }): void;
declare function saveWorkflow(): Promise<WorkflowDefinition | undefined>;
declare function discardWorkflow(): void;
declare function publishWorkflow(): void;
declare function setIssueView(view: string, persist?: boolean): void;
declare function startRun(): void;
declare function renderAgentPreview(draft: AgentRecord | null | undefined): void;
declare function refreshIssues(): Promise<unknown>;
declare function openImportTAPDModal(): void;
declare function importTAPDStory(e: Event): void;
declare function createSOPFromWizard(e: Event): void;
declare function setSOPWizardStep(step: number): void;
declare function openSOPWizard(): void;
declare function saveRepository(e: Event): void;
declare function cancelIssueEdit(): void;
declare function saveIssue(e: Event): void;
declare function dispatchIssue(): void;
declare function bindIssueHeadingMenu(): void;
declare function enhanceIssueFilters(): void;
declare function bindArtifactPreview(): void;
declare function flowDesignerEscape(e: KeyboardEvent): boolean;
declare function closeNodeDrawer(): boolean;
declare function refreshObs(): void;
declare function exportObsReport(): void;
declare function switchObsTab(tab: string | undefined): void;
declare function copyText(text: string, label: string): void;
declare function renderWorkflowMeta(): void;
declare function reloadMissingWorkflowRoles(): void;
declare function renderUserBadge(): void;
declare function renderObsTabs(): void;
declare function renderEvolutionView(): void;
declare function renderPlatformNav(): void;
declare function renderPersonalSettings(): void;
declare function renderPlatformAdminPanel(): void;
declare function loadKnowledgeView(): void;
declare function showDirectRunButton(visible: boolean): void;
declare function stopQueuedRunRefresh(): void;
declare var obsCollapse: ((opts?: { silent?: boolean }) => void) | undefined;
declare var obsDisposeSelects: (() => void) | undefined;
declare function evoDispose(): void;
declare function closeCredentialWizard(silent?: boolean): void;
declare function captureIssueListSettings(): { projectId?: string } | undefined;
declare function restoreIssueListSettings(saved: { projectId?: string }): void;
declare function storeCredentialUser(user: UserRecord): void;
declare function notifyCredentialsChanged(): void;
declare var credentialWizard: { kind?: string } | null | undefined;
declare function renderCredentialPanel(): void;
declare function filteredIssues(): IssueRecord[];
declare function invalidateIssueSnapshots(): void;
declare function refreshRuns(silent?: boolean, fromSwitch?: boolean): Promise<unknown> | void;
declare function setPlatformTabCount(host: Element, tab: string, count: number): void;
declare function hydrateCredentialIcons(root?: ParentNode | null): void;
declare function renderRepositoryCredentialHint(): void;
declare function credentialGlyph(name: string, size?: number): string;
declare function credentialFieldHTML(opts: { label: string; name: string; type?: string; multiline?: boolean; placeholder?: string; hint?: string | null }): string;
declare function credentialUser(): UserRecord;
declare function renderCredentialGitGroup(): void;
declare function addNode(type: string, opts?: { agentId?: string; at?: { x: number; y: number } }): void;
declare function flowReadOnlyReason(wf?: WorkflowDefinition | null): string;
declare var flowNodeMetrics: ((id: string) => { w: number; h: number } | null) | undefined;
declare var flowNodeTint: ((node: WorkflowNode) => string) | undefined;
declare function parseGongfengRepoURL(url: string): GitRepositoryInfo | null;
declare var sopSandboxLabel: ((profile: Record<string, unknown>) => string) | undefined;
declare function rememberCredentialGitHosts(creds: unknown[]): void;
declare function openRunFromId(id: string, opts?: { forceRuns?: boolean }): void;
declare function userAvatarHTML(user: UserRecord | null | undefined, size?: number): string;
declare function repoDisplayPath(info: GitRepositoryInfo | null | undefined, fallback?: string): string;
declare function issueKeyLabel(issue: IssueRecord): string;
declare function issueStatusLabel(status: string): string;
declare function openIssue(issue: IssueRecord | Partial<IssueRecord> | null): void;
declare function deleteIssueById(id: string): void;
declare function closeIssueById(id: string): void;
declare function reopenDeliveredIssue(id: string): void;
declare function retriggerIssue(id: string, workflowId?: string): void;
declare function bindIssueTriggers(root: ParentNode): void;
declare function openRerunFromNode(run: RunRecord | null | undefined, nodeId?: string): void;
declare function passFailedNode(runId?: string, nodeId?: string, button?: HTMLElement): void;
declare function resumeRun(runId?: string, button?: HTMLElement): void;
declare function normalizeRunStatus(status?: string): string;
declare function runNodeForDisplay(run: RunRecord, node: RunNodeState): RunNodeState;
declare function isPreviewBuildNode(id: string): boolean;
declare function workflowPreviewExecutor(wf?: WorkflowDefinition | null): string;
declare function loadProjectRunnerOptions(select: HTMLSelectElement, projectId: string, selected: string, emptyLabel: string): Promise<void> | void;
declare function renderAgentPresets(): void;
declare function renderAgentTaskBook(agent: AgentRecord | Partial<AgentRecord>): void;
declare function renderAgentGovernance(agent: AgentRecord | Partial<AgentRecord>): void;
declare function renderAgentAssetsPanel(agent: AgentRecord | Partial<AgentRecord>): void;
declare function renderAgentSummary(): void;
declare function readAgentDraft(form: HTMLFormElement): {
  prompt: string;
  artifactOutputs: AgentArtifactOutput[];
  verification: AgentGateRecord[];
  hooks?: AgentHookRecord[];
};
declare function inferArtifactOutputMediaType(path?: string, mediaType?: string): string;
declare function prepareWorkflowCopy(workflow: WorkflowDefinition, refresh?: boolean): void;
declare function reloadCopiedWorkflowRoles(workflow: WorkflowDefinition): Promise<unknown>;
declare function notifyWorkflowCopy(loaded: unknown, workflow: WorkflowDefinition): void;
declare function cloneWorkflow(id: string): void;
declare function deleteWorkflow(id: string): void;
declare function openScopedRunList(scope: string, workflowId?: string): void;
declare function runLiveState(run: RunRecord): string;
declare function openGenericTemplateEditor(id: string): void;
declare function syncWorkflowFromServer(id: string): Promise<void>;
declare function openNativeChatSearch(): void;
declare function clearIssueListFilters(): void;
declare function repoProviderLabel(info: GitRepositoryInfo | null | undefined): string;
declare function defaultRunEval(): Record<string, unknown>;
declare function openArtifactPreview(opts: {
  title: string;
  icon: string;
  details: string[];
  url: string;
  action: string;
  download?: boolean;
  loading: string;
  opener?: Element | null;
}): AbortSignal;
declare function triggerIssue(issueId: string, workflowId?: string): Promise<void> | void;
declare function startLiveRun(id: string): void;
declare function syncRunControlState(runId: string): Promise<RunRecord | null>;
declare function runControlToast(run: RunRecord | null | undefined, message: string): string;
declare function artifactDeliveryName(artifact: ArtifactRecord | null | undefined): string;
declare function renderRunDetail(r: RunRecord | null | undefined): void;
declare function previewReviewDiff(runId?: string, opener?: Element | null): Promise<void>;
declare function previewArtifact(run: RunRecord, artifactId?: string, opener?: Element | null): Promise<void>;
declare function isRunRetrospectiveArtifact(artifact: ArtifactRecord | null | undefined): boolean;
declare function credentialCatalogHTML(
  kind: CredentialKindSpec,
  user: UserRecord,
  opts?: { runnerLogin?: boolean; label?: string; savedModels?: unknown[] }
): string;
declare function loadCredentialEffortCatalogs(): Promise<void>;
declare function refreshCredentialCatalogEfforts(catalog: Element | null): void;
declare function credentialCatalogDirty(catalog: Element | null): boolean;
declare function syncCredentialCatalogProbe(catalog: Element | null): void;
declare function syncCredentialCatalogEfforts(row: Element | null): void;
declare function credentialCatalogAction(action: string, row: Element, catalog: Element, button: Element): void;
declare function startCredentialCatalogDrag(event: PointerEvent, grip: Element): void;
declare function credentialCatalogKeydown(event: KeyboardEvent): void;
declare function credentialCatalogPayload(catalog: Element | null): unknown[] | null;
declare function validateCredentialCatalog(catalog: Element | null, models: unknown[]): boolean;
declare function saveCredential(key: string, values?: Record<string, unknown>, options?: Record<string, unknown>): Promise<void>;
declare function renderRequirementMarkdown(text: unknown): string;
declare function trackerRefOf(issue: IssueRecord | null | undefined): unknown;
declare function runnableWorkflowOptions(): WorkflowDefinition[];
declare function defaultSOPForIssue(issue: { projectId?: string; kind?: string; source?: string }): string;
declare function sopDeclaredArtifacts(wf: WorkflowDefinition): Array<{ name: string }>;
declare function updateIssueBaseBranchInput(input: Element | null, hint: Element | null, repositoryIds: string[]): void;
declare function clarifyOptionLabel(opt: unknown): string;
declare function clarifyQuestionOptions(q: Record<string, unknown>): string[];
declare function openIssueInChat(issue: IssueRecord, opts?: { intent?: string }): void;
declare function selectProject(projectId: string): Promise<boolean>;
declare function issueKeyFor(issue: IssueRecord, project: ProjectRecord | undefined): string;
declare function issueStatusText(issue: IssueRecord): string;
declare function issueMatchesQuery(issue: IssueRecord, project: ProjectRecord | undefined, q: string): boolean;
declare function sopRuns(runs: RunRecord[] | null | undefined): RunRecord[];
declare function runProjectId(r: RunRecord): string;
declare function runIssueTitle(r: RunRecord): string;
declare function runDisplayStatus(r: RunRecord): string;
declare function issueSourceLabel(i: IssueRecord): string;
declare function issuePriorityLabel(value?: string): string;
declare function storedIssueWorkBranch(issue: IssueRecord | null | undefined): string;
declare function rememberIssueEditReturn(issueId: string, scrollTop: number): void;
declare function trackIssueAttachmentUpload(issueId: string, upload: Promise<boolean>): Promise<boolean>;
declare function addIssueSOP(issueId: string, workflowId: string): Promise<void>;
declare function setIssueSOPOwner(issueId: string, workflowId: string, userId: number): Promise<void>;
declare function canRerunFromHere(r: RunRecord | null | undefined, nodeId: string): boolean;
declare function sortRunsDescending(runs: RunRecord[]): RunRecord[];
declare function taskTriggerInfo(task: TaskRecord | null | undefined): { label: string; kind?: string; title?: string };
declare function runDisplayStatusClass(r: RunRecord): string;
declare function nodeArtifactsHTML(artifacts: ArtifactRecord[], node: RunNodeState | Record<string, unknown>): string;
declare function downloadRunLogs(runId?: string): Promise<void>;
declare function runHtmlPrototypePreviewHTML(
  run: RunRecord,
  artifacts: ArtifactRecord[],
  activeIdx: number,
  opts?: { selectAttr?: string; showNodeName?: boolean; className?: string }
): string;
declare function statusText(s?: string): string;
declare function roleGates(agent: AgentRecord | null | undefined): AgentGateRecord[];
declare function taskStatusLabel(value?: string): string;

interface EvoAssetRef {
  id?: string;
  assetKind?: string;
  assetId?: string;
  assetName?: string;
}

interface EvoOccurrence {
  runId?: string;
  detail?: string;
}

interface EvoCluster {
  kind?: string;
  label?: string;
  runs?: number;
  count?: number;
  runId?: string;
  lastSeenAt?: string;
  occurrences?: EvoOccurrence[];
}

interface EvoFinding {
  id: string;
  assetKind?: string;
  assetId?: string;
  assetName?: string;
  status?: string;
  severity?: string;
  proposalId?: string;
  summary?: string;
  closeNote?: string;
  snoozedUntil?: string;
  sampleRunIds?: string[];
  updatedAt?: string;
  lastSeenAt?: string;
  triage?: { verdict?: string; score?: number; kinds?: Record<string, number> };
  clusters?: EvoCluster[];
}

interface EvoIssueRow {
  f: EvoFinding;
  c: EvoCluster;
  key: string;
  title: string;
}

interface EvoMeasurement {
  tokens?: number;
  toolCalls?: number;
  executionMs?: number;
}

interface EvoReplay {
  id: string;
  group: string;
  sourceRunId?: string;
  runId?: string;
  sourceScore?: number;
  score?: number;
  outcome?: string;
  finishedAt?: string;
  error?: string;
  sourceMeasurements?: EvoMeasurement;
  replayMeasurements?: EvoMeasurement;
}

interface EvoReviewChange {
  title?: string;
  reason?: string;
  before?: string;
  after?: string;
  sourceRunIds?: string[];
}

interface EvoCanaryArm {
  runs: number;
  clean?: number;
}

interface EvoCanaryState {
  status?: string;
  percent?: number;
  minRuns?: number;
  auto?: boolean;
  verdict?: string;
  control?: EvoCanaryArm;
  canary?: EvoCanaryArm;
}

interface EvoWatchState {
  status?: string;
  prevVersion?: number;
  version?: number;
  baselineReady?: boolean;
  verdict?: string;
  baseline?: EvoCanaryArm;
  current?: EvoCanaryArm;
}

interface EvoReleaseDimension {
  name: string;
  weight: number;
  before: number;
  after: number;
}

interface EvoReleaseEvaluation {
  replayId?: string;
  sourceRunId?: string;
  replayRunId?: string;
  scores?: {
    before: number;
    after: number;
    threshold: number;
    model?: string;
    dimensions: EvoReleaseDimension[];
  };
}

interface EvoProposalSummary {
  passed?: boolean;
  finished?: number;
  total?: number;
  fixed?: number;
  regressed?: number;
  unchanged?: number;
  changed?: number;
  blocked?: number;
  verdict?: string;
}

interface EvoProposal {
  id: string;
  findingId?: string;
  assetKind?: string;
  assetId?: string;
  assetName?: string;
  title?: string;
  status?: string;
  baseVersion?: number;
  releasedVersion?: number;
  baseHash?: string;
  baseContent?: string;
  candidateContent?: string;
  rationale?: string;
  error?: string;
  createdAt?: string;
  updatedAt?: string;
  decidedAt?: string;
  replays?: EvoReplay[];
  summary?: EvoProposalSummary;
  review?: { problem?: string; reason?: string; changes?: EvoReviewChange[] };
  canary?: EvoCanaryState | null;
  watch?: EvoWatchState | null;
  releaseEvaluation?: EvoReleaseEvaluation | null;
}

interface EvoQueueItem {
  id: string;
  assetKind?: string;
  assetId?: string;
  findingId?: string;
  title?: string;
  status?: string;
  updatedAt?: string;
}

interface EvoAssetGroup {
  key: string;
  asset: EvoAssetRef;
  issues: EvoIssueRow[];
  proposals: EvoProposal[];
  queue: EvoQueueItem[];
  p?: EvoProposal | null;
  r?: EvoIssueRow | null;
  conflict?: boolean;
  title?: string;
  history?: boolean;
}

interface EvoEvidenceRef {
  type: 'replay' | 'run' | string;
  id: string;
}

interface EvoEvidenceRunNode {
  status?: string;
  attempt?: number;
  reworkCount?: number;
  output?: string;
  error?: string;
  feedback?: string;
  gateResult?: { summary?: string; decision?: string };
}

interface EvoEvidenceArtifact {
  id: string;
  nodeId?: string;
  name?: string;
  path?: string;
  mediaType?: string;
  size?: number;
  attempt?: number;
}

interface EvoEvidenceRun {
  id: string;
  input?: string;
  nodes?: Record<string, EvoEvidenceRunNode>;
  artifacts?: EvoEvidenceArtifact[];
  workflowSnapshot?: { nodes?: WorkflowNode[] };
}

interface EvoEvidenceArtifactPair {
  name: string;
  before: string | undefined;
  after: string | undefined;
}

interface EvoEvidenceData {
  record?: { runId: string; nodeId?: string; detail?: string; issueTitle?: string } | null;
  run?: EvoEvidenceRun | null;
  replay?: EvoReplay | null;
  comparison?: {
    nodes: Array<{ id: string; shaped?: boolean; reused?: boolean; changed?: boolean; source?: { reason?: string }; replay?: { reason?: string } }>;
  };
  source?: { run?: EvoEvidenceRun | null; error?: string };
  candidate?: { run?: EvoEvidenceRun | null; error?: string };
  artifactEvidence?: Record<string, { loading: boolean; pairs: EvoEvidenceArtifactPair[] }>;
}

interface EvoModalState {
  projectId?: string | null;
  proposal?: EvoProposal | null;
  proposalId?: string;
  row?: EvoIssueRow | null;
  data?: { items?: Array<{ runId: string; issueTitle?: string }> } | null;
  evidence?: EvoEvidenceRef | null;
  evidenceNode?: string;
  evidenceOpener?: HTMLElement | null;
  evidenceRequest?: unknown;
  evidenceData?: EvoEvidenceData | null;
  compareFilter: string;
  diffExpanded?: boolean;
  diffContext?: boolean;
  diffSplit?: boolean;
  sourceKind?: string;
  openerKey?: string;
  liveVersion?: { liveHash?: string } | null;
  liveVersionError?: boolean;
  [key: string]: unknown;
}

interface EvoOverview {
  queue?: EvoQueueItem[];
  health?: Array<{ runs?: number }>;
  sops?: unknown[];
  sopDetection?: { enabled?: boolean; model?: string };
  [key: string]: unknown;
}

interface EvoState {
  tab: string;
  projectId: string | null;
  overview: EvoOverview | null;
  error: string;
  list: { section: string; status: string; sop: string; q: string; sort: string; page: number };
  modal: EvoModalState | null;
  diagnosing: boolean;
  lastCheck: { projectId: string; runs: number; findings: number; at: string } | null;
  checkError: string;
  [key: string]: unknown;
}

declare var evo: EvoState;
declare var EVO_CANARY_PERCENTS: number[];
declare var EVO_CANARY_STATUS: Record<string, [string, string]>;
declare var EVO_WATCH_STATUS: Record<string, [string, string]>;
declare var EVO_SIGNALS: Record<string, string>;
declare var EVO_GROUPS: Record<string, [string, string]>;
declare var EVO_OUTCOMES: Record<string, [string, string]>;
declare var EVO_SCORES: string[];
declare var EVO_SNOOZE_DAYS: number;
declare function relativeTime(value: string | number | Date): string;
declare function evoAssetKey(kind: string | undefined, id: string | undefined): string;
declare function evoIssueRows(): EvoIssueRow[];
declare function evoAllProposals(): EvoProposal[];
declare function evoOpenProposal(id: string, fromRoute?: boolean): void;
declare function evoOpenFinding(id: string, key?: string, fromRoute?: boolean): void;
declare function evoLevelOf(kind: string | undefined, id: string | undefined): number;
declare function evoChangeState(p: EvoProposal | null | undefined): { label: string; tone: string; note?: string };
declare function evoDrawerOpen(title: string, sub: string, body: string, foot: string, opt?: { openerKey?: string; wide?: boolean }): void;
declare function evoDrawerClose(): void;
declare function evoProjectId(): string;
declare function evoActive(): boolean;
declare function evoAfterChange(openProposal?: string, context?: { pid: string | null; detail: EvoModalState | null }): Promise<void>;
declare function evoSyncTraffic(): void;
declare function evoSetDetailTab(key: string, remember?: boolean): void;
declare function evoProductName(name: string | undefined, kind: string | undefined, id: string | undefined): string;
declare function evoFindingWorkflows(finding: EvoFinding | null | undefined): WorkflowDefinition[];
declare function evoKindLabel(kind: string | undefined): string;
declare function evoDiffStats(oldText: string | undefined, newText: string | undefined): { add: number; del: number };
declare function evoLineDiff(oldText: string | undefined, newText: string | undefined): Array<[string, string]>;
declare function evoBeforeAfterHTML(p: EvoProposal, fullContext?: boolean, changesOnly?: boolean, compact?: boolean): string;
declare function evoDiffHTML(oldText: string, newText: string, fullContext?: boolean, compact?: boolean, changesOnly?: boolean, lineLabels?: [string, string] | null): string;
declare function evoFindingStats(r: EvoIssueRow): string;
declare function evoIssueState(f: EvoFinding): string;
declare function evoSnoozed(f: EvoFinding): boolean;
declare function evoDismissButtonHTML(f: EvoFinding): string;
declare function evoTime(t: string | undefined): string;
declare function evoStatusBadge(map: Record<string, [string, string]>, key: string | undefined): string;
declare function evoResultText(text: string | undefined): string;
declare function evoNodeSideHTML(x: { status?: string; rework?: number; decision?: string }): string;
declare function evoEvidenceRunLink(id: string | undefined, label: string): string;
declare function evoReplaySourceChanged(replay: EvoReplay, source: { run?: EvoEvidenceRun | null; error?: string } | undefined): boolean;
declare function evoReplayJudgmentHTML(replay: EvoReplay, source: { run?: EvoEvidenceRun | null; error?: string } | undefined): string;
declare function evoProblemText(text: string | undefined): string;
declare function evoHistoricalScore(score: number | undefined): string;
declare function evoRenderComparisonList(m: EvoModalState): void;
declare function evoSelectEvidence(selection: EvoEvidenceRef, refresh?: boolean, reveal?: boolean): Promise<void>;
declare function evoUnifiedRows(): EvoAssetGroup[];
declare function evoListCategory(row: Partial<EvoAssetGroup>): string;
declare function evoListProgress(row: EvoAssetGroup): { label: string; tone: string };
declare function evoIssueDate(t: string | undefined): string;
declare function evoIcon(name: string): string;
declare function evoDiagnose(btn?: HTMLElement | null): Promise<void> | void;
declare function evoSOPIsEnabledView(): boolean;
declare function evoSOPHomeHTML(): string;

interface ObsPerformanceMetrics {
  finishedRuns?: number;
  measuredRuns?: number;
  averageExecutionDurationMs?: number;
  p95ExecutionDurationMs?: number;
  toolCallsSucceeded?: number;
  toolCallsFailed?: number;
  [key: string]: unknown;
}

interface ObsCodingStats {
  issues?: number;
  withMr?: number | null;
  delivered?: number | null;
  [key: string]: unknown;
}

interface ObsTrendPoint {
  date: string;
  label?: string;
  tokens?: number;
  costCny?: number;
  runs?: number;
  issues?: number;
  succeeded?: number;
  failed?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  sopDelivered?: number;
  vibeDelivered?: number;
  sessions?: number;
  collaborativeSessions?: number;
  sopRuns?: number;
  succeededRuns?: number;
  failedRuns?: number;
  humanRuns?: number;
  awaitingApprovalRuns?: number;
  approvals?: number;
  rejections?: number;
  retries?: number;
  delivered?: number;
  performance?: ObsPerformanceMetrics;
  coding?: ObsCodingStats;
  [key: string]: unknown;
}

interface ObsHumanTrendRow {
  date: string;
  node?: string;
  approvals?: number;
  rejections?: number;
  retries?: number;
  [key: string]: unknown;
}

interface ObsScopedViewStats {
  tokens?: number;
  costKnown?: boolean;
  conversationIssues?: number;
  conversationWorkspaces?: number;
  [key: string]: unknown;
}

interface ObsAnalyticsSnapshot {
  dashboard?: {
    deliveredIssues?: number;
    sopDelivered?: number;
    vibeDelivered?: number;
    sopRuns?: number;
    humanRuns?: number;
    succeededRuns?: number;
    failedRuns?: number;
    awaitingApprovalRuns?: number;
    performance?: ObsPerformanceMetrics;
    coding?: ObsCodingStats;
    trend?: ObsTrendPoint[];
    humanTrend?: ObsHumanTrendRow[];
    humanNodes?: Array<{ key: string; name: string }>;
  };
  summary?: {
    totalTokens?: number;
    conversationIssues?: number;
    conversationIssuesWithMr?: number;
    conversationIssuesDelivered?: number;
    [key: string]: unknown;
  };
  trend?: ObsTrendPoint[];
  activityTrend?: ObsTrendPoint[];
  tokenUsage?: Array<{ date: string; userId?: string; model?: string; tokens?: number }>;
  userUsage?: Array<{ date: string; userId?: string; tokens?: number }>;
  models?: Array<{ key?: string; name?: string; tokens?: number }>;
  [key: string]: unknown;
}

interface ObsChartTheme {
  mode?: string;
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  text: string;
  muted: string;
  muted2: string;
  line: string;
  lineStrong: string;
  panel: string;
  panel2: string;
  panel3: string;
  red: string;
  green: string;
  amber: string;
  [key: string]: string | undefined;
}

interface ObsChartOptionsNormalized {
  theme: ObsChartTheme;
  reduced: boolean;
  fmtTokens: (v: unknown) => string;
  fmtCost: (v: unknown) => string;
  fmtDuration: (v: unknown) => string;
  label: (p: { label?: string; date?: string } | null | undefined) => string;
}

interface ObsChartSpec {
  option?: (theme: ObsChartTheme, reduced: boolean) => Record<string, unknown>;
  fallback?: () => string;
  empty?: boolean;
  emptyText?: string;
  on?: Record<string, (params: { dataIndex: number; name?: string; value?: unknown }, entry: ObsChartEntry) => void>;
  axisClick?: (idx: number, entry: ObsChartEntry) => void;
  mounted?: (entry: ObsChartEntry) => void;
}

interface EChartsInstance {
  setOption: (option: Record<string, unknown>, notMerge?: boolean | Record<string, unknown>) => void;
  resize?: () => void;
  dispose: () => void;
  clear: () => void;
  isDisposed?: () => boolean;
  on: (event: string, fn: (params: { dataIndex: number; name?: string; value?: unknown }) => void) => void;
  off: (event: string) => void;
  getZr: () => { on: (event: string, fn: (e: { offsetX: number; offsetY: number }) => void) => void };
  containPixel: (finder: Record<string, unknown>, value: [number, number]) => boolean;
  convertFromPixel: (finder: Record<string, unknown>, value: [number, number]) => number | number[];
}

interface EChartsGlobal {
  init: (el: Element, theme?: string | null, opts?: Record<string, unknown>) => EChartsInstance;
}

interface ObsChartEntry {
  key: string;
  el: HTMLElement;
  chart: EChartsInstance;
  spec: ObsChartSpec;
}

interface Window {
  echarts?: EChartsGlobal;
}

declare function obsTrendGrain(): string;
declare function obsPeriodKey(): string;
declare function obsPeriodRange(key: string, grain: string): { from: Date; to: Date } | null | undefined;
declare function obsTrendWindow<T>(points: T[]): T[];
declare function obsTrendLabel(p: ObsTrendPoint): string;
declare function obsRangeCaption(): string;
declare function obsScopedView(): ObsScopedViewStats;
declare function obsScope(): string;
declare function obsActivityView(): Record<string, number> | null | undefined;
declare function obsActivityUsageCard(a: Record<string, number> | null | undefined, collaborative: boolean): { value: string };
declare function obsNoCostSamples(view: ObsScopedViewStats): boolean;
declare function obsDashboardCostText(view: ObsScopedViewStats): string;
declare function obsCard(key: string, title: string, sub: string, tools: string, body: string, opts?: { klass?: string; expand?: boolean; headExtra?: string }): string;
declare function obsSeg(attr: string, items: Array<[string, string]>, active: string, small?: boolean): string;
declare function obsIcon(name: string, size?: number): string;
declare function formatTokens(v: unknown): string;
declare function duration(v: unknown): string;
declare function obsUserName(id: string): string;
declare function obsSelectTrendPeriod(key: string): void;
declare function obsCountUp(el: Element): void;

interface CredentialKindSpec {
  key: string;
  name?: string;
  short?: string;
  agentCli?: boolean;
  models?: { engine?: string; name?: string; [key: string]: unknown };
  extra?: { url?: unknown; [key: string]: unknown };
  [key: string]: unknown;
}

declare var CREDENTIAL_KINDS: CredentialKindSpec[];
declare function credentialKind(key: string): CredentialKindSpec | null | undefined;
declare function revealCredentialRow(name: string): void;
declare function openCredentialWizard(name: string): void;
declare function huiIcon(name: string, cls?: string): string;
