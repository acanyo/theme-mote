/**
 * Control center: opened from the header button, the context menu or Shift + A.
 * Coordinates appearance mode (light/dark/auto), accent palette, typography
 * (font/size), rain & motion toggles, preference reset, and quick shortcuts.
 */
import { english, uiText } from "./i18n";
import { openRandomPost, openSearch } from "./actions";
import { resetAmbientPreset } from "./ambient-audio";
import {
  CIRCADIAN_EVENT,
  DAY_PHASE_LABELS,
  currentDayPhase,
  isCircadianEnabled,
  setCircadian,
} from "./circadian";
import { COVER_PALETTE_EVENT } from "./cover-palette";
import { syncCodeBlocksForStyle } from "./code-block";
import { MOTION_EVENT } from "./motion";
import {
  PALETTE_EVENT,
  currentPalette,
  isPalette,
  setPalette,
} from "./palette";
import {
  SCHEME_EVENT,
  currentSchemeMode,
  setScheme,
  type SchemeMode,
} from "./scheme";
import { createOverlay, type Overlay } from "./overlay";
import { OPEN_FOOTPRINTS_EVENT } from "./footprints";
import { toast } from "./toast";

export function initControlCenter(showShortcuts: () => void): Overlay | null {
  const root = document.querySelector<HTMLElement>("[data-cc]");
  if (!root) return null;
  const overlay = createOverlay(root);

  document
    .querySelectorAll<HTMLElement>("[data-cc-open]")
    .forEach((button) =>
      button.addEventListener("click", () => overlay.toggle(button)),
    );

  // A full visit refreshes localized menus, settings and Swup's page cache.
  root
    .querySelectorAll<HTMLButtonElement>("[data-language]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const language = button.dataset.language;
        if (!language || button.getAttribute("aria-pressed") === "true") return;
        const url = new URL(window.location.href);
        url.searchParams.set("language", language);
        window.location.assign(url);
      });
    });

  // 1. Appearance Mode (Light / Dark / Auto)
  const schemeBtns = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-scheme-pick]"),
  );
  const syncSchemeBtns = () => {
    const mode = currentSchemeMode();
    schemeBtns.forEach((btn) => {
      const active = btn.dataset.schemePick === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  };
  schemeBtns.forEach((btn) =>
    btn.addEventListener("click", (event) => {
      const pick = btn.dataset.schemePick as SchemeMode | undefined;
      if (pick === "light" || pick === "dark" || pick === "auto") {
        setScheme(pick, false, event);
      }
    }),
  );
  document.addEventListener(SCHEME_EVENT, syncSchemeBtns);
  syncSchemeBtns();

  // 1b. Visual Style (Minimal / Frost)
  const visualStyleBtns = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-visual-style-pick]"),
  );
  const currentVisualStyle = () =>
    document.documentElement.dataset.visualStyle === "frost"
      ? "frost"
      : "minimal";
  const syncVisualStyleBtns = () => {
    const activeStyle = currentVisualStyle();
    visualStyleBtns.forEach((btn) => {
      const active = btn.dataset.visualStylePick === activeStyle;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  };
  const applyVisualStyle = (
    next: "minimal" | "frost" | null,
    silent = false,
  ) => {
    const docRoot = document.documentElement;
    const siteDefault =
      docRoot.dataset.visualStyleDefault === "frost" ? "frost" : "minimal";
    const resolved = next ?? siteDefault;
    docRoot.dataset.visualStyle = resolved;
    try {
      if (next === null || next === siteDefault) {
        localStorage.removeItem("mote-visual-style");
      } else {
        localStorage.setItem("mote-visual-style", next);
      }
    } catch {
      /* Storage is optional. */
    }
    syncCodeBlocksForStyle(resolved === "frost");
    syncVisualStyleBtns();
    if (!silent) {
      toast(
        resolved === "frost"
          ? uiText("视觉质感：微光玻璃", "Visual style · Frost")
          : uiText("视觉质感：极简白纸", "Visual style · Minimal"),
        "info",
      );
    }
  };
  visualStyleBtns.forEach((btn) =>
    btn.addEventListener("click", () => {
      const pick = btn.dataset.visualStylePick;
      if (pick === "minimal" || pick === "frost") {
        if (pick === currentVisualStyle()) return;
        applyVisualStyle(pick);
      }
    }),
  );
  syncVisualStyleBtns();

  // 2. Accent Palette Swatches + Live Label
  const swatches = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-palette-pick]"),
  );
  const paletteLabel = root.querySelector<HTMLElement>("[data-palette-label]");
  const syncSwatches = () => {
    const docRoot = document.documentElement;
    const coverOnPage =
      docRoot.dataset.coverPaletteActive === "true" &&
      docRoot.dataset.coverPaletteOverride !== "true";
    const active = coverOnPage ? "custom" : currentPalette();
    let activeName = coverOnPage
      ? uiText("随封面取色", "From cover")
      : uiText("站点默认", "Site default");
    swatches.forEach((swatch) => {
      const matched = swatch.dataset.palettePick === active;
      swatch.setAttribute("aria-checked", String(matched));
      if (matched) {
        if (swatch.dataset.palettePick === "custom" && coverOnPage) {
          activeName = uiText("随封面取色", "From cover");
        } else if (swatch.dataset.paletteName) {
          activeName = swatch.dataset.paletteName;
        }
      }
    });
    if (paletteLabel) paletteLabel.textContent = activeName;
  };
  swatches.forEach((swatch) =>
    swatch.addEventListener("click", () => {
      const pick = swatch.dataset.palettePick;
      if (!isPalette(pick)) return;
      const docRoot = document.documentElement;
      const isDefaultSlot = pick === docRoot.dataset.paletteDefault;
      if (docRoot.dataset.coverPaletteActive === "true") {
        if (isDefaultSlot) delete docRoot.dataset.coverPaletteOverride;
        else docRoot.dataset.coverPaletteOverride = "true";
      }
      setPalette(isDefaultSlot ? null : pick);
      const isCoverDefault =
        isDefaultSlot && docRoot.dataset.coverPaletteActive === "true";
      toast(
        english
          ? `Accent · ${isCoverDefault ? "From cover" : (swatch.dataset.paletteName ?? pick)}`
          : `强调色：${isCoverDefault ? "随封面取色" : (swatch.dataset.paletteName ?? pick)}`,
        "info",
      );
    }),
  );
  document.addEventListener(PALETTE_EVENT, syncSwatches);
  document.addEventListener(COVER_PALETTE_EVENT, syncSwatches);
  syncSwatches();

  // 2b. Circadian Window Light Toggle
  const circadianBtn = root.querySelector<HTMLButtonElement>(
    "[data-circadian-toggle]",
  );
  const circadianPhase = root.querySelector<HTMLElement>(
    "[data-circadian-phase]",
  );
  const syncCircadian = () => {
    const enabled = isCircadianEnabled();
    const phaseLabel = DAY_PHASE_LABELS[currentDayPhase()];
    circadianBtn?.setAttribute("aria-pressed", String(enabled));
    if (circadianPhase) circadianPhase.textContent = phaseLabel;
  };
  circadianBtn?.addEventListener("click", () => {
    const next = !isCircadianEnabled();
    setCircadian(next);
    const phaseLabel = DAY_PHASE_LABELS[currentDayPhase()];
    toast(
      next
        ? english
          ? `Daylight on · ${phaseLabel}`
          : `昼夜窗光已开启 · 当前：${phaseLabel}`
        : uiText("已关闭昼夜窗光", "Daylight off"),
      "info",
    );
  });
  document.addEventListener(CIRCADIAN_EVENT, syncCircadian);
  syncCircadian();

  // 3. Reset Preferences to Site Defaults
  const resetBtn = root.querySelector<HTMLButtonElement>("[data-cc-reset]");
  resetBtn?.addEventListener("click", (event) => {
    delete document.documentElement.dataset.coverPaletteOverride;
    setScheme(null, true, event);
    applyVisualStyle(null, true);
    setPalette(null);
    setCircadian(null);
    delete document.documentElement.dataset.motion;
    try {
      localStorage.removeItem("mote-motion");
      localStorage.removeItem("mote-prose-font");
      localStorage.removeItem("mote-prose-size");
    } catch {
      /* Storage is optional. */
    }
    delete document.documentElement.dataset.proseFont;
    delete document.documentElement.dataset.proseSize;
    resetAmbientPreset();
    document.dispatchEvent(new CustomEvent(MOTION_EVENT));
    document.dispatchEvent(new CustomEvent("mote:reader-sync"));
    toast(uiText("已恢复默认阅读偏好", "Reading preferences reset"), "success");
  });

  // 4. Compact Footer Shortcuts
  const actions: Record<string, () => void> = {
    random: () => {
      overlay.close();
      if (!openRandomPost()) toast(uiText("还没有其他文章", "No other posts"));
    },
    footprints: () => {
      overlay.close();
      document.dispatchEvent(new CustomEvent(OPEN_FOOTPRINTS_EVENT));
    },
    search: () => {
      overlay.close();
      openSearch();
    },
    shortcuts: () => {
      overlay.close();
      showShortcuts();
    },
  };
  root.addEventListener("click", (event) => {
    const tile = (event.target as Element).closest<HTMLElement>(
      "[data-action]",
    );
    if (tile) actions[tile.dataset.action ?? ""]?.();
  });

  return overlay;
}
