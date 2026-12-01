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
          block.slice(cursor, match.index + boundary.length),
          link,
        );
        cursor = match.index + token.length;
        inlineTags.add(tag);
      }
      paragraph.append(block.slice(cursor));
      return paragraph.outerHTML.replaceAll("\n", "<br>");
    });

  const separateTags = selectedTags.filter((tag) => !inlineTags.has(tag));
  if (separateTags.length) {
    // The plugin editor restores selected tags from links in the saved content.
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
  };
}
