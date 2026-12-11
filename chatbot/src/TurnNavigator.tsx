import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { tickProximity, type ConversationTurn } from "./turn-navigator.js";
import { usePanelPresence } from "./usePanelPresence.js";
import "./turn-navigator.css";

const HOVER_OPEN_DELAY = 45;
const HOVER_CLOSE_DELAY = 140;
const POST_JUMP_COOLDOWN = 280;

export interface TurnJumpOptions {
  fromKeyboard: boolean;
}

export interface TurnNavigatorProps {
  turns?: ConversationTurn[];
  activeIndex?: number;
  onJump?: (turn: ConversationTurn, index: number, options: TurnJumpOptions) => void;
}

function clampTurnIndex(index: number, length: number): number {
  if (!length) return -1;
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(length - 1, index);
}

export default function TurnNavigator({
  turns = [],
  activeIndex = -1,
  onJump,
}: TurnNavigatorProps): React.JSX.Element | null {
  const count = turns.length;
  const resolvedActive = clampTurnIndex(
    activeIndex >= 0 ? activeIndex : count - 1,
    count,
  );
  const [open, setOpen] = useState<boolean>(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const presence = usePanelPresence(open, 180);

  const navRef = useRef<HTMLElement | null>(null);
  const railRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const suppressHoverUntilRef = useRef<number>(0);
  const lastPointerTypeRef = useRef<string>("mouse");
  const focusListOnOpenRef = useRef<boolean>(false);
  const popoverId = `turn-nav-popover-${useId().replaceAll(":", "")}`;

  const clearTimers = useCallback((): void => {
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const previewIndex =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < count
      ? hoveredIndex
      : resolvedActive;
  const focalIndex = open ? previewIndex : resolvedActive;
  const previewTurn = turns[previewIndex] || turns[resolvedActive] || null;

  const scrollRowIntoList = useCallback((index: number, { center = false }: { center?: boolean } = {}): void => {
    const list = listRef.current;
    if (!list || index < 0) return;
    const item = list.querySelector<HTMLElement>(`[data-turn-nav-item="${index}"]`);
    if (!item) return;
    const itemTop = item.offsetTop;
    const itemHeight = item.offsetHeight;
    const viewTop = list.scrollTop;
    const viewHeight = list.clientHeight;
    if (!viewHeight) return;
    if (center) {
      list.scrollTop = Math.max(0, itemTop - (viewHeight - itemHeight) / 2);
      return;
    }
    const padding = 6;
    if (itemTop - padding < viewTop) {
      list.scrollTop = Math.max(0, itemTop - padding);
    } else if (itemTop + itemHeight + padding > viewTop + viewHeight) {
      list.scrollTop = itemTop + itemHeight + padding - viewHeight;
    }
  }, []);

  useLayoutEffect(() => {
    if (!open || !presence.mounted) return;
    scrollRowIntoList(resolvedActive, { center: true });
  }, [open, presence.mounted, resolvedActive, scrollRowIntoList]);

  useEffect(() => {
    if (!open || !focusListOnOpenRef.current) return;
    focusListOnOpenRef.current = false;
    const targetIndex = clampTurnIndex(
      hoveredIndex ?? resolvedActive,
      count,
    );
    const frame = requestAnimationFrame(() => {
      const btn = listRef.current?.querySelector<HTMLButtonElement>(
        `[data-turn-nav-item="${targetIndex}"]`,
      );
      btn?.focus({ preventScroll: true });
      scrollRowIntoList(targetIndex, { center: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, hoveredIndex, resolvedActive, count, scrollRowIntoList]);

  useEffect(() => {
    if (!open || hoveredIndex === null) return;
    scrollRowIntoList(hoveredIndex);
  }, [open, hoveredIndex, scrollRowIntoList]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || rail.scrollHeight <= rail.clientHeight || focalIndex < 0) return;
    const tick = rail.querySelector<HTMLElement>(`[data-turn-index="${focalIndex}"]`);
    if (!tick) return;
    const top = tick.offsetTop;
    const height = tick.offsetHeight;
    if (top - 12 < rail.scrollTop) {
      rail.scrollTop = Math.max(0, top - 12);
    } else if (top + height + 12 > rail.scrollTop + rail.clientHeight) {
      rail.scrollTop = top + height + 12 - rail.clientHeight;
    }
  }, [focalIndex, count]);

  useEffect(() => {
    if (!open) {
      setHoveredIndex(null);
      return;
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && !navRef.current?.contains(event.target)) {
        clearTimers();
        setOpen(false);
      }
    };
    const onWindowBlur = (): void => {
      clearTimers();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [open, clearTimers]);

  const nearestTickFromEvent = useCallback(
    (event: { target: EventTarget | null; clientY?: number }): number | null => {
      const targetEl = event.target instanceof Element ? event.target : null;
      const direct = targetEl?.closest<HTMLElement>("[data-turn-index]");
      if (direct) {
        const parsed = Number(direct.dataset.turnIndex);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed < count) {
          return parsed;
        }
      }
      const ticks = railRef.current?.querySelectorAll<HTMLElement>("[data-turn-index]");
      if (!ticks?.length || typeof event.clientY !== "number" || !Number.isFinite(event.clientY)) return null;
      let bestIndex: number | null = null;
      let bestDistance = Infinity;
      ticks.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (!rect.height && !rect.top && !rect.bottom) return;
        const centerY = rect.top + rect.height / 2;
        const dist = Math.abs(event.clientY! - centerY);
        if (dist < bestDistance) {
          bestDistance = dist;
          bestIndex = Number(el.dataset.turnIndex);
        }
      });
      return bestIndex;
    },
    [count],
  );

  const scheduleOpen = useCallback(
    (initialIndex: number | null = null): void => {
      if (Date.now() < suppressHoverUntilRef.current) return;
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (initialIndex !== null) setHoveredIndex(initialIndex);
      if (open || openTimerRef.current) return;
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        setOpen(true);
      }, HOVER_OPEN_DELAY);
    },
    [open],
  );

  const scheduleClose = useCallback((): void => {
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, HOVER_CLOSE_DELAY);
  }, []);

  const cancelClose = useCallback((): void => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const triggerJump = useCallback(
    (index: number, { fromKeyboard = false }: { fromKeyboard?: boolean } = {}): void => {
      const turn = turns[index];
      if (!turn) return;
      clearTimers();
      suppressHoverUntilRef.current = Date.now() + POST_JUMP_COOLDOWN;
      setHoveredIndex(null);
      setOpen(false);
      onJump?.(turn, index, { fromKeyboard });
      if (fromKeyboard && popoverRef.current?.contains(document.activeElement)) {
        railRef.current?.focus({ preventScroll: true });
      }
    },
    [turns, clearTimers, onJump],
  );

  if (!count) return null;

  const handleRailPointerEnter = (event: React.PointerEvent<HTMLButtonElement>): void => {
    lastPointerTypeRef.current = event.pointerType || "mouse";
    if (event.pointerType === "touch") return;
    scheduleOpen(nearestTickFromEvent(event));
  };

  const handleRailPointerMove = (event: React.PointerEvent<HTMLButtonElement>): void => {
    lastPointerTypeRef.current = event.pointerType || "mouse";
    if (event.pointerType === "touch") return;
    const idx = nearestTickFromEvent(event);
    if (idx !== null) setHoveredIndex(idx);
    if (!open) scheduleOpen(idx);
    else cancelClose();
  };

  const handleRailPointerLeave = (event: React.PointerEvent<HTMLButtonElement>): void => {
    if (event.pointerType === "touch") return;
    scheduleClose();
  };

  const handleRailClick = (event: React.MouseEvent<HTMLButtonElement>): void => {
    const pointerType = lastPointerTypeRef.current;
    const idx = nearestTickFromEvent(event);
    if (!open) {
      clearTimers();
      if (idx !== null) setHoveredIndex(idx);
      if (event.detail === 0) focusListOnOpenRef.current = true;
      setOpen(true);
      return;
    }
    if (pointerType === "touch" || event.detail === 0) {
      clearTimers();
      setOpen(false);
      return;
    }
    if (idx !== null) {
      triggerJump(idx, { fromKeyboard: false });
      return;
    }
    clearTimers();
    setOpen(false);
  };

  const handleRailKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowRight" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.preventDefault();
      clearTimers();
      const startIndex =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? count - 1
            : resolvedActive;
      setHoveredIndex(startIndex);
      focusListOnOpenRef.current = true;
      setOpen(true);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      clearTimers();
      setOpen(false);
    }
  };

  const handlePopoverKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      clearTimers();
      setOpen(false);
      railRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-turn-nav-item]") || [])];
    if (!buttons.length) return;
    const currentIdx = document.activeElement instanceof HTMLButtonElement
      ? buttons.indexOf(document.activeElement)
      : -1;
    let nextIdx = 0;
    if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = buttons.length - 1;
    else if (event.key === "ArrowDown") {
      nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % buttons.length;
    } else if (event.key === "ArrowUp") {
      nextIdx = currentIdx < 0 ? buttons.length - 1 : (currentIdx - 1 + buttons.length) % buttons.length;
    }
    const target = buttons[nextIdx];
    const turnIdx = Number(target.dataset.turnNavItem);
    setHoveredIndex(turnIdx);
    target.focus({ preventScroll: true });
    scrollRowIntoList(turnIdx);
  };

  const previewBody = previewTurn?.replyPreview
    ? previewTurn.replyPreview
    : previewTurn?.replyPending
      ? "正在生成回复…"
      : "暂无回复";

  return (
    <nav className="turn-nav" aria-label="对话目录" ref={navRef}>
      <button
        ref={railRef}
        type="button"
        className={`turn-nav-rail-btn${open ? " is-open" : ""}`}
        aria-label="对话目录"
        aria-expanded={open}
        aria-controls={presence.mounted ? popoverId : undefined}
        onPointerDown={(event) => {
          lastPointerTypeRef.current = event.pointerType || "mouse";
        }}
        onPointerEnter={handleRailPointerEnter}
        onPointerMove={handleRailPointerMove}
        onPointerLeave={handleRailPointerLeave}
        onClick={handleRailClick}
        onKeyDown={handleRailKeyDown}
      >
        <span className="turn-nav-ticks" aria-hidden="true">
          {turns.map((turn, index) => (
            <span
              key={turn.id}
              data-turn-index={index}
              data-distance={tickProximity(index, focalIndex)}
              className={`turn-nav-tick${index === resolvedActive ? " is-active" : ""}${open && index === previewIndex ? " is-hovered" : ""}`}
            />
          ))}
        </span>
      </button>

      {presence.mounted ? (
        <div
          id={popoverId}
          ref={popoverRef}
          className="turn-nav-popover"
          data-phase={presence.phase}
          role="region"
          aria-label="对话目录列表"
          inert={!open}
          aria-hidden={!open || undefined}
          onPointerEnter={cancelClose}
          onPointerLeave={scheduleClose}
          onKeyDown={handlePopoverKeyDown}
        >
          <ol className="turn-nav-list" ref={listRef}>
            {turns.map((turn, index) => {
              const isCurrent = index === resolvedActive;
              const isPreview = index === previewIndex;
              return (
                <li key={turn.id} className="turn-nav-list-row">
                  <button
                    type="button"
                    data-turn-nav-item={index}
                    className={`turn-nav-item${isCurrent ? " is-current" : ""}${isPreview ? " is-preview" : ""}`}
                    aria-current={isCurrent ? "true" : undefined}
                    onPointerEnter={() => setHoveredIndex(index)}
                    onFocus={() => setHoveredIndex(index)}
                    onClick={(event) =>
                      triggerJump(index, { fromKeyboard: event.detail === 0 })
                    }
                  >
                    <span
                      className="turn-nav-item-text"
                      data-i18n-skip={turn.promptFallback ? undefined : ""}
                    >
                      {turn.promptText}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="turn-nav-preview">
            <p
              className={`turn-nav-preview-text${previewTurn?.replyPending || !previewTurn?.replyPreview ? " is-pending" : ""}`}
              data-i18n-skip={
                previewTurn?.replyPreview && !previewTurn?.replyFallback
                  ? ""
                  : undefined
              }
            >
              {previewBody}
            </p>
          </div>
        </div>
      ) : null}
    </nav>
  );
}
