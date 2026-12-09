import React, { useCallback, useEffect, useRef, useState } from "react";
import HarnessIcon from "./HarnessIcon";
import { api } from "./api";
import { uiText } from "./display-copy.js";
import {
  devServerAddress,
  devServerLabel,
  devServerOrigin,
  devServerTarget,
  devServerURL,
  type DevServerPort,
  type DevServerTarget,
} from "./agent-browser-links.js";
import {
  elementLabel,
  elementReference,
  inspectionReference,
  type ElementInspection,
  type ElementReference,
} from "./element-context.js";
import "./agent-browser.css";

export interface BrowserRequest {
  id?: string | number;
  url?: string;
}

export interface AgentBrowserProps {
  runId: string;
  request?: BrowserRequest | null;
  onRequestHandled?: (id?: string | number) => void;
  onAddElement?: ((ref: ElementReference) => void) | null;
}

interface NativeBrowserTarget extends DevServerTarget {
  key?: string | number;
}

interface OutlineBox {
  left: number;
  top: number;
  width: number;
  height: number;
  label: string;
}

interface ElementPickerHookResult {
  picking: boolean;
  hover: { el: Element } | null;
  picked: { el: Element } | null;
  error: string;
  toggle: () => void;
  repick: () => void;
  clear: () => void;
}

interface ScreencastInspectionResult extends ElementInspection {
  rect?: { x?: number; y?: number; width: number; height: number } | null;
  viewport?: { width: number; height?: number } | null;
  label?: string;
}

interface ScreencastPickerResult {
  picking: boolean;
  active: boolean;
  hover: OutlineBox | null;
  picked: OutlineBox | null;
  inspection: ScreencastInspectionResult | null;
  busy: boolean;
  error: string;
  clear: () => void;
  repick: () => void;
  toggle: () => void;
  scrolled: () => void;
  leave: () => void;
  move: (e: React.PointerEvent<HTMLElement>) => void;
  select: (e: React.MouseEvent<HTMLElement>) => Promise<void>;
}

interface ScreencastTab {
  id: string;
  title?: string;
  url?: string;
  active?: boolean;
}

interface ScreencastBrowserState {
  available?: boolean;
  reason?: string;
  frame?: string;
  seq?: number;
  url?: string;
  canGoBack?: boolean;
  canGoForward?: boolean;
  tabs?: ScreencastTab[];
  kind?: string;
  width?: number;
  height?: number;
  inspect?: ScreencastInspectionResult | null;
}

interface ScreencastController {
  command: (body: Record<string, unknown>) => Promise<void>;
  navigate: (url: string) => void;
  start: () => Promise<void>;
}

interface ScreencastPageState {
  available: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  tabs: ScreencastTab[];
}

interface ScreencastOverlayState {
  text: string;
  tone: string;
  start?: boolean;
}

