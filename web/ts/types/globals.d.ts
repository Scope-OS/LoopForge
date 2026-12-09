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

interface Window {
  lfLanguageCookie?: (value: string) => void;
  lfT?: (zh: string, en?: string) => string;
  lfLang?: () => string;
  lfTranslate?: (text: string) => string;
  lfTranslateRoot?: (root: Node | ShadowRoot) => void;
  HuiTooltip?: Readonly<HuiTooltipApi>;
  AgentFlowHoverInk?: { reset: () => void };
  AgentFlowSlidingTabs?: {
    mount: (root: HTMLElement | null, options?: SlidingTabsOptions) => SlidingTabsController;
  };
}

declare var LoopForgeGitSSHHost: (endpoint?: unknown) => string;
declare var LoopForgeGitSSH: (raw?: unknown) => GitRepositoryInfo | null;
declare var LoopForgeGitHTTPSHost: (raw?: unknown) => string;
declare var LoopForgeExplicitHTTPClone: (raw?: unknown) => boolean;
declare var LoopForgeGitRepositoryReference: (repository?: GitRepositoryReferenceInput | null) => string;
declare var LoopForgeGitHTTPRepository: (raw?: unknown) => GitRepositoryInfo | null;
declare var LoopForgeGongfengRepository: (raw?: unknown, host?: string) => GitRepositoryInfo | null;
