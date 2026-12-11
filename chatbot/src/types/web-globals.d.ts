export {};

import type { ReferenceInputChange, ReferenceItem } from "../ReferenceInput";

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
declare module "../../web/app/knowledge-refs.js" {}
declare module "../../web/app/hover-ink.js" {}
declare module "../../web/app/hui-tooltip.js" {}

export interface AgentFlowSlidingTabsController {
  refresh: () => void;
  dispose: () => void;
}

export interface PromptEditorValue {
  projectId?: string;
  scope?: string;
  text: string;
  references?: ReferenceItem[];
  readOnly?: boolean;
}

export interface PromptEditorMountOptions {
  value: PromptEditorValue;
  onChange: (draft: ReferenceInputChange) => void;
  onError?: (message: string) => void;
}

export interface PromptEditorController {
  setValue: (next: PromptEditorValue) => void;
  getValue: () => PromptEditorValue;
  focus: () => void;
  destroy: () => void;
}

declare global {
  interface Window {
    lfTranslate?: (text: string) => string;
    lfTranslateRoot?: (root: Node | ShadowRoot) => void;
    editKnowledgeRefs?: (
      project: string,
      refs: unknown[],
      save: (next: unknown[]) => unknown,
    ) => Promise<void>;
    AgentFlowSlidingTabs: {
      mount: (
        root: HTMLElement | null,
        options?: { activeSelector?: string },
      ) => AgentFlowSlidingTabsController;
    };
    LoopForgePromptEditor?: {
      mount: (
        host: HTMLElement,
        options: PromptEditorMountOptions,
      ) => PromptEditorController;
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
