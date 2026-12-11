import React, { useLayoutEffect, useRef, type ElementType, type HTMLAttributes, type ReactNode } from "react";
import "../../web/app/sliding-tabs.js";
import type { AgentFlowSlidingTabsController } from "./types/web-globals.js";

export interface SlidingTabsProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  className?: string;
  activeSelector?: string;
  children?: ReactNode;
}

/** Share the Harness indicator and keyboard behavior with the native UI. */
export default function SlidingTabs({
  as: Element = "div",
  className = "",
  activeSelector,
  children,
  ...props
}: SlidingTabsProps): React.JSX.Element {
  const root = useRef<HTMLElement | null>(null);
  const controller = useRef<AgentFlowSlidingTabsController | null>(null);
  useLayoutEffect(() => {
    const mounted = window.AgentFlowSlidingTabs.mount(root.current, {
      activeSelector,
    });
    controller.current = mounted;
    return () => {
      mounted.dispose();
      controller.current = null;
    };
  }, [activeSelector]);
  useLayoutEffect(() => {
    controller.current?.refresh();
  });

  return (
    <Element
      {...props}
      ref={root}
      className={`sliding-tabs ${className}`.trim()}
      data-sliding-tabs=""
      role="tablist"
      aria-orientation="horizontal"
    >
      <span
        className="sliding-tabs-indicator"
        data-sliding-indicator=""
        aria-hidden="true"
      />
      {children}
    </Element>
  );
}
