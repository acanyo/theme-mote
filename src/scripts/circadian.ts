/**
 * Circadian window light: gently harmonizes Mote's four-corner ambient wash
 * with the visitor's local time of day (dawn / day / dusk / night) without
 * altering accent colors or prose contrast.
 */
import { uiText } from "./i18n";
export type DayPhase = "dawn" | "day" | "dusk" | "night";

export const CIRCADIAN_KEY = "mote-circadian";
export const CIRCADIAN_EVENT = "mote:circadian";

export const DAY_PHASE_LABELS: Record<DayPhase, string> = {
  dawn: uiText("晨曦", "Dawn"),
  day: uiText("午后", "Afternoon"),
  dusk: uiText("日落", "Sunset"),
  night: uiText("深夜", "Night"),
};

const root = document.documentElement;

export function resolveDayPhase(date = new Date()): DayPhase {
  const hour = date.getHours();
  if (hour >= 5 && hour < 9) return "dawn";
  if (hour >= 9 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "dusk";
  return "night";
}

export function currentDayPhase(): DayPhase {
  const raw = root.dataset.dayphase;
  if (raw === "dawn" || raw === "day" || raw === "dusk" || raw === "night") {
    return raw;
  }
  return resolveDayPhase();
}

export function isCircadianEnabled(): boolean {
  return root.dataset.circadian !== "false";
}

export function syncDayPhase(): DayPhase {
  const phase = resolveDayPhase();
  if (root.dataset.dayphase !== phase) {
    root.dataset.dayphase = phase;
    document.dispatchEvent(new CustomEvent(CIRCADIAN_EVENT));
  }
  return phase;
}

/** Visitor override; `null` returns to the site's backend default. */
export function setCircadian(enabled: boolean | null) {
  const effective =
    enabled ?? (root.dataset.circadianDefault !== "false");
  root.dataset.circadian = effective ? "true" : "false";
  root.dataset.dayphase = resolveDayPhase();
  try {
    if (enabled === null) localStorage.removeItem(CIRCADIAN_KEY);
    else localStorage.setItem(CIRCADIAN_KEY, String(enabled));
  } catch {
    /* Storage is optional. */
  }
  document.dispatchEvent(new CustomEvent(CIRCADIAN_EVENT));
}

export function initCircadian() {
  syncDayPhase();
  window.setInterval(syncDayPhase, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) syncDayPhase();
  });
}
