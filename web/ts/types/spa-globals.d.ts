interface WorkflowNode {
  id: string;
  name?: string;
  type?: string;
  agentId?: string;
  position?: { x: number; y: number };
  rejectTo?: string;
  notifications?: NotificationBinding[];
  [key: string]: unknown;
}

interface WorkflowEdge {
  from?: string;
  to?: string;
  source?: string;
  target?: string;
  [key: string]: unknown;
}

interface WorkflowDefinition {
  id: string;
  name?: string;
  owner?: string;
  description?: string;
  status?: string;
  projectId?: string;
  shared?: boolean;
  generic?: boolean;
  tags?: string[];
  metricCategory?: string;
  sopLane?: string;
  browserVerification?: boolean;
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
  preview?: unknown;
  notifications?: NotificationBinding[];
  [key: string]: unknown;
}

interface AgentRecord {
  id: string;
  name?: string;
  projectId?: string;
  shared?: boolean;
  executorId?: string;
  model?: string;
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

interface RunNodeState {
  status?: string;
  attempt?: number;
  reworkCount?: number;
  [key: string]: unknown;
}

interface RunRecord {
  id: string;
  kind?: string;
  status?: string;
  input?: string;
  workflowId?: string;
  workflowSnapshot?: { name?: string };
  updatedAt?: string | number;
  createdAt?: string | number;
  executionContext?: { projectId?: string };
  repository?: { repositoryId?: string };
  nodes?: Record<string, RunNodeState>;
  [key: string]: unknown;
}

interface RunWorkspaceState {
  runId?: string;
  restoring?: boolean;
  [key: string]: unknown;
}

interface ProjectMemberRecord {
  userId?: number | string;
  [key: string]: unknown;
}

interface ProjectRecord {
  id: string;
  name?: string;
  key?: string;
  ownerId?: number | string;
  restricted?: boolean;
  defaultRepositoryId?: string;
  workflowId?: string;
  description?: string;
  color?: string;
  tapdWorkspaceId?: string;
  tapdIterationId?: string;
  membersVersion?: number;
  members?: ProjectMemberRecord[];
  [key: string]: unknown;
}

interface ProjectDraft {
  name: string;
  description: string;
  color: string;
  workflowId: string;
  ownerId: number | string;
  members: Array<{ userId: number | string; role?: string }>;
  membersVersion?: number;
  tapdWorkspaceId: string;
  tapdIterationId: string;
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
  [key: string]: unknown;
}

interface IssueRecord {
  id: string;
  title?: string;
  projectId?: string;
  source?: string;
  assigneeUserId?: number | string;
  assigneeId?: string;
  assigneeType?: string;
  deletionRequiresForce?: boolean;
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

interface ScheduleJobRecord {
  id: string;
  name?: string;
  projectId?: string;
  skipDispatch?: boolean;
  sharedTaskId?: string;
  sharedTaskVersion?: number;
  parameterValues?: Record<string, string>;
  references?: ScheduleAssistantReference[];
  assistantPrompt?: string;
  assistantModel?: string;
  cron?: string;
  intervalSec?: number;
  timeoutMinutes?: number;
  lastTraceId?: string;
  lastStatus?: string;
  lastError?: string;
  lastAssistantMessage?: string;
  lastPulled?: number;
  lastDispatched?: number;
  lastRunAt?: string | number;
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
  rules: Record<string, unknown>[];
  skills: Record<string, unknown>[];
  mcpServers: McpServerRecord[];
  executors: Array<{ id: string; kind?: string; model?: string; name?: string; [key: string]: unknown }>;
  sandboxes: Array<{ id: string; name?: string; shared?: boolean; projectId?: string; privileged?: boolean; driver?: string; [key: string]: unknown }>;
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
  analytics: unknown;
  workflow: WorkflowDefinition | null;
  workflowSaved: WorkflowDefinition | null;
  workflowDirty: boolean;
  selectedNode: string | null;
  connectFrom: string | null;
  connectCursor: unknown;
  activeRun: unknown;
  selectedAgent: string | null;
  agentDraft?: AgentRecord | null;
  genericTemplateAgents?: AgentRecord[];
  genericTemplateAgentWorkflowId?: string;
  genericTemplateId?: string;
  templateSourceRoles?: { source: string; ids: string[] } | null;
  selectedRun: string | null;
  selectedRunNode: string | null;
  runFilter: string;
  runQuery: string;
  runWorkflowFilter: string;
  selectedIssue: string | null;
  projectFilter: string;
  projectDraft: unknown;
  requirementIssueId: string | null;
  sourceFilter: string;
  projectAdminDetailId: string | null;
  projectAdminTab: string;
  projectAdminQuery: string;
  projectAdminFilter: string;
  projectDraftFor: string;
  projectDraftBase: unknown;
  projectIdentCustom: boolean;
  projectIdentSeed: string;
  projectAdminErrors: Record<string, string>;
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
  issueDetailData: { issue?: IssueRecord | null; [key: string]: unknown } | null;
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

// Functions/values provided by unconverted web/app/*.js scripts (pruned per batch).
declare function obsRefreshPaged(key: string): void;
declare function renderObservability(): void;
declare function renderIssues(): void;
declare function renderRuns(): void;
declare function openRepositoryModal(): void;
declare function renderCanvas(): void;
declare function renderProperties(): void;
declare function dirty(): void;
declare function renderAssets(): void;
declare function workflowVersionLabel(workflow: WorkflowDefinition | null | undefined): string;
declare function markWorkflowClean(): void;
declare function selectAgent(agent: AgentRecord, keepTab?: boolean): void;
declare function cachedRun(id: string): RunRecord | null | undefined;
declare function issueSnapshotTicket(): unknown;
declare function applyIssueSnapshot(ticket: unknown, data: { runs: RunRecord[]; tasks: TaskRecord[]; issues: IssueRecord[] }): void;
declare function renderDashboard(): void;
declare function runContext(run: RunRecord | null | undefined): { issue?: IssueRecord | null };
declare function renderProjectSwitcher(): void;
declare function updateApprovalBadge(): void;
declare var renderSOPCatalog: () => void;
declare function listenForGongfengOAuth(): void;
declare function isProjectSharedAsset(name: string): boolean;
declare function confirmAssetLeave(): Promise<boolean>;
declare function gotoCredential(kind?: string, sshRemote?: unknown): void;
declare function syncProjectAdminRouteState(): void;
declare function showRunDetail(id: string): void;
declare function showRunList(): void;
declare function evoApplyRoute(): void;
declare function applyProjectAdminRoute(): void;
declare function preloadApprovalBadge(): void;
declare function restoreRequirementComposer(): void;
declare function renderThemeToggle(): void;
declare function confirmDiscardProjectDraft(): Promise<boolean>;
declare function resetProjectAdminDetail(): void;
declare function setSettingsSidebarExpanded(expanded: boolean, focusToggle?: boolean): void;
declare function bindFlowDesigner(): void;
declare function switchFlowWorkflow(id: string): void;
declare function setSOPSandboxChoice(wf: WorkflowDefinition, sandboxId: string): void;
declare function flowReadOnly(): boolean;
declare function openRunModal(workflowId?: string): void;
declare function setFlowView(view: string): void;
declare function refreshRunners(silent?: boolean): Promise<unknown> | void;
declare function toggleTheme(): void;
declare function renderThemeSegment(options?: { snap?: boolean }): void;
declare function openCommandPalette(): void;
declare function closeCommandPalette(): void;
declare function saveWorkflow(): void;
declare function discardWorkflow(): void;
declare function publishWorkflow(): void;
declare function requirementComposerBusy(): boolean;
declare function closeAssetDetail(opts?: { force?: boolean }): void;
declare function renderCommandResults(): void;
declare function executeCommand(index: number): void;
declare var commandSelectedIndex: number;
declare function highlightCommandSelection(): void;
declare function setIssueView(view: string, persist?: boolean): void;
declare function adoptGenericTemplate(): void;
declare function startRun(): void;
declare function openAgentWizard(agent?: AgentRecord | null, tab?: number, opts?: { loaded?: boolean }): void;
declare function saveAgent(e: Event): void;
declare function applyAgentModelUI(executorId: string, model?: string, effort?: string, reset?: boolean): void;
declare function bindAgentPicker(selector: string, render: () => void): void;
declare function renderAgentModelPicker(): void;
declare function renderAgentEffortPicker(): void;
declare function cloneAgent(id: string | null): void;
declare function renderAgentPreview(draft: AgentRecord | null | undefined): void;
declare function refreshRuns(silent?: boolean, fromSwitch?: boolean): void;
declare function refreshIssues(): Promise<unknown>;
declare function refreshWorkflowMetrics(): void;
declare function renderAgents(): void;
declare function agentWizardPrev(): void;
declare function agentWizardNext(): void;
declare function setAgentTab(tab: string | number | undefined): void;
declare function setAgentCreateStep(step: number): void;
declare function bindAgentModalInputs(): void;
declare function closeAgentWizard(): void;
declare function assetScopeKey(type: string): string;
declare function openAssetDetail(id: string): void;
declare function renderAssetGrid(): void;
declare function saveAsset(e: Event): void;
declare function markAssetDirty(): void;
declare function uploadSkillFiles(input: HTMLInputElement): void;
declare function uploadSkillMd(input: HTMLInputElement): void;
declare function openSkillFilePreview(skill: unknown, path: string | null, btn: HTMLElement): void;
declare function selectedSkill(): unknown;
declare function skillWriteBlocked(): boolean;
declare function deleteSkillFile(path: string | null): void;
declare function refreshSkillFileTree(): void;
declare function openRequirementWizard(): void;
declare function syncNow(): void;
declare function openImportTAPDModal(): void;
declare function importTAPDStory(e: Event): void;
declare function openScheduleJobModal(kind: string, job?: ScheduleJobRecord | Record<string, unknown>): Promise<unknown> | void;
declare function refreshAISchedules(): Promise<unknown>;
declare function bindProjectAdmin(): void;
declare function closeRequirementComposer(): void;
declare function createIssueFromChat(unused?: unknown, mode?: string): void;
declare function toggleReqRepoPopover(open?: boolean): void;
declare function setReqTarget(target?: string): void;
declare function setReqDelivery(delivery?: string): void;
declare function renderReqWorkflowPreview(): void;
declare function renderReqFooter(): void;
declare function persistRequirementComposer(): void;
declare function onReqBaseBranchInput(): void;
declare function onReqTitleInput(): void;
declare function onReqDescriptionInput(): void;
declare function onReqDescriptionPaste(e: ClipboardEvent): void;
declare function setReqPreview(show: boolean): void;
declare function addReqAttachments(files: File[]): void;
declare function openHtmlPrototypeComposer(onAdd: (file: File) => void): void;
declare var bindReqComposerDropzone: (() => void) | undefined;
declare function createSOPFromWizard(e: Event): void;
declare function setSOPWizardStep(step: number): void;
declare function openSOPWizard(): void;
declare function saveRepository(e: Event): void;
declare function cancelIssueEdit(): void;
declare function saveIssue(e: Event): void;
declare function dispatchIssue(): void;
declare function saveSyncConfig(): void;
declare function saveScheduleJob(e: Event | { preventDefault: () => void; currentTarget: HTMLElement | null }, opts?: { runNow?: boolean }): void;
declare function refreshScheduleTimingPreview(): void;
declare function syncScheduleJobTiming(): void;
declare function bindScheduleModelPicker(): void;
declare function pushIssue(provider: string): void;
declare function refreshSyncStatus(): void;
declare function bindIssueHeadingMenu(): void;
declare function enhanceIssueFilters(): void;
declare function closeScheduleJobModal(): void;
declare function bindArtifactPreview(): void;
declare function moveCommandSelection(delta: number): void;
declare function flowDesignerEscape(e: KeyboardEvent): boolean;
declare function closeIssueDrawer(): void;
declare function closeNodeDrawer(): boolean;
declare function bindApprovalReminders(): void;
declare function refreshObs(): void;
declare function exportObsReport(): void;
declare function switchObsTab(tab: string | undefined): void;
declare function renderIssueDetailTab(): void;
declare function copyText(text: string, label: string): void;
declare function resetAssetDetailState(): void;
declare function assetFindVisible(id: string): { scope: string } | null | undefined;
declare function scrollAssetTop(): void;
declare function renderWorkflowMeta(): void;
declare function reloadMissingWorkflowRoles(): void;
declare function renderUserBadge(): void;
declare function parseProjectAdminRoute(hash: string): { id?: string } | null | undefined;
declare function projectAdminHash(id: string, tab: string): string;
declare function refreshApprovals(): void;
declare function loadBots(): void;
declare function loadProjectCredentialsPage(): void;
declare function renderSync(): void;
declare function renderProjectAdmin(): void;
declare function renderApprovals(silent?: boolean): void;
declare function renderObsTabs(): void;
declare function renderEvolutionView(): void;
declare function renderPlatformNav(): void;
declare function renderPersonalSettings(): void;
declare function renderPlatformAdminPanel(): void;
declare function renderProjectList(): void;
declare function loadAssistantSettings(): void;
declare var sopCatalogMotion: { reset: () => void };
declare function loadKnowledgeView(): void;
declare function renderGuide(): void;
declare function showDirectRunButton(visible: boolean): void;
declare function stopQueuedRunRefresh(): void;
declare function obsDisposeCharts(): void;
declare var obsCollapse: ((opts?: { silent?: boolean }) => void) | undefined;
declare var obsDisposeSelects: (() => void) | undefined;
declare function evoDispose(): void;
declare function cancelCredentialFocus(): void;
declare function closeCredentialWizard(silent?: boolean): void;
declare function closeProjectCredentialsPage(): void;
declare function resetAccessViewDraft(): void;
declare function hideSOPCardMenu(): void;
declare function captureIssueListSettings(): { projectId?: string } | undefined;
declare function restoreIssueListSettings(saved: { projectId?: string }): void;
declare function projectAdminDirty(): boolean;
declare function storeCredentialUser(user: UserRecord): void;
declare function createConversationSandbox(projectId?: string): Promise<unknown>;
declare function renderScheduleJobs(): void;
declare function openIssueDetail(issueId: string): void;
declare function notifyCredentialsChanged(): void;
declare var credentialWizard: { kind?: string } | null | undefined;
declare function renderCredentialPanel(): void;
declare function issueCanDelete(issue: IssueRecord | null | undefined): boolean;
declare function issueDeletionBlock(issue: IssueRecord): { reason: string };
declare function issueDeletionContextHTML(issue: IssueRecord): string;
declare function bindIssueDeletionContext(host: Element): void;
declare function filteredIssues(): IssueRecord[];
declare function issueDeletionWarning(force: boolean, external: boolean): string;
declare function issueDeletePath(id: string, force: boolean): string;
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
declare function flowReadOnlyReason(): string;
declare var flowNodeMetrics: ((id: string) => { w: number; h: number } | null) | undefined;
declare var flowNodeTint: ((node: WorkflowNode) => string) | undefined;
declare function parseGongfengRepoURL(url: string): GitRepositoryInfo | null;
declare function executorConfigured(id: string): boolean;
declare var executorModelCatalogRequest: unknown;
declare function executorModelCatalogs(): Record<string, { models?: AssistantModelItem[] }>;
declare var AGENT_CUSTOM_MODEL: string;
declare function loadExecutorModelCatalogs(): Promise<unknown>;
declare var sopSandboxLabel: ((profile: Record<string, unknown>) => string) | undefined;
declare function persistProject(project: ProjectRecord | ProjectDraft, method?: string): Promise<ProjectRecord | null>;
declare function syncProjectDraftDefaultRepo(projectId: string, repoId: string): void;
declare function captureProjectAdminForm(): void;
declare function refreshProjectAdminRepos(repoId?: string): void;
declare function rememberCredentialGitHosts(creds: unknown[]): void;
declare function scheduleJobsInView(jobs: ScheduleJobRecord[] | null | undefined, projectId?: string): ScheduleJobRecord[];
declare function scheduleJobTimingLabel(job: Record<string, unknown>): string;
declare var scheduleModalVersion: number;
declare var scheduleSharedPrompt: string;
declare var scheduleAssistantReferences: ScheduleAssistantReference[];
declare function renderScheduleReferenceWarning(): void;
declare function syncSchedulePromptEditor(): void;
declare function bindScheduleRowMenus(host: ParentNode | null): void;
declare function openRunFromId(id: string, opts?: { forceRuns?: boolean }): void;
declare var PROJECT_SWATCHES: string[];
declare function tapdIntegrationAvailable(project?: ProjectRecord | null): boolean;
declare function blankProjectDraft(): ProjectDraft;
declare function projectDraftDirty(a: ProjectDraft, b: ProjectDraft): boolean;
declare function projectDraftFrom(project: ProjectRecord): ProjectDraft;
declare function buildProjectPayload(base: ProjectRecord | ProjectDraft, extra?: Record<string, unknown>): ProjectRecord & { membersVersion?: number };
declare function generateProjectIdentity(name: string, reserved: ProjectRecord[], seed?: string): { id: string; key: string };
declare function validateProjectPayload(value: Record<string, unknown>, opts: { creating: boolean; projects: ProjectRecord[]; workflows: WorkflowDefinition[]; saved?: ProjectRecord }): { field?: string; message: string } | null;
declare function refreshProjectJoinMembers(projectId: string): Promise<void>;
declare function userAvatarHTML(user: UserRecord | null | undefined, size?: number): string;
declare function userCombobox(name: string, value: number | string, placeholder?: string): string;
declare function projectDefaultSOPField(draft: ProjectDraft): string;
declare function projectPeopleIds(draft: ProjectDraft): Array<number | string>;
declare function projectWorkflowName(workflowId?: string): string;
declare function bindUserSearches(host: Element): void;
declare function openProjectAdminDetail(id: string): void;
declare function repoDisplayPath(info: GitRepositoryInfo | null | undefined, fallback?: string): string;
