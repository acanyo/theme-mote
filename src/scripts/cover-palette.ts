/**
 * Dynamic Cover-Driven Adaptive Page Palette (随封面取色):
 * - Runs on Post & SinglePage when enabled (html[data-cover-palette="true"])
 * - Priority: per-page manual `mote/accent_color` annotation > automatic 48x48 Canvas
 *   quantized HSL extraction from cover image > global site palette fallback
 * - WCAG AA contrast-normalized separately for Light (#ffffff) & Dark (#141414) surfaces
 * - Zero external dependencies, CORS-safe, session-cached, and Swup teardown safe
 */

import {
  isSameOriginUrl,
  loadImagePalette,
  paletteFromHex,
  sampleImagePalette,
  type AdaptivePalette,
} from "./image-palette";
import { PALETTE_EVENT } from "./palette";
import { SCHEME_EVENT } from "./scheme";

export const COVER_PALETTE_EVENT = "mote:cover-palette";

const STORAGE_KEY = "mote-cover-palette-v1";
const MAX_CACHED_ENTRIES = 48;

const paletteCache = new Map<string, AdaptivePalette | null>();
let activePalette: AdaptivePalette | null = null;
let themeColorListenersBound = false;
let storageLoaded = false;

function hydrateStorageCache() {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, AdaptivePalette>;
    if (!parsed || typeof parsed !== "object") return;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.primaryLight === "string" && typeof v.themeLight === "string") {
        paletteCache.set(k, v);
      }
    }
  } catch {
    /* Storage is optional. */
  }
}

function persistPaletteCache(url: string, palette: AdaptivePalette | null) {
  paletteCache.set(url, palette);
  if (!palette) return;
  try {
    const entries: Array<[string, AdaptivePalette]> = [];
    for (const [k, v] of paletteCache.entries()) {
      if (v) entries.push([k, v]);
    }
    const trimmed = entries.slice(-MAX_CACHED_ENTRIES);
    const obj: Record<string, AdaptivePalette> = {};
    for (const [k, v] of trimmed) obj[k] = v;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    /* Storage quota or privacy mode. */
  }
}

function buildColorApiUrl(template: string, coverUrl: string): string | null {
  const tpl = template.trim();
  if (!tpl) return null;
  try {
    const absCover = new URL(coverUrl, location.href).href;
    if (tpl.includes("{url}")) {
      return tpl.replaceAll("{url}", encodeURIComponent(absCover));
    }
    if (tpl.startsWith("?") || tpl.startsWith("&")) {
      const sep = absCover.includes("?") ? "&" : "?";
      return `${absCover}${sep}${tpl.slice(1)}`;
    }
    const sep = absCover.includes("?") ? "&" : "?";
    return `${absCover}${sep}${tpl}`;
  } catch {
    return null;
  }
}

async function extractPaletteFromApi(
  coverUrl: string,
  apiTemplate: string,
): Promise<AdaptivePalette | null> {
  const endpoint = buildColorApiUrl(apiTemplate, coverUrl);
  if (!endpoint) return null;
  try {
    const res = await fetch(endpoint, { mode: "cors", credentials: "omit" });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    const rawColor =
      (typeof data.RGB === "string" && data.RGB) ||
      (typeof data.rgb === "string" && data.rgb) ||
      (typeof data.color === "string" && data.color) ||
      (typeof data.hex === "string" && data.hex) ||
      "";
    if (!rawColor) return null;
    const normalized = rawColor.trim().replace(/^0x/i, "#");
    return paletteFromHex(normalized);
  } catch {
    return null;
  }
}

async function extractPaletteFromUrl(
  url: string,
  domCoverImg: HTMLImageElement | null,
  apiTemplate: string,
): Promise<AdaptivePalette | null> {
  hydrateStorageCache();
  if (paletteCache.has(url)) {
    return paletteCache.get(url) ?? null;
  }

  const sameOrigin = isSameOriginUrl(url);

  // Fast path: reuse already-decoded same-origin DOM cover image with zero extra request
  if (
    sameOrigin &&
    domCoverImg &&
    domCoverImg.complete &&
    domCoverImg.naturalWidth > 0
  ) {
    const extracted = sampleImagePalette(domCoverImg);
    persistPaletteCache(url, extracted);
    return extracted;
  }

  const extracted = await loadImagePalette(url);

  if (extracted) {
    persistPaletteCache(url, extracted);
    return extracted;
  }
  // Fallback: optional cloud CDN average-hue API (e.g. ?imageAve) for CORS-restricted external hosts
  if (apiTemplate) {
    const apiExtracted = await extractPaletteFromApi(url, apiTemplate);
    persistPaletteCache(url, apiExtracted);
    return apiExtracted;
  }
  paletteCache.set(url, null);
  return null;
}

