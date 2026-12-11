import { useRef, useState } from "react";

const prefix = "loopforge.assistant.";

export interface ComposerOptionsRecord {
  mode?: string;
  executor?: string;
  model?: string | null;
  effort?: string;
  [key: string]: unknown;
}

export interface ComposerOptionsStore {
  readOptions: (scope: string) => ComposerOptionsRecord;
  saveOptions: (scope: string, value: ComposerOptionsRecord | null) => void;
}

export function readComposerPreference(name: string): string | null {
  try {
    return localStorage.getItem(prefix + name);
  } catch {
    return null;
  }
}

export function writeComposerPreference(
  name: string,
  value: string | null,
): boolean {
  try {
    if (value === null) localStorage.removeItem(prefix + name);
    else localStorage.setItem(prefix + name, value);
    return true;
  } catch {
    return false;
  }
}

// Each conversation or draft has its own key. Keep choices in memory when
// browser storage is unavailable so switching away still preserves them.
export function useComposerOptions(
  userId?: string | number | null,
): ComposerOptionsStore {
  const unsaved = useRef<Map<string, string>>(new Map());
  const [, refresh] = useState(0);
  const keyFor = (scope: string): string => `conversation.${userId}.${scope}`;

  function readOptions(scope: string): ComposerOptionsRecord {
    if (userId == null) return {};
    const key = keyFor(scope);
    try {
      const raw = unsaved.current.get(key) ?? readComposerPreference(key);
      if (raw == null) return {};
      return (JSON.parse(raw) as ComposerOptionsRecord | null) || {};
    } catch {
      return {};
    }
  }

  function saveOptions(
    scope: string,
    value: ComposerOptionsRecord | null,
  ): void {
    if (userId == null) return;
    const key = keyFor(scope);
    if (writeComposerPreference(key, value === null ? null : JSON.stringify(value)))
      unsaved.current.delete(key);
    else
      unsaved.current.set(key, JSON.stringify(value));
    refresh((version) => version + 1);
  }

  return { readOptions, saveOptions };
}
