// SVG definitions and motion adapted from Harness UI (MIT).
// Harness UI upstream commit da2e476895331ef4afee30878af0fb3fb1c73131 (MIT, see HARNESS-UI-LICENSE.txt)
// The static SVG markup below is trusted upstream artwork; see HARNESS-UI-LICENSE.txt.
import React, { useEffect, useRef, useState, type SVGProps } from "react";
import definitions from "./harness-icon-definitions.json";
import "./harness-icons.css";

interface HarnessIconDefinition {
  duration: number;
  viewBox: string;
  filled?: boolean;
  strokeWidth?: number;
  body: string;
}

export type HarnessIconMotion = "idle" | "busy" | "once";

export interface HarnessIconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name?: string;
  size?: number | string;
  motion?: HarnessIconMotion;
  motionKey?: string | number;
  interactive?: boolean;
  disabled?: boolean;
  className?: string;
}

const iconDefinitions = definitions as Record<string, HarnessIconDefinition>;

export const HARNESS_ICON_NAMES = Object.freeze(Object.keys(iconDefinitions));

const hostSelector =
  '[data-icon-motion-host], button, a[href], summary, [role="button"], [role="tab"], [tabindex]:not([tabindex="-1"])';

/** Harness glyphs respond to hover, keyboard focus and pointer/keyboard activation. */
export default function HarnessIcon({
  name = "sparkles",
  size = 20,
  motion = "idle",
  motionKey,
  interactive = true,
  disabled = false,
  className = "",
  ...svgProps
}: HarnessIconProps): React.JSX.Element {
  const element = useRef<SVGSVGElement | null>(null);
  const [state, setState] = useState<HarnessIconMotion>("idle");
  const iconName = Object.hasOwn(iconDefinitions, name) ? name : "sparkles";
  const definition = iconDefinitions[iconName];
  const ariaHidden =
    svgProps["aria-hidden"] ??
    !(svgProps["aria-label"] || svgProps["aria-labelledby"]);

  useEffect(() => {
    const node = element.current;
    if (!node) return undefined;
    const host = node.closest(hostSelector) || node;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    let frame: number | undefined;
    let active = true;
    let hovered = false;
    const isDisabled = (): boolean =>
      disabled ||
      !!node.closest(
        '[disabled], [aria-disabled="true"], [aria-readonly="true"], [inert]',
      );
    const clear = (): void => {
      window.clearTimeout(timer);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
    const reset = (): void => {
      clear();
      if (active)
        setState(
          motion === "busy" && !media.matches && !isDisabled()
            ? "busy"
            : "idle",
        );
    };
    const play = (): void => {
      if (!active || media.matches || isDisabled() || motion === "busy") return;
      clear();
      setState("idle");
      frame = window.requestAnimationFrame(() => {
        if (!active || media.matches || isDisabled()) return;
        // Commit an idle frame so repeated interactions restart the SVG keyframes.
        node.getBoundingClientRect();
        setState("once");
        timer = window.setTimeout(reset, definition.duration + 360);
      });
    };
    const onPointerEnter = (event: Event): void => {
      if ((event as PointerEvent).pointerType === "touch") return;
      hovered = true;
      if (interactive) play();
    };
    const onPointerLeave = (): void => {
      hovered = false;
    };
    const onPointerDown = (event: Event): void => {
      if (interactive && (event as PointerEvent).button === 0) play();
    };
    const onKeyDown = (event: Event): void => {
      const ke = event as KeyboardEvent;
      if (
        interactive &&
        !ke.repeat &&
        (ke.key === "Enter" || ke.key === " ")
      )
        play();
    };
    const onFocus = (event: Event): void => {
      if (
        interactive &&
        !hovered &&
        event.target instanceof Element &&
        event.target.matches(":focus-visible")
      )
        play();
    };

    host.addEventListener("pointerenter", onPointerEnter);
    host.addEventListener("pointerleave", onPointerLeave);
    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("keydown", onKeyDown);
    host.addEventListener("focusin", onFocus);
    media.addEventListener("change", reset);
    // A native disabled/inert host can change without changing this icon's props.
    const observer = new MutationObserver(reset);
    for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement)
      observer.observe(ancestor, {
        attributes: true,
        attributeFilter: [
          "disabled",
          "aria-disabled",
          "aria-readonly",
          "inert",
        ],
      });
    reset();
    if (motion === "once") play();
    return () => {
      active = false;
      clear();
      observer.disconnect();
      host.removeEventListener("pointerenter", onPointerEnter);
      host.removeEventListener("pointerleave", onPointerLeave);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("keydown", onKeyDown);
      host.removeEventListener("focusin", onFocus);
      media.removeEventListener("change", reset);
    };
  }, [iconName, definition.duration, motion, motionKey, interactive, disabled]);

  return (
    <svg
      {...svgProps}
      ref={element}
      className={`agent-icon harness-icon ${className}`.trim()}
      aria-hidden={ariaHidden}
      role={svgProps.role || (!ariaHidden ? "img" : undefined)}
      focusable="false"
      data-icon={iconName}
      data-icon-motion={state}
      data-icon-disabled={disabled || undefined}
      width={size}
      height={size}
      viewBox={definition.viewBox}
      fill={definition.filled ? "currentColor" : "none"}
      stroke={definition.strokeWidth ? "currentColor" : "none"}
      strokeWidth={svgProps.strokeWidth ?? definition.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: definition.body }}
    />
  );
}
