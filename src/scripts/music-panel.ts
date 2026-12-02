export function bindMusicPanel(
  panel: HTMLElement,
  toggles: HTMLButtonElement[],
  onOpen: () => void,
  onVisibilityChange?: (isOpen: boolean) => void,
) {
  const dismiss = panel.querySelector<HTMLButtonElement>("[data-music-close]")!;
  let opener: HTMLButtonElement | undefined;
  let frame = 0;

  const visibleToggle = () =>
    [opener, ...toggles].find(
      (button) =>
        button?.offsetWidth &&
        getComputedStyle(button).visibility === "visible",
    );

  function position(button: HTMLButtonElement) {
    const rect = button.getBoundingClientRect();
    const width = panel.offsetWidth;
    const viewport = document.documentElement.clientWidth;
    const edge = 12;
    const left = Math.max(
      edge,
      Math.min(rect.right - width, viewport - width - edge),
    );
    panel.style.setProperty("--music-left", `${Math.round(left)}px`);
    panel.style.setProperty("--music-top", `${Math.round(rect.bottom + 9)}px`);
    const anchor = rect.left + rect.width / 2 - panel.offsetLeft;
    panel.style.setProperty("--music-origin", `${Math.round(anchor)}px`);
  }

  function open(trigger?: HTMLButtonElement) {
    if (!panel.hidden) return;
    const anchor = trigger ?? visibleToggle() ?? toggles[0];
    opener = anchor;
    panel.hidden = false;
    panel.inert = false;
    if (anchor) position(anchor);
    for (const toggle of toggles)
      toggle.setAttribute("aria-expanded", "true");
    dismiss.focus({ preventScroll: true });
    onOpen();
    onVisibilityChange?.(true);
  }

  function close(restoreFocus = false) {
    if (panel.hidden) return;
    panel.inert = true;
    panel.hidden = true;
    for (const button of toggles) button.setAttribute("aria-expanded", "false");
    if (restoreFocus) visibleToggle()?.focus({ preventScroll: true });
    opener = undefined;
    onVisibilityChange?.(false);
  }

  for (const button of toggles) {
    button.addEventListener("click", () => {
      if (!panel.hidden) {
        close(true);
        return;
      }
      open(button);
    });
  }

  function dismissOutside(event: Event) {
    const target = event.target;
    if (panel.hidden || !(target instanceof Node)) return;
    if (
      !panel.contains(target) &&
      !toggles.some((button) => button.contains(target))
    )
      close();
  }

  dismiss.addEventListener("click", () => close(true));
  document.addEventListener("click", dismissOutside, { capture: true });
  document.addEventListener("focusin", dismissOutside);
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || panel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    },
    { capture: true },
  );

  const schedulePosition = () => {
    if (panel.hidden || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (panel.hidden) return;
      const button = visibleToggle();
      if (button) position(button);
    });
  };
  window.addEventListener("resize", schedulePosition);
  window.addEventListener("scroll", schedulePosition, { passive: true });

  return { open, close };
}
