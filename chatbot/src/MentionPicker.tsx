import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import HarnessIcon from "./HarnessIcon";
import { api } from "./api";
import { referenceTypes, type MentionRange } from "./mentions.js";
import { usePanelPresence } from "./usePanelPresence";
import "./mention-context.css";

export interface MentionReferenceItem {
  type: string;
  id: string;
  name?: string;
  label?: string;
  hint?: string;
  projectName?: string;
}

export interface MentionOption {
  type: string;
  id?: string;
  name?: string;
  label?: string;
  hint?: string;
  projectName?: string;
}

export interface MentionAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}

export interface MentionPickerHandle {
  keyDown: (event: ReactKeyboardEvent<HTMLElement>) => boolean;
}

export interface MentionPickerProps {
  projectId?: string;
  trigger: MentionRange | null;
  onSelect: (item: MentionReferenceItem) => void;
  onClose: () => void;
  onRestoreFocus?: () => void;
  editor: RefObject<HTMLTextAreaElement | null>;
  issueId?: string;
  issueUnavailable?: boolean;
  onManageIssue?: () => void;
  canManageIssue?: boolean;
}

const icons: Record<string, string> = {
  agent: "user",
  skill: "skills",
  issue: "doc",
  sop: "branch",
  run: "play",
  repository: "folder",
};

const mirroredProperties = [
  "boxSizing",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "tabSize",
  "textAlign",
  "textIndent",
  "textTransform",
  "wordSpacing",
  "wordBreak",
  "overflowWrap",
] as const;

function mentionAnchor(
  editor: HTMLTextAreaElement | null | undefined,
  caret: number,
): MentionAnchorRect | null {
  if (!editor) return null;
  const editorRect = editor.getBoundingClientRect();
  const style = getComputedStyle(editor);
  const lineHeight =
    parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2 || 20;
  const mirror = document.createElement("div");
  const marker = document.createElement("span");
  const mirrorStyle = mirror.style as unknown as Record<string, string>;
  const computedStyle = style as unknown as Record<string, string>;
  for (const property of mirroredProperties)
    mirrorStyle[property] = computedStyle[property];
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.position = "fixed";
  mirror.style.left = `${editorRect.left}px`;
  mirror.style.top = `${editorRect.top - editor.scrollTop}px`;
  mirror.style.width = `${editor.clientWidth || editorRect.width}px`;
  mirror.style.minHeight = "0";
  mirror.style.height = "auto";
  mirror.style.border = "0";
  mirror.style.overflow = "visible";
  marker.style.display = "inline-block";
  marker.style.width = "1px";
  marker.style.height = `${lineHeight}px`;
  marker.textContent = "\u200b";
  mirror.append(document.createTextNode(editor.value.slice(0, caret)), marker);
  document.body.append(mirror);
  const markerRect = marker.getBoundingClientRect();
  mirror.remove();
  const fallbackTop =
    editorRect.top +
    (parseFloat(style.paddingTop) || 0) +
    (editor.value.slice(0, caret).match(/\n/g) || []).length * lineHeight -
    editor.scrollTop;
  const top = markerRect.height ? markerRect.top : fallbackTop;
  const bottom = markerRect.height ? markerRect.bottom : top + lineHeight;
  return {
    top,
    bottom,
    left: editorRect.left,
    right: editorRect.right || editorRect.left + editorRect.width,
    width: editorRect.width || editor.clientWidth,
  };
}

export { mentionAnchor };

