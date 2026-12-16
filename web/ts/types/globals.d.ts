interface GitRepositoryInfo {
  provider: string;
  host?: string;
  project: string;
  name: string;
  cloneUrl: string;
  webUrl: string;
}

interface GitRepositoryReferenceInput {
  provider?: string;
  cloneUrl?: string;
  webUrl?: string;
  gongfengProjectId?: string;
}

interface HuiTooltipApi {
  hide: () => void;
  show: (el: Element) => void;
  findTarget: (node: Node | EventTarget | null) => Element | null;
  current: () => Element | null;
}

interface SlidingTabsOptions {
  cacheKey?: string | null;
  activeSelector?: string;
  itemSelector?: string;
  auto?: boolean;
  compact?: boolean;
}

interface SlidingTabsController {
  refresh: () => void;
  dispose: () => void;
}

interface HuiPopoverPlaceOptions {
  gap?: number;
  width?: number;
  minWidth?: number;
  maxHeight?: number;
  align?: string | null;
}

interface HuiPopoverApi {
  claim: (close: (focusAnchor?: boolean) => void, contains?: ((target: EventTarget | null) => boolean) | null) => void;
  release: (close: (focusAnchor?: boolean) => void) => void;
  closeAll: () => void;
  place: (anchor: Element, panel: HTMLElement, options?: HuiPopoverPlaceOptions) => string | undefined;
}

interface HuiAutoInstance {
  node: Element;
  destroy: () => void;
}

interface HuiAutoApi {
  auto: (selector: string, enhance: (node: Element) => HuiAutoInstance | null) => void;
  track: (api: HuiAutoInstance) => void;
  untrack: (api: HuiAutoInstance) => void;
  flush: () => void;
}

interface HuiSelectInstance extends HuiAutoInstance {
  select: HTMLSelectElement;
  trigger: HTMLButtonElement;
  panel: HTMLDivElement;
  refresh: () => void;
  open: (via?: string) => void;
  close: (focusAnchor?: boolean) => void;
  isOpen: () => boolean;
  dispose: () => void;
}

interface HuiSelectApi {
  enhance: (select: HTMLSelectElement | null) => HuiSelectInstance | null;
  claim: HuiPopoverApi['claim'];
  release: HuiPopoverApi['release'];
  closeAll: HuiPopoverApi['closeAll'];
  destroy: (select: HTMLSelectElement) => void;
  instanceCount: () => number;
}

interface HuiDateInstance extends HuiAutoInstance {
  input: HTMLInputElement;
  trigger: HTMLButtonElement;
  panel: HTMLDivElement;
  refresh: () => void;
  open: () => void;
  close: (focusTrigger?: boolean) => void;
  isOpen: () => boolean;
}

interface HuiDateApi {
  enhance: (input: HTMLInputElement | null) => HuiDateInstance | null;
  destroy: (input: HTMLInputElement) => void;
  format: (date: Date) => string;
  parse: (value: string | null | undefined) => Date | null;
}

interface HuiUploadInstance extends HuiAutoInstance {
  input: HTMLInputElement;
  zone: HTMLDivElement;
  take: (files: File[]) => boolean;
  refresh: () => void;
}

interface HuiUploadApi {
  enhance: (input: HTMLInputElement | null) => HuiUploadInstance | null;
  accepts: (accept: string | null | undefined, file: { name?: string; type?: string } | null | undefined) => boolean;
  destroy: (input: HTMLInputElement) => void;
}

interface SidebarMotionScrollPosition {
  element: Element;
  top: number;
  left: number;
}

interface SidebarMotionGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
  background?: string;
}

interface SidebarMotionSnapshot {
  element: HTMLElement;
  rect: { left: number; top: number; width: number; height: number };
  geometry: SidebarMotionGeometry;
  scrollPositions: SidebarMotionScrollPosition[];
}

interface SidebarMotionPlayback {
  finished: Promise<void>;
  cancel: () => void;
  reverse: () => void;
}

interface KnowledgeRefInput {
  connectorId?: string;
  mcpServerId?: string;
  mode?: string;
  sources?: string[];
}

interface TrustedTypePolicyLike {
  createScriptURL?: (input: string) => string;
}

