declare const exports: Record<string, unknown>;
declare function require(id: 'vscode'): typeof VscodeApi;

declare class URLSearchParams {
  constructor(init?: string | Record<string, string>);
  get(name: string): string | null;
  set(name: string, value: string): void;
}

declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

declare class TextDecoder {
  decode(input?: Uint8Array, options?: { stream?: boolean }): string;
}

interface AbortSignalLike {
  readonly aborted: boolean;
}

declare var AbortSignal: {
  timeout?(milliseconds: number): AbortSignalLike;
};

interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

interface FetchRequestInit {
  method?: string;
  credentials?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignalLike;
}

declare function fetch(input: string, init?: FetchRequestInit): Promise<FetchResponse>;
declare function atob(data: string): string;
declare function setTimeout(handler: (...args: unknown[]) => void, timeout?: number): number;
declare function clearTimeout(id: number | undefined): void;

declare const self: {
  readonly location: { readonly origin: string };
};

declare const console: {
  error(...data: unknown[]): void;
};

declare namespace VscodeApi {
  export class Disposable {
    constructor(callOnDispose: () => unknown);
    static from(...disposables: Array<{ dispose(): unknown }>): Disposable;
    dispose(): void;
  }

  export type Event<T> = (listener: (e: T) => unknown, thisArgs?: unknown, disposables?: Disposable[]) => Disposable;

  export class EventEmitter<T = void> {
    readonly event: Event<T>;
    fire(data?: T): void;
    dispose(): void;
  }

  export class Position {
    readonly line: number;
    readonly character: number;
    constructor(line: number, character: number);
  }

  export class Range {
    readonly start: Position;
    readonly end: Position;
    constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
    constructor(start: Position, end: Position);
  }

  export class ThemeColor {
    readonly id: string;
    constructor(id: string);
  }

  export enum FileChangeType {
    Changed = 1,
    Created = 2,
    Deleted = 3,
  }

  export interface FileChangeEvent {
    readonly type: FileChangeType;
    readonly uri: Uri;
  }

  export interface FileStat {
    type: number;
    ctime: number;
    mtime: number;
    size: number;
    name?: string;
  }

  export interface Uri {
    readonly scheme: string;
    readonly authority: string;
    readonly path: string;
    readonly query: string;
    readonly fragment: string;
    with(change: {
      scheme?: string;
      authority?: string;
      path?: string;
      query?: string;
      fragment?: string;
    }): Uri;
    toString(skipEncoding?: boolean): string;
  }

  export const Uri: {
    from(components: {
      scheme: string;
      authority?: string;
      path?: string;
      query?: string;
      fragment?: string;
    }): Uri;
    parse(value: string, strict?: boolean): Uri;
  };

  export class FileSystemError extends Error {
    static FileNotFound(messageOrUri?: string | Uri): FileSystemError;
    static FileIsADirectory(messageOrUri?: string | Uri): FileSystemError;
    static NoPermissions(messageOrUri?: string | Uri): FileSystemError;
    static Unavailable(messageOrUri?: string | Uri): FileSystemError;
  }

  export interface Command {
    title: string;
    command: string;
    tooltip?: string;
    arguments?: unknown[];
  }

  export interface CancellationToken {
    isCancellationRequested: boolean;
    onCancellationRequested: Event<unknown>;
  }

  export interface FileSystemProvider {
    readonly onDidChangeFile: Event<FileChangeEvent[]>;
    watch(uri: Uri, options?: { recursive?: boolean; excludes?: string[] }): Disposable;
    stat(uri: Uri): FileStat | Promise<FileStat>;
    readDirectory(uri: Uri): Array<[string, number]> | Promise<Array<[string, number]>>;
    readFile(uri: Uri): Uint8Array | Promise<Uint8Array>;
    writeFile(
      uri: Uri,
      content: Uint8Array,
      options?: { create?: boolean; overwrite?: boolean }
    ): void | Promise<void>;
    createDirectory(uri: Uri): void | Promise<void>;
    delete(uri: Uri, options?: { recursive?: boolean }): void | Promise<void>;
    rename(oldUri: Uri, newUri: Uri, options?: { overwrite?: boolean }): void | Promise<void>;
  }

  export interface FileDecoration {
    badge?: string;
    tooltip?: string;
    color?: ThemeColor;
    propagate?: boolean;
  }

  export interface FileDecorationProvider {
    onDidChangeFileDecorations?: Event<Uri | Uri[] | undefined>;
    provideFileDecoration(
      uri: Uri,
      token?: CancellationToken
    ): FileDecoration | undefined | Promise<FileDecoration | undefined>;
  }

  export interface QuickDiffProvider {
    provideOriginalResource?(uri: Uri, token?: CancellationToken): Uri | undefined | Promise<Uri | undefined>;
  }

  export interface SourceControlResourceDecorations {
    strikeThrough?: boolean;
    faded?: boolean;
    tooltip?: string;
  }

  export interface SourceControlResourceState {
    readonly resourceUri: Uri;
    readonly decorations?: SourceControlResourceDecorations;
    readonly command?: Command;
  }

  export interface SourceControlResourceGroup extends Disposable {
    readonly id: string;
    readonly label: string;
    hideWhenEmpty?: boolean;
    resourceStates: SourceControlResourceState[];
  }

