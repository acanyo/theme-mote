/**
 * Wraps a `.prose pre` element in a non-scrolling `.code-block` shell with an
 * optional two-tier `.code-block-head` bar so the language badge, copy button,
 * and fold bar never scroll horizontally or overlap the first line of code.
 * Plugin-managed blocks (such as `<shiki-code>`) are left untouched.
 */
export function isPluginManagedCodeBlock(pre: HTMLElement): boolean {
  return Boolean(pre.closest("shiki-code"));
}

export function ensureCodeBlock(pre: HTMLElement): HTMLElement {
  const parent = pre.parentElement;
  if (parent?.classList.contains("code-block")) {
    syncCodeBlockLang(parent, pre);
    return parent;
  }

  const wrapper = document.createElement("div");
  wrapper.className = "code-block";
  syncCodeBlockLang(wrapper, pre);
  pre.replaceWith(wrapper);
  wrapper.append(pre);
  return wrapper;
}

export function ensureCodeBlockHead(wrapper: HTMLElement): HTMLElement {
  const existing = wrapper.querySelector<HTMLElement>(
    ":scope > .code-block-head",
  );
  if (existing) {
    syncHeadLang(existing, wrapper.dataset.lang ?? "");
    return existing;
  }

  const head = document.createElement("div");
  head.className = "code-block-head";

  const langEl = document.createElement("span");
  langEl.className = "code-block-lang";
  head.append(langEl);
  syncHeadLang(head, wrapper.dataset.lang ?? "");

  wrapper.prepend(head);
  return head;
}

export function syncCodeBlocksForStyle(
  useHeaderBar: boolean,
  root: ParentNode = document,
) {
  root.querySelectorAll<HTMLElement>(".prose .code-block").forEach((block) => {
    const head = block.querySelector<HTMLElement>(":scope > .code-block-head");
    const copyBtn = block.querySelector<HTMLElement>(".code-copy-btn");

    if (useHeaderBar) {
      if (!copyBtn) return;
      const targetHead = ensureCodeBlockHead(block);
      if (copyBtn.parentElement !== targetHead) {
        targetHead.append(copyBtn);
      }
      return;
    }

    if (head) {
      if (copyBtn && copyBtn.parentElement === head) {
        block.append(copyBtn);
      }
      head.remove();
    }
  });
}

function syncCodeBlockLang(wrapper: HTMLElement, pre: HTMLElement) {
  if (!wrapper.dataset.lang) {
    const codeEl = pre.querySelector("code");
    const lang =
      pre.dataset.lang ||
      codeEl?.className.match(/language-([\w+-]+)/i)?.[1] ||
      "";
    if (lang) {
      wrapper.dataset.lang = lang;
    }
  }
  if (pre.dataset.lang) {
    delete pre.dataset.lang;
  }
  const head = wrapper.querySelector<HTMLElement>(":scope > .code-block-head");
  if (head) {
    syncHeadLang(head, wrapper.dataset.lang ?? "");
  }
}

function syncHeadLang(head: HTMLElement, lang: string) {
  const langEl = head.querySelector<HTMLElement>(".code-block-lang");
  if (!langEl) return;
  langEl.textContent = lang || "CODE";
  langEl.classList.toggle("is-generic", !lang);
}
