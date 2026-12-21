import { uiText } from "./i18n";
import { Editor } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";

export interface MomentEditorOptions {
  root: HTMLElement;
  mount: HTMLElement;
  existingTags: string[];
  signal: AbortSignal;
  onFiles: (files: File[]) => void;
  onSubmit: () => void;
  onChange?: () => void;
}

export interface MomentEditorController {
  getHTML: () => string;
  isEmpty: () => boolean;
  clear: () => void;
  focus: () => void;
  setEditable: (editable: boolean) => void;
  closePopovers: () => boolean;
  destroy: () => void;
}

interface TagQueryState {
  from: number;
  to: number;
  query: string;
}

const TAG_TRIGGER_RE =
  /(?:^|[\s，。！？、；：,.!?;:（(\[「『“])[#＃]([\p{L}\p{M}\p{N}_-]{0,32})$/u;

function extractMediaFiles(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const files: File[] = [];
  if (data.files && data.files.length > 0) {
    for (const file of Array.from(data.files)) {
      if (
        file.type.startsWith("image/") ||
        file.type.startsWith("video/") ||
        file.type.startsWith("audio/")
      ) {
        files.push(file);
      }
    }
  } else if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (
        file &&
        (file.type.startsWith("image/") ||
          file.type.startsWith("video/") ||
          file.type.startsWith("audio/"))
      ) {
        files.push(file);
      }
    }
  }
  return files;
}

function normalizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme =
    /^(?:https?:\/\/|mailto:|\/)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme, window.location.origin);
    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:" &&
      parsed.protocol !== "mailto:"
    ) {
      return null;
    }
    return withScheme.startsWith("/") ? withScheme : parsed.href;
  } catch {
    return null;
  }
}

