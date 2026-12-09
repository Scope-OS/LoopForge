import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type PanelPhase = "open" | "closed" | "entering" | "closing";

export interface PanelPresence {
  mounted: boolean;
  phase: PanelPhase;
  animating: boolean;
}

/** Keep a closing pane mounted until its 220ms CSS transition has finished. */
export function usePanelPresence(open: boolean, duration = 240): PanelPresence {
  const [reduced, setReduced] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [presence, setPresence] = useState<PanelPresence>({
    mounted: open,
    phase: open ? "open" : "closed",
    animating: false,
  });
  const current = useRef(presence);
  current.current = presence;

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const change = (): void => setReduced(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  useLayoutEffect(() => {
    let firstFrame: number | undefined;
    let secondFrame: number | undefined;
    let timer: number | undefined;
    if (reduced) {
      setPresence({ mounted: open, phase: open ? "open" : "closed", animating: false });
      return undefined;
    }
    const settle = (): void => {
      timer = window.setTimeout(() => {
        setPresence({ mounted: open, phase: open ? "open" : "closed", animating: false });
      }, duration);
    };
    if (open) {
      if (!current.current.mounted) {
        setPresence({ mounted: true, phase: "entering", animating: true });
        // Paint the zero-width starting frame before expanding the grid track.
        firstFrame = requestAnimationFrame(() => {
          secondFrame = requestAnimationFrame(() => {
            setPresence({ mounted: true, phase: "open", animating: true });
            settle();
          });
        });
      } else if (current.current.phase === "closing") {
        // Reverse the active CSS transition from its current interpolated width.
        setPresence({ mounted: true, phase: "open", animating: true });
        settle();
      }
    } else if (current.current.mounted) {
      setPresence({ mounted: true, phase: "closing", animating: true });
      settle();
    }
    return () => {
      if (firstFrame !== undefined) cancelAnimationFrame(firstFrame);
      if (secondFrame !== undefined) cancelAnimationFrame(secondFrame);
      clearTimeout(timer);
    };
  }, [open, duration, reduced]);

  return presence;
}
