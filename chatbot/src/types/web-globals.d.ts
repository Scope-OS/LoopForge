export {};

declare global {
  interface Window {
    lfTranslate?: (text: string) => string;
  }
}
