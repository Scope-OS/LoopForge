// Small DOM stand-in for the Harness control tests (hui_*_test.js). It covers
// what the hui-* scripts touch: element tree + attributes, a simple selector
// engine (compound selectors, descendant combinator, comma lists, :not,
// :nth-of-type),
// capture/bubble events, microtask MutationObserver records, label/control
// association, a minimal innerHTML parser and manually advanced timers.
'use strict';
import fs = require('node:fs');
import vm = require('node:vm');

export interface FakeEventInit {
  bubbles?: boolean;
  cancelable?: boolean;
  button?: number;
  key?: string;
  relatedTarget?: unknown;
  [key: string]: unknown;
}

export interface FakeMutationRecord {
  type: 'childList' | 'attributes';
  target: FakeNode;
  addedNodes?: FakeNode[];
  removedNodes?: FakeNode[];
  attributeName?: string;
  oldValue?: string | null;
}

export interface FakeMutationObserverInit {
  childList?: boolean;
  attributes?: boolean;
  attributeFilter?: string[];
  subtree?: boolean;
}

export interface FakeListener {
  type: string;
  fn: (event: FakeEvent) => void;
  capture: boolean;
  once: boolean;
}

export interface FakeEvent {
  type: string;
  bubbles: boolean;
  target: FakeNode | null;
  currentTarget: FakeNode | null;
  defaultPrevented: boolean;
  _stop: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
  [key: string]: unknown;
}

export interface FakeClassList {
  add: (...names: string[]) => void;
  remove: (...names: string[]) => void;
  contains: (name: string) => boolean;
  toggle: (name: string, force?: boolean) => boolean;
}

export interface FakeRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface FakeNode {
  ownerDocument: FakeDocument | null;
  parentNode: FakeNode | null;
  childNodes: FakeNode[];
  listeners: FakeListener[];
  nodeType: number;
  localName?: string;
  readonly parentElement: FakeElement | null;
  readonly isConnected: boolean;
  readonly firstChild: FakeNode | null;
  readonly children: FakeElement[];
  readonly firstElementChild: FakeElement | null;
  textContent: string;
  insertBefore(node: FakeNode, ref: FakeNode | null): FakeNode;
  appendChild(node: FakeNode): FakeNode;
  append(...nodes: Array<FakeNode | string>): void;
  removeChild(node: FakeNode): FakeNode;
  remove(): void;
  after(node: FakeNode): void;
  replaceChildren(...nodes: FakeNode[]): void;
  contains(node: FakeNode | null): boolean;
  addEventListener(type: string, fn: ((event: FakeEvent) => void) | null | undefined, opts?: boolean | { capture?: boolean; once?: boolean }): void;
  removeEventListener(type: string, fn: ((event: FakeEvent) => void) | null | undefined, opts?: boolean | { capture?: boolean }): void;
  dispatchEvent(event: FakeEvent): boolean;
  _fire(event: FakeEvent, phase: 'capture' | 'target' | 'bubble'): void;
  _activate?(event: FakeEvent): void;
  closest?(selector: string): FakeElement | null;
}

export interface FakeElement extends FakeNode {
  tagName: string;
  localName: string;
  attrs: Map<string, string>;
  style: Record<string, string>;
  dataset: Record<string, string | undefined>;
  inert: boolean;
  tabIndex: number;
  offsetWidth: number;
  offsetHeight: number;
  rect: { left: number; top: number; width: number; height: number };
  classList: FakeClassList;
  className: string;
  innerHTML: string;
  id: string;
  type: string;
  name: string;
  min: string;
  max: string;
  accept: string;
  placeholder: string;
  role: string;
  htmlFor: string;
  hidden: boolean;
  disabled: boolean;
  multiple: boolean;
  required: boolean;
  readOnly: boolean;
  checked?: boolean;
  webkitdirectory: boolean;
  value?: string;
  _value?: string;
  files?: unknown[];
  options?: FakeElement[];
  selectedIndex?: number;
  open?: boolean;
  showModal?: () => void;
  close?: () => void;
  reset?: () => void;
  _classes(): string[];
  _setClasses(list: string[]): void;
  setAttribute(name: string, value: unknown): void;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  removeAttribute(name: string): void;
  matches(selector: string): boolean;
  closest(selector: string): FakeElement | null;
  querySelectorAll(selector: string): FakeElement[];
  querySelector(selector: string): FakeElement | null;
  getElementsByTagName(tag: string): FakeElement[];
  focus(): void;
  blur(): void;
  click(): void;
  select(): void;
  scrollIntoView(): void;
  getBoundingClientRect(): FakeRect;
  getClientRects(): FakeRect[];
  readonly scrollHeight: number;
  readonly labels: FakeElement[];
  readonly control: FakeElement | null | undefined;
  readonly form: FakeElement | null;
  [key: string]: unknown;
}

