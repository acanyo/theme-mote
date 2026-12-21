import { english, uiText } from "./i18n";
import {
  createMomentMediaFromUrl,
  inferMediaType,
  uploadMomentAttachment,
  type MomentMedia,
  type MomentMediaType,
  type PublishGroup,
} from "./moment-api";

const MAX_MEDIA_ITEMS = 9;

interface MediaEntry {
  id: string;
  type: MomentMediaType;
  previewUrl: string;
  objectUrl?: string;
  media?: MomentMedia;
  status: "uploading" | "ready" | "error";
  error?: string;
  label: string;
}

export interface MomentMediaController {
  addFiles: (files: File[]) => void;
  getMedia: () => MomentMedia[];
  isUploading: () => boolean;
  hasFailed: () => boolean;
  reset: () => void;
}

export function initMomentMedia(
  root: HTMLElement,
  getGroup: () => PublishGroup | undefined,
  signal: AbortSignal,
): MomentMediaController {
  const listEl = root.querySelector<HTMLElement>("[data-compose-media-list]");
  const fileInput = root.querySelector<HTMLInputElement>(
    "[data-compose-media-file]",
  );
  const pickBtn = root.querySelector<HTMLButtonElement>(
    "[data-compose-media-pick]",
  );
  const urlInput = root.querySelector<HTMLInputElement>(
    "[data-compose-media-url]",
  );
  const typeSelect = root.querySelector<HTMLSelectElement>(
    "[data-compose-media-type]",
  );
  const urlAddBtn = root.querySelector<HTMLButtonElement>(
    "[data-compose-media-url-add]",
  );
  const statusEl = root.querySelector<HTMLElement>(
    "[data-compose-media-status]",
  );
  const toolBtn = root.querySelector<HTMLButtonElement>(
    "[data-compose-tool='media']",
  );
  const toolCount = toolBtn?.querySelector<HTMLElement>(
    "[data-compose-media-count]",
  );

  const entries: MediaEntry[] = [];
  let seq = 0;

  const setStatus = (text: string) => {
    if (statusEl) statusEl.textContent = text;
  };

  const syncBadge = () => {
    const count = entries.length;
    toolBtn?.toggleAttribute("data-filled", count > 0);
    if (toolCount) {
      toolCount.textContent = count > 0 ? String(count) : "";
      toolCount.hidden = count === 0;
    }
  };

  const render = () => {
    syncBadge();
    if (!listEl) return;
    listEl.hidden = entries.length === 0;
    listEl.replaceChildren(
      ...entries.map((entry) => {
        const card = document.createElement("div");
        card.className = `moment-media-item is-${entry.type.toLowerCase()} is-${entry.status}`;
        card.dataset.mediaId = entry.id;

        if (entry.type === "PHOTO") {
          const img = document.createElement("img");
          img.src = entry.previewUrl;
          img.alt = entry.label;
          img.loading = "lazy";
          img.decoding = "async";
          card.append(img);
        } else {
          const badge = document.createElement("span");
          badge.className = "moment-media-kind";
          badge.textContent = entry.type === "VIDEO" ? uiText("视频", "Video") : uiText("音频", "Audio");
          const name = document.createElement("span");
          name.className = "moment-media-name";
          name.textContent = entry.label;
          card.append(badge, name);
        }

        if (entry.status === "uploading") {
          const overlay = document.createElement("span");
          overlay.className = "moment-media-overlay";
          overlay.textContent = uiText("上传中…", "Uploading…");
          card.append(overlay);
        } else if (entry.status === "error") {
          const overlay = document.createElement("span");
          overlay.className = "moment-media-overlay is-error";
          overlay.textContent = uiText("失败", "Failed");
          overlay.title = entry.error ?? uiText("上传失败", "Upload failed");
          card.append(overlay);
        }

        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "moment-media-remove";
        remove.dataset.mediaRemove = entry.id;
        remove.setAttribute("aria-label", (english ? `Remove ${entry.label}` : `移除 ${entry.label}`));
        remove.textContent = "×";
        card.append(remove);

        return card;
      }),
    );
  };

  const revokeEntry = (entry: MediaEntry) => {
    if (entry.objectUrl) {
      URL.revokeObjectURL(entry.objectUrl);
      entry.objectUrl = undefined;
    }
  };

  const removeById = (id: string) => {
    const idx = entries.findIndex((item) => item.id === id);
    if (idx < 0) return;
    const [removed] = entries.splice(idx, 1);
    revokeEntry(removed);
    if (!entries.some((item) => item.status === "error")) {
      setStatus("");
    }
    render();
  };

  const addFiles = (files: File[]) => {
    const group = getGroup();
    if (!group || !files.length) return;

    const remaining = MAX_MEDIA_ITEMS - entries.length;
    if (remaining <= 0) {
      setStatus((english ? `Attach up to ${MAX_MEDIA_ITEMS} files.` : `最多附加 ${MAX_MEDIA_ITEMS} 个媒体文件。`));
      return;
    }

    const accepted = files
      .filter(
        (file) =>
          file.type.startsWith("image/") ||
          file.type.startsWith("video/") ||
          file.type.startsWith("audio/"),
      )
      .slice(0, remaining);

    if (!accepted.length) {
      setStatus(uiText("仅支持上传图片、视频或音频文件。", "Only photos, video and audio are supported."));
      return;
    }

    if (files.length > remaining) {
      setStatus((english ? `Selected the first ${remaining} files (limit ${MAX_MEDIA_ITEMS}).` : `已选取前 ${remaining} 个文件（单条瞬间最多 ${MAX_MEDIA_ITEMS} 个）。`));
    } else {
      setStatus("");
    }

    for (const file of accepted) {
      const id = `m-${++seq}`;
      const type = inferMediaType(file.type, file.name);
      const objectUrl = type === "PHOTO" ? URL.createObjectURL(file) : undefined;
      const entry: MediaEntry = {
        id,
        type,
        previewUrl: objectUrl ?? "",
        objectUrl,
        status: "uploading",
        label: file.name || uiText("媒体文件", "Media file"),
      };
      entries.push(entry);
      render();

      void uploadMomentAttachment(group, file, signal)
        .then((media) => {
          if (signal.aborted || !entries.includes(entry)) {
            revokeEntry(entry);
            return;
          }
          entry.media = media;
          entry.type = media.type;
          entry.status = "ready";
          if (media.type === "PHOTO") {
            entry.previewUrl = media.url;
            revokeEntry(entry);
          }
          render();
        })
        .catch((error) => {
          if (signal.aborted || !entries.includes(entry)) {
            revokeEntry(entry);
            return;
          }
          entry.status = "error";
          entry.error =
            error instanceof Error ? error.message : uiText("上传失败，请重试。", "Upload failed. Try again.");
          setStatus(entry.error);
          render();
        });
    }
  };

  const addFromUrl = () => {
    if (!urlInput) return;
    if (entries.length >= MAX_MEDIA_ITEMS) {
      setStatus((english ? `Attach up to ${MAX_MEDIA_ITEMS} files.` : `最多附加 ${MAX_MEDIA_ITEMS} 个媒体文件。`));
      return;
    }
    const forced = (typeSelect?.value || "") as MomentMediaType | "";
    const media = createMomentMediaFromUrl(
      urlInput.value,
      forced || undefined,
    );
    if (!media) {
      setStatus(uiText("请输入有效的图片 / 视频 / 音频链接地址。", "Enter a valid image, video or audio URL."));
      urlInput.focus();
      return;
    }
    if (entries.some((item) => item.media?.url === media.url)) {
      setStatus(uiText("该媒体链接已添加。", "This URL has already been added."));
      return;
    }
    const label =
      media.url.split("/").pop()?.split(/[?#]/, 1)[0] || uiText("外链媒体", "External media");
    entries.push({
      id: `m-${++seq}`,
      type: media.type,
      previewUrl: media.url,
      media,
      status: "ready",
      label,
    });
    urlInput.value = "";
    setStatus("");
    render();
  };

  pickBtn?.addEventListener("click", () => fileInput?.click(), { signal });
  fileInput?.addEventListener(
    "change",
    () => {
      if (fileInput.files?.length) {
        addFiles(Array.from(fileInput.files));
        fileInput.value = "";
      }
    },
    { signal },
  );

  urlAddBtn?.addEventListener("click", addFromUrl, { signal });
  urlInput?.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        addFromUrl();
      }
    },
    { signal },
  );

  listEl?.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const btn = event.target.closest<HTMLButtonElement>("[data-media-remove]");
      if (btn?.dataset.mediaRemove) {
        removeById(btn.dataset.mediaRemove);
      }
    },
    { signal },
  );

  // Drag-and-drop image/media files anywhere onto the composer card
  let dragDepth = 0;
  const hasFileDrag = (event: DragEvent) =>
    Array.from(event.dataTransfer?.types ?? []).includes("Files");

  root.addEventListener(
    "dragenter",
    (event) => {
      if (!hasFileDrag(event)) return;
      dragDepth += 1;
      root.classList.add("is-dragover");
    },
    { signal },
  );
  root.addEventListener(
    "dragover",
    (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
    },
    { signal },
  );
  root.addEventListener(
    "dragleave",
    (event) => {
      if (!hasFileDrag(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) root.classList.remove("is-dragover");
    },
    { signal },
  );
  root.addEventListener(
    "drop",
    (event) => {
      dragDepth = 0;
      root.classList.remove("is-dragover");
      if (!event.dataTransfer?.files?.length) return;
      // Avoid double-handling when drop lands directly inside ProseMirror (which calls onFiles)
      if (
        event.target instanceof Element &&
        event.target.closest(".moment-editor-prosemirror")
      ) {
        return;
      }
      event.preventDefault();
      addFiles(Array.from(event.dataTransfer.files));
    },
    { signal },
  );

  signal.addEventListener(
    "abort",
    () => {
      entries.forEach(revokeEntry);
    },
    { once: true },
  );

  return {
    addFiles,
    getMedia: () =>
      entries
        .filter((item): item is MediaEntry & { media: MomentMedia } =>
          Boolean(item.status === "ready" && item.media),
        )
        .map((item) => item.media),
    isUploading: () => entries.some((item) => item.status === "uploading"),
    hasFailed: () => entries.some((item) => item.status === "error"),
    reset() {
      entries.forEach(revokeEntry);
      entries.length = 0;
      if (urlInput) urlInput.value = "";
      setStatus("");
      render();
    },
  };
}