interface TrustedTypesFactoryLike {
  createPolicy: (name: string, rules: { createScriptURL?: (value: string) => string }) => TrustedTypePolicyLike;
}

interface VSCodeDisposable {
  dispose?: () => void;
}

interface VSCodeWorkbenchModule {
  create: (container: HTMLElement, options: Record<string, unknown>) => VSCodeDisposable;
  commands: {
    executeCommand: (command: string, ...args: unknown[]) => Promise<unknown>;
  };
}

interface AmdRequireFn {
  (deps: string[], callback: (...modules: unknown[]) => void, errback?: (err: unknown) => void): void;
  config: (options: Record<string, unknown>) => void;
}

interface AssistantModelItem {
  id: string;
  name?: string;
  family?: string;
  engine?: string;
  credits?: string | number;
  icon?: boolean;
  efforts?: Array<string | ExecutorEffortOption>;
}

interface AssistantEngineItem {
  id: string;
  name?: string;
  credential?: string;
  personal?: boolean;
  configured?: boolean;
  unavailable?: boolean;
  serverMissing?: boolean;
  models: AssistantModelItem[];
}

interface AssistantModelCatalog {
  default: string;
  models: AssistantModelItem[];
  engines?: AssistantEngineItem[];
  preferences?: {
    executor?: string;
    model?: string;
    effort?: string;
    approval?: string;
  };
}

interface FeaturePickerOptions {
  model?: string;
  legacyModel?: string;
  effort?: string;
  readOnly?: boolean;
  keepSaved?: boolean;
  onChange?: (modelId: string) => void;
  onEffortChange?: (level: string) => void;
  loadCatalog?: (path?: string) => Promise<AssistantModelCatalog>;
}

interface AgentFlowAssistantModelsApi {
  DEFAULT: string;
  catalog: () => AssistantModelCatalog;
  cliIcon: (id: string) => string;
  bindFeaturePicker: (host: (HTMLElement & { modelPickerReady?: Promise<void> | null }) | null, opts?: FeaturePickerOptions) => Promise<void> | undefined;
  concreteModelId: (id: unknown) => string;
  effortLabel: (level: string) => string;
  engineOf: (id: unknown, source?: AssistantModelCatalog) => string;
  familyOf: (id: unknown) => string;
  featureExecutors: (source: AssistantModelCatalog) => AssistantEngineItem[];
  featurePickerHTML: (modelName?: string, effortName?: string) => string;
  fetchCatalog: (path?: string) => Promise<AssistantModelCatalog>;
  load: (options?: { refresh?: boolean }) => Promise<AssistantModelCatalog>;
  modelIcon: (item?: { id?: string; family?: string } | null) => string;
  paint: (toggle: Element | null, selectedId?: string) => void;
  paintItem: (toggle: Element | null, item?: AssistantModelItem | null) => void;
  preferredFeatureModel: (source: AssistantModelCatalog, executor?: string, models?: AssistantModelItem[]) => string;
  renderList: (menu: HTMLElement | null, selectedId: string, onPick: (id: string) => void) => void;
  renderOptions: (menu: HTMLElement | null, items: AssistantModelItem[], selectedId: string, onPick: (id: string) => void) => void;
}
declare var AgentFlowAssistantModels: AgentFlowAssistantModelsApi | undefined;

interface ExecutorEffortOption {
  value: string;
  label: string;
}

interface ExecutorModelCatalogEntry {
  configured?: boolean;
  runnerDisabled?: boolean;
  customModel?: boolean;
  default?: string;
  models?: Array<Omit<AssistantModelItem, 'efforts'> & { efforts?: ExecutorEffortOption[] }>;
  efforts?: Array<string | ExecutorEffortOption>;
}

