(function () {
  var base = window.__AGENTFLOW_PREVIEW_BACKEND__;
  if (!base) return;
  var dest: URL;
  try {
    dest = new URL(base);
  } catch (_e) {
    return;
  }
  if (dest.protocol !== "http:" && dest.protocol !== "https:") return;
  var prefix = __AF_PREFIX__;
  function isPreviewAsset(u: URL): boolean {
    if (u.origin !== location.origin) return false;
    if (!prefix) return true;
    return u.pathname === prefix || u.pathname.indexOf(prefix + "/") === 0;
  }
  function retarget(href: string): string;
  function retarget(href: string | URL): string | URL;
  function retarget(href: string | URL): string | URL {
    if (href == null || href === "") return href;
    var u: URL;
    try {
      u = new URL(String(href), location.href);
    } catch (_e) {
      return href;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "ws:" && u.protocol !== "wss:") {
      return href;
    }
    if (isPreviewAsset(u)) return href;
    var out = new URL(u.href);
    if (u.protocol === "ws:" || u.protocol === "wss:") {
      out.protocol = dest.protocol === "https:" ? "wss:" : "ws:";
    } else {
      out.protocol = dest.protocol;
    }
    out.host = dest.host;
    return out.href;
  }
  var ofetch = window.fetch;
  if (ofetch) {
    window.fetch = function (this: Window, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      try {
        if (typeof Request !== "undefined" && Request.prototype && input instanceof Request) {
          var next = retarget(input.url);
          if (next !== input.url) input = new Request(next, input);
        } else if (input != null) {
          input = retarget(input as string | URL);
        }
      } catch (_e) {}
      return ofetch.call(this, input, init);
    };
  }
  var oxhr = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, _m: string, u: string | URL): void {
    if (arguments.length > 1 && u != null) {
      try {
        arguments[1] = retarget(u);
      } catch (_e) {}
    }
    return oxhr.apply(this, arguments as unknown as Parameters<typeof oxhr>);
  } as typeof oxhr;
  if (navigator.sendBeacon) {
    var obeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (u: string | URL, d?: BodyInit | null): boolean {
      return obeacon(retarget(u), d);
    };
  }
  if (window.EventSource) {
    var ES = window.EventSource;
    var PatchedES = function (u: string | URL, o?: EventSourceInit): EventSource {
      return new ES(retarget(u), o);
    } as unknown as {
      new (url: string | URL, eventSourceInitDict?: EventSourceInit): EventSource;
      prototype: EventSource;
      readonly CONNECTING: 0;
      readonly OPEN: 1;
      readonly CLOSED: 2;
    };
    PatchedES.prototype = ES.prototype;
    Object.defineProperties(PatchedES, {
      CONNECTING: { value: ES.CONNECTING },
      OPEN: { value: ES.OPEN },
      CLOSED: { value: ES.CLOSED },
    });
    window.EventSource = PatchedES;
  }
  if (window.WebSocket) {
    var WS = window.WebSocket;
    var PatchedWS = function (u: string | URL, p?: string | string[]): WebSocket {
      return p === undefined ? new WS(retarget(u)) : new WS(retarget(u), p);
    } as unknown as typeof WebSocket;
    PatchedWS.prototype = WS.prototype;
    Object.defineProperties(PatchedWS, {
      CONNECTING: { value: WS.CONNECTING },
      OPEN: { value: WS.OPEN },
      CLOSING: { value: WS.CLOSING },
      CLOSED: { value: WS.CLOSED },
    });
    window.WebSocket = PatchedWS;
  }
})();
