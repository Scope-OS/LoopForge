interface AgentArtifactOutput {
  name?: string;
  path?: string;
  mediaType?: string;
  required?: boolean;
  [key: string]: unknown;
}

interface WorkflowNode {
  id: string;
  name?: string;
  type?: string;
  agentId?: string;
  executorId?: string;
  executionScope?: string;
  executionRunnerId?: string;
  joinRule?: string;
  onFailure?: string;
  retryStrategy?: string;
  carryOver?: string[];
  maxAttempts?: number;
  maxReworks?: number;
  artifactOutputs?: AgentArtifactOutput[];
  sopWorkflowId?: string;
  scriptLanguage?: string;
  defaultTarget?: string;
  nodePrompt?: string;
  knowledgeRefs?: KnowledgeRefInput[];
  metricStage?: string;
  runOnWorkspaceRebuild?: boolean;
  keepProcesses?: boolean;
  notificationMentions?: NotificationMentions | null;
  position?: { x: number; y: number };
  rejectTo?: string;
  reworkTargets?: string[];
  script?: string;
  taskPrompt?: string;
  approvers?: { userIds?: Array<number | string>; roles?: string[] };
  notifications?: NotificationBinding[];
  [key: string]: unknown;
}

interface WorkflowEdgeCondition {
  type?: string;
  values?: string[];
  artifact?: string;
  pointer?: string;
  equals?: unknown;
  [key: string]: unknown;
}

interface WorkflowEdge {
  id?: string;
  from?: string;
  to?: string;
  source?: string;
  target?: string;
  when?: string;
  condition?: WorkflowEdgeCondition;
  [key: string]: unknown;
}

interface WorkflowPreviewContract {
  enabled?: boolean;
  kind?: string;
  executorId?: string;
  model?: string;
  sourcePath?: string;
  indexFile?: string;
  spaFallback?: boolean;
  retentionSec?: number;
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
  preview?: WorkflowPreviewContract | null;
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
  sopCheckpoint?: { workflow?: WorkflowDefinition };
  groupCompletion?: boolean;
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
  [key: string]: unknown;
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
  repositoryDir?: string;
  createdAt?: string | number;
  size?: number;
  mediaType?: string;
  sha256?: string;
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
  canUseForOwnRuns?: boolean;
  canUseInProject?: boolean;
  allowPrivilegedSandbox?: boolean;
  runnerVersion?: string;
  lastSeenAt?: string | number;
  sharedProjectIds?: string[];
  sharedProjectMembers?: Record<string, number[]>;
  cloudPool?: boolean;
  cloudPoolOnline?: number;
  runtimes?: RunnerRuntime[];
  loginModels?: Record<string, unknown[]>;
  load?: { runningRuns?: number; occupiedRuns?: number; queuedRuns?: number };
  [key: string]: unknown;
}

interface KnowledgeReadEvidence {
  id?: string;
  title?: string;
  fileName?: string;
  documentId?: string;
  sourceId?: string;
  sourceName?: string;
  locator?: string;
  cited?: boolean;
  citedIn?: string[];
}

interface KnowledgeReadRecord {
  id?: string;
  tool?: string;
  query?: string;
  serverId?: string;
  status?: string;
  warning?: string;
  attempt?: number;
  cited?: boolean;
  citedIn?: string[];
  targets?: string[];
  evidences?: KnowledgeReadEvidence[];
}

interface RunTelemetryEvent {
  id?: string;
  sequence: number;
  runId?: string;
  nodeId?: string;
  category: string;
  name: string;
  phase?: string;
  level?: string;
  message?: string;
  timestamp: string | number;
  model?: string;
  toolCallId?: string;
  source?: { adapter?: string; provider?: string };
  attributes?: {
    artifactId?: string;
    path?: string;
    attempt?: number;
    knowledgeReadId?: string;
    query?: string;
    targets?: string[];
    hits?: number;
    repositoryName?: string;
    repositoryDir?: string;
    repositoryId?: string;
    hookId?: string;
    hook?: string;
    executionPhase?: string;
    language?: string;
    matcher?: string;
    durationMs?: number;
    exitCode?: number;
    stdout?: string;
    stderr?: string;
    [key: string]: unknown;
  };
}

interface WorkerLogRecord {
  sequence: number;
  timestamp: string | number;
  level?: string;
  stream?: string;
  body?: string;
  context?: { nodeId?: string; runId?: string };
  attributes?: {
    input?: unknown;
    repositoryName?: string;
    repositoryDir?: string;
    repositoryId?: string;
  };
}

interface RunLogsPageState {
  runId: string;
  nodeId: string;
  items: WorkerLogRecord[];
  loaded: boolean;
  loading: boolean;
  hasMore: boolean;
  nextBefore: number;
  maxSeq: number;
}