export function createMomentEditor({
  root,
  mount,
  existingTags,
  signal,
  onFiles,
  onSubmit,
  onChange,
}: MomentEditorOptions): MomentEditorController {
  const writing = mount.closest<HTMLElement>(".moment-compose-writing") ?? root;
  const cmdButtons = root.querySelectorAll<HTMLButtonElement>("[data-editor-cmd]");
  const bubble = root.querySelector<HTMLElement>("[data-editor-bubble]");
  const linkBar = root.querySelector<HTMLElement>("[data-editor-link-bar]");
  const linkInput = root.querySelector<HTMLInputElement>(
    "[data-editor-link-input]",
  );
  const linkApply = root.querySelector<HTMLButtonElement>(
    "[data-editor-link-apply]",
  );
  const linkRemove = root.querySelector<HTMLButtonElement>(
    "[data-editor-link-remove]",
  );
  const linkClose = root.querySelector<HTMLButtonElement>(
    "[data-editor-link-close]",
  );
  const tagSuggest = root.querySelector<HTMLElement>("[data-editor-tag-suggest]");
  const tagSuggestList = root.querySelector<HTMLElement>(
    "[data-editor-tag-suggest-list]",
  );

  const knownTags = [...new Set(existingTags)];
  let tagState: TagQueryState | null = null;
  let tagOptions: string[] = [];
  let tagActiveIndex = 0;
  let linkOpen = false;
  let destroyed = false;

  const hideBubble = () => {
    if (bubble) bubble.hidden = true;
  };

  const hideTagSuggest = () => {
    tagState = null;
    tagOptions = [];
    tagActiveIndex = 0;
    if (tagSuggest) tagSuggest.hidden = true;
  };

  const closeLinkBar = (refocus = false) => {
    linkOpen = false;
    if (linkBar) linkBar.hidden = true;
    if (refocus && !destroyed) {
      editor.commands.focus();
    }
  };

  const openLinkBar = () => {
    if (!linkBar || !linkInput) return;
    hideBubble();
    hideTagSuggest();
    linkOpen = true;
    linkBar.hidden = false;
    const prevHref = (editor.getAttributes("link").href as string | undefined) ?? "";
    linkInput.value = prevHref;
    if (linkRemove) {
      linkRemove.hidden = !editor.isActive("link");
    }
    linkInput.focus();
    linkInput.select();
  };

  const applyLink = () => {
    if (!linkInput) return;
    const raw = linkInput.value.trim();
    if (!raw) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      closeLinkBar(true);
      return;
    }
    const href = normalizeLinkUrl(raw);
    if (!href) {
      linkInput.setCustomValidity(uiText("请输入有效的 http(s) 链接地址", "Enter a valid HTTP or HTTPS URL"));
      linkInput.reportValidity();
      return;
    }
    linkInput.setCustomValidity("");
    const { from, to } = editor.state.selection;
    if (from === to && !editor.isActive("link")) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: raw,
          marks: [{ type: "link", attrs: { href } }],
        })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href })
        .run();
    }
    closeLinkBar(true);
  };

  const updateToolbarState = () => {
    if (destroyed) return;
    cmdButtons.forEach((button) => {
      const cmd = button.dataset.editorCmd;
      let active = false;
      let disabled = false;
      switch (cmd) {
        case "bold":
          active = editor.isActive("bold");
          break;
        case "italic":
          active = editor.isActive("italic");
          break;
        case "underline":
          active = editor.isActive("underline");
          break;
        case "strike":
          active = editor.isActive("strike");
          break;
        case "code":
          active = editor.isActive("code");
          break;
        case "codeBlock":
          active = editor.isActive("codeBlock");
          break;
        case "blockquote":
          active = editor.isActive("blockquote");
          break;
        case "bulletList":
          active = editor.isActive("bulletList");
          break;
        case "orderedList":
          active = editor.isActive("orderedList");
          break;
        case "link":
          active = editor.isActive("link") || linkOpen;
          break;
        case "undo":
          disabled = !editor.can().undo();
          break;
        case "redo":
          disabled = !editor.can().redo();
          break;
      }
      if (cmd !== "undo" && cmd !== "redo") {
        button.setAttribute("aria-pressed", String(active));
      }
      button.disabled = disabled || !editor.isEditable;
    });
  };

  const updateBubblePosition = () => {
    if (!bubble || destroyed || linkOpen || !editor.isEditable) {
      hideBubble();
      return;
    }
    const { from, to, empty } = editor.state.selection;
    if (empty || editor.isActive("codeBlock")) {
      hideBubble();
      return;
    }
    const selectedText = editor.state.doc.textBetween(from, to, " ").trim();
    if (!selectedText) {
      hideBubble();
      return;
    }

    try {
      const start = editor.view.coordsAtPos(from);
      const end = editor.view.coordsAtPos(to);
      const containerRect = writing.getBoundingClientRect();
      bubble.hidden = false;
      const bubbleWidth = bubble.offsetWidth || 210;
      const centerX = (start.left + end.right) / 2 - containerRect.left;
      const clampedX = Math.max(
        bubbleWidth / 2 + 6,
        Math.min(containerRect.width - bubbleWidth / 2 - 6, centerX),
      );
      const topY = Math.max(4, start.top - containerRect.top - 42);
      bubble.style.left = `${clampedX}px`;
      bubble.style.top = `${topY}px`;
    } catch {
      hideBubble();
    }
  };

  const insertTagChoice = (tag: string) => {
    if (!tagState || !tag) {
      hideTagSuggest();
      return;
    }
    const { from, to } = tagState;
    hideTagSuggest();
    editor
      .chain()
      .focus()
      .insertContentAt({ from, to }, `#${tag} `)
      .run();
  };

  const renderTagSuggest = () => {
    if (!tagSuggest || !tagSuggestList || !tagState || !tagOptions.length) {
      hideTagSuggest();
      return;
    }

    tagSuggestList.replaceChildren(
      ...tagOptions.map((tag, index) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "moment-tag-suggest-item";
        btn.setAttribute("role", "option");
        btn.setAttribute("aria-selected", String(index === tagActiveIndex));
        btn.dataset.suggestTag = tag;
        const hash = document.createElement("span");
        hash.className = "moment-tag-suggest-hash";
        hash.textContent = "#";
        const label = document.createElement("span");
        label.textContent = tag;
        btn.append(hash, label);
        if (!knownTags.includes(tag)) {
          const hint = document.createElement("span");
          hint.className = "moment-tag-suggest-new";
          hint.textContent = uiText("新建", "Create");
          btn.append(hint);
        }
        return btn;
      }),
    );

    try {
      const caret = editor.view.coordsAtPos(tagState.to);
      const containerRect = writing.getBoundingClientRect();
      tagSuggest.hidden = false;
      const width = tagSuggest.offsetWidth || 180;
      const left = Math.max(
        6,
        Math.min(containerRect.width - width - 6, caret.left - containerRect.left),
      );
      const top = caret.bottom - containerRect.top + 6;
      tagSuggest.style.left = `${left}px`;
      tagSuggest.style.top = `${top}px`;
    } catch {
      hideTagSuggest();
    }
  };

  const updateTagSuggest = () => {
    if (!tagSuggest || destroyed || linkOpen || !editor.isEditable) {
      hideTagSuggest();
      return;
    }
    const { from, empty } = editor.state.selection;
    if (
      !empty ||
      editor.isActive("code") ||
      editor.isActive("codeBlock") ||
      editor.isActive("link")
    ) {
      hideTagSuggest();
      return;
    }

    const $from = editor.state.selection.$from;
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\u0000");
    const match = TAG_TRIGGER_RE.exec(textBefore);
    if (!match) {
      hideTagSuggest();
      return;
    }

    const query = match[1] ?? "";
    const triggerStart = from - query.length - 1;
    const lower = query.toLocaleLowerCase();
    const matches = knownTags
      .filter((t) => t.toLocaleLowerCase().includes(lower))
      .slice(0, 6);

    const options = [...matches];
    if (query && !options.some((t) => t.toLocaleLowerCase() === lower)) {
      options.push(query);
    }
    if (!options.length) {
      hideTagSuggest();
      return;
    }

    tagState = { from: triggerStart, to: from, query };
    tagOptions = options;
    tagActiveIndex = Math.min(tagActiveIndex, options.length - 1);
    renderTagSuggest();
  };

  const runCommand = (cmd: string) => {
    if (destroyed || !editor.isEditable) return;
    switch (cmd) {
      case "bold":
        editor.chain().focus().toggleBold().run();
        break;
      case "italic":
        editor.chain().focus().toggleItalic().run();
        break;
      case "underline":
        editor.chain().focus().toggleUnderline().run();
        break;
      case "strike":
        editor.chain().focus().toggleStrike().run();
        break;
      case "code":
        editor.chain().focus().toggleCode().run();
        break;
      case "codeBlock":
        editor.chain().focus().toggleCodeBlock().run();
        break;
      case "blockquote":
        editor.chain().focus().toggleBlockquote().run();
        break;
      case "bulletList":
        editor.chain().focus().toggleBulletList().run();
        break;
      case "orderedList":
        editor.chain().focus().toggleOrderedList().run();
        break;
      case "link":
        if (linkOpen) {
          closeLinkBar(true);
        } else {
          openLinkBar();
        }
        break;
      case "undo":
        editor.chain().focus().undo().run();
        break;
      case "redo":
        editor.chain().focus().redo().run();
        break;
    }
    updateToolbarState();
  };

  const editor = new Editor({
    element: mount,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: "https",
          HTMLAttributes: {
            rel: "noopener noreferrer",
            target: "_blank",
          },
        },
      }),
      Placeholder.configure({
        placeholder: uiText("此刻想写点什么？支持 Markdown 快捷输入，输入 # 关联标签…", "What’s on your mind? Use Markdown shortcuts and # for tags…"),
      }),
    ],
    editorProps: {
      attributes: {
        class: "moment-editor-prosemirror prose",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": uiText("瞬间正文", "Moment text"),
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          onSubmit();
          return true;
        }
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          openLinkBar();
          return true;
        }
        if (tagState && tagOptions.length > 0) {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            tagActiveIndex = (tagActiveIndex + 1) % tagOptions.length;
            renderTagSuggest();
            return true;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            tagActiveIndex =
              (tagActiveIndex - 1 + tagOptions.length) % tagOptions.length;
            renderTagSuggest();
            return true;
          }
          if (
            (event.key === "Enter" || event.key === "Tab") &&
            !event.isComposing
          ) {
            event.preventDefault();
            insertTagChoice(tagOptions[tagActiveIndex]);
            return true;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            hideTagSuggest();
            return true;
          }
        }
        return false;
      },
      handlePaste: (_view, event) => {
        const files = extractMediaFiles(event.clipboardData);
        if (!files.length) return false;
        event.preventDefault();
        onFiles(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = extractMediaFiles(event.dataTransfer);
        if (!files.length) return false;
        event.preventDefault();
        onFiles(files);
        return true;
      },
    },
    onUpdate: () => {
      updateToolbarState();
      updateTagSuggest();
      onChange?.();
    },
    onSelectionUpdate: () => {
      updateToolbarState();
      updateBubblePosition();
      updateTagSuggest();
    },
    onBlur: ({ event }) => {
      const next = event?.relatedTarget as Node | null;
      if (next && (bubble?.contains(next) || tagSuggest?.contains(next))) return;
      window.setTimeout(() => {
        if (destroyed) return;
        const active = document.activeElement;
        if (
          active &&
          (bubble?.contains(active) ||
            tagSuggest?.contains(active) ||
            mount.contains(active))
        ) {
          return;
        }
        hideBubble();
        hideTagSuggest();
      }, 120);
    },
  });

  cmdButtons.forEach((button) => {
    // Prevent button focus from collapsing the text selection before command runs
    button.addEventListener(
      "mousedown",
      (event) => {
        if (button.dataset.editorCmd !== "link") {
          event.preventDefault();
        }
      },
      { signal },
    );
    button.addEventListener(
      "click",
      () => {
        const cmd = button.dataset.editorCmd;
        if (cmd) runCommand(cmd);
      },
      { signal },
    );
  });

  linkApply?.addEventListener("click", applyLink, { signal });
  linkClose?.addEventListener("click", () => closeLinkBar(true), { signal });
  linkRemove?.addEventListener(
    "click",
    () => {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      closeLinkBar(true);
    },
    { signal },
  );
  linkInput?.addEventListener(
    "input",
    () => {
      linkInput.setCustomValidity("");
    },
    { signal },
  );
  linkInput?.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        applyLink();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeLinkBar(true);
      }
    },
    { signal },
  );

  tagSuggestList?.addEventListener(
    "mousedown",
    (event) => {
      event.preventDefault();
    },
    { signal },
  );
  tagSuggestList?.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const item = event.target.closest<HTMLButtonElement>("[data-suggest-tag]");
      const tag = item?.dataset.suggestTag;
      if (tag) insertTagChoice(tag);
    },
    { signal },
  );

  updateToolbarState();

  return {
    getHTML: () => editor.getHTML(),
    isEmpty: () => editor.isEmpty,
    clear: () => {
      hideBubble();
      hideTagSuggest();
      closeLinkBar(false);
      editor.commands.clearContent(true);
      updateToolbarState();
    },
    focus: () => {
      editor.commands.focus("end");
    },
    setEditable: (editable: boolean) => {
      editor.setEditable(editable, false);
      if (!editable) {
        hideBubble();
        hideTagSuggest();
        closeLinkBar(false);
      }
      updateToolbarState();
    },
    closePopovers: () => {
      let closed = false;
      if (linkOpen) {
        closeLinkBar(true);
        closed = true;
      }
      if (tagState) {
        hideTagSuggest();
        closed = true;
      }
      if (bubble && !bubble.hidden) {
        hideBubble();
        closed = true;
      }
      return closed;
    },
    destroy: () => {
      destroyed = true;
      hideBubble();
      hideTagSuggest();
      closeLinkBar(false);
      editor.destroy();
    },
  };
}
