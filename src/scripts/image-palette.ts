const LIGHT_BASE_RGB: [number, number, number] = [255, 255, 255];
const DARK_BASE_RGB: [number, number, number] = [20, 20, 20];

export interface AdaptivePalette {
  primaryLight: string;
  primaryDark: string;
  secondaryLight: string;
  secondaryDark: string;
  themeLight: string;
  themeDark: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;

  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round(clamp((r + m) * 255, 0, 255)),
    Math.round(clamp((g + m) * 255, 0, 255)),
    Math.round(clamp((b + m) * 255, 0, 255)),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) =>
    clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function hslToHex(h: number, s: number, l: number): string {
  const [r, g, b] = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

function mixHexWithBase(
  hex: string,
  baseRgb: [number, number, number],
  ratio: number,
): string {
  const fg = parseHexColor(hex);
  if (!fg) return rgbToHex(baseRgb[0], baseRgb[1], baseRgb[2]);
  const r = baseRgb[0] + (fg[0] - baseRgb[0]) * ratio;
  const g = baseRgb[1] + (fg[1] - baseRgb[1]) * ratio;
  const b = baseRgb[2] + (fg[2] - baseRgb[2]) * ratio;
  return rgbToHex(r, g, b);
}

function relLuminance(r: number, g: number, b: number): number {
  const lin = (v: number) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastWith(r: number, g: number, b: number, bgLum: number): number {
  const lum = relLuminance(r, g, b);
  return (Math.max(lum, bgLum) + 0.05) / (Math.min(lum, bgLum) + 0.05);
}

function parseHexColor(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    return [r, g, b];
  }
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

/** Normalize raw primary + optional secondary hue/sat into WCAG AA-legible Mote tokens. */
function buildEditorialPalette(
  pHue: number,
  pSat: number,
  sHue?: number,
  sSat?: number,
): AdaptivePalette {
  const lightS = clamp(pSat, 0.38, 0.7);
  let lightL = 0.42;
  // Guarantee >= 4.6:1 contrast on #ffffff (luminance 1.0) across all 360° hues
  while (lightL > 0.2) {
    const [r, g, b] = hslToRgb(pHue, lightS, lightL);
    if (contrastWith(r, g, b, 1) >= 4.6) break;
    lightL -= 0.02;
  }

  const darkS = clamp(pSat, 0.42, 0.76);
  let darkL = 0.66;
  // Guarantee >= 5.2:1 contrast on #141414 (luminance ~0.007)
  const darkBgLum = relLuminance(20, 20, 20);
  while (darkL < 0.82) {
    const [r, g, b] = hslToRgb(pHue, darkS, darkL);
    if (contrastWith(r, g, b, darkBgLum) >= 5.2) break;
    darkL += 0.02;
  }

  const secHue = sHue ?? (pHue + 34) % 360;
  const secSat = clamp(sSat ?? pSat * 0.85, 0.34, 0.62);
  const primaryLight = hslToHex(pHue, lightS, lightL);
  const primaryDark = hslToHex(pHue, darkS, darkL);

  return {
    primaryLight,
    primaryDark,
    secondaryLight: hslToHex(secHue, secSat, 0.68),
    secondaryDark: hslToHex(secHue, clamp(secSat, 0.38, 0.66), 0.72),
    themeLight: mixHexWithBase(primaryLight, LIGHT_BASE_RGB, 0.12),
    themeDark: mixHexWithBase(primaryDark, DARK_BASE_RGB, 0.16),
  };
}

export function paletteFromHex(hex: string): AdaptivePalette | null {
  const rgb = parseHexColor(hex);
  if (!rgb) return null;
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  if (s < 0.08) {
    const primaryLight = hslToHex(h, 0.06, clamp(l, 0.16, 0.36));
    const primaryDark = hslToHex(h, 0.08, 0.78);
    return {
      primaryLight,
      primaryDark,
      secondaryLight: "#b8c0cc",
      secondaryDark: "#94a3b8",
      themeLight: mixHexWithBase(primaryLight, LIGHT_BASE_RGB, 0.08),
      themeDark: mixHexWithBase(primaryDark, DARK_BASE_RGB, 0.1),
    };
  }
  return buildEditorialPalette(h, s);
}

export function sampleImagePalette(
  img: HTMLImageElement,
  includeNeutral = false,
): AdaptivePalette | null {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  let data: Uint8ClampedArray;
  try {
    ctx.drawImage(img, 0, 0, size, size);
    data = ctx.getImageData(0, 0, size, size).data;
  } catch {
    // Tainted canvas (cross-origin cover without CORS headers) — silently fall back
    return null;
  }

  const BINS = 24;
  const binScore = new Float64Array(BINS);
  const binHueSin = new Float64Array(BINS);
  const binHueCos = new Float64Array(BINS);
  const binSatSum = new Float64Array(BINS);
  const binWeight = new Float64Array(BINS);

  let opaquePixels = 0;
  let validPixels = 0;
  let chromaticPixels = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 180) continue;
    opaquePixels += 1;
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    if (l < 0.07 || l > 0.94) continue;
    validPixels += 1;
    if (s < 0.12) continue;

    chromaticPixels += 1;
    const idx = Math.floor(h / (360 / BINS)) % BINS;
    const midLWeight = 1 - Math.abs(l - 0.5) * 1.15;
    const w = (0.3 + Math.pow(s, 1.35)) * Math.max(0.12, midLWeight);
    const rad = (h * Math.PI) / 180;

    binScore[idx] += w;
    binHueSin[idx] += Math.sin(rad) * w;
    binHueCos[idx] += Math.cos(rad) * w;
    binSatSum[idx] += s * w;
    binWeight[idx] += w;
  }

  // Article callers keep their theme colors when the cover has no dominant hue.
  if (validPixels < 20 || chromaticPixels / validPixels < 0.06) {
    return includeNeutral && opaquePixels >= 20
      ? paletteFromHex("#777777")
      : null;
  }

  let primaryIdx = -1;
  let maxScore = 0;
  for (let i = 0; i < BINS; i++) {
    if (binScore[i] > maxScore) {
      maxScore = binScore[i];
      primaryIdx = i;
    }
  }
  if (primaryIdx === -1 || binWeight[primaryIdx] <= 0) return null;

  const avgHue = (idx: number) => {
    const deg = (Math.atan2(binHueSin[idx], binHueCos[idx]) * 180) / Math.PI;
    return (deg + 360) % 360;
  };

  const pHue = avgHue(primaryIdx);
  const pSat = binSatSum[primaryIdx] / binWeight[primaryIdx];

  // Pick a complementary/analogous secondary hue at least 40° away if strongly present
  let secondaryIdx = -1;
  let secondaryScore = 0;
  for (let i = 0; i < BINS; i++) {
    if (binWeight[i] <= 0) continue;
    const candHue = avgHue(i);
    const rawDiff = Math.abs(candHue - pHue);
    const hueDist = Math.min(rawDiff, 360 - rawDiff);
    if (hueDist < 40) continue;
    if (binScore[i] > secondaryScore) {
      secondaryScore = binScore[i];
      secondaryIdx = i;
    }
  }

  const hasStrongSecondary =
    secondaryIdx !== -1 && secondaryScore >= maxScore * 0.22;
  const sHue = hasStrongSecondary ? avgHue(secondaryIdx) : undefined;
  const sSat = hasStrongSecondary
    ? binSatSum[secondaryIdx] / binWeight[secondaryIdx]
    : undefined;

  return buildEditorialPalette(pHue, pSat, sHue, sSat);
}

export function isSameOriginUrl(url: string): boolean {
  try {
    return new URL(url, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

export function loadImagePalette(url: string, includeNeutral = false) {
  return new Promise<AdaptivePalette | null>((resolve) => {
    const probe = new Image();
    probe.crossOrigin = "anonymous";
    probe.decoding = "async";
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      const result =
        ok && probe.naturalWidth > 0
          ? sampleImagePalette(probe, includeNeutral)
          : null;
      resolve(result);
    };
    probe.onload = () => finish(true);
    probe.onerror = () => finish(false);
    probe.src = url;
    if (probe.complete && probe.naturalWidth > 0) finish(true);
  });
}