interface Window {
  __roomsVisibilityBound?: boolean;
  __lfPreviewMsgBound?: boolean;
  __agentflowVscodeBound?: boolean;
  LoopForgeWorkbench?: { mount: (el: HTMLElement) => void };
  AgentFlowAssistant?: {
    draftLabel?: (tool: string) => string;
    draftTitle?: (draft: Record<string, unknown>) => string;
  };
  AgentFlowAssistantModels?: AgentFlowAssistantModelsApi;
  AgentFlowExecutorModels?: Record<string, ExecutorModelCatalogEntry> | null;
  __AGENTFLOW_APP_DOMAIN__?: string;
  __AGENTFLOW_PUBLIC_BASE_URL__?: string;
  lfLanguageCookie?: (value: string) => void;
  lfT?: (zh: string, en?: string) => string;
  lfLang?: () => string;
  lfSetLang?: (next?: string) => void;
  lfTranslate?: (text: string) => string;
  lfTranslateExact?: (text: string) => string;
  lfTranslateRoot?: (root: Node | ShadowRoot) => void;
  LF_I18N_EN?: Record<string, string>;
  LF_I18N_EXACT_EN?: Record<string, string>;
  LF_I18N_PRODUCT_ONLY?: Record<string, boolean>;
  LF_I18N_INLINE_EN?: Record<string, string>;
  editKnowledgeRefs?: (
    project: string,
    refs: KnowledgeRefInput[] | null | undefined,
    save: (nextRefs: KnowledgeRefInput[]) => Promise<void> | void,
  ) => Promise<void>;
  LoopForgePromptEditor?: {
    mount?: (
      host: Element,
      opts: {
        value: { scope: number; projectId: string; text: string; references: ScheduleAssistantReference[]; readOnly: boolean };
        onChange: (draft: { text: string; references?: ScheduleAssistantReference[] }) => void;
        onError: (message: string) => void;
      },
    ) => { setValue: (v: unknown) => void; destroy: () => void; focus?: () => void };
  };
  switchView?: (view: string) => void;
  agentflowIDEWorkbench?: VSCodeWorkbenchModule;
  vscodeWorkbenchURL?: (id?: string, options?: { embed?: boolean }) => string;
  vscodeWindowName?: (id?: string) => string;
  openVSCodeWindow?: (id?: string) => boolean;
  trustedTypes?: TrustedTypesFactoryLike;
  require?: AmdRequireFn;
  webPackagePaths?: Record<string, string>;
  HuiTooltip?: Readonly<HuiTooltipApi>;
  AgentFlowHoverInk?: { reset: () => void };
  AgentFlowSlidingTabs?: {
    mount: (root: HTMLElement | null, options?: SlidingTabsOptions) => SlidingTabsController;
  };
  AgentFlowHarnessIcons?: { hydrate: (root?: ParentNode | null) => void; render?: (el: Element, name?: string) => void };
  HuiPopover?: Readonly<HuiPopoverApi>;
  HuiAuto?: Readonly<HuiAutoApi>;
  enhanceSelect?: (select: HTMLSelectElement | null) => HuiSelectInstance | null;
  HuiSelect?: Readonly<HuiSelectApi>;
  HuiDate?: Readonly<HuiDateApi>;
  HuiUpload?: Readonly<HuiUploadApi>;
  AgentFlowSidebarMotion?: {
    capture: (nav: HTMLElement | null, geometry?: Partial<SidebarMotionGeometry>) => SidebarMotionSnapshot | null;
    play: (
      from: SidebarMotionSnapshot | null,
      to: SidebarMotionSnapshot | null,
      options?: { direction?: string; duration?: number },
    ) => SidebarMotionPlayback;
  };
}

declare function lfT(zh: string, en?: string): string;
declare var lfLang: (() => string) | undefined;
declare var lfTranslateExact: ((text: string) => string) | undefined;
declare var LoopForgeGitSSHHost: (endpoint?: unknown) => string;
declare var LoopForgeGitSSH: (raw?: unknown) => GitRepositoryInfo | null;
declare var LoopForgeGitHTTPSHost: (raw?: unknown) => string;
declare var LoopForgeExplicitHTTPClone: (raw?: unknown) => boolean;
declare var LoopForgeGitRepositoryReference: (repository?: GitRepositoryReferenceInput | null) => string;
declare var LoopForgeGitHTTPRepository: (raw?: unknown) => GitRepositoryInfo | null;
declare var LoopForgeGongfengRepository: (raw?: unknown, host?: string) => GitRepositoryInfo | null;
