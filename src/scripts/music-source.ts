import { english, uiText } from "./i18n";
export interface MusicTrack {
  title: string;
  artist: string;
  url: string;
  cover: string;
  lyrics: string;
}

export class MetingError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable = true) {
    super(message);
    this.name = "MetingError";
    this.retryable = retryable;
  }
}

const DEFAULT_METING_API = "https://api.injahow.cn/meting/";
const LRC_TAG = /\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g;

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function webUrl(value: unknown, base: string, upgradeHttps = false) {
  const address = text(value);
  if (!address) return "";
  try {
    const url = new URL(address, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (
      upgradeHttps &&
      url.protocol === "http:" &&
      typeof location !== "undefined" &&
      location.protocol === "https:"
    ) {
      url.protocol = "https:";
    }
    return url.href;
  } catch {
    return "";
  }
}

function normalizeTracks(entries: unknown[], base: string): MusicTrack[] {
  const tracks: MusicTrack[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const fields = entry as Record<string, unknown>;
    const url = webUrl(fields.url, base);
    if (!url) continue;

    const lyrics = text(fields.lrc) || text(fields.lyrics);
    tracks.push({
      title: text(fields.name) || text(fields.title) || uiText("未命名歌曲", "Untitled track"),
      artist: text(fields.artist) || text(fields.author),
      url,
      cover:
        webUrl(fields.pic, base, true) || webUrl(fields.cover, base, true),
      lyrics: lyrics.search(LRC_TAG) >= 0 ? lyrics : webUrl(lyrics, base, true),
    });
  }
  return tracks;
}

export function readManualPlaylist(template: HTMLTemplateElement | null) {
  if (!template) return [];
  const entries = Array.from(
    template.content.querySelectorAll<HTMLElement>("[data-url]"),
  );
  return normalizeTracks(
    entries.map((entry) => entry.dataset),
    document.baseURI,
  );
}

interface MetingSettings {
  api?: string;
  server?: string;
  type?: string;
  resource?: string;
  params?: string;
}

function normalizeResourceId(raw: string, type: string): string {
  const value = raw.trim();
  if (!value || value === "[]" || value === "null" || value === "undefined") {
    return "";
  }
  if (type === "search") return value;

  // Allow pasting full NetEase / QQ Music share URLs and extract the ID automatically.
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      const fromQuery = parsed.searchParams.get("id");
      if (fromQuery) return fromQuery.trim();
      const hashQuery = parsed.hash.includes("?")
        ? new URLSearchParams(parsed.hash.slice(parsed.hash.indexOf("?") + 1))
        : null;
      const fromHash = hashQuery?.get("id");
      if (fromHash) return fromHash.trim();
      const pathMatch = (parsed.pathname + parsed.hash).match(
        /\/(?:playlist|song|artist|album|songDetail)\/([A-Za-z0-9_-]+)/i,
      );
      if (pathMatch?.[1]) return pathMatch[1];
    } catch {
      // Fall through to raw value.
    }
  }
  return value;
}

function buildMetingUrl(
  rawApi: string,
  server: string,
  type: string,
  resource: string,
  rawParams: string,
): URL {
  let api = rawApi.trim() || DEFAULT_METING_API;
  if (!/^[a-z]+:\/\//i.test(api) && !api.startsWith("/")) {
    api = `https://${api}`;
  }

  const hasTemplate = /:(?:server|type|id)\b/.test(api);
  if (hasTemplate) {
    api = api
      .replace(/:server\b/g, encodeURIComponent(server))
      .replace(/:type\b/g, encodeURIComponent(type))
      .replace(/:id\b/g, encodeURIComponent(resource))
      .replace(/:r\b/g, String(Math.random()));
  }

  const url = new URL(api, document.baseURI);
  const extra = new URLSearchParams(rawParams.trim().replace(/^[?&]+/, ""));
  extra.forEach((value, key) => url.searchParams.set(key, value));
  if (!hasTemplate) {
    url.searchParams.set("server", server);
    url.searchParams.set("type", type);
    url.searchParams.set("id", resource);
  }
  return url;
}

function explainMetingPayloadError(errorText: string): MetingError {
  const lower = errorText.toLowerCase();
  if (lower.includes("unknown type")) {
    return new MetingError(
      uiText("当前 Meting 接口不支持该资源类型，请切换为歌单或单曲，或更换接口。", "Use a playlist or a single track, or change the Meting endpoint."),
      false,
    );
  }
  if (lower.includes("unknown")) {
    return new MetingError(
      uiText("未找到对应资源，请检查平台、类型与 ID（歌单需公开）。", "No results. Check the platform, type and ID. Playlists must be public."),
      false,
    );
  }
  return new MetingError((english ? `Meting error · ${errorText}` : `Meting 接口返回错误：${errorText}`), true);
}

const PLAYLIST_CACHE_KEY = "mote-music-playlist-v1";
const PLAYLIST_FRESH_MS = 30 * 60 * 1000;
const PLAYLIST_MAX_STALE_MS = 24 * 60 * 60 * 1000;

interface CachedPlaylist {
  key: string;
  at: number;
  tracks: MusicTrack[];
}

function metingCacheKey(settings: MetingSettings): string {
  const server = text(settings.server) || "netease";
  const type = text(settings.type) || "playlist";
  const resource = normalizeResourceId(text(settings.resource), type);
  const api = text(settings.api) || DEFAULT_METING_API;
  const params = text(settings.params);
  return `${api}|${server}|${type}|${resource}|${params}`;
}