const modifiers = (e: { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): number =>
  (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
const keyText: Record<string, string> = { Enter: "\r", Tab: "\t" };
const buttonName = (b: number): string => (b === 1 ? "middle" : b === 2 ? "right" : "left");
const deniedError = "无权操作";
const startingLabel = (): string => uiText("正在启动 Agent 浏览器…", "Starting Agent Browser…");

// AgentBrowser is the side panel's 浏览器 tab. Dev server addresses
// (http://localhost:PORT) and workspace files (file:///workspace/…) open
// natively: the platform serves them and the user's own browser renders the
// page. Everything else shows the Agent's
// browser on the execution machine as a live screencast.
// onAddElement, when given, lets the user pick an element of a native page
// and add it to the composer as context for the Agent.
export default function AgentBrowser({
  runId,
  request = null,
  onRequestHandled = () => {},
  onAddElement = null,
}: AgentBrowserProps): React.JSX.Element {
  // Decided before the first render, so a native page never starts a screencast.
  const [native, setNative] = useState<NativeBrowserTarget | null>(() => {
    const target = request?.url ? devServerTarget(request.url) : null;
    return target ? { ...target, key: request?.id } : null;
  });
  const [forward, setForward] = useState<BrowserRequest | null>(null);
  useEffect(() => {
    if (!request?.url) return;
    const target = devServerTarget(request.url);
    if (target) {
      setNative({ ...target, key: request.id });
      onRequestHandled(request.id);
      return;
    }
    setNative(null);
    setForward(request);
  }, [request?.id, request?.url]);
  const forwarded = useCallback(
    (id?: string | number) => {
      setForward((current) => (current?.id === id ? null : current));
      onRequestHandled(id);
    },
    [onRequestHandled],
  );
  if (native)
    return (
      <DevServerFrame
        key={`${native.port}:${native.key}`}
        runId={runId}
        port={native.port}
        path={native.path}
        onOpen={(url) => {
          const target = devServerTarget(url);
          if (target) setNative({ ...target, key: `${Date.now()}` });
          else {
            setNative(null);
            setForward({ id: `${Date.now()}-${Math.random()}`, url });
          }
        }}
        onScreencast={() => setNative(null)}
        onAddElement={onAddElement}
      />
    );
  return (
    <ScreencastBrowser
      runId={runId}
      request={forward}
      onRequestHandled={forwarded}
      onNative={(target) => setNative({ ...target, key: `${Date.now()}` })}
      onAddElement={onAddElement}
    />
  );
}

// DevServerFrame renders a dev server or a file of the workspace in an iframe
// served by the platform under /devpreview/: native input, scrolling and
// devtools.
function DevServerFrame({
  runId,
  port,
  path,
  onOpen,
  onScreencast,
  onAddElement = null,
}: {
  runId: string;
  port: DevServerPort;
  path: string;
  onOpen: (url: string) => void;
  onScreencast: () => void;
  onAddElement?: ((ref: ElementReference) => void) | null;
}): React.JSX.Element {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const [address, setAddress] = useState<string>(`${devServerOrigin(port)}${path}`);
  const [src] = useState<string>(() => devServerURL(runId, port, path));
  const [loading, setLoading] = useState<boolean>(true);
  const [loads, setLoads] = useState<number>(0);
  const pick = useElementPicker(frameRef, loads);
  const targetLabel = port === "file" ? uiText("工作区文件", "Workspace file") : devServerLabel(port);
  const current = (): Location | null => {
    try {
      return frameRef.current?.contentWindow?.location || null;
    } catch {
      return null;
    }
  };
  // Client-side routing changes the address without a load event.
  useEffect(() => {
    const timer = setInterval(() => {
      const location = current();
      if (!location || location.href === "about:blank" || document.activeElement === addressRef.current) return;
      setAddress(devServerAddress(runId, port, location));
    }, 800);
    return () => clearInterval(timer);
  }, [runId, port]);
  const history = (step: number): void => {
    try {
      frameRef.current?.contentWindow?.history.go(step);
    } catch {
      /* cross-origin page: ignore */
    }
  };
  const reload = (): void => {
    setLoading(true);
    try {
      frameRef.current?.contentWindow?.location.reload();
    } catch {
      if (frameRef.current) frameRef.current.src = src;
    }
  };
  const openWindow = (): void => {
    const location = current();
    const href = location && location.href !== "about:blank" ? location.href : src;
    window.open(href, "_blank", "noopener");
  };
  const button = (
    icon: string,
    label: string,
    onClick: () => void,
    extra = "",
  ): React.JSX.Element => (
    <button type="button" className={`agent-browser-btn${extra}`} title={label} aria-label={label} onClick={onClick}>
      <HarnessIcon name={icon} size={15} />
    </button>
  );
  return (
    <div className="agent-browser is-native">
      <div className="agent-browser-bar">
        {button("arrow-left", uiText("后退", "Back"), () => history(-1))}
        {button("arrow-right", uiText("前进", "Forward"), () => history(1))}
        {button("refresh", "刷新", reload)}
        <form
          className="agent-browser-address"
          onSubmit={(event) => {
            event.preventDefault();
            const target = address.trim();
            if (!target) return;
            const next = devServerTarget(/^[a-z][a-z0-9+.-]*:/i.test(target) ? target : `http://${target}`);
            if (next && next.port === port) {
              setLoading(true);
              if (frameRef.current) frameRef.current.src = devServerURL(runId, port, next.path);
              addressRef.current?.blur();
            } else onOpen(target);
          }}
        >
          <HarnessIcon name="globe" size={13} />
          <input
            ref={addressRef}
            type="text"
            spellCheck={false}
            aria-label={uiText("网址", "Address")}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          {onAddElement ? <AnnotateButton picking={pick.picking} onClick={pick.toggle} /> : null}
        </form>
        {button("preview-expand", "在新窗口打开", openWindow)}
        {button("monitor", "切换到 Agent 浏览器画面", onScreencast)}
      </div>
      <div className="agent-browser-stage agent-browser-native">
        <iframe
          ref={frameRef}
          className="agent-browser-frame"
          title={port === "file" ? targetLabel : uiText(`开发服务器 localhost:${port}`, `Development server localhost:${port}`)}
          src={src}
          onLoad={() => {
            setLoading(false);
            setLoads((n) => n + 1);
            const location = current();
            if (location && document.activeElement !== addressRef.current)
              setAddress(devServerAddress(runId, port, location));
          }}
        />
        {loading ? (
          <div className="agent-browser-overlay agent-browser-loading" data-tone="idle">
            <span>{uiText(`正在打开 ${targetLabel}…`, `Opening ${targetLabel}…`)}</span>
          </div>
        ) : null}
        <ElementPickLayer
          pick={pick}
          frameRef={frameRef}
          onAdd={(el) => {
            const location = current();
            onAddElement?.(elementReference(el, location ? devServerAddress(runId, port, location) : address));
            pick.clear();
          }}
        />
      </div>
      <div className="agent-browser-foot">
        <span>{uiText("原生预览", "Browser preview")} · {port === "file" ? targetLabel : uiText(`端口 ${port}`, `Port ${port}`)}</span>
        <small role="status">
          {port === "file"
            ? "页面在你的浏览器里直接渲染；文件改动后点刷新"
            : "页面在你的浏览器里直接渲染；暂不支持热更新，代码改动后点刷新"}
        </small>
      </div>
    </div>
  );
}

// useElementPicker drives element selection inside a same-origin preview
// frame: hovering outlines the element under the pointer, a click selects
// it without reaching the page. The page's own DOM is left alone apart from a
// temporary crosshair cursor; outlines are drawn above the frame.
function useElementPicker(
  frameRef: React.RefObject<HTMLIFrameElement | null>,
  loads: number,
): ElementPickerHookResult {
  const [picking, setPicking] = useState<boolean>(false);
  const [hover, setHover] = useState<{ el: Element } | null>(null);
  const [picked, setPicked] = useState<{ el: Element } | null>(null);
  const [error, setError] = useState<string>("");
  const [, setTick] = useState<number>(0);
  const hovered = useRef<Element | null>(null);
  const frameDocument = (): Document | null => {
    try {
      return frameRef.current?.contentDocument || null;
    } catch {
      return null;
    }
  };
  // Selection and outline follow the page while it scrolls or resizes.
  useEffect(() => {
    if (!picked && !picking) return undefined;
    const doc = frameDocument();
    const win = doc?.defaultView;
    if (!win) return undefined;
    const refresh = () => setTick((n) => n + 1);
    win.addEventListener("scroll", refresh, true);
    win.addEventListener("resize", refresh);
    return () => {
      win.removeEventListener("scroll", refresh, true);
      win.removeEventListener("resize", refresh);
    };
  }, [picked, picking, loads]);
  useEffect(() => {
    if (!picking) return undefined;
    const doc = frameDocument();
    if (!doc?.documentElement) {
      setError("当前页面不支持标记元素");
      setPicking(false);
      return undefined;
    }
    setError("");
    const cursor = doc.createElement("style");
    cursor.setAttribute("data-af-pick", "");
    cursor.textContent = "*{cursor:crosshair!important}";
    (doc.head || doc.documentElement).appendChild(cursor);
    const target = (event: Event): Element | null => {
      const el = event.target as Element | null;
      return el && el.nodeType === 1 && el !== doc.documentElement ? el : null;
    };
    const move = (event: Event): void => {
      const el = target(event);
      if (el === hovered.current) return;
      hovered.current = el;
      setHover(el ? { el } : null);
    };
    const block = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
    };
    const click = (event: Event): void => {
      block(event);
      const el = target(event);
      if (!el) return;
      setPicked({ el });
      setPicking(false);
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      block(event);
      setPicking(false);
    };
    const leave = (): void => {
      hovered.current = null;
      setHover(null);
    };
    const blocked = ["mousedown", "mouseup", "pointerdown", "pointerup", "dblclick", "contextmenu", "auxclick"];
    doc.addEventListener("mousemove", move, true);
    doc.addEventListener("click", click, true);
    doc.addEventListener("keydown", key, true);
    doc.documentElement.addEventListener("mouseleave", leave);
    blocked.forEach((name) => doc.addEventListener(name, block, true));
    return () => {
      doc.removeEventListener("mousemove", move, true);
      doc.removeEventListener("click", click, true);
      doc.removeEventListener("keydown", key, true);
      doc.documentElement.removeEventListener("mouseleave", leave);
      blocked.forEach((name) => doc.removeEventListener(name, block, true));
      cursor.remove();
      hovered.current = null;
      setHover(null);
    };
  }, [picking, loads]);
  // A navigation replaces the document the selection belonged to.
  useEffect(() => setPicked(null), [loads]);
  useEffect(() => {
    if (!picking && !picked) return undefined;
    const key = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setPicking(false);
      setPicked(null);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [picking, picked]);
  return {
    picking,
    hover,
    picked: picked?.el?.isConnected ? picked : null,
    error,
    toggle: () => {
      setPicked(null);
      setPicking((on) => !on);
    },
    repick: () => {
      setPicked(null);
      setPicking(true);
    },
    clear: () => setPicked(null),
  };
}

const outlineOf = (el: Element, frame: HTMLIFrameElement): Omit<OutlineBox, "label"> => {
  const rect = el.getBoundingClientRect();
  return {
    left: frame.offsetLeft + rect.left,
    top: frame.offsetTop + rect.top,
    width: rect.width,
    height: rect.height,
  };
};

// AnnotateButton sits at the end of the address bar and turns element
// marking on and off.
function AnnotateButton({
  picking,
  disabled = false,
  onClick,
}: {
  picking: boolean;
  disabled?: boolean;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={`agent-browser-annotate${picking ? " is-on" : ""}`}
      title={picking ? "退出标记（Esc）" : "在页面上标记元素，加入对话框"}
      aria-pressed={picking}
      disabled={disabled}
      onClick={onClick}
    >
      <HarnessIcon name="crosshair" size={14} />
      <span>标记元素</span>
    </button>
  );
}

// ElementPickLayer outlines elements of the native preview frame.
function ElementPickLayer({
  pick,
  frameRef,
  onAdd,
}: {
  pick: ElementPickerHookResult;
  frameRef: React.RefObject<HTMLIFrameElement | null>;
  onAdd: (el: Element) => void;
}): React.JSX.Element | null {
  const frame = frameRef.current;
  const stage = frame?.parentElement;
  if (!frame || !stage) return null;
  const hover = pick.picking && pick.hover?.el?.isConnected ? pick.hover.el : null;
  const picked = pick.picked?.el || null;
  const box = (el: Element | null): OutlineBox | null =>
    el ? { ...outlineOf(el, frame), label: elementLabel(el) } : null;
  return (
    <PickOverlay
      stage={stage}
      hover={box(hover)}
      picked={box(picked)}
      picking={pick.picking}
      error={pick.error}
      onAdd={() => picked && onAdd(picked)}
      onRepick={pick.repick}
      onCancel={pick.clear}
    />
  );
}

// PickOverlay draws the hover outline and, once an element is picked, a
// popover that adds it to the composer. Boxes are in stage pixels.
function PickOverlay({
  stage,
  hover,
  picked,
  picking,
  error,
  busy = false,
  onAdd,
  onRepick,
  onCancel,
}: {
  stage: HTMLElement | null;
  hover: OutlineBox | null;
  picked: OutlineBox | null;
  picking: boolean;
  error: string;
  busy?: boolean;
  onAdd: () => void;
  onRepick: () => void;
  onCancel: () => void;
}): React.JSX.Element | null {
  if (!stage) return null;
  const box = (o: OutlineBox, className: string): React.JSX.Element => (
    <div className={className} style={{ left: o.left, top: o.top, width: o.width, height: o.height }} aria-hidden="true">
      <span
        className={`agent-browser-pick-tag${o.top < 22 ? " is-inside" : ""}${
          o.left + 260 > stage.clientWidth ? " is-end" : ""
        }`}
      >
        <span className="agent-browser-pick-label">{o.label}</span>
        <span className="agent-browser-pick-size">
          {Math.round(o.width)}×{Math.round(o.height)}
        </span>
      </span>
    </div>
  );
  let popover: React.JSX.Element | null = null;
  if (picked) {
    const width = Math.min(280, stage.clientWidth - 16);
    const below = picked.top + picked.height + 8;
    const top = below + 92 <= stage.clientHeight ? below : Math.max(8, picked.top - 92 - 8);
    const left = Math.max(8, Math.min(picked.left, stage.clientWidth - width - 8));
    popover = (
      <div className="agent-browser-pick-popover" role="dialog" aria-label="选中的元素" style={{ top, left, width }}>
        <div className="agent-browser-pick-name">{picked.label}</div>
        <div className="agent-browser-pick-actions">
          <button type="button" className="agent-browser-pick-primary" disabled={busy} onClick={onAdd}>
            <HarnessIcon name="chat" size={14} />
            {busy ? "读取中…" : "加入对话框"}
          </button>
          <button type="button" className="agent-browser-pick-secondary" onClick={onRepick}>
            重新选择
          </button>
          <button type="button" className="agent-browser-pick-secondary" onClick={onCancel}>
            取消
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      {hover ? box(hover, "agent-browser-pick-outline") : null}
      {picked ? box(picked, "agent-browser-pick-outline is-picked") : null}
      {popover}
      {picking ? (
        <div className="agent-browser-pick-hint" role="status">
          点击要标记的元素，Esc 退出
        </div>
      ) : null}
      {error ? (
        <div className="agent-browser-pick-hint" role="alert">
          {error}
        </div>
      ) : null}
    </>
  );
}

// useScreencastPicker selects elements on the Agent browser screencast. The
// page is inspected over CDP (operation "inspect"): hovering asks for the
// element under the pointer, one request at a time with only the latest point
// kept; a click asks again with the full description the composer sends.
function useScreencastPicker(
  runId: string,
  stageRef: React.RefObject<HTMLDivElement | null>,
  screenRef: React.RefObject<HTMLImageElement | null>,
): ScreencastPickerResult {
  const [picking, setPicking] = useState<boolean>(false);
  const [hover, setHover] = useState<OutlineBox | null>(null);
  const [picked, setPicked] = useState<OutlineBox | null>(null);
  const [inspection, setInspection] = useState<ScreencastInspectionResult | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const generation = useRef<number>(0);
  const inflight = useRef<boolean>(false);
  const pending = useRef<{ point: { x: number; y: number }; gen: number } | null>(null);

  const inspect = useCallback(
    async (point: { x: number; y: number }, detail: boolean): Promise<ScreencastInspectionResult | null> => {
      const state = await api<ScreencastBrowserState>(`/api/runs/${encodeURIComponent(runId)}/browser`, {
        method: "POST",
        body: JSON.stringify({ operation: "inspect", point, detail }),
      });
      return state?.inspect || null;
    },
    [runId],
  );
  // box maps an inspection (page CSS px) onto the stage.
  const box = useCallback(
    (found: ScreencastInspectionResult | null): OutlineBox | null => {
      const stage = stageRef.current, screen = screenRef.current;
      if (!found?.rect || !found.viewport?.width || !stage || !screen) return null;
      const s = stage.getBoundingClientRect(), img = screen.getBoundingClientRect();
      const scale = img.width / found.viewport.width;
      return {
        left: img.left - s.left + (found.rect.x || 0) * scale,
        top: img.top - s.top + (found.rect.y || 0) * scale,
        width: found.rect.width * scale,
        height: found.rect.height * scale,
        label: found.label || "",
      };
    },
    [stageRef, screenRef],
  );
  const pointOf = (e: { clientX: number; clientY: number }): { x: number; y: number } | null => {
    const rect = screenRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return null;
    const x = (e.clientX - rect.left) / rect.width, y = (e.clientY - rect.top) / rect.height;
    return x < 0 || y < 0 || x > 1 || y > 1 ? null : { x, y };
  };
  const pump = useCallback(async (): Promise<void> => {
    if (inflight.current || !pending.current) return;
    const { point, gen } = pending.current;
    pending.current = null;
    inflight.current = true;
    try {
      const found = await inspect(point, false);
      if (gen === generation.current) setHover(box(found));
    } catch (err: unknown) {
      if (gen === generation.current)
        setError((err instanceof Error ? err.message : "") || "无法检查页面元素");
    } finally {
      inflight.current = false;
      void pump();
    }
  }, [inspect, box]);

  const clear = useCallback((): void => {
    generation.current += 1;
    pending.current = null;
    setPicking(false);
    setHover(null);
    setPicked(null);
    setInspection(null);
    setBusy(false);
    setError("");
  }, []);
  const repick = useCallback((): void => {
    clear();
    setPicking(true);
  }, [clear]);
  const active = picking || !!picked;
  useEffect(() => {
    if (!active) return undefined;
    // Capture phase: Escape leaves picking before the screencast forwards it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      clear();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [active, clear]);
  useEffect(() => clear, [runId, clear]);

  return {
    picking,
    active,
    hover,
    picked,
    inspection,
    busy,
    error,
    clear,
    repick,
    toggle: () => (picking ? clear() : repick()),
    // The page scrolled under an outline: drop it until the pointer moves.
    scrolled: () => {
      generation.current += 1;
      setHover(null);
    },
    leave: () => {
      generation.current += 1;
      pending.current = null;
      setHover(null);
    },
    move: (e) => {
      const point = pointOf(e);
      if (!point) return;
      setError("");
      pending.current = { point, gen: generation.current };
      void pump();
    },
    select: async (e) => {
      const point = pointOf(e);
      if (!point) return;
      generation.current += 1;
      const gen = generation.current;
      pending.current = null;
      setPicking(false);
      setBusy(true);
      const s = stageRef.current?.getBoundingClientRect() || { left: 0, top: 0 };
      setPicked(hover ? { ...hover } : { left: e.clientX - s.left, top: e.clientY - s.top, width: 0, height: 0, label: "…" });
      try {
        const found = await inspect(point, true);
        if (gen !== generation.current) return;
        if (!found?.element) {
          setPicked(null);
          setPicking(true);
          setError("这个位置没有可选的元素");
        } else {
          setInspection(found);
          setPicked(box(found));
        }
      } catch (err: unknown) {
        if (gen !== generation.current) return;
        setPicked(null);
        setPicking(true);
        setError((err instanceof Error ? err.message : "") || "无法检查页面元素");
      } finally {
        if (gen === generation.current) setBusy(false);
      }
    },
  };
}

// ScreencastBrowser shows the Agent browser of the conversation's workspace:
// the browser Main Bot drives with workbench_browser_*, running on the
// execution machine next to the workspace. The user watches it live and can
// take over. Protocol and input handling follow the task panel in
// web/collaboration.js: one WebSocket carries frames and input, plain polling
// is the fallback.
function ScreencastBrowser({
  runId,
  request = null,
  onRequestHandled = () => {},
  onNative = () => {},
  onAddElement = null,
}: {
  runId: string;
  request?: BrowserRequest | null;
  onRequestHandled?: (id?: string | number) => void;
  onNative?: (target: DevServerTarget) => void;
  onAddElement?: ((ref: ElementReference) => void) | null;
}): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const screenRef = useRef<HTMLImageElement | null>(null);
  const imeRef = useRef<HTMLTextAreaElement | null>(null);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const controller = useRef<ScreencastController | null>(null);
  const [page, setPage] = useState<ScreencastPageState>({ available: false, canGoBack: false, canGoForward: false, tabs: [] });
  const [overlay, setOverlay] = useState<ScreencastOverlayState | null>({ text: "正在连接 Agent 浏览器…", tone: "idle" });
  const [status, setStatus] = useState<string>("连接中");
  const [notice, setNotice] = useState<string>("");
  const [address, setAddress] = useState<string>("");
  const [denied, setDenied] = useState<boolean>(false);
  const pick = useScreencastPicker(runId, stageRef, screenRef);
  const picking = useRef<boolean>(false);
  picking.current = pick.active;

  useEffect(() => {
    const stage = stageRef.current;
    const screen = screenRef.current;
    const ime = imeRef.current;
    if (!runId || !stage || !screen || !ime) return undefined;
    const endpoint = `/api/runs/${encodeURIComponent(runId)}/browser`;
    const call = (body: Record<string, unknown>): Promise<ScreencastBrowserState> =>
      api<ScreencastBrowserState>(endpoint, { method: "POST", body: JSON.stringify(body) });
    let alive = true;
    let seq = 0, state: ScreencastBrowserState | null = null, queue: Array<Record<string, unknown>> = [], sending = false, lastInput = 0;
    let moveTimer: ReturnType<typeof setTimeout> | undefined,
      pendingMove: Record<string, unknown> | null = null,
      ws: WebSocket | null = null,
      wsFails = 0,
      frameURL = "";
    let starting = 0, ready = false, readOnly = false, polling = false;
    let pendingNavigate = "",
      noticeTimer: ReturnType<typeof setTimeout> | undefined,
      reconnectTimer: ReturnType<typeof setTimeout> | undefined,
      sizeTimer: ReturnType<typeof setTimeout> | undefined,
      sentSize = "";
    // A hidden page stops streaming; the browser keeps running on the executor.
    const live = (): boolean => alive && !document.hidden;

    function notify(message?: string): void {
      if (!alive || !message) return;
      if (message.includes(deniedError) || /permission denied/i.test(message)) {
        // Viewers of the project see the browser but cannot drive it.
        readOnly = true;
        queue = [];
        pendingNavigate = "";
        setDenied(true);
        if (state) paint(state);
        return;
      }
      setNotice(message);
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => alive && setNotice(""), 6000);
    }
    function paint(next: ScreencastBrowserState | null | undefined): void {
      if (!alive || !next) return;
      state = next;
      if (!next.available) {
        if (starting && Date.now() - starting < 240000) setOverlay({ text: startingLabel(), tone: "idle" });
        else {
          starting = 0;
          setOverlay({ text: next.reason || "Agent 浏览器尚未启动", tone: "idle", start: !readOnly });
        }
        setStatus("未连接");
        setPage((p) => ({ ...p, available: false }));
        return;
      }
      starting = 0;
      if (!ready) {
        ready = true;
        fit();
      }
      if (next.frame && screen) {
        screen.src = `data:image/jpeg;base64,${next.frame}`;
        seq = next.seq ?? seq;
      }
      setOverlay(screen?.getAttribute("src") ? null : { text: "正在等待第一帧画面…", tone: "idle" });
      if (document.activeElement !== addressRef.current)
        setAddress(next.url && next.url !== "about:blank" ? next.url : "");
      setPage({
        available: true,
        canGoBack: !!next.canGoBack,
        canGoForward: !!next.canGoForward,
        tabs: next.tabs || [],
      });
      setStatus(
        [
          next.kind === "docker" ? uiText("沙箱浏览器", "Sandbox browser") : uiText("本机 Chromium", "Local Chromium"),
          Date.now() - lastInput < 4000 ? uiText("你正在操作", "You have control") : uiText("实时", "Live"),
        ].join(" · "),
      );
      if (pendingNavigate) {
        const url = pendingNavigate;
        pendingNavigate = "";
        void command({ operation: "navigate", url });
      }
    }
    function send(body: Record<string, unknown>): boolean {
      if (ws?.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(body));
      return true;
    }
    async function command(body: Record<string, unknown>): Promise<void> {
      if (readOnly) return;
      if (send(body)) return;
      try {
        paint(await call({ ...body, after: seq }));
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : String(err));
      }
    }
    // Starting can take minutes when the workspace has to be restored first.
    async function startBrowser(body: Record<string, unknown> = { operation: "start" }): Promise<void> {
      if (readOnly || starting) return;
      starting = Date.now();
      setOverlay({ text: startingLabel(), tone: "idle" });
      if (send({ ...body, ensure: true })) return;
      try {
        const next = await call({ ...body, ensure: true, after: seq });
        starting = 0;
        paint(next);
        if (!next.available) notify(next.reason || "Agent 浏览器未能启动");
      } catch (err: unknown) {
        starting = 0;
        const msg = err instanceof Error ? err.message : String(err);
        notify(msg);
        if (state) paint(state);
        else if (alive) setOverlay({ text: msg, tone: "error", start: !readOnly });
      }
    }
    function navigate(url: string): void {
      if (readOnly) {
        notify(uiText("无权操作", "Permission denied"));
        return;
      }
      if (state?.available) void command({ operation: "navigate", url });
      else if (starting) pendingNavigate = url;
      else void startBrowser({ operation: "navigate", url });
      stage?.focus({ preventScroll: true });
    }

    // Frames that arrive while one is decoding are dropped; only the newest is shown next.
    let nextFrame: Blob | null = null, decoding = false;
    function showFrame(blob: Blob): void {
      nextFrame = blob;
      if (!decoding) drawFrame();
    }
    function drawFrame(): void {
      const blob = nextFrame;
      nextFrame = null;
      decoding = !!blob && alive;
      if (!decoding || !blob || !screen) return;
      const url = URL.createObjectURL(blob);
      screen.onload = screen.onerror = () => {
        if (frameURL && frameURL !== url) URL.revokeObjectURL(frameURL);
        frameURL = url;
        if (alive && state?.available) setOverlay(null);
        drawFrame();
      };
      screen.src = url;
    }
    function connect(): void {
      if (!live() || ws) return;
      let opened = false;
      const socket = new WebSocket(
        `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${endpoint}/stream`,
      );
      socket.binaryType = "blob";
      ws = socket;
      socket.onopen = () => {
        opened = true;
        wsFails = 0;
        sentSize = "";
        fit();
      };
      socket.onmessage = (e: MessageEvent) => {
        if (!live()) {
          socket.close();
          return;
        }
        if (typeof e.data !== "string") {
          showFrame(e.data as Blob);
          return;
        }
        let msg: { type?: string; state?: ScreencastBrowserState; error?: string };
        try {
          msg = JSON.parse(e.data) as { type?: string; state?: ScreencastBrowserState; error?: string };
        } catch {
          return;
        }
        if (msg.type === "state" && msg.state) paint(msg.state);
        else if (msg.type === "error") {
          notify(msg.error);
          if (starting) {
            starting = 0;
            if (state) paint(state);
          }
        }
      };
      socket.onclose = () => {
        if (ws === socket) ws = null;
        if (!live()) return;
        if (!opened && ++wsFails >= 2) {
          void loop();
          return;
        }
        reconnectTimer = setTimeout(connect, opened ? 1000 : 2000);
      };
    }
    async function loop(): Promise<void> {
      if (polling) return;
      polling = true;
      let delay = 0;
      try {
        while (live()) {
          if (delay) await new Promise((r) => setTimeout(r, delay));
          if (!live()) return;
          try {
            const next = await call({ operation: state ? "frame" : "status", after: seq, waitMs: 3000 });
            if (!live()) return;
            paint(next);
            delay = next.available ? 0 : 4000;
          } catch (err: unknown) {
            if (!live()) return;
            setOverlay({ text: err instanceof Error ? err.message : String(err), tone: "error" });
            delay = 4000;
          }
        }
      } finally {
        polling = false;
      }
    }
    const resume = (): void => {
      if (document.hidden) {
        ws?.close();
        return;
      }
      if (typeof WebSocket !== "function" || wsFails >= 2) void loop();
      else connect();
    };

    function flush(): void {
      if (readOnly) {
        queue = [];
        return;
      }
      if (sending || !queue.length || !alive) return;
      lastInput = Date.now();
      if (send({ operation: "input", events: queue })) {
        queue = [];
        return;
      }
      const events = queue;
      queue = [];
      sending = true;
      call({ operation: "input", events, after: seq })
        .then(paint, (err: unknown) => notify(err instanceof Error ? err.message : String(err)))
        .finally(() => {
          sending = false;
          flush();
        });
    }
    function push(ev: Record<string, unknown>): void {
      if (readOnly) return;
      queue.push(ev);
      flush();
    }
    // Scrolls are not previewed by sliding the current frame: that moved the
    // page's fixed parts and scrollbar with it and bared the stage below. The
    // stream delivers the scrolled frame in well under 100ms instead.
    let wheel: { type: string; x: number; y: number; deltaX: number; deltaY: number; modifiers: number } | null = null,
      wheelTimer: ReturnType<typeof setTimeout> | undefined;
    function point(e: { clientX: number; clientY: number }): { x: number; y: number } {
      const rect = screen!.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) / (rect.width || 1),
        y: (e.clientY - rect.top) / (rect.height || 1),
      };
    }
    function flushWheel(): void {
      wheelTimer = undefined;
      if (!wheel) return;
      const ev = wheel;
      wheel = null;
      push(ev);
    }
    const mouse = (e: PointerEvent, action: string): Record<string, unknown> => ({
      type: "mouse",
      action,
      ...point(e),
      button: buttonName(e.button),
      buttons: e.buttons,
      clickCount: e.detail || 1,
      modifiers: modifiers(e),
    });
    // While picking, the capture layer owns the pointer: nothing reaches the page.
    const onScreen = (e: Event): boolean => !picking.current && (e.target === screen || e.target === stage);
    const onPointerDown = (e: PointerEvent): void => {
      if (!state?.available || !onScreen(e)) return;
      e.preventDefault();
      stage!.setPointerCapture?.(e.pointerId);
      ime!.focus({ preventScroll: true });
      claim();
      push(mouse(e, "down"));
    };
    const onPointerUp = (e: PointerEvent): void => {
      if (state?.available && onScreen(e)) push(mouse(e, "up"));
    };
    const onPointerMove = (e: PointerEvent): void => {
      if (!state?.available || readOnly || !onScreen(e)) return;
      pendingMove = {
        type: "mouse",
        action: "move",
        ...point(e),
        button: e.buttons & 1 ? "left" : "none",
        buttons: e.buttons,
        modifiers: modifiers(e),
      };
      if (moveTimer) return;
      moveTimer = setTimeout(() => {
        moveTimer = undefined;
        if (pendingMove) {
          push(pendingMove);
          pendingMove = null;
        }
      }, 60);
    };
    const onWheel = (e: WheelEvent): void => {
      if (!state?.available || readOnly) return;
      pick.scrolled();
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? state.height || 600 : 1;
      wheel = {
        type: "wheel",
        ...point(e),
        deltaX: (wheel?.deltaX || 0) + e.deltaX * unit,
        deltaY: (wheel?.deltaY || 0) + e.deltaY * unit,
        modifiers: modifiers(e),
      };
      claim();
      if (!wheelTimer) wheelTimer = setTimeout(flushWheel, 40);
    };
    const onContextMenu = (e: Event): void => e.preventDefault();
    const onStageFocus = (): void => ime!.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return;
      if (picking.current && e.key === "Escape") return;
      if ((e.metaKey || e.ctrlKey) && ["v", "c", "x"].includes(e.key.toLowerCase())) return;
      // Handled here so Escape or Tab reach the page instead of closing the panel.
      e.preventDefault();
      const text = keyText[e.key] || (e.key.length === 1 && !e.ctrlKey && !e.metaKey ? e.key : "");
      push({ type: "key", action: "down", key: e.key, code: e.code, keyCode: e.keyCode, text, modifiers: modifiers(e) });
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return;
      push({ type: "key", action: "up", key: e.key, code: e.code, keyCode: e.keyCode, modifiers: modifiers(e) });
    };
    const onCompositionStart = (): void => {
      ime!.dataset.composing = "1";
    };
    const onCompositionEnd = (e: CompositionEvent): void => {
      delete ime!.dataset.composing;
      if (e.data) push({ type: "text", text: e.data });
      ime!.value = "";
    };
    const onPaste = (e: ClipboardEvent): void => {
      e.preventDefault();
      const text = e.clipboardData?.getData("text/plain");
      if (text) push({ type: "text", text });
    };
    const onInput = (e: Event): void => {
      const inputEvent = e as InputEvent;
      if (ime!.dataset.composing || inputEvent.isComposing || inputEvent.inputType === "insertCompositionText") return;
      if (ime!.value) push({ type: "text", text: ime!.value });
      ime!.value = "";
    };
    // wantedSize is the Agent browser viewport that fills this panel.
    function wantedSize(): { width: number; height: number; frameWidth: number } | null {
      const rect = stage!.getBoundingClientRect();
      if (!state?.available || rect.width < 120 || rect.height < 120) return null;
      const width = Math.round(Math.min(1600, Math.max(1024, rect.width)));
      const height = Math.round(Math.min(2000, Math.max(500, (width * rect.height) / rect.width)));
      // Frames carry up to the panel's device pixels: the Agent browser
      // renders at 2x, so a high-DPI panel is not shown upscaled frames.
      const frameWidth = Math.round(rect.width * Math.min(window.devicePixelRatio || 1, 2));
      return { width, height, frameWidth };
    }
    function sendSize(force = false): void {
      if (!alive || readOnly) return;
      const size = wantedSize();
      if (!size) return;
      const key = `${size.width}x${size.height}@${size.frameWidth}`;
      if (key === sentSize && !force) return;
      sentSize = key;
      void command({ operation: "resize", ...size });
    }
    function fit(): void {
      clearTimeout(sizeTimer);
      sizeTimer = setTimeout(sendSize, 400);
    }
    // Every panel watching the run shares one Agent browser, and the last one
    // to resize it wins. The panel being used takes the size back when it no
    // longer fits, but only on input, so two open panels never take turns.
    let claimedAt = 0;
    function claim(): void {
      const size = wantedSize();
      if (!size || readOnly || !state || Date.now() - claimedAt < 1000) return;
      // Frames report the viewport with the page's scrollbar (about 15px)
      // while resize sets it without, so only a clearly different size counts.
      const off = (a: number | undefined, b: number): boolean => !(a && a > 0) || Math.abs(a - b) > 24;
      if (!off(state.width, size.width) && !off(state.height, size.height)) return;
      claimedAt = Date.now();
      sendSize(true);
    }

    const listeners: Array<[EventTarget, string, EventListener, AddEventListenerOptions?]> = [
      [stage, "pointerdown", onPointerDown as EventListener],
      [stage, "pointerup", onPointerUp as EventListener],
      [stage, "pointermove", onPointerMove as EventListener],
      [stage, "wheel", onWheel as EventListener, { passive: false }],
      [stage, "contextmenu", onContextMenu],
      [stage, "focus", onStageFocus],
      [ime, "keydown", onKeyDown as EventListener],
      [ime, "keyup", onKeyUp as EventListener],
      [ime, "compositionstart", onCompositionStart],
      [ime, "compositionend", onCompositionEnd as EventListener],
      [ime, "paste", onPaste as EventListener],
      [ime, "input", onInput],
      [document, "visibilitychange", resume],
    ];
    for (const [target, type, fn, options] of listeners) target.addEventListener(type, fn, options);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    observer?.observe(stage);
    controller.current = { command, navigate, start: () => startBrowser() };
    if (typeof WebSocket === "function") connect();
    else void loop();
    return () => {
      alive = false;
      controller.current = null;
      for (const [target, type, fn, options] of listeners) target.removeEventListener(type, fn, options);
      observer?.disconnect();
      for (const timer of [noticeTimer, reconnectTimer, sizeTimer, moveTimer, wheelTimer]) clearTimeout(timer);
      screen.onload = screen.onerror = null;
      ws?.close();
      ws = null;
      if (frameURL) URL.revokeObjectURL(frameURL);
    };
  }, [runId]);

  // A link the user clicked in the conversation. App clears the request once
  // handled, so reopening the tab does not navigate again.
  useEffect(() => {
    if (!request?.url || !controller.current) return;
    controller.current.navigate(request.url);
    onRequestHandled(request.id);
  }, [request?.id, request?.url, runId]);

  const disabled = !page.available || denied;
  const navTarget = devServerTarget(address);
  const navButton = (
    icon: string,
    label: string,
    operation: string,
    off = disabled,
  ): React.JSX.Element => (
    <button
      type="button"
      className="agent-browser-btn"
      title={label}
      aria-label={label}
      disabled={off}
      onClick={() => void controller.current?.command({ operation })}
    >
      <HarnessIcon name={icon} size={15} />
    </button>
  );
  return (
    <div className="agent-browser">
      <div className="agent-browser-bar">
        {navButton("arrow-left", uiText("后退", "Back"), "back", disabled || !page.canGoBack)}
        {navButton("arrow-right", uiText("前进", "Forward"), "forward", disabled || !page.canGoForward)}
        {navButton("refresh", "刷新", "reload")}
        <form
          className="agent-browser-address"
          onSubmit={(event) => {
            event.preventDefault();
            const target = address.trim();
            if (target) controller.current?.navigate(target);
          }}
        >
          <HarnessIcon name="globe" size={13} />
          <input
            ref={addressRef}
            type="text"
            spellCheck={false}
            placeholder="输入网址或搜索内容"
            aria-label={uiText("网址", "Address")}
            value={address}
            readOnly={denied}
            onChange={(event) => setAddress(event.target.value)}
          />
          {onAddElement && !denied ? (
            <AnnotateButton picking={pick.picking} disabled={!page.available} onClick={pick.toggle} />
          ) : null}
        </form>
        {navButton("plus", uiText("新标签页", "New tab"), "newTab")}
        {navTarget ? (
          <button
            type="button"
            className="agent-browser-btn"
            title="在原生预览中打开（你的浏览器直接渲染，操作更流畅）"
            aria-label="在原生预览中打开"
            onClick={() => onNative(navTarget)}
          >
            <HarnessIcon name="preview-expand" size={15} />
          </button>
        ) : null}
      </div>
      {page.tabs.length > 1 ? (
        <div className="agent-browser-tabs" role="tablist" aria-label="浏览器标签页">
          {page.tabs.map((tab) => (
            <div
              key={tab.id}
              className={`agent-browser-tab${tab.active ? " is-active" : ""}`}
              role="tab"
              aria-selected={!!tab.active}
              title={tab.url || ""}
            >
              <button
                type="button"
                disabled={denied}
                onClick={() => controller.current?.command({ operation: "activate", targetId: tab.id })}
              >
                {tab.title || tab.url ? (
                  <span data-i18n-skip="">{tab.title || tab.url}</span>
                ) : uiText("新标签页", "New tab")}
              </button>
              <button
                type="button"
                className="agent-browser-tab-close"
                title="关闭标签页"
                aria-label="关闭标签页"
                disabled={denied}
                onClick={() => controller.current?.command({ operation: "closeTab", targetId: tab.id })}
              >
                <HarnessIcon name="close" size={11} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <div
        ref={stageRef}
        className={`agent-browser-stage${page.available ? "" : " is-offline"}`}
        tabIndex={0}
        aria-label={denied ? "Agent 浏览器画面（只读）" : "Agent 浏览器画面，点击后可直接操作"}
      >
        <img ref={screenRef} className="agent-browser-screen" alt="" draggable={false} />
        <textarea
          ref={imeRef}
          className="agent-browser-ime"
          aria-hidden="true"
          tabIndex={-1}
          autoCapitalize="off"
          spellCheck={false}
        />
        {overlay ? (
          <div className="agent-browser-overlay" data-tone={overlay.tone}>
            <span>{overlay.text}</span>
            {overlay.start && !denied ? (
              <button type="button" className="agent-browser-start" onClick={() => controller.current?.start()}>
                <HarnessIcon name="globe" size={14} />
                启动浏览器
              </button>
            ) : null}
          </div>
        ) : null}
        {pick.picking ? (
          <div
            className="agent-browser-pick-capture"
            data-testid="agent-browser-pick-capture"
            onPointerMove={pick.move}
            onPointerLeave={pick.leave}
            onPointerDown={(e) => e.preventDefault()}
            onClick={pick.select}
          />
        ) : null}
        {pick.active ? (
          <PickOverlay
            stage={stageRef.current}
            hover={pick.picking ? pick.hover : null}
            picked={pick.picked}
            picking={pick.picking}
            error={pick.error}
            busy={pick.busy}
            onAdd={() => {
              if (pick.inspection?.element) onAddElement?.(inspectionReference(pick.inspection));
              pick.clear();
            }}
            onRepick={pick.repick}
            onCancel={pick.clear}
          />
        ) : null}
      </div>
      <div className="agent-browser-foot">
        <span>{status}</span>
        <small role="status" data-tone={notice ? "error" : undefined}>
          {notice ||
            (denied
              ? "你没有该项目的编辑权限，只能查看画面"
              : "与 Agent 用的是同一个浏览器，点击画面即可接管操作")}
        </small>
      </div>
    </div>
  );
}