interface RunTelemetryPageState {
  runId: string;
  nodeId: string;
  adapter: string;
  items: RunTelemetryEvent[];
  loaded: boolean;
  loading: boolean;
  hasMore: boolean;
  nextBefore: number;
  maxSeq: number;
}

interface RunPreviewSite {
  id: string;
  name: string;
  dir?: string;
  href: string;
}

interface RunPreviewSession {
  url?: string;
  previewId?: string;
  backendUrl?: string;
}

interface RunPreviewInfo {
  id?: string;
  status?: string;
  sourcePath?: string;
  entryFile?: string;
  fileCount?: number;
  expandedSize?: number;
  error?: string;
  repositorySites?: boolean;
  siteSearchMin?: number;
  backendUrl?: string;
  siteBackends?: Record<string, string>;
}

interface RunPreviewState {
  runId: string;
  loading: boolean;
  error: string;
  info: RunPreviewInfo | null;
  session: RunPreviewSession | null;
  backendUrl: string;
  sites: RunPreviewSite[];
  activeSiteHref: string;
  activeSiteName: string;
}

interface RunEvalDimension {
  id: string;
  name: string;
  question: string;
  weight: number;
}

interface RunEvalFinding {
  dimension?: string;
  nodeId?: string;
  severity: string;
  message?: string;
  evidence?: string;
}

interface RunEvalRecommendation {
  id?: string;
  target?: string;
  action?: string;
  targetId?: string;
  appliedTargetId?: string;
  nodeId?: string;
  title?: string;
  rationale?: string;
  status?: string;
  applyError?: string;
  text?: string;
  set?: {
    gateId?: string;
    text?: string;
    instructionsDelta?: string;
    maxAttempts?: number;
    maxReworks?: number;
    onFailure?: string;
    retryStrategy?: string;
  };
  gate?: {
    id?: string;
    name?: string;
    mode?: string;
    stage?: string;
    executionScope?: string;
    required?: boolean;
    onFailure?: string;
    commands?: string[];
  };
}