  export interface SourceControlHistoryItemGroup {
    readonly id: string;
    readonly name: string;
    readonly revision?: string;
  }

  export interface SourceControlHistoryItem {
    readonly id: string;
    readonly parentIds?: string[];
    readonly message: string;
    readonly author?: string;
    readonly timestamp?: number;
  }

  export interface SourceControlHistoryItemChange {
    readonly uri: Uri;
    readonly originalUri?: Uri;
    readonly modifiedUri?: Uri;
  }

  export interface SourceControlHistoryProvider {
    readonly onDidChangeCurrentHistoryItemGroup?: Event<void>;
    currentHistoryItemGroup?: SourceControlHistoryItemGroup;
    provideHistoryItems(options?: unknown, token?: CancellationToken): Promise<SourceControlHistoryItem[]>;
    provideHistoryItems2?(options?: unknown, token?: CancellationToken): Promise<SourceControlHistoryItem[]>;
    provideHistoryItemChanges(
      historyItemId: string,
      historyItemParentId: string | undefined,
      token?: CancellationToken
    ): Promise<SourceControlHistoryItemChange[]>;
    resolveHistoryItemGroupCommonAncestor(
      historyItemGroupIds: string[],
      token?: CancellationToken
    ): Promise<{ id: string; ahead: number; behind: number } | undefined>;
  }

  export interface SourceControlInputBox {
    value: string;
    placeholder: string;
    enabled: boolean;
    visible?: boolean;
  }

  export interface SourceControl extends Disposable {
    readonly id: string;
    readonly label: string;
    readonly rootUri?: Uri;
    readonly inputBox: SourceControlInputBox;
    count?: number;
    quickDiffProvider?: QuickDiffProvider;
    historyProvider?: SourceControlHistoryProvider;
    createResourceGroup(id: string, label: string): SourceControlResourceGroup;
  }

  export interface WorkspaceFolder {
    readonly uri: Uri;
    readonly name: string;
    readonly index: number;
  }

  export interface WorkspaceConfiguration {
    get<T>(section: string): T | undefined;
    get<T>(section: string, defaultValue: T): T;
  }

  export interface TerminalDimensions {
    readonly columns: number;
    readonly rows: number;
  }

  export interface Pseudoterminal {
    onDidWrite: Event<string>;
    onDidClose?: Event<number | void>;
    open(initialDimensions: TerminalDimensions | undefined): void;
    close(): void;
    handleInput?(data: string): void;
    setDimensions?(dimensions: TerminalDimensions): void;
  }

  export interface TerminalOptions {
    name?: string;
    pty?: Pseudoterminal;
  }

  export interface Terminal extends Disposable {
    show(preserveFocus?: boolean): void;
  }

  export interface WindowState {
    readonly focused: boolean;
  }

  export interface ExtensionContext {
    readonly subscriptions: Array<{ dispose(): unknown }>;
    readonly extensionUri?: Uri;
    readonly extension?: { readonly extensionUri?: Uri };
  }

  export interface FileSearchQuery {
    pattern: string;
  }

  export interface FileSearchProvider {
    provideFileSearchResults(
      query: FileSearchQuery,
      options: unknown,
      token?: CancellationToken
    ): Uri[] | Promise<Uri[]>;
  }

  export interface TextSearchQuery {
    pattern: string;
  }

  export interface TextSearchResult {
    uri: Uri;
    ranges: Range | Range[];
    preview: { text: string; matches: Range | Range[] };
  }

  export interface TextSearchProgress {
    report(result: TextSearchResult): void;
  }

  export interface TextSearchComplete {
    limitHit?: boolean;
  }

  export interface TextSearchProvider {
    provideTextSearchResults(
      query: TextSearchQuery,
      options: unknown,
      progress: TextSearchProgress,
      token?: CancellationToken
    ): TextSearchComplete | Promise<TextSearchComplete>;
  }

  export const window: {
    createTerminal(options: TerminalOptions): Terminal;
    registerFileDecorationProvider(provider: FileDecorationProvider): Disposable;
    setStatusBarMessage(text: string, hideAfterTimeout?: number): Disposable;
    showErrorMessage<T extends string>(message: string, ...items: T[]): Promise<T | undefined>;
    showWarningMessage<T extends string>(message: string, ...items: T[]): Promise<T | undefined>;
    readonly onDidChangeWindowState?: Event<WindowState>;
  };

  export const workspace: {
    readonly workspaceFolders?: readonly WorkspaceFolder[];
    getConfiguration(section?: string): WorkspaceConfiguration;
    registerFileSystemProvider(
      scheme: string,
      provider: FileSystemProvider,
      options?: { isCaseSensitive?: boolean; isReadonly?: boolean }
    ): Disposable;
    registerFileSearchProvider?(scheme: string, provider: FileSearchProvider): Disposable;
    registerTextSearchProvider?(scheme: string, provider: TextSearchProvider): Disposable;
  };

  export const commands: {
    registerCommand<A extends unknown[]>(
      command: string,
      callback: (...args: A) => unknown
    ): Disposable;
    executeCommand<T = unknown>(command: string, ...rest: unknown[]): Promise<T | undefined>;
  };

  export const scm: {
    createSourceControl(id: string, label: string, rootUri?: Uri): SourceControl;
  };
}
