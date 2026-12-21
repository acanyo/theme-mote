import { english } from "./i18n";
export function initMomentTags(
  root: HTMLElement,
  existing: string[],
  signal: AbortSignal,
) {
  const input = root.querySelector<HTMLInputElement>(
    "[data-compose-tag-input]",
  );
  const add = root.querySelector<HTMLButtonElement>("[data-compose-tag-add]");
  const chosen = root.querySelector<HTMLElement>("[data-compose-tag-selected]");
  const suggestions = root.querySelector<HTMLElement>(
    "[data-compose-tag-suggestions]",
  );
  const options = root.querySelector<HTMLElement>("[data-compose-tag-options]");
  if (!input || !add || !chosen || !suggestions || !options) return;

  const selected = new Set<string>();
  const known = [...new Set(existing)];
  const typedTag = () => input.value.trim().replace(/^[#＃]+\s*/, "");

  const makeTagButton = (tag: string, selectedTag: boolean) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "moment-compose-tag";
    button.dataset.tag = tag;
    button.textContent = `#${tag}`;
    button.setAttribute(
      "aria-label",
      (english ? `${selectedTag ? "Remove" : "Add"} tag ${tag}` : `${selectedTag ? "移除" : "添加"}标签 ${tag}`),
    );
    if (selectedTag) {
      const remove = document.createElement("span");
      remove.textContent = "×";
      remove.setAttribute("aria-hidden", "true");
      button.append(remove);
    }
    return button;
  };

  const renderSuggestions = () => {
    const tag = typedTag();
    const query = tag.toLocaleLowerCase();
    const matches = known
      .filter(
        (name) =>
          !selected.has(name) && name.toLocaleLowerCase().includes(query),
      )
      .slice(0, 6);
    add.disabled = !tag || selected.has(tag);
    suggestions.hidden = matches.length === 0;
    options.replaceChildren(
      ...matches.map((name) => makeTagButton(name, false)),
    );
  };

  const renderSelected = () => {
    chosen.hidden = selected.size === 0;
    chosen.replaceChildren(
      ...[...selected].map((name) => makeTagButton(name, true)),
    );
    renderSuggestions();
  };

  const select = (tag: string) => {
    if (!tag) return;
    selected.add(tag);
    input.value = "";
    renderSelected();
    input.focus();
  };

  input.addEventListener("input", renderSuggestions, { signal });
  input.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      select(typedTag());
    },
    { signal },
  );
  add.addEventListener("click", () => select(typedTag()), { signal });
  options.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const name =
        event.target.closest<HTMLButtonElement>("button[data-tag]")?.dataset
          .tag;
      if (name) select(name);
    },
    { signal },
  );
  chosen.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const name =
        event.target.closest<HTMLButtonElement>("button[data-tag]")?.dataset
          .tag;
      if (name && selected.delete(name)) {
        renderSelected();
        if (input.closest("[hidden]")) {
          root
            .querySelector<HTMLButtonElement>("[data-compose-tool='tags']")
            ?.focus();
        } else {
          input.focus();
        }
      }
    },
    { signal },
  );

  renderSuggestions();

  return {
    getTags: () => [...new Set([...selected, typedTag()].filter(Boolean))],
    reset() {
      selected.clear();
      input.value = "";
      renderSelected();
    },
  };
}
