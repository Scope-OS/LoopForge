declare module 'jsdom' {
  import type { Context } from 'node:vm';

  export interface JSDOMWindow extends Window {
    eval(code: string): unknown;
    structuredClone: typeof globalThis.structuredClone;
    fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
    alert: (message?: string) => void;
    confirm: (message?: string) => boolean;
    prompt: (message?: string, defaultText?: string) => string | null;
    matchMedia: (query: string) => MediaQueryList;
    ResizeObserver: new (callback: ResizeObserverCallback) => ResizeObserver;
    IntersectionObserver: new (callback: IntersectionObserverCallback) => IntersectionObserver;
    MutationObserver: new (callback: MutationCallback) => MutationObserver;
    EventSource: unknown;
    WebSocket: unknown;
    CSS: { escape?: (value: string) => string };
    DOMMatrixReadOnly: new (...args: unknown[]) => { m41: number; m42: number };
    HTMLDialogElement?: typeof HTMLDialogElement;
    Event: typeof Event;
    File: typeof globalThis.File;
    EventTarget: { new(): EventTarget; prototype: EventTarget };
    URL: typeof URL;
    MessageEvent: typeof MessageEvent;
    CloseEvent: typeof CloseEvent;
    KeyboardEvent: typeof KeyboardEvent;
    MouseEvent: typeof MouseEvent;
    StorageEvent: typeof StorageEvent;
    PopStateEvent: typeof PopStateEvent;
    HashChangeEvent: typeof HashChangeEvent;
    HTMLElement: typeof HTMLElement;
    HTMLInputElement: typeof HTMLInputElement;
    HTMLCanvasElement: typeof HTMLCanvasElement;
    DOMException: typeof DOMException;
    DOMParser: typeof DOMParser;
    Option: typeof Option;
    Node: typeof Node;
    isSecureContext: boolean;
    close(): void;
  }

  export interface JSDOMOptions {
    url?: string;
    referrer?: string;
    contentType?: string;
    includeNodeLocations?: boolean;
    runScripts?: 'dangerously' | 'outside-only';
    pretendToBeVisual?: boolean;
  }

  export class JSDOM {
    constructor(html?: string | Buffer, options?: JSDOMOptions);
    readonly window: JSDOMWindow;
    getInternalVMContext(): Context;
  }
}

declare module 'istanbul-lib-coverage' {
  export interface FileCoverageData {
    path: string;
    statementMap: Record<string, unknown>;
    fnMap: Record<string, unknown>;
    branchMap: Record<string, unknown>;
    s: Record<string, number>;
    f: Record<string, number>;
    b: Record<string, number[]>;
  }

  export interface FileCoverage {
    getLineCoverage(): Record<string, number>;
  }

  export interface CoverageMap {
    files(): string[];
    fileCoverageFor(file: string): FileCoverage;
    addFileCoverage(data: FileCoverageData): void;
    merge(other: CoverageMap | Record<string, FileCoverageData>): void;
  }

  export function createCoverageMap(data?: Record<string, FileCoverageData>): CoverageMap;
  const libCoverage: {
    createCoverageMap: typeof createCoverageMap;
  };
  export default libCoverage;
}

declare module 'v8-to-istanbul' {
  import type { FileCoverageData } from 'istanbul-lib-coverage';

  export interface V8FunctionRange {
    startOffset: number;
    endOffset: number;
    count: number;
  }

  export interface V8FunctionCoverage {
    functionName: string;
    ranges: V8FunctionRange[];
    isBlockCoverage: boolean;
  }

  export interface V8ToIstanbulConverter {
    load(): Promise<void>;
    applyCoverage(functions: V8FunctionCoverage[]): void;
    toIstanbul(): Record<string, FileCoverageData>;
  }

  export default function v8toIstanbul(
    path: string,
    wrapperLength?: number,
    sources?: { source?: string; sourceMap?: unknown }
  ): V8ToIstanbulConverter;
}
