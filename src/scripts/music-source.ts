export interface MusicTrack {
  title: string;
  artist: string;
  url: string;
  cover: string;
  lyrics: string;
}

const DEFAULT_METING_API = "https://api.injahow.cn/meting/";
const LRC_TAG = /\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g;

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function webUrl(value: unknown, base: string) {
  const address = text(value);
  if (!address) return "";
  try {
    const url = new URL(address, base);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : "";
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

    const lyrics = text(fields.lrc);
    tracks.push({
      title: text(fields.name) || text(fields.title) || "未命名歌曲",
      artist: text(fields.artist) || text(fields.author),
      url,
      cover: webUrl(fields.pic, base) || webUrl(fields.cover, base),
      lyrics: lyrics.search(LRC_TAG) >= 0 ? lyrics : webUrl(lyrics, base),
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

export async function fetchMetingPlaylist(settings: MetingSettings) {
  const resource = text(settings.resource);
  if (!resource) return [];

  const url = new URL(
    text(settings.api) || DEFAULT_METING_API,
    document.baseURI,
  );
  const extra = new URLSearchParams(
    text(settings.params).replace(/^[?&]+/, ""),
  );
  extra.forEach((value, key) => url.searchParams.set(key, value));
  url.searchParams.set("server", text(settings.server) || "netease");
  url.searchParams.set("type", text(settings.type) || "playlist");
  url.searchParams.set("id", resource);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Meting returned ${response.status}`);
    const entries: unknown = await response.json();
    if (!Array.isArray(entries))
      throw new TypeError("Meting must return a song array");
    return normalizeTracks(entries, response.url || url.href);
  } finally {
    clearTimeout(timeout);
  }
}

export interface LyricLine {
  at: number;
  text: string;
}

export async function fetchLyrics(
  value: string,
  signal: AbortSignal,
): Promise<LyricLine[]> {
  let lrc = value;
  if (lrc.search(LRC_TAG) < 0) {
    const response = await fetch(value, { signal });
    if (!response.ok) return [];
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
  return lyrics.sort((a, b) => a.at - b.at);
}