interface RunEvalRecord {
  id?: string;
  runId?: string;
  status?: string;
  model?: string;
  score?: number;
  passed?: boolean;
  error?: string;
  createdAt?: string | number;
  finishedAt?: string | number;
  sopDetection?: boolean;
  policy?: { version?: number; threshold?: number; dimensions?: RunEvalDimension[] };
  facts?: {
    projectId?: string;
    workflowId?: string;
    workflowName?: string;
    nodes?: Array<{ nodeId?: string; name?: string }>;
    editableCatalog?: { agents?: AgentRecord[] };
  };
  result?: {
    score?: number;
    summary?: string;
    dimensions?: Record<string, number>;
    findings?: RunEvalFinding[];
    recommendations?: RunEvalRecommendation[];
  };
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
  childRunId?: string;
  sandboxId?: string;
  sessionId?: string;
  provider?: string;
  model?: string;
  toolCalls?: number;
  defaultTarget?: string;
  skipReason?: string;
  outputTail?: string;
  usage?: { totalTokens?: number; inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number; costUsd?: number };
  knowledgeReads?: KnowledgeReadRecord[];
  routeDecision?: { edgeKeyVersion?: number | string; selectedEdges?: Record<string, boolean>; [key: string]: unknown } | null;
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
  updatedAt?: string;
  runnerControlDenied?: boolean;
  kind?: string;
  status?: string;
  admissionState?: string;
  concurrencyExempt?: boolean;
  input?: string;
  workflowId?: string;
  sandboxId?: string;
  toolCalls?: number;
  revision?: number | string;
  telemetrySequence?: number;
  workflowSnapshot?: {
    name?: string;
    id?: string;
    generic?: boolean;
    sopCheckpoint?: { workflow?: WorkflowDefinition };
  groupCompletion?: boolean;
  sandboxProfileId?: string;
    preview?: WorkflowPreviewContract;
    sopCheckpoint?: { workflow?: WorkflowDefinition };
    groupCompletion?: boolean;
    nodes?: WorkflowNode[];
    edges?: WorkflowEdge[];
    collaborationMode?: string;
    version?: number;
    revision?: number;
    [key: string]: unknown;
  };
  usage?: { totalTokens?: number; inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number; costUsd?: number };
  timing?: { executionMs?: number; wallMs?: number; executing?: boolean; asOf?: string | number };
  updatedAt?: string | number;
  createdAt?: string | number;
  pauseRequested?: boolean;
  cancelRequested?: boolean;
  artifactCount?: number;
  artifacts?: ArtifactRecord[];
  telemetry?: RunTelemetryEvent[];
  logs?: WorkerLogRecord[];
  events?: Array<{ type: string; nodeId?: string; timestamp?: string; message?: string }>;
  durationMs?: number;
  workspaceCleanedAt?: string;
  executionContext?: {
    projectId?: string;
    issueId?: string;
    parentRunId?: string;
    responsibleUserId?: number | string;
    executionPool?: string;
    executionMode?: string;
    executionRunnerId?: string;
    traceId?: string;
    purpose?: string;
    evolutionCanaryIds?: string[];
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
  cleaned?: boolean;
  loading?: boolean;
  restoring?: boolean;
  restoreRequested?: boolean;
  maximized?: boolean;
  error?: string;
  restoreError?: string;
  info?: {
    available?: boolean;
    restorable?: boolean;
    reason?: string;
    restore?: { status?: string; error?: string };
    [key: string]: unknown;
  } | null;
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
  autoSyncEnabled?: boolean;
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

interface ExecutorLoginSummary {
  connected?: boolean;
  accountLabel?: string;
  authSource?: string;
  activeMode?: 'subscription' | 'api_key' | string;
  expiresAt?: string;
}

interface UserRecord {
  id: number | string;
  loginName?: string;
  chineseName?: string;
  deptName?: string;
  staffId?: string;
  isGuest?: boolean;
  isPlatformAdmin?: boolean;
  gitTokenOAuth?: boolean;
  gitHubCredentialConfigured?: boolean;
  gitSshKeyConfigured?: boolean;
  gitHttpCredentialsConfigured?: boolean;
  codexApiKeyConfigured?: boolean;
  claudeCodeApiKeyConfigured?: boolean;
  codeBuddyApiKeyConfigured?: boolean;
  codeBuddyInternetEnvironment?: string;
  codeBuddyBaseUrl?: string;
  agentCliCredentials?: Record<string, { apiKeyConfigured?: boolean; baseUrl?: string; protocol?: string; models?: CredentialCatalogModel[]; modelsCustomized?: boolean }>;
  executorLogins?: Record<string, ExecutorLoginSummary>;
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
  externalRef?: { source?: string; externalId?: string; externalIid?: string | number; externalState?: string; externalUrl?: string; [key: string]: unknown } | null;
  repositoryId?: string;
  repositoryIds?: string[];
  baseBranch?: string;
  repositoryBranches?: Record<string, string>;
  executionRunnerId?: string;
  automationState?: string;
  syncTarget?: string;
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
  workflowId?: string;
  status?: string;
  agentId?: string;
  createdAt?: string | number;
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

interface SandboxRecord {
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
  gongfengHost?: string;
  syncing?: boolean;
  schedulerEnabled?: boolean;
  sponsoredModels?: string[];
  sponsoredModel?: string;
  assistantDefaults?: { executor?: string; model?: string; effort?: string; approval?: string };
  capabilities?: { docker?: boolean; [key: string]: unknown };
  executors: Array<{ id: string; kind?: string; model?: string; name?: string; [key: string]: unknown }>;
  sandboxes: SandboxRecord[];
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
  renamingNode?: string | null;
  connectFrom: string | null;
  connectOutlet?: string | null;
  connectCursor: { x: number; y: number } | null;
  flowWantReject?: boolean | null;
  flowFolds?: Record<string, boolean>;
  sopTemplate?: string;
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
  issueSnapshotAt?: number;
  issueEditReturn?: { id: string; tab: string; scrollTop: number } | null;
  runDetailTab?: string;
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
  poll: ReturnType<typeof setInterval> | number | null | undefined;
  runStream: EventSource | null;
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
  obsCrossProject: ObsAnalyticsSnapshot | null;
  obsUserSaved?: string;
  obsOriginFilter?: string;
  obsAnalyticsFull?: boolean;
  obsAnalyticsLoading?: boolean;
  obsAnalyticsError?: string;
  obsAnalyticsDataContext?: string | null;
  obsDetailsOpen?: boolean;
  obsSelects?: HuiSelectInstance[];
  obsBdDim?: string;
  obsBdMetric?: string;
  obsHeatMetric?: string;
  obsDetailKeys?: Record<string, string>;
  obsDetailQuery?: string;
  obsDetailHighlight?: string;
  obsVibeView?: string;
  obsTokenView?: string;
  obsSOPView?: string;
  obsDashboardNode?: string;
  obsDashboardMetric?: string;
  obsTokenSelectedUser?: string;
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
    mainTop?: number;
    feedStick: boolean;
    telStick: boolean;
  };
  runLogs: RunLogsPageState | null;
  runTelemetry: RunTelemetryPageState | null;
  runTelemetryAdapter: string;
  runTelemetryDetails?: boolean;
  runLogDetails?: boolean;
  runDetailRequest?: number;
  runNodeProtoIndex?: number;
  runPreview?: RunPreviewState | null;
  previewPoll?: ReturnType<typeof setTimeout> | number | null;
  previewPollRunId?: string | null;
  previewPollAttempt?: number;
  childRuns?: Record<string, { run?: RunRecord; at?: number; loading?: boolean; parentNodeSig?: string }>;
  childParentLoad?: { id: string } | null;
  childRunTimer?: ReturnType<typeof setInterval> | number | null;
  childRunWatch?: string;
  childRunWatchMode?: string;
  runEval?: RunEvalRecord | null;
  runMachineMetadata?: { runId: string; runners: RunnerRecord[] } | null;
  _scrollToDrill?: boolean;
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
  gitTokenVerify?: { userId?: number | string; busy?: boolean; result?: GitTokenVerifyResult | null; checkedAt?: number } | null;
  gitTokenAnnounceVerify?: boolean;
  gitTokenVerifyInFlight?: boolean;
  platformTab?: string;
  gongfengOAuthEnabled?: boolean;
  credentialUI?: CredentialUIState | null;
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
  signal?: AbortSignal;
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
  id?: string;
  kind?: string;
  label?: string;
  runs?: number;
  count?: number;
  runId?: string;
  nodeId?: string;
  createdAt?: string;
  lastSeenAt?: string;
  occurrences?: Array<{ runId?: string; detail?: string; createdAt?: string }>;
}

interface EvoFinding {
  id: string;
  title?: string;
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
  workflowIds?: string[];
  signals?: Array<{ kind?: string; detail?: string }>;
  updatedAt?: string;
  lastSeenAt?: string;
  triage?: {
    verdict?: string;
    score?: number;
    kinds?: Record<string, number>;
    reason?: string;
    probWorse?: number;
    rate?: number;
    rateLow?: number;
    rateHigh?: number;
    baselineRate?: number;
    runs?: number;
    staleRuns?: number;
  };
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
  status?: string;
  sourceStatus?: string;
  finishedAt?: string;
  error?: string;
  reusedNodes?: string[];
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
  reworked?: number;
  failed?: number;
  rate?: number;
}

interface EvoCanaryState {
  status?: string;
  percent?: number;
  minRuns?: number;
  auto?: boolean;
  verdict?: string;
  startedAt?: string;
  endedAt?: string;
  probWorse?: number;
  control?: EvoCanaryArm;
  canary?: EvoCanaryArm;
}

interface EvoWatchState {
  status?: string;
  prevVersion?: number;
  version?: number;
  minRuns?: number;
  startedAt?: string;
  probWorse?: number;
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
  model?: string;
  decidedBy?: string;
  decisionNote?: string;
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
  workflowId?: string;
  status?: string;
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
  record?: { runId: string; nodeId?: string; detail?: string; issueTitle?: string; createdAt?: string; workflowName?: string; unavailable?: boolean } | null;
  run?: EvoEvidenceRun | null;
  replay?: EvoReplay | null;
  comparison?: {
    sourceRunId?: string;
    runId?: string;
    input?: string;
    nodes: Array<{ id: string; name?: string; shaped?: boolean; reused?: boolean; changed?: boolean; source?: { status?: string; rework?: number; decision?: string; reason?: string }; replay?: { status?: string; rework?: number; decision?: string; reason?: string } }>;
  };
  source?: { run?: EvoEvidenceRun | null; error?: string };
  candidate?: { run?: EvoEvidenceRun | null; error?: string };
  artifactEvidence?: Record<string, { loading: boolean; pairs: EvoEvidenceArtifactPair[] }>;
}

interface EvoFindingRecordItem {
  runId: string;
  nodeId?: string;
  issueTitle?: string;
  workflowName?: string;
  status?: string;
  createdAt?: string;
  detail?: string;
  unavailable?: boolean;
}

interface EvoModalState {
  projectId?: string | null;
  proposal?: EvoProposal | null;
  proposalId?: string;
  row?: EvoIssueRow | null;
  data?: { items?: EvoFindingRecordItem[]; complete?: boolean; total?: number } | null;
  dataError?: string | null;
  evidence?: EvoEvidenceRef | null;
  evidenceNode?: string;
  evidenceOpener?: HTMLElement | null;
  evidenceRequest?: unknown;
  evidenceData?: EvoEvidenceData | null;
  evidenceCache: Map<string, EvoEvidenceData>;
  evidenceTouched?: boolean;
  compareFilter: string;
  detailTab?: string;
  diffExpanded?: boolean;
  diffContext?: boolean;
  diffSplit?: boolean;
  sourceKind?: string;
  openerKey?: string;
  routeKey?: string;
  status?: string;
  page: number;
  request?: unknown;
  proposalRequest?: unknown;
  viewOpen: string[];
  lastRun?: string;
  lastReplay?: string;
  trafficFocus?: HTMLElement | null;
  liveVersion?: { liveHash?: string; currentVersion?: number; drifted?: boolean } | null;
  liveVersionError?: boolean;
  [key: string]: unknown;
}

interface EvoSOPMetrics {
  runs?: number;
  score?: number | null;
  avgTokens?: number;
  totalTokens?: number;
  avgTools?: number;
  totalTools?: number;
  avgDuration?: number;
  cleanRate?: number;
  cleanCount?: number;
  scoreSource?: string;
  scorerVersion?: string;
  scoredRuns?: number;
  baselineReady?: boolean;
  baselineScore?: number;
  deductions?: EvoSOPDeduction[];
  [key: string]: unknown;
}

interface EvoSOPDeduction {
  delta: number;
  eventRef?: string;
  reason?: string;
  label?: string;
}

interface EvoSOPSummary {
  workflowId: string;
  workflowName?: string;
  description?: string;
  lastRunNote?: string;
  currentVersion?: string;
  stage?: string;
  enabled?: boolean;
  autoReleaseAllowed?: boolean;
  assertionCount?: number;
  preferences?: string[];
  batchSize?: number;
  model?: string;
  latestMetrics?: EvoSOPMetrics;
  [key: string]: unknown;
}

interface EvoSOPBudget {
  dailyTokenLimit?: number;
  monthlyTokenLimit?: number;
  dailyUsedTokens?: number;
  monthlyUsedTokens?: number;
  exceeded?: boolean;
  reason?: string;
  [key: string]: unknown;
}

interface EvoSOPAssertion {
  kind: string;
  name?: string;
  expression?: string;
  enabled?: boolean;
  [key: string]: unknown;
}

interface EvoSOPAssertionCandidate {
  assertion?: EvoSOPAssertion;
  expression?: string;
  testedRuns?: number;
  passedRuns?: number;
  allPassed?: boolean;
}

type EvoSOPDiffLine = [string, string];

interface EvoSOPChangeFile {
  path: string;
  assetName?: string;
  assetKind?: string;
  assetId?: string;
  lines?: EvoSOPDiffLine[];
}

interface EvoSOPExternalEdit {
  source?: string;
  assetId?: string;
  version?: number | string;
  createdAt?: string;
  diff?: { path?: string; lines?: EvoSOPDiffLine[] };
}

interface EvoSOPVersionPoint {
  version: string;
  current?: boolean;
  source?: string;
  changeNote?: string;
  rollbackVersion?: number;
  assetKind?: string;
  assetId?: string;
  assetName?: string;
  metrics?: EvoSOPMetrics;
}

interface EvoSOPGrayRun {
  runId: string;
  group?: string;
  tokens?: number;
  tools?: number;
  duration?: number;
  clean?: boolean;
  score?: number | null;
}

interface EvoSOPGrayRound {
  proposalId: string;
  baseVersion?: string;
  target?: string;
  status?: string;
  control?: EvoSOPMetrics;
  candidate?: EvoSOPMetrics;
  recentRuns?: EvoSOPGrayRun[];
}

interface EvoSOPProposalDetail {
  id: string;
  title?: string;
  status?: string;
  error?: string;
  refineRound?: number;
  refineHistory?: Array<{ verdict?: string }>;
  summary?: { finished?: number; total?: number; passed?: boolean; verdict?: string; fixed?: number };
  candidateContent?: string;
  autoReleaseBlocked?: string;
  semanticJudge?: { summary?: string };
  canary?: { percent?: number; minRuns?: number; status?: string; verdict?: string; control?: { runs?: number }; canary?: { runs?: number } };
}

interface EvoSOPDetail extends EvoSOPSummary {
  assets?: Array<{ kind: string; id: string; name?: string; currentVersion?: number; readOnly?: boolean }>;
  assertions?: EvoSOPAssertion[];
  activeProposal?: EvoSOPProposalDetail | null;
  lastProposal?: EvoSOPProposalDetail | null;
  versions?: EvoSOPVersionPoint[];
  grayRounds?: EvoSOPGrayRound[];
  latestScoreTrace?: EvoSOPDeduction[];
  problems?: Array<{ key: string; title?: string; hits?: number; runs?: number; detail?: string; fix?: string }>;
  changeFiles?: EvoSOPChangeFile[];
  recentEdits?: EvoSOPExternalEdit[];
  batchMetrics?: EvoSOPMetrics;
  pendingRuns?: number;
  autoBlockReason?: string;
  sleepingUntil?: string;
  consecutiveNoGain?: number;
  sleepReason?: string;
}

interface EvoOverview {
  queue?: EvoQueueItem[];
  pending?: EvoProposal[];
  validating?: EvoProposal[];
  trial?: EvoProposal[];
  recent?: EvoProposal[];
  findings?: EvoFinding[];
  policies?: Array<{ assetKind?: string; assetId?: string; level: number }>;
  autoEnabled?: boolean;
  windowDays?: number;
  health?: Array<{ assetKind?: string; assetId?: string; assetName?: string; level: number; readOnlyReason?: string; runs?: number; successRate?: number; failed?: number; reworked?: number; latestVersion?: number; openFindings?: number }>;
  sops?: EvoSOPSummary[];
  budget?: EvoSOPBudget;
  sopDetection?: { enabled?: boolean; model?: string };
  [key: string]: unknown;
}

interface EvoState {
  tab: string;
  projectId: string | null;
  overview: EvoOverview | null;
  findings: EvoFinding[] | null;
  samples: Array<{ runId: string; note?: string; workflowId?: string; createdAt: string }> | null;
  error: string;
  seq: number;
  poll: number;
  busy: Set<string>;
  drawerProposal: EvoProposal | null;
  stage: string;
  filter: { kind: string; q: string; status: string; sort: string; days: string };
  changes: { q: string; status: string; page: number };
  list: { section: string; status: string; sop: string; q: string; sort: string; page: number };
  groups: Record<string, boolean>;
  modal: EvoModalState | null;
  page: number;
  selected: Set<string>;
  diagnosing: boolean;
  composing: boolean;
  lastCheck: { projectId: string; runs: number; findings: number; at: string } | null;
  checkError: string;
  [key: string]: unknown;
}

interface EvoSOPViewState {
  workflowId: string;
  tab: string;
  scope: string;
  metric: string;
  fileIndex: number;
  editIndex?: number;
  diffMode: string;
  expandedGray: string | null;
  traceOpen?: boolean;
  actionNotice?: { title?: string; text?: string; tone?: string } | null;
  detail: EvoSOPDetail | null;
  loading: boolean;
  error: string;
  seq: number;
}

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
  costUnknownRuns?: number;
  conversationCostUnknownWorkspaces?: number;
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

interface ObsActivityUsageInfo {
  tokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reportedReplies?: number;
  missingReplies?: number;
  undatedReplies?: number;
}

interface ObsActivityStats {
  sessions?: number;
  collaborativeSessions?: number;
  requirements?: number;
  sopRuns?: number;
  sessionUsage?: ObsActivityUsageInfo;
  collaborativeUsage?: ObsActivityUsageInfo;
  [key: string]: unknown;
}

interface ObsDemoStats {
  coveredRuns?: number;
  coveredSucceededRuns?: number;
  averageTokensPerRun?: number;
  toolCallsObserved?: number;
  toolCallsSucceeded?: number;
  toolCallsFailed?: number;
  toolSuccessRate?: number;
  humanInterventions?: number;
  averageHumanInterventions?: number;
  automatedSucceededRuns?: number;
  automationRate?: number;
}

interface ObsSummaryStats {
  totalRuns?: number;
  activeRuns?: number;
  waitingRuns?: number;
  succeededRuns?: number;
  failedRuns?: number;
  cancelledRuns?: number;
  reworkedRuns?: number;
  uniqueIssues?: number;
  totalTokens?: number;
  conversationTokens?: number;
  conversationCostCny?: number;
  conversationCostUnknownWorkspaces?: number;
  conversationIssues?: number;
  conversationIssuesWithMr?: number;
  conversationIssuesDelivered?: number;
  conversationWorkspaces?: number;
  conversationLinkedWorkspaces?: number | null;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  cacheHitRate?: number;
  totalCostCny?: number;
  costUnknownRuns?: number;
  executionP95DurationMs?: number;
  executionAverageDurationMs?: number;
  waitAverageDurationMs?: number;
  runsPerIssue?: number | null;
  failuresPerIssue?: number | null;
  inProgressIssues?: number;
  qualityRuns?: number;
  firstPassRate?: number;
  successRate?: number;
  weeklyActiveContributors?: number;
  weeklyThroughputPerUser?: number;
  weeklyDeliveredIssues?: number;
  [key: string]: unknown;
}

interface ObsRunTrace {
  runId?: string;
  traceId?: string;
  workflowTaskId?: string;
  workflowName?: string;
  issueId?: string;
  externalId?: string;
  externalUrl?: string;
  issueSource?: string;
  origin?: string;
  status?: string;
  paused?: boolean;
  awaitingApproval?: boolean;
  approvalSteps?: string[];
  createdAt?: string;
  finishedAt?: string;
  durationMs?: number;
  executionDurationMs?: number;
  tokens?: number;
  costCny?: number;
  costKnown?: boolean;
  humanInterventions?: number;
  toolCalls?: number;
  toolCallsSucceeded?: number;
  toolCallsFailed?: number;
  errorMessage?: string;
  errorNodeId?: string;
  [key: string]: unknown;
}

interface ObsDeliveryMR {
  url?: string;
  project?: string;
  iid?: number | string;
  state?: string;
}

interface ObsDeliveryLane {
  label?: string;
  status?: string;
  started?: boolean;
}

interface ObsDeliveryRecord {
  issueId?: string;
  externalIid?: number | string;
  externalId?: string;
  issueNumber?: number | string;
  projectId?: string;
  title?: string;
  source?: string;
  workflowId?: string;
  workflowName?: string;
  runStatus?: string;
  paused?: boolean;
  awaitingApproval?: boolean;
  delivered?: boolean;
  directDelivery?: boolean;
  sopSucceeded?: boolean;
  userId?: number | string;
  runCount?: number;
  durationMs?: number;
  executionDurationMs?: number;
  cycleDurationMs?: number;
  tokens?: number;
  costCny?: number;
  costKnown?: boolean;
  lanes?: ObsDeliveryLane[];
  mrs?: ObsDeliveryMR[];
  mrUrl?: string;
  mrProject?: string;
  mrIid?: number | string;
  mrState?: string;
  [key: string]: unknown;
}

interface ObsDeliverySummary {
  issues?: number;
  delivered?: number;
  directIssues?: number;
  sopSucceeded?: number;
  directWithMr?: number;
  withMr?: number;
  issuesWithMergedMr?: number;
  mrMerged?: number;
  totalMrs?: number;
  mrIntegrated?: number;
  requirementCount?: number;
  bugFixCount?: number;
  averageDurationMs?: number;
  averageExecutionDurationMs?: number;
  p50ExecutionDurationMs?: number;
  p95ExecutionDurationMs?: number;
  totalTokens?: number;
  [key: string]: unknown;
}

interface ObsKeyStat {
  key: string;
  name?: string;
  workflowId?: string;
  version?: number | string;
  runs: number;
  succeeded?: number;
  failed?: number;
  completedIssues?: number;
  tokens: number;
  inputTokens?: number;
  outputTokens?: number;
  costCny: number;
  costUnknownRuns?: number;
  tokenSharePct?: number | null;
  costSharePct?: number | null;
  successRate?: number;
  reworkRate?: number;
  cancelRate?: number;
  qualityUnknownRuns?: number;
  averageExecutionDurationMs?: number;
  p95ExecutionDurationMs?: number;
  nodeCount?: number;
  nodeTypes?: Record<string, number>;
  category?: string;
  insufficientSample?: boolean;
  nodeStatuses?: Record<string, number>;
  startedNodes?: number;
  failedNodes?: number;
  reworkNodes?: number;
  retriedNodes?: number;
  toolCalls?: number;
  [key: string]: unknown;
}

interface ObsUserUsageRow {
  date: string;
  userId?: string;
  runs: number;
  success?: number;
  failed?: number;
  tokens: number;
  inputTokens?: number;
  outputTokens?: number;
  costCny: number;
  costKnown?: boolean;
  executionDurationMs?: number;
}

interface ObsProjectUsageRow {
  projectId?: string;
  runs?: number;
  uniqueIssues?: number;
  tokens?: number;
  costCny?: number;
  costKnown?: boolean;
}

interface ObsFailureRecord {
  code?: string;
  nodeId?: string;
  count?: number;
}

interface ObsScopedViewStats {
  period: boolean;
  traces: ObsRunTrace[];
  total: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  reworked: number | null;
  uniqueIssues: number;
  tokens: number;
  sopTokens: number;
  conversationTokens: number;
  conversationCost: number;
  conversationCostKnown: boolean;
  conversationIssues: number;
  conversationWorkspaces: number;
  conversationLinked: number | null | undefined;
  inputTokens: number | null;
  outputTokens: number | null;
  cost: number;
  costKnown: boolean;
  active: number;
  p95: number;
  avgExec: number;
  wait: number;
  runsPerIssue: number | null | undefined;
  firstPass: number | null | undefined;
  successRate: number | undefined;
  demo: ObsDemoStats;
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
  summary?: ObsSummaryStats;
  activity?: ObsActivityStats | null;
  demo?: ObsDemoStats;
  delivery?: ObsDeliverySummary;
  deliveries?: ObsDeliveryRecord[];
  runTraces?: ObsRunTrace[];
  workflows?: ObsKeyStat[];
  workflowVersions?: ObsKeyStat[];
  nodes?: ObsKeyStat[];
  executors?: ObsKeyStat[];
  issueSources?: ObsKeyStat[];
  categories?: ObsKeyStat[];
  failures?: ObsFailureRecord[];
  weekHour?: Array<{ weekday?: number; hour?: number; runs?: number; tokens?: number; costCny?: number }>;
  projectUsage?: ObsProjectUsageRow[];
  trend?: ObsTrendPoint[];
  activityTrend?: ObsTrendPoint[];
  tokenUsage?: Array<{ date: string; userId?: string; model?: string; tokens?: number }>;
  userUsage?: ObsUserUsageRow[];
  models?: ObsKeyStat[];
  dataErrors?: unknown[];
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
  state?: AppState;
  loadKnowledgeView?: () => Promise<void>;
  openRunFromId?: (id: string, opts?: { forceRuns?: boolean }) => void;
  openRunDetailFresh?: (id: string) => void;
  selectRunNode?: (nodeId: string) => void;
  openIssueDetail?: (id: string, tab?: string, opts?: Record<string, unknown>) => Promise<void> | void;
  currentProject?: () => ProjectRecord | null | undefined;
  openRunEvalTarget?: (target: string, id: string) => void;
  evoLoad?: (pid: string) => Promise<unknown>;
  ExecutorSubscriptionUI?: {
    providerForCredentialKey: (key: string) => string;
    isConnected: (user: UserRecord | null | undefined, key: string) => boolean;
    summary: (user: UserRecord | null | undefined, key: string) => ExecutorLoginSummary | null;
    defaultTab: (user: UserRecord | null | undefined, key: string, hasApiKey: boolean, isWizard: boolean) => 'subscription' | 'api_key';
    renderAuthTabs: (key: string, activeTab: 'subscription' | 'api_key') => string;
    renderPane: (key: string, user: UserRecord, opts?: { hasApiKey?: boolean; compact?: boolean }) => string;
    bindContainer: (container: ParentNode | null, opts: { onUserUpdated?: (user: UserRecord) => void; onSwitchTab?: (key: string, tab: 'subscription' | 'api_key') => void }) => void;
    cancelPolls: (key?: string) => void;
  };
  __avatarErrBound?: boolean;
}

interface GitTokenVerifyResult {
  valid?: boolean;
  error?: string;
  missing?: string[];
  scopes?: string[];
}

interface CredentialCatalogModel {
  id: string;
  name?: string;
  contextWindow?: number | null;
  efforts?: Record<string, unknown>;
  defaultEffort?: string;
  reasoningEfforts?: string[];
  discoveredReasoningEfforts?: string[];
}

interface CredentialProbeResult {
  connected?: boolean;
  error?: string;
  code?: string;
  source?: string;
  models?: CredentialCatalogModel[];
}

interface CredentialUIState {
  userId?: number | string | null;
  open?: string | null;
  catalog?: AssistantModelCatalog | null;
  gitHttpOtherHosts?: boolean;
  savingDefaults?: boolean;
  subTabs?: Record<string, 'subscription' | 'api_key'>;
}

interface CodeBuddyEnvironmentOption {
  value: string;
  label: string;
  site?: string;
  keyUrl?: string;
  enterprise?: boolean;
}

interface CredentialExtraByProtocol {
  placeholder: string;
  note?: string;
}

interface CredentialKindExtraSpec {
  name: string;
  label: string;
  placeholder?: string;
  url?: boolean;
  clearWithKey?: boolean;
  required?: (protocol?: string) => boolean;
  note?: string;
  fallback?: string;
  options?: CodeBuddyEnvironmentOption[];
  byProtocol?: Record<string, CredentialExtraByProtocol>;
}

interface CredentialKindModelsSpec {
  name: string;
  engine: string;
  endpoint?: string;
}

interface CredentialKindProtocolSpec {
  name: string;
  options: Array<[string, string]>;
}

type CredentialGuideStep =
  | [string]
  | [string, string | ((value: string) => string), string | ((value: string) => string)];

interface CredentialKindSpec {
  key: string;
  group: string;
  name: string;
  short: string;
  logo?: string;
  icon?: string;
  monochrome?: boolean;
  dialog?: () => void;
  action?: string;
  use?: string;
  description?: string;
  guide?: CredentialGuideStep[];
  placeholder?: string;
  hint?: string;
  secretLabel?: string;
  impact?: string;
  extra?: CredentialKindExtraSpec;
  baseURL?: string;
  protocol?: CredentialKindProtocolSpec;
  authMode?: string;
  models?: CredentialKindModelsSpec;
  agentCli?: string | boolean;
  [key: string]: unknown;
}

declare var loadKnowledgeView: (() => Promise<void>) | undefined;
