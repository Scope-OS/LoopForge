export {};

export interface LoopForgeGongfengRepositoryInfo {
  provider: string;
  project: string;
  name?: string;
  webUrl: string;
  cloneUrl: string;
}

declare module "../../web/app/git-ssh.js" {}
declare module "../../web/app/sliding-tabs.js" {}

export interface AgentFlowSlidingTabsController {
  refresh: () => void;
  dispose: () => void;
}

declare global {
  interface Window {
    lfTranslate?: (text: string) => string;
    AgentFlowSlidingTabs: {
      mount: (
        root: HTMLElement | null,
        options?: { activeSelector?: string },
      ) => AgentFlowSlidingTabsController;
    };
  }

  var LoopForgeGongfengRepository: (
    raw?: string | null,
    host?: string,
  ) => LoopForgeGongfengRepositoryInfo | null;
}
