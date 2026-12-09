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
  AgentFlowHarnessIcons?: { hydrate?: (root?: ParentNode | null) => void };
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
declare var LoopForgeGitSSHHost: (endpoint?: unknown) => string;
declare var LoopForgeGitSSH: (raw?: unknown) => GitRepositoryInfo | null;
declare var LoopForgeGitHTTPSHost: (raw?: unknown) => string;
declare var LoopForgeExplicitHTTPClone: (raw?: unknown) => boolean;
declare var LoopForgeGitRepositoryReference: (repository?: GitRepositoryReferenceInput | null) => string;
declare var LoopForgeGitHTTPRepository: (raw?: unknown) => GitRepositoryInfo | null;
declare var LoopForgeGongfengRepository: (raw?: unknown, host?: string) => GitRepositoryInfo | null;
