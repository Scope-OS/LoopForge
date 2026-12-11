declare const __AF_PREFIX__: string;
declare const __AF_PORT__: number;
declare const __AF_COOKIE__: string;
declare const __AF_ROUTED__: boolean;

interface PreviewNavigateEvent {
  readonly cancelable: boolean;
  readonly destination: {
    readonly sameDocument: boolean;
    readonly url: string;
  };
  readonly formData: FormData | null;
  readonly downloadRequest: string | null;
  readonly navigationType: string;
  preventDefault(): void;
}

interface Window {
  __AGENTFLOW_PREVIEW_BACKEND__?: string;
  __AGENTFLOW_DEV_SERVER__?: {
    prefix: string;
    port: number;
  };
  navigation?: {
    addEventListener?(type: 'navigate', listener: (e: PreviewNavigateEvent) => void): void;
  };
}
