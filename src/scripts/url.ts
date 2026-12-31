const EXCLUDED_PREFIXES = [
  "/console",
  "/uc",
  "/login",
  "/logout",
  "/oauth2",
  "/apis/",
  "/api/",
  "/upload/",
  "/themes/",
];

const EXCLUDED_EXTENSIONS =
  /\.(xml|json|rss|atom|pdf|zip|gz|tar|png|jpe?g|webp|gif|svg|ico|mp4|webm|mp3|wav)$/i;

/** Shared by Swup navigation and in-article link previews. */
export function isSitePage(url: URL, origin: string): boolean {
  return (
    url.origin === origin &&
    !url.searchParams.has("language") &&
    !EXCLUDED_PREFIXES.some((prefix) => url.pathname.startsWith(prefix)) &&
    !EXCLUDED_EXTENSIONS.test(url.pathname)
  );
}

/** True when the link points at the page currently open (ignoring hashes and trailing slashes). */
export function sameDestination(link: HTMLAnchorElement): boolean {
  const raw = link.getAttribute("href")?.trim() ?? "";
  if (!raw || raw.startsWith("#") || raw.toLowerCase().startsWith("javascript:")) {
    return false;
  }
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin || url.hash) return false;
  const clean = (path: string) => path.replace(/\/+$/, "") || "/";
  return clean(url.pathname) === clean(location.pathname);
}
