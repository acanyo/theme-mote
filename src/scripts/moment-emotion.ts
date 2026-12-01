import {
  PUBLIC_MOMENTS_API,
  type MomentEmotion,
  type MomentResponse,
} from "./moment-api";

const EMOTION_SELECTOR = "[data-moment-emotion]";

function renderEmotion(row: HTMLElement, emotion: MomentEmotion) {
  for (const field of ["mood", "weather", "location"] as const) {
    const label = row.querySelector<HTMLElement>(`[data-emotion-${field}]`);
    if (!label) continue;
    const value = emotion[field]?.trim() ?? "";
    const text = label.querySelector("[data-emotion-text]") ?? label;
    text.textContent = value;
    label.hidden = !value;
  }

  const credit = row.querySelector<HTMLElement>("[data-emotion-credit]");
  if (credit) credit.hidden = emotion.weatherSource !== "open-meteo";
  row.hidden = !row.querySelector(":scope > span:not([hidden])");
}

export function initMomentEmotions(root: HTMLElement): () => void {
  const controller = new AbortController();
  const list = root.querySelector(".moment-list[data-list-items]");

  const read = async (rows: NodeListOf<HTMLElement> | HTMLElement[]) => {
    const byName = new Map<string, HTMLElement>();
    for (const row of rows) {
      if (row.dataset.momentEmotion) byName.set(row.dataset.momentEmotion, row);
    }

    if (!byName.size) return;
    try {
      // Read by name so this also works with filtered and incrementally loaded pages.
      const names = [...byName.keys()];
      const url = new URL(PUBLIC_MOMENTS_API, location.origin);
      if (names.length === 1) {
        url.pathname += `/${encodeURIComponent(names[0])}`;
      } else {
        url.searchParams.set(
          "fieldSelector",
          `metadata.name=(${names.join(",")})`,
        );
        url.searchParams.set("size", String(names.length));
      }

      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return;
      const moments: MomentResponse[] =
        names.length === 1
          ? [await response.json()]
          : (await response.json()).items;
      for (const moment of moments) {
        const row = byName.get(moment.metadata?.name ?? "");
        const emotion = moment.spec?.emotion;
        if (row && emotion) renderEmotion(row, emotion);
      }
    } catch {
      // The theme already renders each entry. Older plugin versions lack this metadata.
    }
  };

  const observer = new MutationObserver((records) => {
    const appended = records.flatMap(({ addedNodes }) =>
      [...addedNodes].flatMap((node) =>
        node instanceof HTMLElement
          ? [...node.querySelectorAll<HTMLElement>(EMOTION_SELECTOR)]
          : [],
      ),
    );
    void read(appended);
  });

  if (list) observer.observe(list, { childList: true });
  void read(root.querySelectorAll<HTMLElement>(EMOTION_SELECTOR));

  return () => {
    observer.disconnect();
    controller.abort();
  };
}
