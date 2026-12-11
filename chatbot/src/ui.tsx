import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { credentialHint, openCredentialSettings } from "./credentials";
import HarnessIcon from "./HarnessIcon";
import {
  MENU_WIDTH,
  anchorVisible,
  availableBounds,
  placeMenu,
  type MenuSide,
  type RectBounds,
} from "./menu-placement.js";
import "./controls-motion.css";

export interface CredentialActionProps {
  text?: string | null;
}

export interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  children?: React.ReactNode;
}

export interface MenuProps {
  label: string;
  children?: React.ReactNode;
  className?: string;
  onClose: () => void;
}

export interface DialogProps {
  title: string;
  children?: React.ReactNode;
  onClose: () => void;
  footer?: React.ReactNode;
}

export interface SelectOption {
  id: string;
  label?: string;
  icon?: string;
  description?: string;
  section?: string;
  system?: boolean;
  unavailable?: boolean;
}

export interface SelectAction {
  id: string;
  label: string;
  icon?: string;
  onSelect?: () => void;
}

export interface SelectMenuProps {
  label: string;
  value?: string | string[] | null;
  options: ReadonlyArray<SelectOption>;
  onSelect: (id: string) => void;
  onClose: () => void;
  open?: boolean;
  anchorRef?: React.RefObject<HTMLElement | null>;
  searchable?: boolean;
  multiple?: boolean;
  actions?: ReadonlyArray<SelectAction>;
  emptyText?: string;
}

interface SelectPopoverProps extends SelectMenuProps {
  open: boolean;
  onExited: () => void;
}

type SelectPopoverItem =
  | { key: string; option: SelectOption; action?: undefined }
  | { key: string; action: SelectAction; option?: undefined };

interface LatestPopoverState {
  onClose: () => void;
  onSelect: (id: string) => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
  open: boolean;
  query: string;
  positionHighlight?: (animate: boolean) => void;
}

// CredentialAction adds a one-click link to personal settings when an error
// was caused by a missing or rejected personal credential.
export function CredentialAction({ text }: CredentialActionProps): React.JSX.Element | null {
  const hint = credentialHint(text);
  if (!hint) return null;
  return (
    <span className="credential-action">
      <button type="button" onClick={() => openCredentialSettings(hint.field)}>
        <HarnessIcon name="key" size={13} />
        去配置 {hint.label}
      </button>
      {hint.owner ? <small>需由责任人本人在个人配置中配置</small> : null}
    </span>
  );
}
export function IconButton({
  label,
  children,
  onClick,
  className = "",
  ...props
}: IconButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={`icon-button ${className}`.trim()}
      title={label}
      aria-label={label}
      onClick={onClick}
      {...props}
    >
      {children}
    </button>
  );
}
export function Menu({
  label,
  children,
  className = "",
  onClose,
}: MenuProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    function click(e: PointerEvent): void {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target))
        onClose();
    }
    function key(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        e.stopPropagation();
        ref.current?.parentElement?.querySelector<HTMLButtonElement>("button")?.focus();
        onClose();
      }
      if (
        ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) &&
        ref.current?.contains(document.activeElement)
      ) {
        const items = [
          ...ref.current.querySelectorAll<HTMLButtonElement>(
            "button[role^=menuitem]:not(:disabled)",
          ),
        ];
        if (!items.length) return;
        const index = document.activeElement instanceof HTMLButtonElement
          ? items.indexOf(document.activeElement)
          : -1;
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length;
        e.preventDefault();
        items[next].focus();
      }
    }
    document.addEventListener("pointerdown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", click);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      className={`menu ${className}`}
      role="menu"
      aria-label={label}
    >
      {children}
    </div>
  );
}
export function Dialog({
  title,
  children,
  onClose,
  footer = null,
}: DialogProps): React.JSX.Element {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (
      ref.current?.querySelector<HTMLElement>("input,textarea,select") || ref.current
    )?.focus();
    const key = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const focusable = [
          ...(ref.current?.querySelectorAll<HTMLElement>(
            "button,input,select,textarea,a[href]",
          ) || []),
        ].filter((x) => !("disabled" in x && (x as HTMLButtonElement).disabled));
        if (!focusable.length) {
          e.preventDefault();
          return;
        }
        const first = focusable[0],
          last = focusable.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      previous?.focus?.();
    };
  }, []);
  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <section
        className="dialog"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <header>
          <h2>{title}</h2>
          <IconButton label="关闭" onClick={onClose}>
            <HarnessIcon name="close" size={18} />
          </IconButton>
        </header>
        {children}
        {footer ? <footer>{footer}</footer> : null}
      </section>
    </div>
  );
}
const prefersReducedMotion = (): boolean =>
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function Highlighted({ text = "", query }: { text?: string; query: string }): React.ReactNode {
  const index = query ? text.toLowerCase().indexOf(query) : -1;
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  );
}