export interface FakeDocument extends FakeNode {
  nodeType: number;
  readyState: string;
  documentElement: FakeElement;
  head: FakeElement;
  body: FakeElement;
  activeElement: FakeElement;
  defaultView: FakeNode | null;
  focusVisible?: boolean;
  createElement(tag: string): FakeElement;
  createElementNS(ns: string | null, tag: string): FakeElement;
  createTextNode(text: string): FakeNode;
  createDocumentFragment(): FakeNode;
  getElementById(id: string): FakeElement | null;
  querySelectorAll(selector: string): FakeElement[];
  querySelector(selector: string): FakeElement | null;
}

export interface FakeWindow extends FakeNode {
  $: (selector: string) => FakeElement | null;
  $$: (selector: string) => FakeElement[];
  document: FakeDocument;
  window: FakeWindow;
  self: FakeWindow;
  innerWidth: number;
  innerHeight: number;
  lfT: (zh: string, en?: string) => string;
  [key: string]: unknown;
}

export interface FakeDOM {
  window: FakeWindow;
  document: FakeDocument;
  Event: new (type: string, init?: FakeEventInit) => FakeEvent;
  advance: (ms: number) => void;
  load: (file: string) => void;
  run: <T = Record<string, unknown>>(code: string, filename?: string) => T;
  html: (markup: string, parent?: FakeNode) => FakeNode | FakeNode[];
  event: (type: string, init?: FakeEventInit) => FakeEvent;
  settle: () => Promise<void>;
}

interface SelectorPart {
  compound: (el: FakeElement) => boolean;
  child: boolean;
}

type SelectorList = SelectorPart[][];

interface ObserverRecord {
  callback: (records: FakeMutationRecord[], obs: ObserverRecord) => void;
  targets: Set<FakeNode>;
  records: FakeMutationRecord[];
  options: FakeMutationObserverInit;
  active: boolean;
}

const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
const REFLECT: Record<string, string> = { id: 'id', type: 'type', name: 'name', min: 'min', max: 'max', accept: 'accept', placeholder: 'placeholder', role: 'role', htmlFor: 'for' };
const BOOLEAN: Record<string, string> = { hidden: 'hidden', disabled: 'disabled', multiple: 'multiple', required: 'required', readOnly: 'readonly', webkitdirectory: 'webkitdirectory' };

