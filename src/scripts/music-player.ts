import { bindMusicArtwork } from "./music-artwork";
import { bindMusicPanel } from "./music-panel";
import { motionAllowed, onMotionChange } from "./motion";
import {
  MetingError,
  fetchLyrics,
  fetchMetingPlaylist,
  readManualPlaylist,
  type LyricLine,
  type MusicTrack,
} from "./music-source";

const PREFERENCES_KEY = "mote-music-preferences";
const MODES = ["list", "one", "shuffle"] as const;
const MODE_LABELS = { list: "列表循环", one: "单曲循环", shuffle: "随机播放" };

function readPreferences(defaultVolume?: string) {
  let stored: { volume?: unknown; mode?: unknown } | null = null;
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
  const audio = get<HTMLAudioElement>("audio");
  const showArtwork = bindMusicArtwork(panel, get<HTMLImageElement>("cover"));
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

  const { source, api, resource, server, type, params, volume } = panel.dataset;
  const preferences = readPreferences(volume);
  let mode = preferences.mode;
  let tracks: MusicTrack[] | null = null;
  let loading = false;
  let selected = -1;
  let loadedIndex = -1;
  let lyrics: LyricLine[] = [];
  let lyricRequest: AbortController | null = null;
  let trackTransition: Animation | undefined;

  function setStatus(message = "", retry = false) {
    if (ui.status.textContent !== message) ui.status.textContent = message;
    ui.retry.hidden = !retry;
    ui.feedback.hidden = !message && !retry;
  }

  function savePreferences() {
    try {
      localStorage.setItem(
        PREFERENCES_KEY,
        JSON.stringify({ volume: ui.volume.valueAsNumber, mode }),
      );
    } catch {
      // Playback works without storage.
    }
  }

  function updateMode() {
    audio.loop = mode === "one";
    panel.dataset.mode = mode;
    const label = `播放顺序：${MODE_LABELS[mode]}`;
    ui.mode.setAttribute("aria-label", label);
    ui.mode.dataset.tip = label;
  }

  function updateVolume() {
    audio.volume = ui.volume.valueAsNumber / 100;
    audio.muted = ui.volume.valueAsNumber === 0;
    setRange(ui.volume);
  }

  function updateTimeline() {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const current = formatTime(audio.currentTime);
    const total = formatTime(duration);
    ui.current.textContent = current;
    ui.duration.textContent = total;
    ui.seek.disabled = duration <= 0;
    setRange(
      ui.seek,
      duration > 0 ? (audio.currentTime / duration) * 100 : 0,
      ui.waveform,
    );
    ui.seek.setAttribute("aria-valuetext", `${current} / ${total}`);
    const line =
      lyrics.findLast((entry) => entry.at <= audio.currentTime)?.text ?? "";
    if (ui.lyric.textContent !== line) ui.lyric.textContent = line;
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
    lyricRequest?.abort();
    lyricRequest = null;
    lyrics = [];
    ui.lyric.hidden = true;
  }

  function loadLyrics(track: MusicTrack) {
    if (!track.lyrics || lyricRequest) return;
    const request = new AbortController();
    lyricRequest = request;
    void fetchLyrics(track.lyrics, request.signal)
      .then((lines) => {
        if (request.signal.aborted) return;
        lyrics = lines;
        ui.lyric.hidden = !lines.length;
        updateTimeline();
      })
      .catch(() => {
        if (lyricRequest === request) lyricRequest = null;
      });
  }

  const playbackError = "无法播放这首歌曲，可重试或切换歌曲。";

  function playTrack(index: number) {
    const track = tracks?.[index];
    if (!track) return;
    if (selected !== index) showTrack(index, track);
    if (loadedIndex !== index) {
      audio.src = track.url;
      loadedIndex = index;
      syncPlayback();
      updateTimeline();
    } else if (audio.error) {
      audio.load();
    } else if (audio.ended) {
      audio.currentTime = 0;
    }

    setStatus();
    void audio
      .play()
      .then(() => {
        if (selected === index && !audio.paused) loadLyrics(track);
      })
      .catch((error: unknown) => {
        if (
          selected !== index ||
          (error instanceof DOMException && error.name === "AbortError")
        )
          return;
        setStatus(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "请再次点击播放。"
            : playbackError,
        );
      });
  }

  function skip(step: -1 | 1) {
    const length = tracks?.length ?? 0;
    if (!length) return;
    let next = (selected + step + length) % length;
    if (mode === "shuffle" && length > 1) {
      const pick = Math.floor(Math.random() * (length - 1));
      next = pick >= selected ? pick + 1 : pick;
    }
    playTrack(next);
  }

  function renderQueue(playlist: MusicTrack[]) {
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

  async function loadTracks() {
    if (loading || tracks) return;
    loading = true;
    const online = source === "meting";
    if (online) setStatus("正在加载歌单…");
    try {
      tracks = online
        ? await fetchMetingPlaylist({ api, resource, server, type, params })
        : readManualPlaylist(
            panel.querySelector<HTMLTemplateElement>("[data-music-settings]"),
          );
      const first = tracks[0];
      if (!first) {
        setStatus(
          online
            ? "未找到歌曲，请检查 Meting 资源设置。"
            : "歌单还没有添加歌曲。",
        );
        return;
      }
      renderQueue(tracks);
      showTrack(0, first);
      ui.play.disabled = false;
      ui.prev.disabled = ui.next.disabled = tracks.length < 2;
      setStatus();
    } catch (error: unknown) {
      if (error instanceof MetingError) {
        setStatus(error.message, error.retryable);
      } else {
        setStatus("歌单加载失败，请稍后重试。", true);
      }
    } finally {
      loading = false;
    }
  }

  function syncPlayback(isAudible = false) {
    const canPause = !audio.paused && !audio.ended && !audio.error;
    const playing = isAudible && canPause;
    panel.toggleAttribute("data-can-pause", canPause);
    panel.toggleAttribute("data-playing", playing);
    for (const button of toggles)
      button.toggleAttribute("data-playing", playing);
    ui.play.setAttribute("aria-label", canPause ? "暂停" : "播放");
    ui.stateText.textContent = playing
      ? "正在播放"
      : canPause
        ? "缓冲中"
        : audio.currentTime > 0 && !audio.ended && !audio.error
          ? "已暂停"
          : "待播放";
  }

  ui.play.addEventListener("click", () => {
    if (audio.paused || audio.ended || audio.error) playTrack(selected);
    else audio.pause();
  });
  ui.prev.addEventListener("click", () => skip(-1));
  ui.next.addEventListener("click", () => skip(1));
  ui.mode.addEventListener("click", () => {
    mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length]!;
    updateMode();
    savePreferences();
  });
  ui.volume.addEventListener("input", () => {
    updateVolume();
    savePreferences();
  });
  ui.seek.addEventListener("input", () => {
    if (!Number.isFinite(audio.duration)) return;
    audio.currentTime = (ui.seek.valueAsNumber / 100) * audio.duration;
    updateTimeline();
  });
  ui.retry.addEventListener("click", () => {
    get("close").focus({ preventScroll: true });
    void loadTracks();
  });
  ui.queueToggle.addEventListener("click", () => {
    ui.queue.hidden = !ui.queue.hidden;
    ui.queueToggle.setAttribute("aria-expanded", String(!ui.queue.hidden));
  });
  audio.addEventListener("play", () => syncPlayback());
  audio.addEventListener("playing", () => syncPlayback(true));
  audio.addEventListener("waiting", () => syncPlayback());
  audio.addEventListener("pause", () => syncPlayback());
  audio.addEventListener("ended", () => {
    syncPlayback();
    skip(1);
  });
  audio.addEventListener("error", () => {
    syncPlayback();
    setStatus(playbackError);
  });
  audio.addEventListener("durationchange", updateTimeline);
  audio.addEventListener("timeupdate", updateTimeline);
  ui.volume.value = String(preferences.volume);
  updateVolume();
  updateMode();
  onMotionChange((allowed) => {
    if (!allowed) trackTransition?.cancel();
  });

  // The player is outside #main so Swup can close the panel without losing playback.
  return bindMusicPanel(panel, toggles, () => void loadTracks());
}
