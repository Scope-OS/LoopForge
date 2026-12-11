export const THEME_KEY = "agentflow.theme.v3";
export const LEGACY_THEME_KEY = "agentflow.native-chat.theme";
export const THEME_PREFERENCES = ["light", "dark", "system"] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export interface ThemeStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function readThemePreference(
  storage: Pick<ThemeStorageLike, "getItem" | "setItem" | "removeItem">,
): ThemePreference {
  try {
    const current = storage.getItem(THEME_KEY);
    const legacy = storage.getItem(LEGACY_THEME_KEY);
    let preference: ThemePreference = "light";
    if (isThemePreference(current)) preference = current;
    else if (isThemePreference(legacy)) {
      preference = legacy;
      storage.setItem(THEME_KEY, legacy);
    }
    if (legacy !== null) storage.removeItem(LEGACY_THEME_KEY);
    return preference;
  } catch {
    return "light";
  }
}

export function resolveTheme(
  preference: ThemePreference | string,
  prefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") return prefersDark ? "dark" : "light";
  return preference === "dark" ? "dark" : "light";
}

export function writeThemePreference(
  storage: Pick<ThemeStorageLike, "getItem" | "setItem">,
  preference: ThemePreference | string,
): void {
  if (!isThemePreference(preference)) return;
  try {
    if (storage.getItem(THEME_KEY) !== preference)
      storage.setItem(THEME_KEY, preference);
  } catch {}
}
