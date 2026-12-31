import { hideTooltip } from "./tooltip.ts";
import { isSitePage } from "./url.ts";

type Preload = (href: string) => Promise<{ url: string; html: string } | void>;

interface Preview {
  title: string;
  excerpt: string;
  cover: string;
  meta: string;
}

const PREVIEW_ID = "mote-link-preview";
const HOVER_DELAY = 320;
const MAX_CACHED = 24;
const FILE_LINK =
  /\.(?:avif|heic|bmp|mov|m4a|ogg|flac|7z|rar|docx?|xlsx?|pptx?|txt|csv|css|js|wasm|woff2?)$/i;

function httpUrl(href: string, base: URL): URL | null {
  try {
    const url = new URL(href, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password)
      return null;
    return url;
  } catch {
    return null;
  }
}

export function previewUrl(href: string, current: URL): URL | null {
  const url = httpUrl(href, current);
  if (
    !url ||
    !isSitePage(url, current.origin) ||
    url.search ||
    FILE_LINK.test(url.pathname) ||
    url.pathname.replace(/\/+$/, "") === current.pathname.replace(/\/+$/, "")
  ) {
    return null;
  }
  return url;
}

function readPreview(html: string, url: URL): Preview | null {
  // Keep the entire response inert. Never insert article markup into this page.
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  const article = root.querySelector<HTMLElement>(
    "#main article:is(.article, .about-page, .now-page)",
  );
  if (!article) return null;
  const title = article.querySelector("h1")?.textContent?.trim();
  if (!title) return null;
  const excerpt =
    article
      .querySelector(".article-lead, .about-lead, .now-lead")
      ?.textContent?.trim() ||
    article
      .querySelector<HTMLElement>("[data-share-excerpt]")
      ?.dataset.shareExcerpt?.trim() ||
    root
      .querySelector<HTMLMetaElement>('meta[property="og:description"]')
      ?.content.trim() ||
    root
      .querySelector<HTMLMetaElement>('meta[name="description"]')
      ?.content.trim() ||
    article.querySelector("[data-article-body] p")?.textContent?.trim() ||
    "";
  const src =
    article.dataset.coverPaletteSrc ||
    article.querySelector(".article-cover img")?.getAttribute("src");
  const cover = src ? httpUrl(src, url) : null;
  const meta = [".article-head .article-cat-pill", ".article-byline time"]
    .map((selector) => article.querySelector(selector)?.textContent?.trim())
    .filter(Boolean)
    .join(" · ");
  return {
    title,
    excerpt: excerpt.replace(/\s+/g, " ").slice(0, 200),
    cover: cover?.href ?? "",
    meta,
  };
}

export async function previewHtml(
  url: URL,
  signal: AbortSignal,
  preload?: Preload,
) {
  // Swup shares both its in-flight hover request and the navigation cache.
  if (preload) {
    const page = await preload(url.href);
    if (!page || signal.aborted) return null;
    const target = httpUrl(page.url, url);
    if (
      target?.origin !== url.origin ||
      target.pathname !== url.pathname ||
      target.search
    )
      return null;
    return page.html;
  }
  const response = await fetch(url, {
    signal,
    mode: "same-origin",
    redirect: "error",
    headers: { Accept: "text/html" },
  });
  if (
    !response.ok ||
    !/^text\/html(?:;|$)/i.test(response.headers.get("content-type") ?? "")
  ) {
    return null;
  }
  return response.text();
}

export function previewPosition(
  anchor: DOMRectReadOnly,
  card: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  const edge = 12;
  const gap = 9;
  const above = anchor.top - gap - card.height;
  const below = anchor.bottom + gap;
  const left = anchor.left + (anchor.width - card.width) / 2;
  const top = above >= edge ? above : below;
  if (top + card.height > viewport.height - edge) return null;
  return {
    top,
    left: Math.max(edge, Math.min(left, viewport.width - card.width - edge)),
  };
}

function createCard(preview: Preview, link: HTMLAnchorElement) {
  const card = document.createElement("div");
  card.className = "link-preview";
  card.id = PREVIEW_ID;
  card.setAttribute("role", "tooltip");
  const copy = document.createElement("div");
  copy.className = "link-preview-copy";
  for (const key of ["meta", "title", "excerpt"] as const) {
    if (!preview[key]) continue;
    const line = document.createElement("div");
    line.className = `link-preview-${key}`;
    line.textContent = preview[key];
    copy.append(line);
  }
  card.append(copy);

  const position = () => {
    const point = previewPosition(
      link.getBoundingClientRect(),
      card.getBoundingClientRect(),
      {
        width: window.innerWidth,
        height: window.innerHeight,
      },
    );
    if (!point) return false;
    card.style.left = `${point.left}px`;
    card.style.top = `${point.top}px`;
    return true;
  };
  if (preview.cover) {
    const image = document.createElement("img");
    image.alt = "";
    image.dataset.imgPlaceholderIgnore = "";
    image.referrerPolicy = "no-referrer";
    image.onerror = () => {
      image.remove();
      if (card.isConnected) position();
    };
    image.src = preview.cover;
    card.append(image);
  }
  document.body.append(card);
  if (position()) return card;
  card.remove();
  return null;
}

