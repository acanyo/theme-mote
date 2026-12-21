// The page and its persistent controls share Halo's resolved request locale.
// Language changes always reload the document, including the Swup cache.
export const english =
  typeof document !== "undefined" &&
  /^en(?:-|$)/i.test(document.documentElement.lang);

export function uiText(zh: string, en: string): string {
  return english ? en : zh;
}
