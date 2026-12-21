import { english, uiText } from "./i18n";
import { bindMusicArtwork } from "./music-artwork";
import { bindMusicPanel } from "./music-panel";
import { motionAllowed, onMotionChange } from "./motion";
import { toast } from "./toast";
import {
  MetingError,
  fetchLyrics,
  fetchMetingPlaylist,
  readCachedMetingPlaylist,
  readManualPlaylist,
  type LyricLine,
  type MusicTrack,
} from "./music-source";

const PREFERENCES_KEY = "mote-music-preferences";
const MODES = ["list", "one", "shuffle"] as const;
const MODE_LABELS = { list: uiText("列表循环", "Repeat all"), one: uiText("单曲循环", "Repeat one"), shuffle: uiText("随机播放", "Shuffle") };
const STANDBY_TTL_MS = 10 * 60 * 1000;

function isSaveData(): boolean {
  const conn = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection;
  return Boolean(conn?.saveData);
}

function readPreferences(
  defaultVolume?: string,
  defaultFloatingLyric?: boolean,
) {
  let stored: {
    volume?: unknown;
    mode?: unknown;
    floatingLyric?: unknown;
  } | null = null;
  try {
    stored = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "null");
  } catch {
    // Storage is optional.
  }
  const volume =
    typeof stored?.volume === "number"
      ? stored.volume
      : Number(defaultVolume || 60);
  return {
    volume: Number.isFinite(volume) ? Math.min(100, Math.max(0, volume)) : 60,
    mode: MODES.find((option) => option === stored?.mode) ?? "list",
    floatingLyric:
      typeof stored?.floatingLyric === "boolean"
        ? stored.floatingLyric
        : (defaultFloatingLyric ?? true),
  };
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function setRange(
  input: HTMLInputElement,
  value = input.valueAsNumber,
  fill: HTMLElement = input,
) {
  input.value = String(value);
  fill.style.setProperty("--music-fill", `${input.value}%`);
}