function syncThemeColor() {
  const root = document.documentElement;
  const isDark = root.classList.contains("dark");
  const palette = activePalette;
  const coverActive =
    palette !== null &&
    root.dataset.coverPaletteActive === "true" &&
    root.dataset.coverPaletteOverride !== "true";

  const nextColor =
    coverActive && palette
      ? isDark
        ? palette.themeDark
        : palette.themeLight
      : isDark
        ? "#141414"
        : "#ffffff";

  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
  }
  if (meta.getAttribute("content") !== nextColor) {
    meta.setAttribute("content", nextColor);
  }
}

function ensureThemeColorSync() {
  if (themeColorListenersBound) return;
  themeColorListenersBound = true;
  document.addEventListener(SCHEME_EVENT, syncThemeColor);
  document.addEventListener(PALETTE_EVENT, syncThemeColor);
  document.addEventListener(COVER_PALETTE_EVENT, syncThemeColor);
}

function applyPagePalette(palette: AdaptivePalette) {
  const root = document.documentElement;
  activePalette = palette;
  root.style.setProperty("--page-primary", palette.primaryLight);
  root.style.setProperty("--page-primary-dark", palette.primaryDark);
  root.style.setProperty("--page-secondary", palette.secondaryLight);
  root.style.setProperty("--page-secondary-dark", palette.secondaryDark);
  root.dataset.coverPaletteActive = "true";
  syncThemeColor();
  document.dispatchEvent(new CustomEvent(COVER_PALETTE_EVENT));
}

export function clearPagePalette() {
  const root = document.documentElement;
  const wasActive = root.dataset.coverPaletteActive === "true";
  activePalette = null;
  delete root.dataset.coverPaletteActive;
  delete root.dataset.coverPaletteOverride;
  root.style.removeProperty("--page-primary");
  root.style.removeProperty("--page-primary-dark");
  root.style.removeProperty("--page-secondary");
  root.style.removeProperty("--page-secondary-dark");
  syncThemeColor();
  if (wasActive) {
    document.dispatchEvent(new CustomEvent(COVER_PALETTE_EVENT));
  }
}

export function initCoverPalette(): () => void {
  ensureThemeColorSync();
  const root = document.documentElement;
  delete root.dataset.coverPaletteOverride;
  if (root.dataset.coverPalette === "false") {
    clearPagePalette();
    return () => {};
  }

  const host = document.querySelector<HTMLElement>(
    "[data-cover-palette-src], [data-cover-palette-accent]",
  );
  if (!host) {
    clearPagePalette();
    return () => {};
  }

  let cancelled = false;
  const manualHex = (host.dataset.coverPaletteAccent ?? "").trim();
  const coverSrc = (host.dataset.coverPaletteSrc ?? "").trim();

  // Priority 1: per-post / per-page manual accent color annotation
  if (manualHex) {
    const manualPalette = paletteFromHex(manualHex);
    if (manualPalette) {
      applyPagePalette(manualPalette);
      return () => {
        cancelled = true;
        clearPagePalette();
      };
    }
  }

  // Priority 2: automatic Canvas color extraction (with instant localStorage cache + optional CDN API fallback)
  if (coverSrc) {
    hydrateStorageCache();
    const cached = paletteCache.get(coverSrc);
    if (cached) {
      applyPagePalette(cached);
      return () => {
        cancelled = true;
        clearPagePalette();
      };
    }
    const domCoverImg = host.querySelector<HTMLImageElement>(
      ".article-cover img",
    );
    const apiTemplate = (root.dataset.coverPaletteApi ?? "").trim();
    void extractPaletteFromUrl(coverSrc, domCoverImg, apiTemplate).then(
      (extracted) => {
        if (cancelled) return;
        if (extracted) applyPagePalette(extracted);
        else clearPagePalette();
      },
    );
  } else {
    clearPagePalette();
  }

  return () => {
    cancelled = true;
    clearPagePalette();
  };
}
