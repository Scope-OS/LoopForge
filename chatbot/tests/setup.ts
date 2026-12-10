import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return true;
      },
    }),
  });
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.IntersectionObserver ??= class {
    readonly root: Element | Document | null = null;
    readonly rootMargin = "";
    readonly scrollMargin = "";
    readonly thresholds: readonly number[] = [];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  };
  globalThis.requestAnimationFrame ??= (callback: FrameRequestCallback): number =>
    window.setTimeout(() => callback(performance.now()), 0);
  globalThis.cancelAnimationFrame ??= clearTimeout;
  // Vitest 4 exposes Node's native Blob URL store, which returns a
  // non-deterministic blob:nodedata URL. Tests assert a stable object URL.
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => {};
  Element.prototype.animate ??= (() => ({
    cancel() {},
    finish() {},
    addEventListener() {},
  })) as unknown as Element["animate"];
}

const activeTimers = new Set<ReturnType<typeof setTimeout>>();
const nativeSetTimeout = globalThis.setTimeout.bind(globalThis);
const nativeClearTimeout = globalThis.clearTimeout.bind(globalThis);
if (typeof window !== "undefined") {
  globalThis.setTimeout = window.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id = nativeSetTimeout((...a: unknown[]) => {
      activeTimers.delete(id);
      if (typeof document !== "undefined" && typeof Element !== "undefined") {
        fn(...a);
      }
    }, ms, ...args);
    activeTimers.add(id);
    return id;
  }) as unknown as typeof globalThis.setTimeout;
  globalThis.clearTimeout = window.clearTimeout = ((id: ReturnType<typeof setTimeout> | number | undefined) => {
    if (id !== undefined) activeTimers.delete(id as ReturnType<typeof setTimeout>);
    return nativeClearTimeout(id);
  }) as typeof globalThis.clearTimeout;
  const nativeAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (!this.isConnected || !this.getAttribute("href")?.startsWith("#")) {
      return;
    }
    return nativeAnchorClick.call(this);
  };
  document.addEventListener(
    "click",
    (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (anchor && !anchor.getAttribute("href")?.startsWith("#")) {
        event.preventDefault();
      }
    },
    true,
  );
}

afterEach(() => {
  for (const id of activeTimers) nativeClearTimeout(id);
  activeTimers.clear();
  cleanup();
  if (typeof localStorage !== "undefined") localStorage.clear();
  if (typeof sessionStorage !== "undefined") sessionStorage.clear();
});