export default forwardRef<MentionPickerHandle, MentionPickerProps>(function MentionPicker(
  {
    projectId = "",
    trigger,
    onSelect,
    onClose,
    onRestoreFocus,
    editor,
    issueId,
    issueUnavailable,
    onManageIssue,
    canManageIssue = false,
  },
  ref,
) {
  const open = !!trigger;
  const presence = usePanelPresence(open, 280);
  const [type, setType] = useState(""),
    [query, setQuery] = useState(trigger?.query || ""),
    [rows, setRows] = useState<MentionReferenceItem[]>([]),
    [next, setNext] = useState(0),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement | null>(null),
    request = useRef(0),
    openRef = useRef(open);
  openRef.current = open;
  const categories = !type && !query.trim();
  const options: ReadonlyArray<MentionOption> = categories ? referenceTypes : rows;
  const currentIssue = rows.find(
    (row) => row.type === "issue" && row.id === issueId,
  );
  useEffect(() => {
    if (!open) return;
    setQuery(trigger.query);
    setType("");
  }, [open, trigger?.query]);
  async function load(offset = 0): Promise<void> {
    if (!openRef.current) return;
    const version = ++request.current;
    setLoading(true);
    setError("");
    try {
      const data = await api<{ items?: MentionReferenceItem[]; nextOffset?: number } | MentionReferenceItem[]>(
        "/api/assistant/references?" +
          new URLSearchParams({
            projectId,
            // A project conversation only references its own project's
            // objects (plus shared ones); a personal one searches them all.
            ...(projectId ? {} : { scope: "all" }),
            type,
            q: query.trim(),
            offset: String(offset),
          }),
      );
      if (version !== request.current || !openRef.current) return;
      const list = Array.isArray(data) ? data : (data.items || []);
      const items = list.filter((item) =>
        referenceTypes.some((reference) => reference.type === item.type),
      );
      setRows((old) => offset ? [...old, ...items] : items);
      setNext(Array.isArray(data) ? 0 : (data.nextOffset || 0));
    } catch (e) {
      if (version === request.current && openRef.current)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (version === request.current && openRef.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!open) return undefined;
    setRows([]);
    setNext(0);
    setActive(0);
    setError("");
    if (categories) {
      setLoading(false);
      return undefined;
    }
    const timer = setTimeout(() => void load(), 180);
    return () => {
      clearTimeout(timer);
      request.current++;
    };
  }, [open, projectId, type, query, categories]);
  useEffect(() => {
    if (!open) return undefined;
    function outside(event: Event): void {
      const target = event.composedPath?.()[0] || event.target;
      if ((!(target instanceof Node) || !root.current?.contains(target)) && target !== editor.current)
        onClose();
    }
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      request.current++;
    };
  }, [open]);
  function choose(option: MentionOption): void {
    if (!open) return;
    if (categories) {
      setType(option.type);
      setQuery("");
      setActive(0);
    } else onSelect(option as MentionReferenceItem);
  }
  function keyDown(event: ReactKeyboardEvent<HTMLElement>): boolean {
    if (!open) return false;
    const native = event.nativeEvent as KeyboardEvent | undefined;
    const isComposing = native?.isComposing || (event as unknown as { isComposing?: boolean }).isComposing;
    if (isComposing || event.keyCode === 229) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      if (onRestoreFocus) onRestoreFocus();
      else editor.current?.focus({ preventScroll: true });
      return true;
    }
    if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      const index =
        (active + (event.key === "ArrowDown" ? 1 : -1) + options.length) %
        (options.length || 1);
      setActive(index);
      root.current
        ?.querySelectorAll('[role="option"]')
        [index]?.scrollIntoView({ block: "nearest" });
      return true;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      const target = event.target instanceof Element ? event.target : null;
      const option = target?.closest?.('[role="option"]') || null;
      if (
        !option &&
        event.target !== editor.current &&
        target?.tagName !== "INPUT"
      )
        return false;
      event.preventDefault();
      const index = option && root.current
        ? [...root.current.querySelectorAll('[role="option"]')].indexOf(option)
        : active;
      if (options[index] && !loading) choose(options[index]);
      return true;
    }
    return false;
  }
  useImperativeHandle(ref, () => ({ keyDown }));
  useLayoutEffect(() => {
    const node = root.current;
    if (!open || !node) return undefined;
    const fit = (): void => {
      const container = node.parentElement;
      if (!container) return;
      const containerRect = container.getBoundingClientRect();
      const editorRect = editor.current?.getBoundingClientRect();
      const caret = trigger?.end ?? editor.current?.selectionStart ?? 0;
      const measured = mentionAnchor(editor.current, caret);
      const anchor = measured || containerRect;
      const viewport = window.visualViewport;
      let top = (viewport?.offsetTop || 0) + 8,
        bottom = (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight) - 8,
        left = (viewport?.offsetLeft || 0) + 8,
        right = (viewport?.offsetLeft || 0) + (viewport?.width || window.innerWidth) - 8;
      for (
        let parent: Element | null = node.parentElement;
        parent;
        parent = parent.parentElement || (parent.getRootNode() as { host?: Element }).host || null
      ) {
        const style = getComputedStyle(parent);
        const clips = [style.overflowY, style.overflowX].some((value) =>
          ["auto", "scroll", "hidden", "clip"].includes(value),
        );
        if (!clips) continue;
        const clip = parent.getBoundingClientRect();
        top = Math.max(top, clip.top + 8);
        bottom = Math.min(bottom, clip.bottom - 8);
        left = Math.max(left, clip.left + 8);
        right = Math.min(right, clip.right - 8);
      }
      // A selected chip can push the caret past the scrollport on short
      // screens. Measure both available spaces from a visible attachment point.
      const aboveEnd = Math.min(bottom, Math.max(top, anchor.top - 8));
      const belowStart = Math.max(top, Math.min(bottom, anchor.bottom + 8));
      const above = aboveEnd - top, below = bottom - belowStart;
      // Keep the picker below the active line whenever it has enough room;
      // only use the upper side when the lower side cannot show a useful list.
      const minRoom = 160;
      const up = below < minRoom && above > below;
      let room = up ? above : below,
        y = up ? aboveEnd : belowStart;
      // On short screens the picker overlays the editor rather than escaping
      // its scroll container or shrinking the results to an unusable sliver.
      if (room < minRoom) {
        const useAbove = above > below;
        room = Math.max(0, Math.max(above, below));
        y = useAbove ? bottom : top;
      }
      if (room < minRoom) {
        room = Math.max(0, bottom - top);
        y = above > below ? bottom : top;
      }
      const origin = containerRect;
      const width = editorRect?.width || containerRect.width;
      node.style.top = up ? "auto" : `${y - origin.top}px`;
      node.style.bottom = up ? `${origin.bottom - y}px` : "auto";
      node.style.left = `${Math.max(left, Math.min(editorRect?.left ?? origin.left, right - width)) - origin.left}px`;
      node.style.right = "auto";
      node.style.width = `${Math.max(0, Math.min(width, right - left))}px`;
      node.style.maxHeight = `${Math.max(0, Math.min(440, room))}px`;
      node.dataset.placement = up ? "above" : "below";
    };
    fit();
    window.addEventListener("resize", fit);
    document.addEventListener("scroll", fit, true);
    editor.current?.addEventListener("scroll", fit);
    window.visualViewport?.addEventListener("resize", fit);
    window.visualViewport?.addEventListener("scroll", fit);
    return () => {
      window.removeEventListener("resize", fit);
      document.removeEventListener("scroll", fit, true);
      editor.current?.removeEventListener("scroll", fit);
      window.visualViewport?.removeEventListener("resize", fit);
      window.visualViewport?.removeEventListener("scroll", fit);
    };
  }, [open, presence.phase, options.length, categories, trigger?.end, query, editor]);
  if (!presence.mounted) return null;
  return (
    <div
      className="mention-picker"
      ref={root}
      role="dialog"
      aria-label="引用平台对象"
      aria-hidden={!open || undefined}
      inert={!open}
      data-phase={presence.phase}
      onKeyDown={keyDown}
    >
      <header>
        <HarnessIcon name="search" size={16} />
        <input
          data-mention-search=""
          aria-label="搜索引用对象"
          placeholder={
            type
              ? `搜索${referenceTypes.find((x) => x.type === type)?.label}…`
              : "搜索所有对象…"
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" onClick={() => { onClose(); if (onRestoreFocus) onRestoreFocus(); else editor.current?.focus({ preventScroll: true }); }} className="mention-close">
          关闭
        </button>
      </header>
      {onManageIssue && (type === "issue" || issueId) ? (
        <button
          type="button"
          className={`mention-issue-context${issueUnavailable ? " is-unavailable" : ""}`}
          disabled={!canManageIssue}
          onClick={onManageIssue}
          aria-haspopup="dialog"
        >
          <HarnessIcon
            name={issueUnavailable ? "warning" : "doc"}
            size={15}
            interactive={false}
          />
          <span>会话主需求</span>
          <small>
            {issueUnavailable ? "关联需求不可用" : issueId ? `已关联 · ${currentIssue?.name || issueId}` : "未关联"}
          </small>
          <HarnessIcon name="chevron-right" size={14} interactive={false} />
        </button>
      ) : null}
      <div role="listbox" aria-label="平台对象" className="mention-options">
        {options.map((option, index) => {
          const icon = icons[option.type] || "doc";
          return (
            <button
              type="button"
              role="option"
              aria-selected={index === active}
              data-mention-type={option.type}
              key={option.type + ":" + (option.id || option.type)}
              onPointerMove={() => setActive(index)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(option)}
            >
              <HarnessIcon name={icon} size={18} />
              <span>
                <strong data-i18n-skip={categories ? undefined : ""}>
                  {categories ? option.label : option.name || option.id}
                </strong>
                <small>
                  {categories ? option.hint : (
                    <>
                      {referenceTypes.find((x) => x.type === option.type)?.label}
                      {" · "}
                      <span data-i18n-skip={option.projectName ? "" : undefined}>
                        {option.projectName || "共享"}
                      </span>
                      {" · "}
                      <span data-i18n-skip="">{option.id}</span>
                    </>
                  )}
                </small>
              </span>
              {categories ? (
                <HarnessIcon name="chevron-right" size={15} />
              ) : null}
            </button>
          );
        })}
        {loading ? (
          <p className="end-label" role="status">
            正在查找…
          </p>
        ) : null}
        {error ? (
          <p className="error" role="alert">
            {error}
            <button className="quiet-button" onClick={() => void load()}>
              重试
            </button>
          </p>
        ) : null}
        {!categories && !loading && !error && !rows.length ? (
          <p className="end-label">没有匹配的对象</p>
        ) : null}
        {next ? (
          <button
            className="quiet-button"
            disabled={loading}
            onClick={() => void load(next)}
          >
            加载更多
          </button>
        ) : null}
      </div>
    </div>
  );
});