export function initLinkPreviews(article: HTMLElement, preload?: Preload) {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (connection?.saveData || connection?.effectiveType?.endsWith("2g"))
    return () => {};

  const controller = new AbortController();
  const { signal } = controller;
  const cache = new Map<string, Preview>();
  let active: HTMLAnchorElement | null = null;
  let request: AbortController | null = null;
  let card: HTMLElement | null = null;
  let openTimer = 0;
  let closeTimer = 0;

  const hide = () => {
    window.clearTimeout(openTimer);
    window.clearTimeout(closeTimer);
    request?.abort();
    if (active && card) {
      const ids = active
        .getAttribute("aria-describedby")
        ?.split(/\s+/)
        .filter((id) => id !== PREVIEW_ID);
      if (ids?.length) active.setAttribute("aria-describedby", ids.join(" "));
      else active.removeAttribute("aria-describedby");
    }
    card?.remove();
    card = null;
    active = null;
  };

  // Allow the pointer to cross the small gap from the link to the preview.
  const leave = () => {
    if (!card) return hide();
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(hide, 130);
  };
  const enter = (link: HTMLAnchorElement) => {
    window.clearTimeout(closeTimer);
    if (link === active) return;
    hide();
    if (
      link.closest(
        "[download], [data-no-swup], [data-no-preview], pre, [contenteditable=true]",
      ) ||
      link.querySelector("img, video, picture") ||
      !link.textContent?.trim()
    )
      return;
    const url = previewUrl(link.href, new URL(location.href));
    if (!url) return;
    active = link;
    openTimer = window.setTimeout(async () => {
      const key = url.pathname;
      const pending = new AbortController();
      request = pending;
      let data = cache.get(key) ?? null;
      if (!data) {
        let html: string | null;
        try {
          html = await previewHtml(url, pending.signal, preload);
        } catch {
          // A cancelled or unavailable preview must never interfere with navigation.
          return;
        }
        if (!html || pending.signal.aborted) return;
        data = readPreview(html, url);
        if (!data) return;
        const oldest = cache.keys().next().value;
        if (cache.size >= MAX_CACHED && oldest) cache.delete(oldest);
        cache.set(key, data);
      }
      if (!link.isConnected || !article.contains(link)) return;
      card = createCard(data, link);
      if (!card) return;
      hideTooltip();
      const describedBy = link.getAttribute("aria-describedby");
      link.setAttribute(
        "aria-describedby",
        [describedBy, PREVIEW_ID].filter(Boolean).join(" "),
      );
      card.addEventListener("pointerenter", () =>
        window.clearTimeout(closeTimer),
      );
      card.addEventListener("pointerleave", leave);
    }, HOVER_DELAY);
  };

  article.addEventListener(
    "pointerover",
    (event) => {
      if (
        event.pointerType !== "mouse" ||
        event.buttons ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest("a[href]");
      if (link instanceof HTMLAnchorElement) enter(link);
    },
    { signal },
  );
  article.addEventListener(
    "pointerout",
    (event) => {
      if (
        !active ||
        !(event.target instanceof Node) ||
        !active.contains(event.target)
      )
        return;
      if (
        event.relatedTarget instanceof Node &&
        active.contains(event.relatedTarget)
      )
        return;
      leave();
    },
    { signal },
  );
  article.addEventListener(
    "focusin",
    (event) => {
      if (
        event.target instanceof HTMLAnchorElement &&
        event.target.matches(":focus-visible")
      )
        enter(event.target);
    },
    { signal },
  );
  article.addEventListener("focusout", hide, { signal });
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") hide();
    },
    { signal },
  );
  document.addEventListener("pointerdown", hide, { signal });
  article.addEventListener("click", hide, { signal });
  window.addEventListener("scroll", hide, {
    signal,
    capture: true,
    passive: true,
  });
  window.addEventListener("resize", hide, { signal });
  window.addEventListener("blur", hide, { signal });
  return () => {
    controller.abort();
    hide();
  };
}
