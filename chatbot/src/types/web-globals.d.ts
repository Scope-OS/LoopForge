export {};

export interface LoopForgeGongfengRepositoryInfo {
  provider: string;
  project: string;
  name?: string;
  webUrl: string;
  cloneUrl: string;
}

declare module "../../web/app/git-ssh.js" {}

declare global {
  interface Window {
    lfTranslate?: (text: string) => string;
  }

  var LoopForgeGongfengRepository: (
    raw?: string | null,
    host?: string,
  ) => LoopForgeGongfengRepositoryInfo | null;
}
