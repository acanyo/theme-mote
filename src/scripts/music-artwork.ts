import {
  isSameOriginUrl,
  loadImagePalette,
  sampleImagePalette,
  type AdaptivePalette,
} from "./image-palette";

export function bindMusicArtwork(panel: HTMLElement, cover: HTMLImageElement) {
  const palettes = new Map<
    string,
    { result: Promise<AdaptivePalette | null>; color?: AdaptivePalette | null }
  >();
  let coverUrl = "";

  function applyPalette(palette: AdaptivePalette | null) {
    const colors = [
      ["--music-primary-light", palette?.primaryLight],
      ["--music-primary-dark", palette?.primaryDark],
      ["--music-secondary-light", palette?.secondaryLight],
      ["--music-secondary-dark", palette?.secondaryDark],
    ] as const;
    for (const [property, color] of colors) {
      if (color) panel.style.setProperty(property, color);
      else panel.style.removeProperty(property);
    }
  }

  cover.addEventListener("load", () => {
    const url = cover.currentSrc;
    if (url !== coverUrl || !cover.naturalWidth) return;
    cover.hidden = false;

    let entry = palettes.get(url);
    if (!entry) {
      const decoded = isSameOriginUrl(url)
        ? sampleImagePalette(cover, true)
        : null;
      entry = {
        result: decoded
          ? Promise.resolve(decoded)
          : loadImagePalette(url, true),
      };
      palettes.set(url, entry);
      const oldest = palettes.keys().next().value;
      if (palettes.size > 48 && oldest) palettes.delete(oldest);
    }
    const cached = entry;
    void entry.result.then((palette) => {
      cached.color = palette;
      if (coverUrl === url && !cover.hidden) applyPalette(palette);
    });
  });

  cover.addEventListener("error", () => {
    cover.hidden = true;
    applyPalette(null);
  });

  return (url: string) => {
    if (coverUrl === url) return;
    coverUrl = url;
    cover.hidden = true;
    applyPalette(palettes.get(url)?.color ?? null);
    if (url) cover.src = url;
    else cover.removeAttribute("src");
  };
}