function clippingRects(node: HTMLElement): RectBounds[] {
  const rects: RectBounds[] = [];
  for (
    let el = node.parentElement;
    el && el !== document.body && el !== document.documentElement;
    el = el.parentElement
  ) {
    if (/auto|scroll|hidden|clip/.test(getComputedStyle(el).overflowY))
      rects.push(el.getBoundingClientRect());
  }
  return rects;
}

function visibleViewport(): RectBounds {
  const v = window.visualViewport;
  const top = v?.offsetTop ?? 0;
  const left = v?.offsetLeft ?? 0;
  return {
    top,
    left,
    bottom: top + (v?.height ?? window.innerHeight),
    right: left + (v?.width ?? window.innerWidth),
  };
}

/**
 * Searchable single-select popover. It is portaled and fixed-positioned so
 * containers with `container-type` or overflow clipping cannot trap it, and it
 * stays mounted while `open` flips to false to play the closing transition.
 */
export function SelectMenu(props: SelectMenuProps): React.JSX.Element | null {
  const { open = true } = props;
  const [present, setPresent] = React.useState<boolean>(open);
  if (open && !present) setPresent(true);
  if (!present) return null;
  return (
    <SelectPopover {...props} open={open} onExited={() => setPresent(false)} />
  );
}

function SelectPopover({
  label,
  value,
  options,
  onSelect,
  onClose,
  open,
  onExited,
  anchorRef,
  searchable = false,
  multiple = false,
  actions = [],
  emptyText = "没有匹配的选项",
}: SelectPopoverProps): React.JSX.Element {
  const id = React.useId();
  const root = useRef<HTMLDivElement | null>(null);
  const search = useRef<HTMLElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const highlight = useRef<HTMLSpanElement | null>(null);
  const rows = useRef<Array<HTMLButtonElement | null>>([]);
  const side = useRef<MenuSide | null>(null);
  const slide = useRef<boolean>(false);
  const reveal = useRef<boolean>(true);
  const applied = useRef<string>("");
  const frame = useRef<number>(0);
  const closing = useRef<Animation | null>(null);
  const [query, setQuery] = React.useState<string>("");
  const needle = query.trim().toLowerCase();
  const visible = options.filter(
    (o) => !needle || `${o.label} ${o.id}`.toLowerCase().includes(needle),
  );
  const items: SelectPopoverItem[] = [
    ...visible.map((option) => ({ key: `o:${option.id}`, option })),
    ...actions.map((action) => ({ key: `a:${action.id}`, action })),
  ];
  const isSelected = (option: SelectOption): boolean =>
    multiple
      ? Array.isArray(value) && value.includes(option.id)
      : option.id === value;
  const [active, setActive] = React.useState<number>(() =>
    Math.max(
      0,
      visible.findIndex(isSelected),
    ),
  );
  const current = Math.min(active, items.length - 1);
  rows.current.length = items.length;
  const latest = useRef<LatestPopoverState>({
    onClose,
    onSelect,
    anchorRef,
    open,
    query: needle,
  });
  latest.current = { onClose, onSelect, anchorRef, open, query: needle };

  const dismiss = (restoreFocus: boolean): void => {
    latest.current.onClose();
    if (restoreFocus) anchorRef?.current?.focus({ preventScroll: true });
  };
  const choose = (item: SelectPopoverItem | undefined): void => {
    if (!item || !open) return;
    if (item.action) {
      onClose();
      item.action.onSelect?.();
      return;
    }
    if (item.option) {
      onSelect(item.option.id);
      if (!multiple) onClose();
    }
  };
  const moveTo = (index: number): void => {
    if (!items.length) return;
    slide.current = true;
    reveal.current = true;
    setActive((index + items.length) % items.length);
  };

  const positionHighlight = React.useCallback(
    (animate: boolean): void => {
      const hl = highlight.current;
      const row = rows.current[current];
      if (!hl || !body.current) return;
      let next = "hidden";
      let top = 0;
      let bottom = 0;
      let box: DOMRect;
      if (row) {
        box = body.current.getBoundingClientRect();
        const rect = row.getBoundingClientRect();
        top = rect.top;
        bottom = rect.bottom;
        if (list.current?.contains(row)) {
          const clip = list.current.getBoundingClientRect();
          top = Math.max(top, clip.top);
          bottom = Math.min(bottom, clip.bottom);
        }
        if (bottom > top)
          next = `${top - box.top}|${bottom - top}|${rect.left - box.left}|${rect.width}`;
      }
      if (next === applied.current) return;
      applied.current = next;
      hl.style.setProperty(
        "--highlight-duration",
        animate && !prefersReducedMotion() ? "190ms" : "0ms",
      );
      if (next === "hidden") {
        hl.style.opacity = "0";
        return;
      }
      const [y, height, x, width] = next.split("|");
      hl.style.transform = `translateY(${y}px)`;
      hl.style.height = `${height}px`;
      hl.style.left = `${x}px`;
      hl.style.width = `${width}px`;
      hl.style.opacity = "1";
    },
    [current],
  );
  latest.current.positionHighlight = positionHighlight;

  const place = React.useCallback((keepSide: boolean, instant: boolean): void => {
    const el = root.current;
    const anchor = latest.current.anchorRef?.current;
    const bodyEl = body.current;
    const listEl = list.current;
    if (!el || !anchor || !bodyEl || !listEl || !latest.current.open) return;
    const bounds = availableBounds(visibleViewport(), clippingRects(anchor));
    const rect = anchor.getBoundingClientRect();
    if (!anchorVisible(rect, bounds)) {
      latest.current.onClose();
      return;
    }
    const pad = getComputedStyle(bodyEl);
    const lastChild =
      bodyEl.lastElementChild instanceof HTMLElement ? bodyEl.lastElementChild : null;
    const natural =
      el.offsetHeight -
      el.clientHeight +
      (search.current?.offsetHeight ?? 0) +
      listEl.scrollHeight +
      (lastChild && lastChild !== listEl ? lastChild.offsetHeight : 0) +
      parseFloat(pad.paddingTop) +
      parseFloat(pad.paddingBottom);
    const p = placeMenu(
      rect,
      bounds,
      natural,
      MENU_WIDTH,
      keepSide ? side.current : null,
    );
    side.current = p.side;
    if (instant) el.classList.add("is-instant");
    el.dataset.side = p.side;
    Object.assign(el.style, {
      top: `${p.top}px`,
      left: `${p.left}px`,
      width: `${p.width}px`,
      height: `${p.height}px`,
    });
    if (instant) {
      el.getBoundingClientRect();
      el.classList.remove("is-instant");
    }
  }, []);

  React.useLayoutEffect(() => {
    place(false, true);
    const el = root.current;
    if (searchable)
      search.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    else el?.focus({ preventScroll: true });
    if (el && !prefersReducedMotion())
      el.animate(
        [
          {
            opacity: 0,
            transform: `translateY(${side.current === "below" ? -5 : 5}px)`,
          },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
  }, [place, searchable]);

  const firstQuery = useRef<boolean>(true);
  React.useLayoutEffect(() => {
    if (firstQuery.current) {
      firstQuery.current = false;
      return;
    }
    place(true, false);
  }, [needle, items.length, place]);

  React.useLayoutEffect(() => {
    const row = rows.current[current];
    const scroller = list.current;
    if (reveal.current && row && scroller?.contains(row)) {
      const a = row.getBoundingClientRect();
      const l = scroller.getBoundingClientRect();
      if (a.top < l.top) scroller.scrollTop += a.top - l.top - 4;
      else if (a.bottom > l.bottom)
        scroller.scrollTop += a.bottom - l.bottom + 4;
    }
    reveal.current = false;
    positionHighlight(slide.current);
    slide.current = false;
  });

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (open) {
      closing.current?.cancel();
      closing.current = null;
      el.style.pointerEvents = "";
      return;
    }
    el.style.pointerEvents = "none";
    if (prefersReducedMotion()) {
      onExited();
      return;
    }
    const animation = el.animate(
      [
        { opacity: 1, transform: "translateY(0)" },
        {
          opacity: 0,
          transform: `translateY(${side.current === "below" ? -5 : 5}px)`,
        },
      ],
      { duration: 130, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
    );
    animation.onfinish = onExited;
    closing.current = animation;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const schedule = (event?: Event): void => {
      if (
        event?.type === "scroll" &&
        event.target instanceof Node &&
        root.current?.contains(event.target)
      )
        return;
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        place(!!latest.current.query, true);
        latest.current.positionHighlight?.(false);
      });
    };
    const pointer = (event: PointerEvent): void => {
      const anchor = latest.current.anchorRef?.current;
      if (
        event.target instanceof Node &&
        (root.current?.contains(event.target) || anchor?.contains(event.target))
      )
        return;
      latest.current.onClose();
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      dismiss(true);
    };
    const viewport = window.visualViewport;
    const observer = new ResizeObserver(() => schedule());
    const anchor = latest.current.anchorRef?.current;
    if (anchor) {
      observer.observe(anchor);
      if (anchor.parentElement) observer.observe(anchor.parentElement);
    }
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame.current);
      observer.disconnect();
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
    };
  }, [open, place]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveTo(current + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      moveTo(event.key === "Home" ? 0 : items.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(items[current]);
    } else if (event.key === "Tab") {
      onClose();
    }
  };

  const rowId = (index: number): string => `${id}-row-${index}`;
  const renderRow = (item: SelectPopoverItem, index: number): React.JSX.Element => {
    const { option, action } = item;
    const selected = !!option && !!isSelected(option);
    const icon = option ? option.icon : action?.icon;
    return (
      <button
        type="button"
        role="option"
        id={rowId(index)}
        key={item.key}
        ref={(el) => {
          rows.current[index] = el;
        }}
        tabIndex={-1}
        aria-selected={selected}
        className={`menu-option${option?.unavailable ? " is-unavailable" : ""}${index === current ? " is-active" : ""}`}
        onMouseDown={(e) => e.preventDefault()}
        onPointerMove={() => {
          if (index === current) return;
          slide.current = true;
          setActive(index);
        }}
        onClick={() => choose(item)}
      >
        {icon ? <HarnessIcon name={icon} size={15} /> : null}
        <span
          className="menu-option-label"
          data-i18n-skip={option && !option.system ? "" : undefined}
        >
          {option ? (
            <Highlighted text={option.label} query={needle} />
          ) : (
            action?.label
          )}
        </span>
        {option?.description ? (
          <small title={option.description}>{option.description}</small>
        ) : null}
        {selected ? (
          <HarnessIcon
            name="check"
            size={15}
            className="menu-option-check"
            interactive={false}
          />
        ) : null}
      </button>
    );
  };

  const listId = `${id}-list`;
  const container = anchorRef?.current?.closest(".chat-shell") || document.body;
  return createPortal(
    <div
      ref={root}
      className="select-menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {searchable ? (
        <label className="menu-search" ref={(el) => { search.current = el; }}>
          <HarnessIcon name="search" size={15} interactive={false} />
          <input
            placeholder={`搜索${label}`}
            value={query}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={items.length ? rowId(current) : undefined}
            onChange={(e) => {
              setQuery(e.target.value);
              slide.current = true;
              reveal.current = true;
              setActive(0);
              if (list.current) list.current.scrollTop = 0;
            }}
          />
        </label>
      ) : (
        <div className="menu-label" ref={(el) => { search.current = el; }}>
          {label}
        </div>
      )}
      <div
        className="select-body"
        ref={body}
        role="listbox"
        aria-multiselectable={multiple || undefined}
        id={listId}
        aria-label={label}
      >
        <span className="select-highlight" ref={highlight} aria-hidden="true" />
        <div
          className="select-scroll"
          ref={list}
          role="group"
          onScroll={() => positionHighlight(false)}
        >
          {visible.length ? (
            items.slice(0, visible.length).flatMap((item, index) => {
              const section = item.option?.section;
              if (!section || section === visible[index - 1]?.section)
                return [renderRow(item, index)];
              return [
                index > 0 ? (
                  <div
                    className="menu-separator"
                    role="separator"
                    key={`sep:${section}`}
                  />
                ) : null,
                <div
                  className="menu-section-label"
                  role="presentation"
                  key={`s:${section}`}
                >
                  {section}
                </div>,
                renderRow(item, index),
              ];
            })
          ) : (
            <div className="menu-empty" role="presentation">
              {emptyText}
            </div>
          )}
        </div>
        {actions.length ? (
          <div className="select-actions" role="group">
            <div className="menu-separator" role="separator" />
            {items
              .slice(visible.length)
              .map((item, i) => renderRow(item, visible.length + i))}
          </div>
        ) : null}
      </div>
    </div>,
    container,
  );
}
