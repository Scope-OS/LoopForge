import React, {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { createPortal } from "react-dom";
import DOMPurify from "dompurify";
import HarnessIcon, { type HarnessIconProps } from "./HarnessIcon";
import KnowledgeSources from "./KnowledgeSources";
import SlidingTabs from "./SlidingTabs";
import {
  attachmentURL,
  attachmentThumbnailURL,
  visibleText,
  type ApiAssetLike,
  type ApiAttachmentLike,
  type ApiMessageLike,
  type CollectedArtifact,
} from "./api";
import { definitionTarget } from "./platform.js";
import { uiText } from "./display-copy.js";
import {
  AgentBrowserLinks,
  agentBrowserTarget,
  remarkWorkspaceLinks,
  reservedExampleAddress,
} from "./agent-browser-links.js";
import {
  buildKnowledgeSummary,
  collapseAdjacentDuplicateCitations,
  extractCitedIdsInOrder,
  filterKnowledgeReadsForAttempt,
  formatTextForCopy,
  knowledgeCitePrefix,
  maskIncompleteStreamingCitation,
  remarkKnowledgeCitations,
  type KnowledgeRead,
  type KnowledgeSummary,
} from "./knowledge-citations.js";
import "./agent-browser.css";
import {
  imageRetryDelay,
  initialImageStatus,
  retryImageURL,
  shouldAutoRetryImage,
  type ImageLoadStatus,
} from "./image-load.js";
import {
  presentationPages,
  presentationTitle,
  exportPresentation,
} from "./presentation.js";
import {
  formatLineRange,
  highlightCodeNodes,
  parseCodeBlockMeta,
  splitPathParts,
} from "./code-block.js";
import "./artifact-preview.css";

type RichIconProps = Omit<HarnessIconProps, "name">;

const Check = (props: RichIconProps) => <HarnessIcon name="check" {...props} />;
const Copy = (props: RichIconProps) => <HarnessIcon name="copy" {...props} />;
const Download = (props: RichIconProps) => <HarnessIcon name="download" {...props} />;
const ImageOff = (props: RichIconProps) => <HarnessIcon name="image-off" {...props} />;
const Refresh = (props: RichIconProps) => <HarnessIcon name="refresh" {...props} />;
const Spinner = (props: RichIconProps) => <HarnessIcon name="spinner" {...props} />;
const FileText = (props: RichIconProps) => <HarnessIcon name="doc" {...props} />;
const X = (props: RichIconProps) => <HarnessIcon name="close" {...props} />;

export interface CopyButtonProps {
  value: string;
  label?: string;
  className?: string;
}

export interface CodeBlockProps {
  language?: string;
  source?: string;
  filePath?: string;
  rawFilePath?: string;
  startLine?: number | null;
  endLine?: number | null;
  isReference?: boolean;
}

export type RichContentAsset = ApiAssetLike | CollectedArtifact;

export interface RichContentProps {
  message: unknown;
  assets?: ReadonlyArray<RichContentAsset>;
  projectId?: string;
  knowledgeReads?: KnowledgeRead[] | null;
  knowledgeSummary?: KnowledgeSummary | null;
  citationsEnabled?: boolean;
  streaming?: boolean;
  onCitationClick?: ((citeIndex: number) => void) | null;
}

export interface ImageLightboxProps {
  src: string;
  alt?: string;
  name?: string;
  onClose: () => void;
}

export interface ZoomableImageProps {
  src: string;
  fullSrc?: string;
  alt?: string;
  name?: string;
  className?: string;
}

export interface AttachmentItem extends ApiAttachmentLike {
  id?: string;
  name?: string | null;
  mimeType?: string;
  localDataUrl?: string;
  size?: number;
}

export interface AttachmentOpenPayload extends AttachmentItem {
  url: string;
  kind: "attachment";
  source: string;
}

export interface AttachmentProps {
  attachment: AttachmentItem;
  sessionId?: string;
  onOpen: (item: AttachmentOpenPayload) => void;
  localPreviewURL?: string | null;
}

export interface ArtifactPreviewProps {
  artifact?: CollectedArtifact | null;
  knowledgeReads?: KnowledgeRead[] | null;
  attempt?: number | string | null;
}

interface MarkdownAssetsContextValue {
  assets: ReadonlyArray<RichContentAsset>;
  projectId: string;
  knowledgeReads: KnowledgeRead[] | null;
  knowledgeSummary: KnowledgeSummary | null;
  citationsEnabled: boolean;
  streamingCiteOrder: Map<string, number> | null;
  onCitationClick: ((citeIndex: number) => void) | null;
}

export function safeSVG(source: string): string {
  return DOMPurify.sanitize(source, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["script", "foreignObject", "animate", "set"],
    FORBID_ATTR: ["href", "xlink:href"],
  });
}
export function download(name: string, content: string, type = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function CopyButton({
  value,
  label = uiText("复制", "Copy"),
  className = "",
}: CopyButtonProps): React.JSX.Element {
  const [copied, setCopied] = useState<boolean>(false);
  async function copy(): Promise<void> {
    try {
      if (navigator.clipboard?.writeText)
        await navigator.clipboard.writeText(value);
      else {
        const text = document.createElement("textarea");
        text.value = value;
        document.body.append(text);
        text.select();
        document.execCommand("copy");
        text.remove();
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      className={`icon-button ${className}`}
      type="button"
      aria-label={copied ? uiText("已复制", "Copied") : label}
      title={copied ? uiText("已复制", "Copied") : label}
      onClick={copy}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}
export function Diagram({ source }: { source: string }): React.JSX.Element {
  const [result, setResult] = useState<{ svg: string; error: string }>({ svg: "", error: "" });
  const id = useId().replace(/[^a-z0-9]/gi, "");
  useEffect(() => {
    let current = true;
    (async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          htmlLabels: false,
          flowchart: { htmlLabels: false },
          theme:
            document.documentElement.dataset.theme === "dark"
              ? "dark"
              : "neutral",
          fontFamily: "system-ui, sans-serif",
        });
        const rendered = await mermaid.render(`diagram-${id}`, source);
        if (current)
          setResult({
            svg: DOMPurify.sanitize(rendered.svg, {
              USE_PROFILES: { svg: true },
              FORBID_TAGS: ["script", "foreignObject"],
            }),
            error: "",
          });
      } catch {
        if (current)
          setResult({
            svg: "",
            error: uiText("图表语法需要调整，原始定义保留在下方。", "The diagram syntax needs fixing. The original definition is below."),
          });
      }
    })();
    return () => {
      current = false;
    };
  }, [source, id]);
  return result.svg ? (
    <div className="diagram" data-i18n-skip="" dangerouslySetInnerHTML={{ __html: result.svg }} />
  ) : (
    <div className="diagram-loading">
      {result.error || uiText("正在绘制图表…", "Rendering diagram…")}
      {result.error ? <pre data-i18n-skip="">{source}</pre> : null}
    </div>
  );
}
export function Slides({ source }: { source: string }): React.JSX.Element {
  const [page, setPage] = useState<number>(0);
  const [exporting, setExporting] = useState<boolean>(false),
    [error, setError] = useState<string>("");
  const slides = presentationPages(source);
  const currentPage = Math.min(page, Math.max(0, slides.length - 1));
  return (
    <div className="slides">
      <div
        className={`slide ${currentPage === 0 ? "slide-cover" : ""}`}
        aria-label={uiText(`幻灯片 ${currentPage + 1}`, `Slide ${currentPage + 1}`)}
      >
        <div data-i18n-skip="">
          <div className="slide-eyebrow">{presentationTitle(source)}</div>
          <Markdown remarkPlugins={[remarkGfm]}>{slides[currentPage]}</Markdown>
        </div>
        <small className="slide-page">
          {currentPage + 1} / {slides.length}
        </small>
      </div>
      <div className="slide-controls">
        <button
          disabled={!currentPage}
          onClick={() => setPage(currentPage - 1)}
        >
          {uiText("上一页", "Previous slide")}
        </button>
        <span>
          {currentPage + 1} / {slides.length}
        </span>
        <button
          disabled={currentPage === slides.length - 1}
          onClick={() => setPage(currentPage + 1)}
        >
          {uiText("下一页", "Next slide")}
        </button>
        <button
          className="slide-export"
          disabled={exporting}
          onClick={async () => {
            setExporting(true);
            setError("");
            try {
              await exportPresentation(source);
            } catch {
              setError(uiText("PPT 导出失败，请重试；内容已保留。", "PowerPoint export failed. Your content is still available. Try again."));
            } finally {
              setExporting(false);
            }
          }}
        >
          <Download size={14} />
          {exporting ? uiText("正在导出…", "Exporting…") : uiText("下载 PowerPoint", "Download PowerPoint")}
        </button>
      </div>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
export function CodeBlock({
  language = "",
  source = "",
  filePath = "",
  rawFilePath = "",
  startLine = null,
  endLine = null,
  isReference = false,
}: CodeBlockProps): React.JSX.Element {
  const meta = useMemo(() => {
    if (filePath || isReference) {
      const normalizedLang = String(language || "").toLowerCase();
      return {
        language: normalizedLang,
        filePath,
        rawPath: rawFilePath || filePath,
        startLine,
        endLine,
        isReference,
        visual:
          !isReference &&
          ["svg", "mermaid", "html", "htm", "slides", "ppt"].includes(normalizedLang),
      };
    }
    const parsed = parseCodeBlockMeta(language);
    if (parsed.language === "htm" && !parsed.isReference) {
      return { ...parsed, visual: true };
    }
    return parsed;
  }, [language, filePath, rawFilePath, startLine, endLine, isReference]);
  const isHtml = meta.language === "html" || meta.language === "htm";

  const [preview, setPreview] = useState<boolean>(meta.visual);
  useEffect(() => {
    setPreview(meta.visual);
  }, [meta.visual]);

  const highlighted = useMemo(
    () =>
      preview && meta.visual
        ? null
        : highlightCodeNodes(source, meta.language),
    [preview, meta.visual, meta.language, source],
  );

  const lineRange = formatLineRange(meta.startLine, meta.endLine);
  const pathParts = meta.filePath ? splitPathParts(meta.filePath) : null;
  const languageLabel = meta.language || uiText("文本", "Text");
  const fullTitle = meta.filePath
    ? `${meta.rawPath || meta.filePath}${lineRange ? `:${lineRange}` : ""}`
    : isHtml
      ? uiText("HTML 原型", "HTML prototype")
      : languageLabel;

  return (
    <div className="code-block">
      <div className="code-toolbar">
        <span className="code-toolbar-title" title={fullTitle}>
          {pathParts ? (
            <>
              <FileText size={12} className="code-toolbar-icon" />
              <span className="code-toolbar-ref">
                {pathParts.dir ? (
                  <span className="code-toolbar-dir">{pathParts.dir}</span>
                ) : null}
                <span className="code-toolbar-file">{pathParts.file}</span>
                {lineRange ? (
                  <span className="code-toolbar-lines">:{lineRange}</span>
                ) : null}
              </span>
            </>
          ) : isHtml ? (
            "HTML 原型"
          ) : (
            languageLabel
          )}
        </span>
        <div className="code-toolbar-actions">
          {pathParts && meta.language ? (
            <span className="code-toolbar-lang">{meta.language}</span>
          ) : null}
          {meta.visual ? (
            <button type="button" onClick={() => setPreview(!preview)}>
              {preview ? uiText("查看源码", "View source") : uiText("预览", "Preview")}
            </button>
          ) : null}
          <CopyButton value={source} label={uiText("复制代码", "Copy code")} />
        </div>
      </div>
      {preview && meta.language === "svg" ? (
        <div
          className="svg-preview"
          dangerouslySetInnerHTML={{ __html: safeSVG(source) }}
        />
      ) : preview && meta.language === "mermaid" ? (
        <Diagram source={source} />
      ) : preview && isHtml ? (
        <iframe
          title={uiText("HTML 产物预览", "HTML artifact preview")}
          className="html-preview"
          sandbox="allow-scripts"
          key={source}
          src="/chatbot/preview.html"
          onLoad={(event) =>
            event.currentTarget.contentWindow?.postMessage(
              { type: "agentflow-html-preview", source },
              "*",
            )
          }
        />
      ) : preview && ["slides", "ppt"].includes(meta.language) ? (
        <Slides source={source} />
      ) : (
        <pre>
          <code
            className={
              highlighted ? `hljs language-${highlighted.language}` : undefined
            }
          >
            {highlighted ? highlighted.nodes : source}
          </code>
        </pre>
      )}
    </div>
  );
}
const MarkdownAssets = createContext<MarkdownAssetsContextValue>({
  assets: [],
  projectId: "",
  knowledgeReads: [],
  knowledgeSummary: null,
  citationsEnabled: false,
  streamingCiteOrder: null,
  onCitationClick: null,
});
// Set inside a link so inline code there does not become a nested control.
const InsideLink = createContext<boolean>(false);
// file:///workspace/... survives URL sanitizing only to be opened in the Agent
// browser; it is never rendered as an href.
const markdownURL = (url: string): string =>
  /^file:\/\/\/workspace\//i.test(url) ||
  String(url || "").startsWith(knowledgeCitePrefix)
    ? url
    : defaultUrlTransform(url);
function AgentBrowserLink({
  target,
  open,
  children,
}: {
  target: string;
  open: (target: string) => void;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <InsideLink.Provider value>
      <button
        type="button"
        className="agent-browser-link"
        title={uiText(`在 Agent 浏览器中打开 ${target}`, `Open ${target} in the agent browser`)}
        onClick={() => open(target)}
      >
        {children}
        <HarnessIcon
          name="stage-browser"
          size={12}
          className="agent-browser-link-icon"
        />
      </button>
    </InsideLink.Provider>
  );
}
function ExampleAddress({ children }: { children?: ReactNode }): React.JSX.Element {
  return <InsideLink.Provider value><span className="example-address">
    {children} <small>{uiText("示例地址", "Example address")}</small>
  </span></InsideLink.Provider>;
}
const markdownComponents: Components = {
  pre: ({ children }) => <>{children}</>,
  code: ({ node, className, children }) => {
    const { assets, projectId } = useContext(MarkdownAssets);
    const openInBrowser = useContext(AgentBrowserLinks);
    const insideLink = useContext(InsideLink);
    const raw = String(children).replace(/\n$/, "");
    const source = raw.replace(/^(?:[ \t]*\r?\n)+(?=[ \t]*\S)/, "");
    const rawLang =
      String(className || "")
        .split(/\s+/)
        .find((c) => c.startsWith("language-"))
        ?.slice("language-".length) || "";
    const metaValue = (node?.data as { meta?: unknown } | undefined)?.meta;
    const rawMeta = metaValue ? String(metaValue).trim() : "";
    const parsed = parseCodeBlockMeta(rawLang, rawMeta);
    const hasFenceInfo = Boolean(rawLang || rawMeta);
    if (!insideLink && !hasFenceInfo && !source.includes("\n") && reservedExampleAddress(source))
      return <ExampleAddress><code>{source}</code></ExampleAddress>;
    const browserTarget =
      openInBrowser && !insideLink && !hasFenceInfo && !source.includes("\n")
        ? agentBrowserTarget(source)
        : "";
    if (browserTarget && openInBrowser)
      return (
        <AgentBrowserLink target={browserTarget} open={openInBrowser}>
          <code>{source}</code>
        </AgentBrowserLink>
      );
    if (!insideLink && !hasFenceInfo && !source.includes("\n") && /^file:\/\//i.test(source))
      return <code title={uiText("请在对话产物里打开已发布的文件", "Open published files in conversation artifacts")}>{source}</code>;
    const target =
      !hasFenceInfo && !source.includes("\n")
        ? assets
            .map((a) => definitionTarget(a, projectId))
            .find((a) => a?.id === source)
        : null;
    if (target)
      return (
        <a
          className="definition-code-link"
          href={target.href}
          target="_blank"
          rel="noopener noreferrer"
          title={target.label}
        >
          <code>{children}</code>
        </a>
      );
    return hasFenceInfo || source.includes("\n") ? (
      <CodeBlock
        language={parsed.language}
        source={source}
        filePath={parsed.filePath}
        rawFilePath={parsed.rawPath}
        startLine={parsed.startLine}
        endLine={parsed.endLine}
        isReference={parsed.isReference}
      />
    ) : (
      <code>{children}</code>
    );
  },
  a: ({ href, children }) => {
    const {
      knowledgeReads,
      knowledgeSummary,
      citationsEnabled,
      streamingCiteOrder,
      onCitationClick,
    } = useContext(MarkdownAssets);
    const openInBrowser = useContext(AgentBrowserLinks);
    if (!href) return <span>{children}</span>;
    if (citationsEnabled && String(href || "").startsWith(knowledgeCitePrefix)) {
      const citeId = href.slice(knowledgeCitePrefix.length);
      const hasReads = Array.isArray(knowledgeReads) && knowledgeReads.length > 0;
      if (hasReads) {
        const entry = knowledgeSummary?.byCiteId?.get(citeId);
        if (!entry) {
          return (
            <sup
              className="knowledge-cite-sup is-unresolved"
              title={uiText("未匹配到有效知识库证据", "No matching knowledge source")}
            >
              ?
            </sup>
          );
        }
        const tooltip = [
          entry.doc.sourceName || entry.doc.sourceId,
          entry.doc.label,
          entry.locator,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <sup className="knowledge-cite-wrap">
            <button
              type="button"
              className="knowledge-cite-sup"
              data-cite-index={entry.citeIndex}
              title={tooltip || entry.doc.label}
              aria-label={uiText(`引用 [${entry.citeIndex}] ${entry.doc.label}`, `Citation [${entry.citeIndex}] ${entry.doc.label}`)}
              onClick={() => onCitationClick?.(entry.citeIndex)}
            >
              {entry.citeIndex}
            </button>
          </sup>
        );
      }
      const streamNum = streamingCiteOrder?.get(citeId) || "?";
      return (
        <sup
          className="knowledge-cite-sup is-streaming"
          title={uiText("知识库引用（生成完成后显示文档详情）", "Knowledge citation. Document details appear after the reply finishes.")}
        >
          {streamNum}
        </sup>
      );
    }
    const target = openInBrowser ? agentBrowserTarget(href) : "";
    if (target && openInBrowser)
      return (
        <AgentBrowserLink target={target} open={openInBrowser}>
          {children}
        </AgentBrowserLink>
      );
    if (reservedExampleAddress(href)) return <ExampleAddress>{children}</ExampleAddress>;
    if (/^file:/i.test(href || ""))
      return <span title={uiText("请在对话产物里打开已发布的文件", "Open published files in conversation artifacts")}>{children}</span>;
    return (
      <InsideLink.Provider value>
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      </InsideLink.Provider>
    );
  },
  img: ({ src, alt }) =>
    src?.startsWith("/api/assistant/attachments/") ? (
      <ZoomableImage src={src} alt={alt || uiText("图片", "Image")} />
    ) : (
      <span className="unavailable-image">
        {alt || uiText("图片", "Image")} · {uiText("请在产物中查看", "View in artifacts")}
      </span>
    ),
  table: ({ children }) => (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  ),
};
const emptyAssets: RichContentAsset[] = [];
export function RichContent({
  message,
  assets = emptyAssets,
  projectId = "",
  knowledgeReads = [],
  knowledgeSummary: precomputedSummary = null,
  citationsEnabled = false,
  streaming = false,
  onCitationClick = null,
}: RichContentProps): React.JSX.Element {
  const rawText = typeof message === "string" ? message : visibleText((message || {}) as ApiMessageLike);
  const reads = Array.isArray(knowledgeReads) ? knowledgeReads : [];
  const hasReads = reads.length > 0;
  const enableCites = hasReads || citationsEnabled;
  const text = useMemo(
    () =>
      streaming && enableCites
        ? maskIncompleteStreamingCitation(rawText)
        : rawText,
    [rawText, streaming, enableCites],
  );
  const knowledgeSummary = useMemo(() => {
    if (!hasReads) return null;
    if (precomputedSummary) return precomputedSummary;
    return buildKnowledgeSummary(reads, [text], {
      live: streaming,
    });
  }, [hasReads, precomputedSummary, reads, text, streaming]);
  const displayText = useMemo(
    () =>
      hasReads && knowledgeSummary
        ? collapseAdjacentDuplicateCitations(text, knowledgeSummary)
        : text,
    [hasReads, knowledgeSummary, text],
  );
  const streamingCiteOrder = useMemo(() => {
    if (!enableCites || hasReads) return null;
    const ids = extractCitedIdsInOrder([text]);
    const map = new Map<string, number>();
    ids.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [enableCites, hasReads, text]);
  const plugins = useMemo(() => {
    if (!enableCites) return [remarkGfm, remarkWorkspaceLinks];
    const resolveDocKey = (citeId: string): string => {
      const entry = knowledgeSummary?.byCiteId?.get(citeId);
      if (entry?.citeIndex) return `cite:${entry.citeIndex}`;
      return `id:${citeId}`;
    };
    return [
      remarkGfm,
      remarkWorkspaceLinks,
      [remarkKnowledgeCitations, { resolveDocKey }],
    ];
  }, [enableCites, knowledgeSummary]);
  const contextValue = useMemo<MarkdownAssetsContextValue>(
    () => ({
      assets,
      projectId,
      knowledgeReads: reads,
      knowledgeSummary,
      citationsEnabled: enableCites,
      streamingCiteOrder,
      onCitationClick,
    }),
    [
      assets,
      projectId,
      reads,
      knowledgeSummary,
      enableCites,
      streamingCiteOrder,
      onCitationClick,
    ],
  );
  const markdown = useMemo(
    () => (
      <Markdown
        remarkPlugins={plugins as never}
        components={markdownComponents}
        urlTransform={markdownURL}
      >
        {displayText}
      </Markdown>
    ),
    [plugins, displayText],
  );
  return (
    <MarkdownAssets.Provider value={contextValue}>
      <div className="markdown" data-i18n-skip="">{markdown}</div>
    </MarkdownAssets.Provider>
  );
}

// Full-window viewer shared by chat images, artifact previews and LOOP node
// files. Double-click an image to open; Esc closes.
// An empty download name lets the server's Content-Disposition filename win.
export function ImageLightbox({
  src,
  alt,
  name = "",
  onClose,
}: ImageLightboxProps): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      className="image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={uiText(`查看大图 ${alt || ""}`, `View full image ${alt || ""}`)}
      onClick={onClose}
    >
      <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
      <div className="image-lightbox-actions">
        <a
          className="icon-button image-lightbox-action"
          href={src}
          download={name}
          aria-label={uiText("下载图片", "Download image")}
          title={uiText("下载图片", "Download image")}
          onClick={(e) => e.stopPropagation()}
        >
          <Download size={18} />
        </a>
        <button
          type="button"
          className="icon-button image-lightbox-action"
          aria-label="关闭大图"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function ZoomableImage({
  src,
  fullSrc = src,
  alt,
  name,
  className,
}: ZoomableImageProps): React.JSX.Element {
  const [zoom, setZoom] = useState<boolean>(false);
  return (
    <>
      <img
        className={className}
        src={src}
        alt={alt}
        title="双击查看大图"
        onDoubleClick={() => setZoom(true)}
      />
      {zoom ? (
        <ImageLightbox
          src={fullSrc}
          alt={alt}
          name={name}
          onClose={() => setZoom(false)}
        />
      ) : null}
    </>
  );
}

export function Attachment({
  attachment,
  sessionId,
  onOpen,
  localPreviewURL,
}: AttachmentProps): React.JSX.Element {
  const image = attachment.mimeType?.startsWith("image/");
  const [zoom, setZoom] = useState<boolean>(false);
  const [status, setStatus] = useState<ImageLoadStatus>("loading");
  const [attempt, setAttempt] = useState<number>(0);
  const img = useRef<HTMLImageElement | null>(null);
  const retriedAt = useRef<number>(-Infinity);
  const url = attachmentURL(attachment, sessionId || "");
  const [failedLocalURL, setFailedLocalURL] = useState<string | null>(null);
  const local = localPreviewURL && localPreviewURL !== failedLocalURL ? localPreviewURL : null;
  const src = local || retryImageURL(attachmentThumbnailURL(url, attachment.mimeType) || url, attempt);
  // While a silent reload is pending the failure notice stays hidden, so the
  // first fetch of a just-sent message never flashes an error.
  const retrying = Boolean(image) && shouldAutoRetryImage(status, attempt);
  const shown: ImageLoadStatus = retrying ? "loading" : status;
  const failed = Boolean(image) && shown === "error";
  useEffect(() => {
    if (image) setStatus(initialImageStatus(img.current));
  }, [image, src]);
  // The just-sent message is on screen before its transcript (and the
  // attachment entry inside it) reaches the server. Reload quietly first so the
  // user does not see a failure they would fix by refreshing the page.
  useEffect(() => {
    if (!image || !shouldAutoRetryImage(status, attempt)) return undefined;
    const timer = setTimeout(() => {
      setStatus("loading");
      setAttempt((n) => n + 1);
    }, imageRetryDelay(attempt));
    return () => clearTimeout(timer);
  }, [image, status, attempt]);
  const retry = (e: React.SyntheticEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    retriedAt.current = e.timeStamp;
    setStatus("loading");
    setAttempt((n) => n + 1);
  };
  // The retry control unmounts on its first click, so the rest of a double-click lands on the card.
  const continuesRetry = (e: MouseEvent<HTMLButtonElement>): boolean =>
    e.detail > 1 && e.timeStamp - retriedAt.current < 1000;
  return (
    <>
      <button
        type="button"
        className={image ? "message-image" : "attachment-chip"}
        // The card shows no caption, so the hover title names the file.
        title={
          image
            ? `${attachment.name}\n${failed ? "单击在产物栏打开" : "单击查看大图"}`
            : undefined
        }
        onClick={(e) => {
          if (continuesRetry(e)) return;
          if (image && !failed) {
            setZoom(true);
            return;
          }
          onOpen({
            ...attachment,
            url,
            kind: "attachment",
            source: "会话附件",
          });
        }}
      >
        {image ? (
          <span
            className="message-image-frame"
            data-status={shown}
            aria-busy={shown === "loading" || undefined}
          >
            <img
              key={attempt}
              ref={img}
              src={src}
              alt={attachment.name || undefined}
              onLoad={() => setStatus("loaded")}
              onError={() => {
                if (local) {
                  setFailedLocalURL(local);
                  setStatus("loading");
                } else {
                  setStatus("error");
                }
              }}
            />
            {shown === "loading" ? (
              <span className="message-image-placeholder">
                <Spinner size={22} motion="busy" />
                <span className="message-image-hidden-label">图片加载中</span>
              </span>
            ) : null}
            {failed ? (
              <span className="message-image-placeholder">
                <ImageOff size={22} />
                <span>图片加载失败</span>
                <span
                  className="message-image-retry"
                  role="button"
                  tabIndex={0}
                  aria-label="重试加载图片"
                  onClick={retry}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") retry(e);
                  }}
                >
                  <Refresh size={14} />
                  <span>重试</span>
                </span>
              </span>
            ) : null}
          </span>
        ) : (
          <>
            <FileText size={18} />
            <span data-i18n-skip="">{attachment.name}</span>
          </>
        )}
      </button>
      {zoom ? (
        <ImageLightbox
          src={local || url}
          alt={attachment.name || undefined}
          name={attachment.name || undefined}
          onClose={() => setZoom(false)}
        />
      ) : null}
    </>
  );
}
// Larger files are offered for download instead of being read into the page.
const PREVIEW_MAX_BYTES = 5 * 1024 * 1024;
// Deliverables without a declared type are stored as Markdown, so the body
// decides: NUL bytes or a mostly undecodable start mean binary content.
function looksBinary(content: string): boolean {
  if (content.includes("\u0000")) return true;
  const head = content.slice(0, 65536);
  return (head.match(/\uFFFD/g) || []).length > head.length * 0.1;
}
export function ArtifactPreview({
  artifact,
  knowledgeReads = [],
  attempt,
}: ArtifactPreviewProps): React.JSX.Element | null {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string>("");
  const [mode, setMode] = useState<"preview" | "source">("preview");
  const [highlightedCite, setHighlightedCite] = useState<number | null>(null);
  const sourcesRef = useRef<HTMLElement | null>(null);
  const highlightTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(highlightTimer.current), []);
  const handleCitationClick = (citeIndex: number): void => {
    setHighlightedCite(citeIndex);
    window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(
      () => setHighlightedCite(null),
      2000,
    );
  };
  const readable =
    !artifact?.mimeType ||
    /^(text\/|application\/(json|javascript|xml))/.test(artifact.mimeType) ||
    /\.html?$/i.test(artifact?.name || "");
  const oversized =
    Boolean(artifact?.url) && (artifact?.size || 0) > PREVIEW_MAX_BYTES;
  // An attached HTML file (e.g. a demo or prototype from the workspace) previews
  // in the same script-only sandbox as an html code block.
  const declaredHtml =
    artifact?.kind === "html" ||
    (artifact?.kind === "attachment" &&
      (/^text\/html\b/i.test(artifact.mimeType || "") ||
        /\.html?$/i.test(artifact.name || "")));
  const kind = declaredHtml ? "html" : artifact?.kind;
  useEffect(() => {
    let current = true;
    setText(null);
    setError("");
    setMode("preview");
    if (
      readable &&
      artifact?.id?.startsWith("local-attachment-") &&
      /^data:[^,]*;base64,/.test(artifact.localDataUrl || "")
    ) {
      try {
        const localUrl = artifact.localDataUrl || "";
        const encoded = localUrl.slice(localUrl.indexOf(",") + 1);
        const bytes = Uint8Array.from(atob(encoded), (character) =>
          character.charCodeAt(0),
        );
        setText(new TextDecoder().decode(bytes));
      } catch {
        setError("文件读取失败");
      }
      return () => {
        current = false;
      };
    }
    if (artifact?.url && readable && !oversized)
      fetch(artifact.url)
        .then((r) => {
          if (!r.ok) throw Error("文件读取失败");
          return r.text();
        })
        .then((value) => {
          if (current) setText(value);
        })
        .catch((e: unknown) => {
          if (current) setError(e instanceof Error ? e.message : String(e));
        });
    return () => {
      current = false;
    };
  }, [artifact?.id, artifact?.url, artifact?.localDataUrl, readable, oversized]);
  if (!artifact) return null;
  const source = artifact.url ? text : (artifact.content ?? text);
  const binary = Boolean(artifact.url && text) && looksBinary(text || "");
  const hasSource =
    typeof source === "string" && source.length > 0 && !error && !binary;
  const effectiveKind =
    kind === "attachment" &&
    hasSource &&
    /^\s*(?:<!doctype\s+html\b|<html[\s>])/i.test(source)
      ? "html"
      : kind;
  const isMarkdown =
    effectiveKind !== "html" &&
    (artifact.mimeType?.startsWith("text/markdown") ||
      ["markdown", "md"].includes(artifact.language?.toLowerCase() || "") ||
      /\.mdx?$/i.test(artifact.name || ""));
  const canPreview =
    hasSource &&
    (["svg", "mermaid", "html", "slides", "ppt"].includes(effectiveKind || "") ||
      isMarkdown);
  const filteredReads = useMemo(
    () =>
      filterKnowledgeReadsForAttempt(
        knowledgeReads || [],
        attempt ?? artifact?.attempt,
      ),
    [knowledgeReads, attempt, artifact?.attempt],
  );
  const artSummary = useMemo(() => {
    if (!filteredReads.length || !isMarkdown || !hasSource || typeof source !== "string") return null;
    return buildKnowledgeSummary(filteredReads, [source], {
      scopeToTexts: true,
    });
  }, [filteredReads, isMarkdown, hasSource, source]);
  const textSource = typeof source === "string" ? source : "";
  const copyValue =
    mode === "preview" && isMarkdown && filteredReads.length > 0
      ? formatTextForCopy(textSource, filteredReads, artSummary)
      : textSource;
  return (
    <article className="artifact-preview">
      <header className="artifact-preview-header">
        <div className="artifact-preview-file-row">
          <FileText size={17} />
          <div className="artifact-preview-file-identity">
            <p className="artifact-preview-file-name" data-i18n-skip="" title={artifact.name}>
              {artifact.name}
            </p>
            {artifact.source ? (
              <p className="artifact-preview-file-meta">{artifact.source}</p>
            ) : null}
          </div>
        </div>
        <div className="artifact-preview-toolbar" aria-label="产物工具栏">
          {canPreview ? (
            <SlidingTabs
              className="artifact-preview-view-options"
              aria-label="产物显示方式"
            >
              <button
                type="button"
                role="tab"
                className={mode === "preview" ? "is-selected" : ""}
                aria-selected={mode === "preview"}
                onClick={() => setMode("preview")}
              >
                预览
              </button>
              <button
                type="button"
                role="tab"
                className={mode === "source" ? "is-selected" : ""}
                aria-selected={mode === "source"}
                onClick={() => setMode("source")}
              >
                源码
              </button>
            </SlidingTabs>
          ) : null}
          <div
            className="artifact-preview-actions"
            role="group"
            aria-label="产物操作"
          >
            {hasSource ? (
              <CopyButton
                className="artifact-preview-icon-action"
                value={copyValue}
                label="复制正文"
              />
            ) : null}
            {artifact.url ? (
              <a
                className="icon-button artifact-preview-icon-action"
                aria-label="下载文件"
                title="下载文件"
                href={artifact.url}
                download={artifact.name}
              >
                <Download size={15} />
              </a>
            ) : (
              <button
                type="button"
                className="icon-button artifact-preview-icon-action"
                aria-label="下载文件"
                title="下载文件"
                onClick={() =>
                  ["slides", "ppt"].includes(artifact.kind)
                    ? exportPresentation(textSource)
                    : download(
                        artifact.name,
                        artifact.kind === "svg" ? safeSVG(textSource) : textSource,
                        artifact.mimeType,
                      )
                }
              >
                <Download size={15} />
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="artifact-preview-stage">
        {error ? (
          <p className="error">{error}</p>
        ) : artifact.mimeType?.startsWith("image/") && artifact.url ? (
          <ZoomableImage
            className="artifact-image"
            src={attachmentThumbnailURL(artifact.url, artifact.mimeType) || artifact.url}
            fullSrc={artifact.url}
            alt={artifact.name}
            name={artifact.name}
          />
        ) : oversized ? (
          <p className="muted">文件较大，不在页面内预览，可通过右上角下载查看。</p>
        ) : binary || (artifact.url && !readable) ? (
          <p className="muted">此类型文件可通过右上角下载查看。</p>
        ) : source === null && (artifact.url || artifact.localDataUrl) ? (
          <p className="muted" role="status">{uiText("正在加载预览…", "Loading preview…")}</p>
        ) : !hasSource ? (
          <p className="muted">{uiText("此文件为空。", "This file is empty.")}</p>
        ) : mode === "source" && canPreview ? (
          <pre className="artifact-source" data-i18n-skip="">
            <code>{source}</code>
          </pre>
        ) : artifact.kind === "svg" ? (
          <div
            className="svg-preview"
            data-i18n-skip=""
            dangerouslySetInnerHTML={{ __html: safeSVG(textSource) }}
          />
        ) : artifact.kind === "mermaid" ? (
          <Diagram source={textSource} />
        ) : effectiveKind === "html" ? (
          <iframe
            title="HTML 产物预览"
            className="html-preview"
            sandbox="allow-scripts"
            key={textSource}
            src="/chatbot/preview.html"
            onLoad={(event) =>
              event.currentTarget.contentWindow?.postMessage(
                { type: "agentflow-html-preview", source: textSource },
                "*",
              )
            }
          />
        ) : ["slides", "ppt"].includes(artifact.kind) ? (
          <Slides source={textSource} />
        ) : isMarkdown ? (
          <>
            <RichContent
              message={textSource}
              knowledgeReads={filteredReads}
              knowledgeSummary={artSummary}
              onCitationClick={handleCitationClick}
            />
            {filteredReads.length > 0 ? (
              <KnowledgeSources
                knowledgeReads={filteredReads}
                summary={artSummary}
                highlightedIndex={highlightedCite}
                containerRef={sourcesRef}
                title="产物引用来源"
                usedLabel="实际用于产出"
              />
            ) : null}
          </>
        ) : (
          <pre className="artifact-source" data-i18n-skip="">{source}</pre>
        )}
      </div>
    </article>
  );
}
