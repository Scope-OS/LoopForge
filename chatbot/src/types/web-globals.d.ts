export {};

export interface LoopForgeGitRepositoryInfo {
  provider: string;
  host?: string;
  project: string;
  name?: string;
  webUrl: string;
  cloneUrl: string;
}

export type LoopForgeGongfengRepositoryInfo = LoopForgeGitRepositoryInfo;

export interface LoopForgeGitRepositoryReferenceInput {
  provider?: string;
  cloneUrl?: string;
  webUrl?: string;
  gongfengProjectId?: string;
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

  var LoopForgeExplicitHTTPClone: (raw?: string | null) => boolean;
  var LoopForgeGitSSHHost: (endpoint?: string | null) => string;
  var LoopForgeGitSSH: (
    raw?: string | null,
  ) => LoopForgeGitRepositoryInfo | null;
  var LoopForgeGitHTTPRepository: (
    raw?: string | null,
  ) => LoopForgeGitRepositoryInfo | null;
  var LoopForgeGitRepositoryReference: (
    repository?: LoopForgeGitRepositoryReferenceInput | null,
  ) => string;
  var LoopForgeGongfengRepository: (
    raw?: string | null,
    host?: string,
  ) => LoopForgeGongfengRepositoryInfo | null;
}
