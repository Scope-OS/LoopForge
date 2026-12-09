interface Window {
  lfLanguageCookie?: (value: string) => void;
  lfT?: (zh: string, en?: string) => string;
  lfLang?: () => string;
  lfTranslate?: (text: string) => string;
  lfTranslateRoot?: (root: Node | ShadowRoot) => void;
}