export function createDOM(): FakeDOM {
  const observers: ObserverRecord[] = [];
  let pending: ObserverRecord[] = [];
  let flushQueued = false;
  function queue(record: FakeMutationRecord): void {
    for (const obs of observers) {
      const o = obs.options;
      for (let n: FakeNode | null = record.target; n; n = n.parentNode) {
        if (obs.targets.has(n) && (n === record.target || o.subtree)) {
          if (record.type === 'childList' && !o.childList) break;
          if (record.type === 'attributes' && (!o.attributes || (o.attributeFilter && !o.attributeFilter.includes(record.attributeName || '')))) break;
          obs.records.push(record);
          if (!pending.includes(obs)) pending.push(obs);
          break;
        }
      }
    }
    if (pending.length && !flushQueued) {
      flushQueued = true;
      queueMicrotask(() => {
        flushQueued = false;
        const list = pending;
        pending = [];
        list.forEach(obs => { const records = obs.records; obs.records = []; if (records.length && obs.active) obs.callback(records, obs); });
      });
    }
  }

  class Event implements FakeEvent {
    type: string;
    bubbles: boolean;
    target: FakeNode | null;
    currentTarget: FakeNode | null;
    defaultPrevented: boolean;
    _stop: boolean;
    [key: string]: unknown;
    constructor(type: string, init: FakeEventInit = {}) {
      Object.assign(this, init);
      this.type = type;
      this.bubbles = !!init.bubbles;
      this.target = null;
      this.currentTarget = null;
      this.defaultPrevented = false;
      this._stop = false;
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this._stop = true; }
    stopImmediatePropagation() { this._stop = true; }
  }

  class Node implements FakeNode {
    ownerDocument: FakeDocument | null;
    parentNode: FakeNode | null;
    childNodes: FakeNode[];
    listeners: FakeListener[];
    nodeType = 0;
    localName?: string;
    _activate?(event: FakeEvent): void;
    constructor(doc: FakeDocument | null) {
      this.ownerDocument = doc;
      this.parentNode = null;
      this.childNodes = [];
      this.listeners = [];
    }
    get parentElement(): FakeElement | null { return this.parentNode && this.parentNode.nodeType === 1 ? (this.parentNode as FakeElement) : null; }
    get isConnected(): boolean {
      let n: FakeNode | null = this;
      while (n.parentNode) n = n.parentNode;
      return n === this.ownerDocument;
    }
    get firstChild(): FakeNode | null { return this.childNodes[0] || null; }
    get children(): FakeElement[] { return this.childNodes.filter((n): n is FakeElement => n.nodeType === 1); }
    get firstElementChild(): FakeElement | null { return this.children[0] || null; }
    get textContent(): string { return this.childNodes.map(n => n.textContent).join(''); }
    set textContent(v: string) { this.replaceChildren(); if (String(v ?? '') !== '') this.appendChild(this.ownerDocument!.createTextNode(String(v))); }
    _detach(node: FakeNode): void {
      const parent = node.parentNode;
      if (!parent) return;
      parent.childNodes.splice(parent.childNodes.indexOf(node), 1);
      node.parentNode = null;
      queue({ type: 'childList', target: parent, addedNodes: [], removedNodes: [node] });
    }
    insertBefore(node: FakeNode, ref: FakeNode | null): FakeNode {
      if (node.nodeType === 11) { [...node.childNodes].forEach(c => this.insertBefore(c, ref)); return node; }
      this._detach(node);
      const at = ref ? this.childNodes.indexOf(ref) : -1;
      if (at < 0) this.childNodes.push(node); else this.childNodes.splice(at, 0, node);
      node.parentNode = this;
      queue({ type: 'childList', target: this, addedNodes: [node], removedNodes: [] });
      return node;
    }
    appendChild(node: FakeNode): FakeNode { return this.insertBefore(node, null); }
    append(...nodes: Array<FakeNode | string>): void { nodes.forEach(n => this.appendChild(typeof n === 'string' ? this.ownerDocument!.createTextNode(n) : n)); }
    removeChild(node: FakeNode): FakeNode { this._detach(node); return node; }
    remove(): void { this._detach(this); }
    after(node: FakeNode): void {
      const parent = this.parentNode!;
      const next = parent.childNodes[parent.childNodes.indexOf(this) + 1] || null;
      parent.insertBefore(node, next);
    }
    replaceChildren(...nodes: FakeNode[]): void {
      [...this.childNodes].forEach(c => this._detach(c));
      nodes.forEach(n => this.appendChild(n));
    }
    contains(node: FakeNode | null): boolean {
      for (let n: FakeNode | null = node; n; n = n.parentNode) if (n === this) return true;
      return false;
    }
    addEventListener(type: string, fn: ((event: FakeEvent) => void) | null | undefined, opts?: boolean | { capture?: boolean; once?: boolean }): void {
      if (!fn) return;
      const capture = opts === true || !!(opts && opts.capture);
      if (this.listeners.some(l => l.type === type && l.fn === fn && l.capture === capture)) return;
      this.listeners.push({ type, fn, capture, once: !!(opts && typeof opts === 'object' && opts.once) });
    }
    removeEventListener(type: string, fn: ((event: FakeEvent) => void) | null | undefined, opts?: boolean | { capture?: boolean }): void {
      const capture = opts === true || !!(opts && opts.capture);
      this.listeners = this.listeners.filter(l => !(l.type === type && l.fn === fn && l.capture === capture));
    }
    _fire(event: FakeEvent, phase: 'capture' | 'target' | 'bubble'): void {
      for (const l of [...this.listeners]) {
        if (l.type !== event.type) continue;
        if (phase === 'capture' && !l.capture) continue;
        if (phase === 'bubble' && l.capture) continue;
        if (l.once) this.removeEventListener(l.type, l.fn, l.capture);
        event.currentTarget = this;
        l.fn.call(this, event);
      }
    }
    dispatchEvent(event: FakeEvent): boolean {
      event.target = this;
      const path: FakeNode[] = [];
      for (let n: FakeNode | null = this.parentNode; n; n = n.parentNode) path.push(n);
      if (this.isConnected && this.ownerDocument?.defaultView) path.push(this.ownerDocument.defaultView);
      for (let i = path.length - 1; i >= 0 && !event._stop; i--) path[i]._fire(event, 'capture');
      if (!event._stop) this._fire(event, 'target');
      for (let i = 0; i < path.length && event.bubbles && !event._stop; i++) path[i]._fire(event, 'bubble');
      if (!event.defaultPrevented && event.type === 'click') this._activate?.(event);
      return !event.defaultPrevented;
    }
  }

  class Text extends Node {
    data: string;
    constructor(doc: FakeDocument, text: string) { super(doc); this.nodeType = 3; this.data = String(text); }
    override get textContent(): string { return this.data; }
    override set textContent(v: string) { this.data = String(v); }
  }
  class Fragment extends Node {
    constructor(doc: FakeDocument) { super(doc); this.nodeType = 11; }
  }

  class Element extends Node implements FakeElement {
    tagName: string;
    override localName: string;
    attrs: Map<string, string>;
    style: Record<string, string>;
    dataset: Record<string, string | undefined>;
    inert: boolean;
    tabIndex: number;
    offsetWidth: number;
    offsetHeight: number;
    rect: { left: number; top: number; width: number; height: number };
    classList: FakeClassList;
    declare id: string;
    declare type: string;
    declare name: string;
    declare min: string;
    declare max: string;
    declare accept: string;
    declare placeholder: string;
    declare role: string;
    declare htmlFor: string;
    declare hidden: boolean;
    declare disabled: boolean;
    declare multiple: boolean;
    declare required: boolean;
    declare readOnly: boolean;
    declare webkitdirectory: boolean;
    checked?: boolean;
    [key: string]: unknown;
    constructor(doc: FakeDocument, tag: string) {
      super(doc);
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.localName = String(tag).toLowerCase();
      this.attrs = new Map();
      this.style = {};
      this.dataset = new Proxy<Record<string, string | undefined>>({}, {
        get: (_t, k) => this.getAttribute('data-' + kebab(String(k))) ?? undefined,
        set: (_t, k, v) => { this.setAttribute('data-' + kebab(String(k)), v); return true; },
        deleteProperty: (_t, k) => { this.removeAttribute('data-' + kebab(String(k))); return true; },
        has: (_t, k) => this.hasAttribute('data-' + kebab(String(k))),
      });
      this.inert = false;
      this.tabIndex = ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A'].includes(this.tagName) ? 0 : -1;
      this.offsetWidth = 120;
      this.offsetHeight = 28;
      this.rect = { left: 100, top: 100, width: 132, height: 34 };
      const el = this;
      this.classList = {
        add: (...names: string[]) => el._setClasses([...new Set([...el._classes(), ...names])]),
        remove: (...names: string[]) => el._setClasses(el._classes().filter(c => !names.includes(c))),
        contains: (name: string) => el._classes().includes(name),
        toggle: (name: string, force?: boolean) => {
          const on = force === undefined ? !el._classes().includes(name) : !!force;
          if (on) el.classList.add(name); else el.classList.remove(name);
          return on;
        },
      };
    }
    _classes(): string[] { return String(this.getAttribute('class') || '').split(/\s+/).filter(Boolean); }
    _setClasses(list: string[]): void { this.setAttribute('class', list.join(' ')); }
    get className(): string { return this.getAttribute('class') || ''; }
    set className(v: string) { this.setAttribute('class', v); }
    setAttribute(name: string, value: unknown): void {
      name = String(name).toLowerCase();
      const old = this.attrs.has(name) ? (this.attrs.get(name) ?? null) : null;
      this.attrs.set(name, String(value));
      queue({ type: 'attributes', target: this, attributeName: name, oldValue: old });
    }
    getAttribute(name: string): string | null {
      name = String(name).toLowerCase();
      return this.attrs.has(name) ? (this.attrs.get(name) ?? null) : null;
    }
    hasAttribute(name: string): boolean { return this.attrs.has(String(name).toLowerCase()); }
    removeAttribute(name: string): void {
      name = String(name).toLowerCase();
      if (!this.attrs.has(name)) return;
      const old = this.attrs.get(name) ?? null;
      this.attrs.delete(name);
      queue({ type: 'attributes', target: this, attributeName: name, oldValue: old });
    }
    matches(selector: string): boolean { return matchList(this, parseList(selector)); }
    closest(selector: string): FakeElement | null {
      const list = parseList(selector);
      for (let n: FakeNode | null = this; n && n.nodeType === 1; n = n.parentNode) if (matchList(n as FakeElement, list)) return n as FakeElement;
      return null;
    }
    querySelectorAll(selector: string): FakeElement[] {
      const list = parseList(selector);
      const out: FakeElement[] = [];
      const walk = (node: FakeNode) => node.children.forEach(c => { if (matchList(c, list)) out.push(c); walk(c); });
      walk(this);
      return out;
    }
    querySelector(selector: string): FakeElement | null { return this.querySelectorAll(selector)[0] || null; }
    getElementsByTagName(tag: string): FakeElement[] { return this.querySelectorAll(tag); }
    get innerHTML(): string { return ''; }
    set innerHTML(html: string) { this.replaceChildren(...parseHTML(this.ownerDocument!, html)); }
    focus(): void {
      const doc = this.ownerDocument!;
      if (this.disabled || !this.isConnected || doc.activeElement === this) return;
      const prev = doc.activeElement;
      doc.activeElement = this;
      if (prev && prev !== doc.body) prev.dispatchEvent(new Event('focusout', { bubbles: true, relatedTarget: this }));
      this.dispatchEvent(new Event('focusin', { bubbles: true, relatedTarget: prev }));
    }
    blur(): void { if (this.ownerDocument?.activeElement === this) this.ownerDocument.body.focus(); }
    click(): void { if (!this.disabled) this.dispatchEvent(new Event('click', { bubbles: true, button: 0 })); }
    select(): void {}
    scrollIntoView(): void {}
    getBoundingClientRect(): FakeRect {
      const r = this.rect;
      return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height };
    }
    getClientRects(): FakeRect[] { return this.isConnected && !this.hidden ? [this.getBoundingClientRect()] : []; }
    get scrollHeight(): number { return 200; }
    get labels(): FakeElement[] {
      const doc = this.ownerDocument!;
      const out: FakeElement[] = [];
      const wrap = this.parentNode?.closest?.('label');
      if (wrap) out.push(wrap);
      if (this.id) doc.querySelectorAll('label').forEach(l => { if (l.getAttribute('for') === this.id && !out.includes(l)) out.push(l); });
      return out;
    }
    get control(): FakeElement | null | undefined {
      if (this.tagName !== 'LABEL') return undefined;
      const id = this.getAttribute('for');
      if (id) return this.ownerDocument!.getElementById(id);
      return this.querySelector('input, select, textarea, button');
    }
    get form(): FakeElement | null { return this.closest('form'); }
    _activate(): void {
      if (this.tagName === 'LABEL') { const c = this.control; if (c && !c.contains(this)) c.focus(); }
      if (this.tagName === 'BUTTON' && this.type === 'reset') this.form?.reset?.();
    }
  }
  for (const [prop, attr] of Object.entries(REFLECT)) {
    Object.defineProperty(Element.prototype, prop, {
      configurable: true,
      get(this: FakeElement) { return this.getAttribute(attr) ?? ''; },
      set(this: FakeElement, v: unknown) { this.setAttribute(attr, v); },
    });
  }
  for (const [prop, attr] of Object.entries(BOOLEAN)) {
    Object.defineProperty(Element.prototype, prop, {
      configurable: true,
      get(this: FakeElement) { return this.hasAttribute(attr); },
      set(this: FakeElement, v: unknown) { if (v) this.setAttribute(attr, ''); else this.removeAttribute(attr); },
    });
  }

  class Input extends Element {
    _value: string;
    files: unknown[];
    constructor(doc: FakeDocument, tag: string) { super(doc, tag); this._value = ''; this.files = []; }
  }
  Object.defineProperty(Input.prototype, 'value', {
    configurable: true,
    get(this: Input) { return this._value; },
    set(this: Input, v: unknown) { this._value = v == null ? '' : String(v); },
  });

  class Option extends Element {
    get text(): string { return this.textContent; }
    get value(): string { return this.hasAttribute('value') ? (this.getAttribute('value') ?? '') : this.textContent; }
    set value(v: string) { this.setAttribute('value', v); }
    get label(): string { return this.getAttribute('label') || this.text; }
  }
  class OptGroup extends Element {
    get label(): string { return this.getAttribute('label') || ''; }
  }
  class Select extends Element {
    _index: number | null;
    constructor(doc: FakeDocument, tag: string) { super(doc, tag); this._index = null; }
    get options(): FakeElement[] { return this.querySelectorAll('option'); }
    get size(): number { return Number(this.getAttribute('size') || 0); }
  }
  Object.defineProperty(Select.prototype, 'selectedIndex', {
    configurable: true,
    get(this: Select) {
      const options = this.options;
      if (this._index != null && this._index < options.length) return this._index;
      const marked = options.findIndex(o => o.hasAttribute('selected'));
      return marked >= 0 ? marked : options.length ? 0 : -1;
    },
    set(this: Select, i: number) { this._index = i >= 0 && i < this.options.length ? i : -1; },
  });
  Object.defineProperty(Select.prototype, 'value', {
    configurable: true,
    get(this: Select) { return this.options[this.selectedIndex as number]?.value ?? ''; },
    set(this: Select, v: unknown) { this._index = this.options.findIndex(o => o.value === String(v)); },
  });

  class Form extends Element {
    reset(): void {
      this.dispatchEvent(new Event('reset', { bubbles: true }));
      this.querySelectorAll('input, textarea').forEach(i => { i._value = ''; i.files = []; });
    }
  }

  const CLASSES: Record<string, new (doc: FakeDocument, tag: string) => Element> = {
    input: Input,
    textarea: Input,
    select: Select,
    option: Option,
    optgroup: OptGroup,
    form: Form,
  };

  class Document extends Node implements FakeDocument {
    readyState: string;
    documentElement: FakeElement;
    head: FakeElement;
    body: FakeElement;
    activeElement: FakeElement;
    defaultView: FakeNode | null = null;
    focusVisible?: boolean;
    constructor() {
      super(null);
      this.ownerDocument = this;
      this.nodeType = 9;
      this.readyState = 'complete';
      this.documentElement = this.createElement('html');
      this.head = this.createElement('head');
      this.body = this.createElement('body');
      this.appendChild(this.documentElement);
      this.documentElement.appendChild(this.head);
      this.documentElement.appendChild(this.body);
      this.activeElement = this.body;
    }
    override get isConnected(): boolean { return true; }
    override get children(): FakeElement[] { return [this.documentElement]; }
    createElement(tag: string): FakeElement { const C = CLASSES[String(tag).toLowerCase()] || Element; return new C(this, tag); }
    createElementNS(_ns: string | null, tag: string): FakeElement { return new Element(this, tag); }
    createTextNode(text: string): FakeNode { return new Text(this, text); }
    createDocumentFragment(): FakeNode { return new Fragment(this); }
    getElementById(id: string): FakeElement | null { return this.querySelector('#' + id); }
    querySelectorAll(selector: string): FakeElement[] { return Element.prototype.querySelectorAll.call(this, selector); }
    querySelector(selector: string): FakeElement | null { return this.querySelectorAll(selector)[0] || null; }
  }

  class MutationObserver implements ObserverRecord {
    callback: (records: FakeMutationRecord[], obs: ObserverRecord) => void;
    targets: Set<FakeNode>;
    records: FakeMutationRecord[];
    options: FakeMutationObserverInit;
    active: boolean;
    constructor(callback: (records: FakeMutationRecord[], obs: ObserverRecord) => void) {
      this.callback = callback;
      this.targets = new Set();
      this.records = [];
      this.options = {};
      this.active = false;
      observers.push(this);
    }
    observe(target: FakeNode, options: FakeMutationObserverInit = {}): void {
      this.targets.add(target);
      this.options = { ...options, attributes: options.attributes || !!options.attributeFilter };
      this.active = true;
    }
    disconnect(): void { this.targets.clear(); this.records = []; this.active = false; }
    takeRecords(): FakeMutationRecord[] { const r = this.records; this.records = []; return r; }
  }

  // ---- selectors ----
  function kebab(key: string): string { return String(key).replace(/[A-Z]/g, c => '-' + c.toLowerCase()); }
  function splitTop(text: string, sep: RegExp): string[] {
    const out: string[] = [];
    let depth = 0, quote = '', start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quote) { if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") quote = c;
      else if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      else if (depth === 0 && sep.test(c)) { out.push(text.slice(start, i)); start = i + 1; }
    }
    out.push(text.slice(start));
    return out.map(s => s.trim()).filter(Boolean);
  }
  const cache = new Map<string, SelectorList>();
  function parseList(selector: string): SelectorList {
    const cached = cache.get(selector);
    if (cached) return cached;
    const list: SelectorList = splitTop(String(selector), /,/).map(part => splitTop(part.replace(/\s*>\s*/g, ' > '), /\s/).reduce<SelectorPart[]>((acc, token) => {
      if (token === '>') acc[acc.length - 1].child = true;
      else acc.push({ compound: parseCompound(token), child: false });
      return acc;
    }, []));
    cache.set(selector, list);
    return list;
  }
  function parseCompound(token: string): (el: FakeElement) => boolean {
    const parts: Array<(el: FakeElement) => boolean> = [];
    const re = /(\*)|([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([~^$*|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\]|:not\(((?:[^()]|\([^()]*\))*)\)|:([\w-]+)(?:\((\d+)\))?/y;
    let at = 0;
    while (at < token.length) {
      re.lastIndex = at;
      const m = re.exec(token);
      if (!m) throw new SyntaxError('unsupported selector: ' + token);
      at = re.lastIndex;
      if (m[1]) continue;
      if (m[2]) parts.push(el => el.localName === m[2].toLowerCase());
      else if (m[3]) parts.push(el => el.getAttribute('id') === m[3]);
      else if (m[4]) parts.push(el => el._classes().includes(m[4]));
      else if (m[5]) {
        const name = m[5].toLowerCase(), op = m[6], val = m[7] ?? m[8] ?? m[9];
        parts.push(el => {
          const v = el.getAttribute(name);
          if (v == null) return false;
          if (!op) return true;
          if (op === '=') return v === val;
          if (op === '^=') return v.startsWith(val);
          if (op === '*=') return v.includes(val);
          if (op === '~=') return v.split(/\s+/).includes(val);
          return false;
        });
      } else if (m[10] != null) {
        const inner = parseList(m[10]);
        parts.push(el => !matchList(el, inner));
      } else if (m[11]) {
        const pseudo = m[11];
        if (pseudo === 'disabled') parts.push(el => !!el.disabled);
        else if (pseudo === 'checked') parts.push(el => !!el.checked);
        else if (pseudo === 'focus-visible') parts.push(el => el.ownerDocument!.activeElement === el && el.ownerDocument!.focusVisible !== false);
        else if (pseudo === 'nth-of-type' && m[12]) {
          const n = Number(m[12]);
          parts.push(el => !!el.parentNode && el.parentNode.children.filter(c => c.localName === el.localName).indexOf(el) + 1 === n);
        }
        else throw new SyntaxError('unsupported pseudo: ' + pseudo);
      }
    }
    return el => parts.every(p => p(el));
  }
  function matchChain(el: FakeElement, chain: SelectorPart[], i: number): boolean {
    if (!chain[i].compound(el)) return false;
    if (i === 0) return true;
    const prev = chain[i - 1];
    if (prev.child) return !!el.parentElement && matchChain(el.parentElement, chain, i - 1);
    for (let p: FakeElement | null = el.parentElement; p; p = p.parentElement) if (matchChain(p, chain, i - 1)) return true;
    return false;
  }
  function matchList(el: FakeElement, list: SelectorList): boolean {
    return el.nodeType === 1 && list.some(chain => matchChain(el, chain, chain.length - 1));
  }

  // ---- HTML ----
  function decode(text: string): string {
    const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
    return text.replace(/&(amp|lt|gt|quot|#39);/g, (_m, e: string) => entities[e] ?? _m);
  }
  function parseHTML(doc: FakeDocument, html: string): FakeNode[] {
    const root = doc.createElement('template-root');
    const stack: FakeElement[] = [root];
    const re = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(String(html)))) {
      const top = stack[stack.length - 1];
      if (m[1]) {
        const tag = m[1].toLowerCase();
        for (let i = stack.length - 1; i > 0; i--) if (stack[i].localName === tag) { stack.length = i; break; }
      } else if (m[2]) {
        const node = doc.createElement(m[2]);
        const attrRe = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let a: RegExpExecArray | null;
        while ((a = attrRe.exec(m[3] || ''))) node.setAttribute(a[1], decode(a[2] ?? a[3] ?? a[4] ?? ''));
        if (node.hasAttribute('value') && node instanceof Input) node._value = node.getAttribute('value') ?? '';
        top.appendChild(node);
        if (!VOID.has(node.localName) && !m[4]) stack.push(node);
      } else if (m[5] && m[5].trim()) {
        top.appendChild(doc.createTextNode(decode(m[5])));
      }
    }
    const nodes = [...root.childNodes];
    nodes.forEach(n => root.removeChild(n));
    return nodes;
  }

  // ---- timers ----
  let now = 0;
  let timers: Array<{ id: number; at: number; fn: () => void }> = [];
  let timerId = 0;
  function setTimeout(fn: () => void, ms = 0): number { const id = ++timerId; timers.push({ id, at: now + Number(ms || 0), fn }); return id; }
  function clearTimeout(id: number): void { timers = timers.filter(t => t.id !== id); }
  function advance(ms: number): void {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      now = next.at;
      next.fn();
    }
    now = end;
  }

  class DataTransfer {
    files: unknown[];
    items: { add: (file: unknown) => void };
    constructor() { const list: unknown[] = []; this.files = list; this.items = { add: (file: unknown) => list.push(file) }; }
  }

  const document = new Document();
  const windowObj = new Node(document) as unknown as FakeWindow;
  document.defaultView = windowObj;
  Object.assign(windowObj, {
    // web/i18n.js defines lfT before any app/ script; default to the Chinese text.
    lfT: (zh: string) => zh,
    document,
    Event,
    CustomEvent: Event,
    MutationObserver,
    DataTransfer,
    setTimeout,
    clearTimeout,
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle: (el: FakeElement) => ({ display: el.style.display || '' }),
    console,
    Promise,
    queueMicrotask,
  });
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  const ctx = vm.createContext(windowObj) as FakeWindow;

  return {
    window: ctx,
    document,
    Event,
    advance,
    load(file: string): void { vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file }); },
    run<T = Record<string, unknown>>(code: string, filename?: string): T { return vm.runInContext(code, ctx, { filename }) as T; },
    html(markup: string, parent: FakeNode = document.body): FakeNode | FakeNode[] {
      const nodes = parseHTML(document, markup);
      nodes.forEach(n => parent.appendChild(n));
      return nodes.length === 1 ? nodes[0] : nodes;
    },
    event(type: string, init?: FakeEventInit): FakeEvent { return new Event(type, init); },
    // Lets queued MutationObserver records and promise callbacks run.
    settle: () => new Promise(resolve => setImmediate(resolve)),
  };
}
