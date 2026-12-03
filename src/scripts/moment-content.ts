const inlineTagPattern =
  /(^|[\s，。！？、；：,.!?;:（(\[「『“])[#＃]([\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*)(?=$|[\s，。！？、；：,.!?;:）)\]」』”])/gu;

function createTagLink(tag: string) {
  const link = document.createElement("a");
  link.className = "tag";
  link.href = `/moments?${new URLSearchParams({ tag })}`;
  link.dataset.pjax = "";
  link.textContent = tag;
  return link;
}

function isEmptyBlock(el: Element): boolean {
  if (el.tagName !== "P") return false;
  if (el.querySelector("img, video, audio, hr, pre, code")) return false;
  const text = (el.textContent ?? "").replace(/\u00a0/g, " ").trim();
  return text.length === 0;
}

function sanitizeLinks(root: ParentNode) {
  root.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((anchor) => {
    if (anchor.classList.contains("tag")) return;
    const rawHref = anchor.getAttribute("href")?.trim() ?? "";
    if (!rawHref) {
      anchor.removeAttribute("href");
      return;
    }
    try {
      const parsed = new URL(rawHref, window.location.origin);
      if (
        parsed.protocol !== "http:" &&
        parsed.protocol !== "https:" &&
        parsed.protocol !== "mailto:"
      ) {
        anchor.removeAttribute("href");
        return;
      }
      if (parsed.origin !== window.location.origin) {
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
      }
    } catch {
      anchor.removeAttribute("href");
    }
  });
}

function appendSeparateTags(
  container: ParentNode,
  selectedTags: string[],
  inlineTags: Set<string>,
) {
  const separateTags = selectedTags.filter((tag) => !inlineTags.has(tag));
  if (!separateTags.length) return;
  // The plugin editor restores selected tags from links in the saved content.
  const paragraph = document.createElement("p");
  paragraph.className = "moment-content-tags";
  for (const tag of separateTags) {
    if (paragraph.hasChildNodes()) paragraph.append(" ");
    paragraph.append(createTagLink(tag));
  }
  container.append(paragraph);
}

/**
 * Normalizes rich HTML produced by the Tiptap moment editor:
 * - Trims leading/trailing empty paragraphs
 * - Converts inline `#tag` tokens outside code/pre/links into Halo moment tag links
 * - Sanitizes anchor hrefs and adds rel/target on external links
 * - Appends separate panel-selected tags for plugin-moments console round-trip compatibility
 */
export function renderMomentHtml(rawHtml: string, selectedTags: string[]) {
  const tpl = document.createElement("template");
  tpl.innerHTML = rawHtml;
  const fragment = tpl.content;

  while (fragment.firstElementChild && isEmptyBlock(fragment.firstElementChild)) {
    fragment.firstElementChild.remove();
  }
  while (fragment.lastElementChild && isEmptyBlock(fragment.lastElementChild)) {
    fragment.lastElementChild.remove();
  }

  const inlineTags = new Set<string>();
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    const parent = current.parentElement;
    if (parent && !parent.closest("a, code, pre")) {
      textNodes.push(current as Text);
    }
    current = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const value = textNode.nodeValue ?? "";
    const matches = Array.from(value.matchAll(inlineTagPattern));
    if (!matches.length) continue;
    const replacement = document.createDocumentFragment();
    let cursor = 0;
    for (const match of matches) {
      const [token, boundary, tag] = match;
      const start = match.index ?? 0;
      const before = value.slice(cursor, start + boundary.length);
      if (before) replacement.append(before);
      const link = createTagLink(tag);
      link.dataset.momentInlineTag = "";
      replacement.append(link);
      cursor = start + token.length;
      inlineTags.add(tag);
    }
    const tail = value.slice(cursor);
    if (tail) replacement.append(tail);
    textNode.replaceWith(replacement);
  }

  sanitizeLinks(fragment);

  const visibleText = (fragment.textContent ?? "")
    .replace(/\u00a0/g, " ")
    .trim();
  const hasVisibleContent =
    visibleText.length > 0 || Boolean(fragment.querySelector("hr, pre"));

  appendSeparateTags(fragment, selectedTags, inlineTags);

  const wrapper = document.createElement("div");
  wrapper.append(fragment);

  return {
    html: wrapper.innerHTML,
    tags: [...new Set([...selectedTags, ...inlineTags])],
    hasVisibleContent,
  };
}

export function renderMomentContent(text: string, selectedTags: string[]) {
  const inlineTags = new Set<string>();
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((block) => {
      const paragraph = document.createElement("p");
      let cursor = 0;
      for (const match of block.matchAll(inlineTagPattern)) {
        const [token, boundary, tag] = match;
        const link = createTagLink(tag);
        link.dataset.momentInlineTag = "";
        paragraph.append(
          block.slice(cursor, (match.index ?? 0) + boundary.length),
          link,
        );
        cursor = (match.index ?? 0) + token.length;
        inlineTags.add(tag);
      }
      paragraph.append(block.slice(cursor));
      return paragraph.outerHTML.replaceAll("\n", "<br>");
    });

  const separateTags = selectedTags.filter((tag) => !inlineTags.has(tag));
  if (separateTags.length) {
    const paragraph = document.createElement("p");
    paragraph.className = "moment-content-tags";
    for (const tag of separateTags) {
      if (paragraph.hasChildNodes()) paragraph.append(" ");
      paragraph.append(createTagLink(tag));
    }
    paragraphs.push(paragraph.outerHTML);
  }

  return {
    html: paragraphs.join(""),
    tags: [...new Set([...selectedTags, ...inlineTags])],
    hasVisibleContent: text.trim().length > 0,
  };
}