export function readCachedMetingPlaylist(
  settings: MetingSettings,
): { tracks: MusicTrack[]; stale: boolean } | null {
  const type = text(settings.type) || "playlist";
  if (!normalizeResourceId(text(settings.resource), type)) return null;
  try {
    const raw = localStorage.getItem(PLAYLIST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedPlaylist>;
    if (
      parsed.key !== metingCacheKey(settings) ||
      typeof parsed.at !== "number" ||
      !Array.isArray(parsed.tracks) ||
      !parsed.tracks.length
    ) {
      return null;
    }
    const age = Date.now() - parsed.at;
    if (age < 0 || age > PLAYLIST_MAX_STALE_MS) return null;
    // Re-normalize covers/lyrics in case protocol or format changed
    const tracks = normalizeTracks(parsed.tracks, document.baseURI);
    if (!tracks.length) return null;
    return { tracks, stale: age > PLAYLIST_FRESH_MS };
  } catch {
    return null;
  }
}

function writeCachedMetingPlaylist(
  settings: MetingSettings,
  tracks: MusicTrack[],
) {
  if (!tracks.length) return;
  try {
    const payload: CachedPlaylist = {
      key: metingCacheKey(settings),
      at: Date.now(),
      tracks,
    };
    localStorage.setItem(PLAYLIST_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Storage quota or privacy mode.
  }
}

export async function fetchMetingPlaylist(settings: MetingSettings) {
  const server = text(settings.server) || "netease";
  const type = text(settings.type) || "playlist";
  const resource = normalizeResourceId(text(settings.resource), type);
  if (!resource) return [];

  let url: URL;
  try {
    url = buildMetingUrl(
      text(settings.api),
      server,
      type,
      resource,
      text(settings.params),
    );
  } catch {
    throw new MetingError(uiText("Meting 接口地址格式无效，请检查后台设置。", "Check the Meting URL in settings."), false);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      console.warn("[mote-music] Meting HTTP error:", response.status, url.href);
      throw new MetingError(
        (english ? `Meting failed (HTTP ${response.status}). Try another endpoint.` : `Meting 接口请求失败（HTTP ${response.status}），可重试或更换接口。`),
        true,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      console.warn("[mote-music] Meting returned non-JSON:", url.href);
      throw new MetingError(
        uiText("Meting 接口返回非 JSON 内容，请检查接口地址。", "Meting did not return JSON. Check the endpoint."),
        true,
      );
    }

    let entries: unknown[] | null = null;
    if (Array.isArray(payload)) {
      entries = payload;
    } else if (payload && typeof payload === "object") {
      const record = payload as Record<string, unknown>;
      if (Array.isArray(record.data)) {
        entries = record.data;
      } else if (typeof record.error === "string" && record.error.trim()) {
        console.warn("[mote-music] Meting error:", record.error, url.href);
        throw explainMetingPayloadError(record.error.trim());
      } else if (typeof record.message === "string" && record.message.trim()) {
        console.warn("[mote-music] Meting message:", record.message, url.href);
        throw explainMetingPayloadError(record.message.trim());
      }
    }

    if (!entries) {
      console.warn("[mote-music] Unexpected Meting payload:", payload, url.href);
      throw new MetingError(
        uiText("Meting 接口返回格式不兼容，请检查资源类型或更换接口。", "Unsupported Meting response. Check the type or endpoint."),
        false,
      );
    }

    const normalized = normalizeTracks(entries, response.url || url.href);
    writeCachedMetingPlaylist(settings, normalized);
    return normalized;
  } catch (error: unknown) {
    if (error instanceof MetingError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      console.warn("[mote-music] Meting request timed out:", url.href);
      throw new MetingError(uiText("歌单请求超时，请重试或更换 Meting 接口。", "Playlist timed out. Retry or change the Meting endpoint."), true);
    }
    console.warn("[mote-music] Meting fetch failed:", error, url.href);
    throw new MetingError(
      uiText("无法连接 Meting 接口（网络或跨域受限），请检查接口地址或稍后重试。", "Cannot reach Meting. Check the URL or retry later."),
      true,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export interface LyricLine {
  at: number;
  text: string;
}

const lyricCache = new Map<string, LyricLine[]>();

export async function fetchLyrics(
  value: string,
  signal: AbortSignal,
): Promise<LyricLine[]> {
  const cached = lyricCache.get(value);
  if (cached) return cached;

  let lrc = value;
  if (lrc.search(LRC_TAG) < 0) {
    const response = await fetch(value, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    lrc = await response.text();
  }

  const lyrics: LyricLine[] = [];
  const offset = Number(lrc.match(/^\[offset:([+-]?\d+)\]/im)?.[1] ?? 0) / 1000;
  for (const line of lrc.split(/\r?\n/)) {
    const words = line.replace(LRC_TAG, "").trim();
    for (const [, minutes, seconds, fraction = "0"] of line.matchAll(LRC_TAG)) {
      const at =
        Number(minutes) * 60 + Number(`${seconds}.${fraction}`) + offset;
      lyrics.push({ at, text: words });
    }
  }
  const sorted = lyrics.sort((a, b) => a.at - b.at);
  if (sorted.length) {
    lyricCache.set(value, sorted);
    if (lyricCache.size > 64) {
      const oldest = lyricCache.keys().next().value;
      if (oldest) lyricCache.delete(oldest);
    }
  }
  return sorted;
}