export function initMusicPlayer() {
  const found = document.querySelector<HTMLElement>("[data-music-panel]");
  const toggles = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-music-toggle]"),
  );
  if (!found || !toggles.length) return null;
  const panel = found;

  const get = <T extends HTMLElement = HTMLElement>(name: string) =>
    panel.querySelector<T>(`[data-music-${name}]`)!;

  // Dual-buffered audio elements: standbyAudio resolves Meting 302 + buffers next track silently.
  const audioA = get<HTMLAudioElement>("audio");
  const audioB = document.createElement("audio");
  audioB.preload = "none";
  panel.append(audioB);

  let activeAudio = audioA;
  let standbyAudio = audioB;

  const floatBar = document.querySelector<HTMLElement>("[data-music-float]");
  const floatCover =
    floatBar?.querySelector<HTMLImageElement>("[data-music-float-cover]") ??
    null;
  const floatText =
    floatBar?.querySelector<HTMLElement>("[data-music-float-text]") ?? null;
  const floatOpen =
    floatBar?.querySelector<HTMLButtonElement>("[data-music-float-open]") ??
    null;
  const floatPlay =
    floatBar?.querySelector<HTMLButtonElement>("[data-music-float-play]") ??
    null;
  const floatClose =
    floatBar?.querySelector<HTMLButtonElement>("[data-music-float-close]") ??
    null;

  const showArtwork = bindMusicArtwork(panel, get<HTMLImageElement>("cover"), {
    targets: floatBar ? [floatBar] : [],
    cover: floatCover,
  });
  const ui = {
    info: get("info"),
    state: get("state"),
    stateText: get("state-text"),
    title: get("title"),
    artist: get("artist"),
    lyric: get("lyric"),
    play: get<HTMLButtonElement>("play"),
    prev: get<HTMLButtonElement>("prev"),
    next: get<HTMLButtonElement>("next"),
    mode: get<HTMLButtonElement>("mode"),
    lyricToggle: panel.querySelector<HTMLButtonElement>(
      "[data-music-lyric-toggle]",
    ),
    seek: get<HTMLInputElement>("seek"),
    waveform: get("waveform"),
    volume: get<HTMLInputElement>("volume"),
    current: get("current"),
    duration: get("duration"),
    feedback: get("feedback"),
    status: get("status"),
    retry: get<HTMLButtonElement>("retry"),
    count: get("count"),
    queueToggle: get<HTMLButtonElement>("queue-toggle"),
    queue: get<HTMLOListElement>("queue"),
  };

  const {
    source,
    api,
    resource,
    server,
    type,
    params,
    volume,
    floatingLyric: defaultFloatingAttr,
  } = panel.dataset;
  const metingSettings = { api, resource, server, type, params };
  const preferences = readPreferences(volume, defaultFloatingAttr !== "false");
  let mode = preferences.mode;
  let floatingLyric = preferences.floatingLyric;
  let tracks: MusicTrack[] | null = null;
  let loading = false;
  let selected = -1;
  let loadedIndex = -1;
  let activeLoadedAt = 0;
  let standbyIndex = -1;
  let standbyLoadedAt = 0;
  let plannedShuffleNext = -1;
  let lyrics: LyricLine[] = [];
  let lyricForUrl = "";
  let lyricRequest: AbortController | null = null;
  let trackTransition: Animation | undefined;
  let floatLyricTransition: Animation | undefined;
  let currentLyricLine = "";
  const warmedCovers = new Set<string>();

  function warmCover(url?: string) {
    if (!url || warmedCovers.has(url) || isSaveData()) return;
    warmedCovers.add(url);
    if (warmedCovers.size > 48) {
      const oldest = warmedCovers.values().next().value;
      if (oldest) warmedCovers.delete(oldest);
    }
    const img = new Image();
    img.decoding = "async";
    img.src = url;
  }

  function applyAudioPrefs(el: HTMLAudioElement) {
    el.volume = ui.volume.valueAsNumber / 100;
    el.muted = ui.volume.valueAsNumber === 0;
    el.loop = mode === "one";
  }

  function setStatus(message = "", retry = false) {
    if (ui.status.textContent !== message) ui.status.textContent = message;
    ui.retry.hidden = !retry;
    ui.feedback.hidden = !message && !retry;
  }

  function savePreferences() {
    try {
      localStorage.setItem(
        PREFERENCES_KEY,
        JSON.stringify({
          volume: ui.volume.valueAsNumber,
          mode,
          floatingLyric,
        }),
      );
    } catch {
      // Playback works without storage.
    }
  }

  function syncLyricToggle() {
    if (!ui.lyricToggle) return;
    ui.lyricToggle.setAttribute("aria-pressed", String(floatingLyric));
    const tip = floatingLyric ? uiText("悬浮歌词：已开启", "Floating lyrics on") : uiText("悬浮歌词：已关闭", "Floating lyrics off");
    ui.lyricToggle.dataset.tip = tip;
    ui.lyricToggle.setAttribute("aria-label", tip);
  }

  function syncFloatingBar() {
    if (!floatBar || !floatText) return;
    const canPause =
      !activeAudio.paused && !activeAudio.ended && !activeAudio.error;
    const track = selected >= 0 ? tracks?.[selected] : null;
    const visible = Boolean(floatingLyric && panel.hidden && canPause && track);
    floatBar.hidden = !visible;
    floatBar.toggleAttribute("data-can-pause", canPause);
    if (floatPlay) {
      const label = canPause ? uiText("暂停", "Pause") : uiText("播放", "Play");
      floatPlay.setAttribute("aria-label", label);
      floatPlay.dataset.tip = label;
    }
    if (!track) return;
    const fallback = track.artist
      ? `${track.title} · ${track.artist}`
      : track.title;
    const nextText = currentLyricLine || fallback;
    const isFallback = !currentLyricLine;
    floatText.dataset.fallback = String(isFallback);
    if (floatText.textContent !== nextText) {
      floatText.textContent = nextText;
      if (visible && motionAllowed()) {
        floatLyricTransition?.cancel();
        floatLyricTransition = floatText.animate(
          [
            { opacity: 0.28, transform: "translateY(3px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 200, easing: "cubic-bezier(.22, 1, .36, 1)" },
        );
      }
    }
  }

  function pickNextIndex(step: -1 | 1, commit = false): number {
    const length = tracks?.length ?? 0;
    if (!length) return -1;
    if (mode === "shuffle" && length > 1 && step === 1) {
      if (
        plannedShuffleNext < 0 ||
        plannedShuffleNext >= length ||
        plannedShuffleNext === selected
      ) {
        const pick = Math.floor(Math.random() * (length - 1));
        plannedShuffleNext = pick >= selected ? pick + 1 : pick;
      }
      const next = plannedShuffleNext;
      if (commit) plannedShuffleNext = -1;
      return next;
    }
    return (selected + step + length) % length;
  }

  function updateMode() {
    plannedShuffleNext = -1;
    applyAudioPrefs(activeAudio);
    applyAudioPrefs(standbyAudio);
    panel.dataset.mode = mode;
    const label = (english ? `Playback order · ${MODE_LABELS[mode]}` : `播放顺序：${MODE_LABELS[mode]}`);
    ui.mode.setAttribute("aria-label", label);
    ui.mode.dataset.tip = label;
    if (!activeAudio.paused) preloadStandby();
  }

  function updateVolume() {
    applyAudioPrefs(activeAudio);
    applyAudioPrefs(standbyAudio);
    setRange(ui.volume);
  }

  function updateTimeline() {
    const duration = Number.isFinite(activeAudio.duration)
      ? activeAudio.duration
      : 0;
    const current = formatTime(activeAudio.currentTime);
    const total = formatTime(duration);
    ui.current.textContent = current;
    ui.duration.textContent = total;
    ui.seek.disabled = duration <= 0;
    setRange(
      ui.seek,
      duration > 0 ? (activeAudio.currentTime / duration) * 100 : 0,
      ui.waveform,
    );
    ui.seek.setAttribute("aria-valuetext", `${current} / ${total}`);
    const line =
      lyrics.findLast((entry) => entry.at <= activeAudio.currentTime)?.text ??
      "";
    currentLyricLine = line;
    if (ui.lyric.textContent !== line) ui.lyric.textContent = line;
    syncFloatingBar();
  }

  function primeCurrentAudio(index: number) {
    const track = tracks?.[index];
    if (!track || isSaveData()) return;
    const expired = Date.now() - activeLoadedAt >= STANDBY_TTL_MS;
    if (loadedIndex === index && !activeAudio.error && !expired) return;
    if (!activeAudio.paused) return;
    activeAudio.preload = "metadata";
    activeAudio.src = track.url;
    loadedIndex = index;
    activeLoadedAt = Date.now();
    applyAudioPrefs(activeAudio);
    loadLyrics(track);
  }

  function preloadStandby() {
    if (!tracks || tracks.length < 2 || isSaveData()) return;
    const nextIdx = pickNextIndex(1, false);
    const nextTrack = tracks[nextIdx];
    if (!nextTrack || nextIdx === selected) return;

    warmCover(nextTrack.cover);

    const fresh =
      standbyIndex === nextIdx &&
      !standbyAudio.error &&
      Boolean(standbyAudio.src) &&
      Date.now() - standbyLoadedAt < STANDBY_TTL_MS;
    if (fresh) return;

    standbyIndex = nextIdx;
    standbyLoadedAt = Date.now();
    standbyAudio.pause();
    standbyAudio.preload = "auto";
    standbyAudio.src = nextTrack.url;
    applyAudioPrefs(standbyAudio);
    standbyAudio.load();
  }

  function showTrack(index: number, track: MusicTrack) {
    ui.queue.children[selected]?.firstElementChild?.removeAttribute(
      "aria-current",
    );
    ui.queue.children[index]?.firstElementChild?.setAttribute(
      "aria-current",
      "true",
    );
    selected = index;
    plannedShuffleNext = -1;
    ui.title.textContent = track.title;
    ui.artist.textContent = track.artist;
    ui.artist.hidden = !track.artist;
    ui.state.hidden = false;
    trackTransition?.cancel();
    if (!panel.hidden && motionAllowed()) {
      trackTransition = ui.info.animate(
        [
          { opacity: 0, transform: "translateY(7px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 270, easing: "cubic-bezier(.22, 1, .36, 1)" },
      );
    }
    showArtwork(track.cover);
    if (tracks && tracks.length > 1) {
      warmCover(tracks[(index + 1) % tracks.length]?.cover);
      warmCover(tracks[(index - 1 + tracks.length) % tracks.length]?.cover);
    }
    lyricRequest?.abort();
    lyricRequest = null;
    lyricForUrl = "";
    lyrics = [];
    currentLyricLine = "";
    ui.lyric.hidden = true;
    syncFloatingBar();
  }

  function loadLyrics(track: MusicTrack) {
    if (!track.lyrics) return;
    if (lyricForUrl === track.lyrics) return;
    lyricRequest?.abort();
    const request = new AbortController();
    lyricRequest = request;
    lyricForUrl = track.lyrics;
    void fetchLyrics(track.lyrics, request.signal)
      .then((lines) => {
        if (request.signal.aborted) return;
        lyrics = lines;
        ui.lyric.hidden = !lines.length;
        updateTimeline();
      })
      .catch(() => {
        if (lyricRequest === request) {
          lyricRequest = null;
          lyricForUrl = "";
        }
      });
  }

  const playbackError = uiText("无法播放这首歌曲，可重试或切换歌曲。", "Cannot play this track. Retry or skip it.");

  function playTrack(index: number) {
    const track = tracks?.[index];
    if (!track) return;
    if (selected !== index) showTrack(index, track);

    const standbyReady =
      standbyIndex === index &&
      !standbyAudio.error &&
      Boolean(standbyAudio.src) &&
      Date.now() - standbyLoadedAt < STANDBY_TTL_MS;

    if (standbyReady) {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      const previous = activeAudio;
      activeAudio = standbyAudio;
      standbyAudio = previous;
      loadedIndex = index;
      activeLoadedAt = standbyLoadedAt;
      standbyIndex = -1;
      standbyLoadedAt = 0;
      applyAudioPrefs(activeAudio);
      activeAudio.currentTime = 0;
      syncPlayback();
      updateTimeline();
    } else if (
      loadedIndex !== index ||
      Date.now() - activeLoadedAt >= STANDBY_TTL_MS
    ) {
      activeAudio.pause();
      activeAudio.preload = "auto";
      activeAudio.src = track.url;
      loadedIndex = index;
      activeLoadedAt = Date.now();
      applyAudioPrefs(activeAudio);
      syncPlayback();
      updateTimeline();
    } else if (activeAudio.error) {
      activeAudio.src = track.url;
      activeLoadedAt = Date.now();
      activeAudio.load();
    } else if (activeAudio.ended) {
      activeAudio.currentTime = 0;
    }

    setStatus();
    loadLyrics(track);
    activeAudio.preload = "auto";
    void activeAudio
      .play()
      .then(() => {
        if (selected === index && !activeAudio.paused) {
          loadLyrics(track);
        }
      })
      .catch((error: unknown) => {
        if (
          selected !== index ||
          (error instanceof DOMException && error.name === "AbortError")
        )
          return;
        setStatus(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? uiText("请再次点击播放。", "Press play again.")
            : playbackError,
        );
      });
  }

  function skip(step: -1 | 1) {
    const next = pickNextIndex(step, true);
    if (next < 0) return;
    playTrack(next);
  }

  function renderQueue(playlist: MusicTrack[]) {
    ui.queue.textContent = "";
    const fragment = document.createDocumentFragment();
    for (const [index, track] of playlist.entries()) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      const number = document.createElement("span");
      const title = document.createElement("span");
      const artist = document.createElement("span");
      button.type = "button";
      number.className = "num";
      number.textContent = String(index + 1);
      number.setAttribute("aria-hidden", "true");
      title.textContent = track.title;
      artist.className = "music-queue-artist";
      artist.textContent = track.artist;
      button.append(number, title, artist);
      button.addEventListener("click", () => playTrack(index));
      item.append(button);
      fragment.append(item);
    }
    ui.queue.append(fragment);
    ui.count.textContent = String(playlist.length);
    ui.count.hidden = playlist.length === 0;
    ui.queueToggle.disabled = false;
  }

  function hydratePlaylist(list: MusicTrack[], primeAudio: boolean) {
    tracks = list;
    const first = list[0];
    if (!first) {
      setStatus(
        source === "meting"
          ? uiText("未找到歌曲，请检查 Meting 资源设置。", "No songs found. Check the Meting settings.")
          : uiText("歌单还没有添加歌曲。", "This playlist is empty."),
      );
      return;
    }
    renderQueue(list);
    showTrack(0, first);
    ui.play.disabled = false;
    ui.prev.disabled = ui.next.disabled = list.length < 2;
    setStatus();
    if (primeAudio) primeCurrentAudio(0);
  }

  async function loadTracks(primeAudio = false, bypassCache = false) {
    if (tracks) {
      if (primeAudio && selected >= 0) primeCurrentAudio(selected);
      return;
    }
    if (loading) return;
    loading = true;
    const online = source === "meting";

    if (online && !bypassCache) {
      const cached = readCachedMetingPlaylist(metingSettings);
      if (cached) {
        hydratePlaylist(cached.tracks, primeAudio);
        loading = false;
        // Stale-while-revalidate: quietly refresh cache for next visit without disrupting playback.
        if (cached.stale) {
          void fetchMetingPlaylist(metingSettings).catch(() => {});
        }
        return;
      }
    }

    if (online) setStatus(uiText("正在加载歌单…", "Loading playlist…"));
    try {
      const fetched = online
        ? await fetchMetingPlaylist(metingSettings)
        : readManualPlaylist(
            panel.querySelector<HTMLTemplateElement>("[data-music-settings]"),
          );
      hydratePlaylist(fetched, primeAudio || !panel.hidden);
    } catch (error: unknown) {
      if (error instanceof MetingError) {
        setStatus(error.message, error.retryable);
      } else {
        setStatus(uiText("歌单加载失败，请稍后重试。", "Could not load playlist. Try again later."), true);
      }
    } finally {
      loading = false;
    }
  }

  function syncPlayback(isAudible = false) {
    const canPause =
      !activeAudio.paused && !activeAudio.ended && !activeAudio.error;
    const playing = isAudible && canPause;
    panel.toggleAttribute("data-can-pause", canPause);
    panel.toggleAttribute("data-playing", playing);
    floatBar?.toggleAttribute("data-playing", playing);
    for (const button of toggles)
      button.toggleAttribute("data-playing", playing);
    ui.play.setAttribute("aria-label", canPause ? uiText("暂停", "Pause") : uiText("播放", "Play"));
    ui.stateText.textContent = playing
      ? uiText("正在播放", "Playing")
      : canPause
        ? uiText("缓冲中", "Buffering")
        : activeAudio.currentTime > 0 &&
            !activeAudio.ended &&
            !activeAudio.error
          ? uiText("已暂停", "Paused")
          : uiText("待播放", "Ready to play");
    syncFloatingBar();
  }

  function bindAudioEvents(el: HTMLAudioElement) {
    el.addEventListener("play", () => {
      if (el === activeAudio) syncPlayback();
    });
    el.addEventListener("playing", () => {
      if (el !== activeAudio) return;
      syncPlayback(true);
      preloadStandby();
    });
    el.addEventListener("waiting", () => {
      if (el === activeAudio) syncPlayback();
    });
    el.addEventListener("pause", () => {
      if (el === activeAudio) syncPlayback();
    });
    el.addEventListener("ended", () => {
      if (el !== activeAudio) return;
      syncPlayback();
      skip(1);
    });
    el.addEventListener("error", () => {
      if (el !== activeAudio) return;
      syncPlayback();
      setStatus(playbackError);
    });
    el.addEventListener("durationchange", () => {
      if (el === activeAudio) updateTimeline();
    });
    el.addEventListener("timeupdate", () => {
      if (el === activeAudio) updateTimeline();
    });
  }

  bindAudioEvents(audioA);
  bindAudioEvents(audioB);

  // Warm playlist metadata on desktop hover over the header music button (zero audio bandwidth).
  for (const button of toggles) {
    button.addEventListener(
      "pointerenter",
      () => {
        void loadTracks(false);
      },
      { passive: true },
    );
  }

  ui.play.addEventListener("click", () => {
    if (activeAudio.paused || activeAudio.ended || activeAudio.error)
      playTrack(selected);
    else activeAudio.pause();
  });
  ui.prev.addEventListener("click", () => skip(-1));
  ui.next.addEventListener("click", () => skip(1));
  ui.mode.addEventListener("click", () => {
    mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length]!;
    updateMode();
    savePreferences();
  });
  ui.lyricToggle?.addEventListener("click", () => {
    floatingLyric = !floatingLyric;
    syncLyricToggle();
    syncFloatingBar();
    savePreferences();
    toast(
      floatingLyric ? uiText("悬浮歌词已开启（关闭面板后显示）", "Lyrics will appear when the panel closes") : uiText("已关闭悬浮歌词", "Floating lyrics off"),
      "info",
    );
  });
  ui.volume.addEventListener("input", () => {
    updateVolume();
    savePreferences();
  });
  ui.seek.addEventListener("input", () => {
    if (!Number.isFinite(activeAudio.duration)) return;
    activeAudio.currentTime =
      (ui.seek.valueAsNumber / 100) * activeAudio.duration;
    updateTimeline();
  });
  ui.retry.addEventListener("click", () => {
    get("close").focus({ preventScroll: true });
    tracks = null;
    void loadTracks(true, true);
  });
  ui.queueToggle.addEventListener("click", () => {
    ui.queue.hidden = !ui.queue.hidden;
    ui.queueToggle.setAttribute("aria-expanded", String(!ui.queue.hidden));
  });
  ui.volume.value = String(preferences.volume);
  updateVolume();
  updateMode();
  syncLyricToggle();
  onMotionChange((allowed) => {
    if (!allowed) {
      trackTransition?.cancel();
      floatLyricTransition?.cancel();
    }
  });

  // The player is outside #main so Swup can close the panel without losing playback.
  const panelCtrl = bindMusicPanel(
    panel,
    toggles,
    () => void loadTracks(true),
    () => syncFloatingBar(),
  );

  floatOpen?.addEventListener("click", () => panelCtrl.open());
  floatPlay?.addEventListener("click", () => {
    if (activeAudio.paused || activeAudio.ended || activeAudio.error)
      playTrack(selected);
    else activeAudio.pause();
  });
  floatClose?.addEventListener("click", () => {
    floatingLyric = false;
    syncLyricToggle();
    syncFloatingBar();
    savePreferences();
    toast(uiText("已隐藏悬浮歌词，可在播放器「词」中重新开启", "Show lyrics again in the player"), "info");
  });

  return panelCtrl;
}
