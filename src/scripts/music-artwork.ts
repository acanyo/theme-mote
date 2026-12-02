import {
  isSameOriginUrl,
  loadImagePalette,
  sampleImagePalette,
  type AdaptivePalette,
} from "./image-palette";

export function bindMusicArtwork(
  panel: HTMLElement,
  cover: HTMLImageElement,
  mirrors: { targets?: HTMLElement[]; cover?: HTMLImageElement | null } = {},
) {
  const palettes = new Map<
    string,
    { result: Promise<AdaptivePalette | null>; color?: AdaptivePalette | null }
  >();
  const paletteTargets = [panel, ...(mirrors.targets ?? [])];
  const miniCover = mirrors.cover ?? null;
  let coverUrl = "";
  let requestToken = 0;

  function applyPalette(palette: AdaptivePalette | null) {
    const colors = [
      ["--music-primary-light", palette?.primaryLight],
      ["--music-primary-dark", palette?.primaryDark],
      ["--music-secondary-light", palette?.secondaryLight],
      ["--music-secondary-dark", palette?.secondaryDark],
    ] as const;
    for (const target of paletteTargets) {
      for (const [property, color] of colors) {
        if (color) target.style.setProperty(property, color);
        else target.style.removeProperty(property);
      }
    }
  }

  function handleLoaded(token: number) {
    if (token !== requestToken || !coverUrl || !cover.naturalWidth) return;
    cover.hidden = false;
    if (miniCover) {
      miniCover.src = cover.currentSrc || coverUrl;
      miniCover.hidden = false;
    }

    const paletteUrl = cover.currentSrc || coverUrl;
    let entry = palettes.get(paletteUrl);
    if (!entry) {
      const decoded = isSameOriginUrl(paletteUrl)
        ? sampleImagePalette(cover, true)
        : null;
      entry = {
        result: decoded
          ? Promise.resolve(decoded)
          : loadImagePalette(paletteUrl, true),
      };
      palettes.set(paletteUrl, entry);
      const oldest = palettes.keys().next().value;
      if (palettes.size > 48 && oldest) palettes.delete(oldest);
    }
    const cached = entry;
    void entry.result.then((palette) => {
      cached.color = palette;
      if (token === requestToken && !cover.hidden) applyPalette(palette);
    });
  }

  cover.addEventListener("load", () => {
    handleLoaded(requestToken);
  });

  cover.addEventListener("error", () => {
    cover.hidden = true;
    if (miniCover) {
      miniCover.hidden = true;
      miniCover.removeAttribute("src");
    }
    applyPalette(null);
  });

  return (url: string) => {
    if (coverUrl === url) return;
    coverUrl = url;
    const token = ++requestToken;
    cover.hidden = true;
    if (miniCover) {
      miniCover.hidden = true;
      if (!url) miniCover.removeAttribute("src");
    }
    applyPalette(palettes.get(url)?.color ?? null);
    if (url) {
      cover.src = url;
      if (cover.complete && cover.naturalWidth > 0) {
        handleLoaded(token);
      }
    } else {
      cover.removeAttribute("src");
    }
  };
}
