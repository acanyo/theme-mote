import { english, uiText } from "./i18n";
import { navigateTo } from "./actions";
import {
  createMomentName,
  getMomentPublishGroup,
  publishMoment,
  type MomentEmotion,
} from "./moment-api";
import { renderMomentHtml } from "./moment-content";
import type { MomentEditorController } from "./moment-editor";
import { getMomentCoordinates, lookupMomentLocation } from "./moment-location";
import { initMomentMedia } from "./moment-media";
import { initMomentTags } from "./moment-tags";
import { lookupMomentWeather } from "./moment-weather";
import { toast } from "./toast";

export function initMomentComposer(root: HTMLElement): () => void {
  const main = root.closest("#main");
  const trigger = main?.querySelector<HTMLButtonElement>("[data-compose-open]");
  const triggerLabel = trigger?.querySelector("[data-compose-trigger-label]");
  const form = root.querySelector("form");
  const fields = form?.querySelector("fieldset");
  const editorMount = root.querySelector<HTMLElement>("[data-compose-editor]");
  const weather = form?.querySelector<HTMLInputElement>(
    "input[name='weather']",
  );
  const locationInput = form?.querySelector<HTMLInputElement>(
    "input[name='location']",
  );
  const weatherNote = root.querySelector<HTMLElement>(
    "[data-compose-weather-note]",
  );
  const locationNote = root.querySelector<HTMLElement>(
    "[data-compose-location-note]",
  );
  const locate = root.querySelector<HTMLButtonElement>("[data-compose-locate]");
  const credit = root.querySelector<HTMLElement>("[data-compose-credit]");
  const message = root.querySelector<HTMLElement>("[data-compose-message]");
  const locationMessage = root.querySelector<HTMLElement>(
    "[data-compose-location-message]",
  );
  if (
    !trigger ||
    !triggerLabel ||
    !form ||
    !fields ||
    !editorMount ||
    !weather ||
    !locationInput ||
    !weatherNote ||
    !locationNote ||
    !locate ||
    !credit ||
    !message ||
    !locationMessage
  ) {
    return () => {};
  }

  const controller = new AbortController();
  const { signal } = controller;
  const tagLinks =
    main?.querySelectorAll<HTMLElement>("[data-moment-tag]") ?? [];
  const existingTags = Array.from(
    tagLinks,
    (link) => link.dataset.momentTag,
  ).filter((tag): tag is string => Boolean(tag));
  const tags = initMomentTags(form, existingTags, signal);
  const toolButtons = root.querySelectorAll<HTMLButtonElement>(
    "[data-compose-tool]",
  );
  const toolPanels = root.querySelectorAll<HTMLElement>("[data-compose-panel]");
  const moodTool = root.querySelector<HTMLButtonElement>(
    "[data-compose-tool='mood']",
  );
  const moodLabel = moodTool?.querySelector("[data-compose-mood-label]");
  const moodButtons = root.querySelectorAll<HTMLButtonElement>(
    "[data-compose-mood]",
  );
  const narrow = window.matchMedia("(max-width: 500px)");
  let activeTool: HTMLButtonElement | undefined;
  let selectedMood = "";
  let group: Awaited<ReturnType<typeof getMomentPublishGroup>>;
  let locationRequest: AbortController | undefined;
  let locationEdits = 0;
  let weatherEdits = 0;
  let automaticWeather = false;
  let submitting = false;
  let draftName: string | undefined;

  let editor: MomentEditorController | undefined;
  let editorPromise: Promise<MomentEditorController | undefined> | undefined;

  const media = initMomentMedia(root, () => group, signal);

  const ensureEditor = async (): Promise<
    MomentEditorController | undefined
  > => {
    if (editor) return editor;
    if (editorPromise) return editorPromise;

    editorMount.dataset.loading = "true";
    editorPromise = import("./moment-editor")
      .then(({ createMomentEditor }) => {
        if (signal.aborted || !editorMount.isConnected) return undefined;
        delete editorMount.dataset.loading;
        editor = createMomentEditor({
          root,
          mount: editorMount,
          existingTags,
          signal,
          onFiles: (files) => media.addFiles(files),
          onSubmit: () => {
            form.requestSubmit();
          },
          onChange: () => {
            if (message.textContent && !submitting) {
              message.textContent = "";
            }
          },
        });
        return editor;
      })
      .catch(() => {
        delete editorMount.dataset.loading;
        editorPromise = undefined;
        if (!signal.aborted) {
          message.textContent = uiText(
            "编辑器加载失败，请刷新页面后重试。",
            "Could not load the editor. Please refresh.",
          );
        }
        return undefined;
      });

    return editorPromise;
  };

  const setTool = (button?: HTMLButtonElement) => {
    activeTool = button;
    const panelId = button?.getAttribute("aria-controls");
    toolButtons.forEach((tool) => {
      tool.setAttribute("aria-expanded", String(tool === button));
    });
    toolPanels.forEach((panel) => {
      panel.hidden = panel.id !== panelId;
    });
  };

  const setMood = (value: string) => {
    selectedMood = value;
    if (moodLabel)
      moodLabel.textContent = value.split(" ").at(-1) || uiText("心情", "Mood");
    moodTool?.setAttribute(
      "aria-label",
      value
        ? english
          ? `Mood (${value})`
          : `心情（${value}）`
        : uiText("心情", "Mood"),
    );
    moodTool?.toggleAttribute("data-filled", Boolean(value));
    moodButtons.forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.composeMood === value),
      );
    });
  };

  const updateNotes = () => {
    for (const [field, note] of [
      [weather, weatherNote],
      [locationInput, locationNote],
    ] as const) {
      const value = field.value.trim();
      const label = note.querySelector("[data-compose-note-text]");
      if (label) label.textContent = value;
      note.hidden = !value;
    }
  };

  const cancelLocation = () => {
    if (!locationRequest) return;
    locationRequest.abort();
    locationRequest = undefined;
    locate.disabled = false;
    locationMessage.textContent = "";
  };

  const setOpen = (open: boolean) => {
    root.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    triggerLabel.textContent = open
      ? uiText("收起", "Collapse")
      : uiText("写瞬间", "New moment");
    if (!open) {
      cancelLocation();
      editor?.closePopovers();
    }
  };

  void getMomentPublishGroup(signal)
    .then((allowedGroup) => {
      if (!allowedGroup || signal.aborted) return;
      group = allowedGroup;
      trigger.hidden = false;
    })
    .catch((error) => {
      if (!signal.aborted)
        console.warn("[Mote] Unable to check moment permissions", error);
    });

  trigger.addEventListener(
    "click",
    () => {
      const open = root.hidden;
      setOpen(open);
      if (open) {
        void ensureEditor().then((instance) => {
          if (signal.aborted || root.hidden) return;
          if (narrow.matches) {
            root.focus();
          } else {
            instance?.focus();
          }
        });
      }
    },
    { signal },
  );

  toolButtons.forEach((button) => {
    button.addEventListener(
      "click",
      (event) => {
        const opening = activeTool !== button;
        setTool(opening ? button : undefined);
        if (
          opening &&
          (event.detail === 0 ||
            (!narrow.matches && button.dataset.composeTool === "tags"))
        ) {
          const panel = Array.from(toolPanels).find((item) => !item.hidden);
          const focusTarget =
            panel?.querySelector<HTMLElement>("button[aria-pressed='true']") ??
            panel?.querySelector<HTMLElement>("input, button");
          focusTarget?.focus();
        }
      },
      { signal },
    );
  });

  root.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.isComposing || submitting) return;
      if (editor?.closePopovers()) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (activeTool) {
        activeTool.focus();
        setTool();
      } else {
        setOpen(false);
        trigger.focus();
      }
    },
    { signal },
  );

  moodButtons.forEach((button) => {
    button.addEventListener(
      "click",
      () => {
        const value = button.dataset.composeMood ?? "";
        setMood(value === selectedMood ? "" : value);
      },
      { signal },
    );
  });

  locationInput.addEventListener(
    "input",
    () => {
      locationEdits += 1;
      if (!locationRequest) locationMessage.textContent = "";
      updateNotes();
    },
    { signal },
  );

  weather.addEventListener(
    "input",
    () => {
      weatherEdits += 1;
      automaticWeather = false;
      credit.hidden = true;
      if (!locationRequest) locationMessage.textContent = "";
      updateNotes();
    },
    { signal },
  );

  locate.addEventListener(
    "click",
    async () => {
      const request = new AbortController();
      locationRequest = request;
      const initialLocationEdits = locationEdits;
      const initialWeatherEdits = weatherEdits;
      locate.disabled = true;
      locationMessage.textContent = uiText(
        "正在获取当前位置…",
        "Finding location…",
      );

      try {
        const coords = await getMomentCoordinates(request.signal);
        locationMessage.textContent = uiText(
          "正在查询城市和天气…",
          "Looking up city and weather…",
        );
        const lookupSignal = AbortSignal.any([
          request.signal,
          AbortSignal.timeout(8000),
        ]);
        const [place, conditions] = await Promise.allSettled([
          lookupMomentLocation(coords, lookupSignal).then((value) => {
            if (
              !request.signal.aborted &&
              locationEdits === initialLocationEdits
            ) {
              locationInput.value = value;
              updateNotes();
            }
          }),
          lookupMomentWeather(coords, lookupSignal).then((value) => {
            if (
              !request.signal.aborted &&
              weatherEdits === initialWeatherEdits
            ) {
              weather.value = value;
              automaticWeather = true;
              credit.hidden = false;
              updateNotes();
            }
          }),
        ]);
        if (request.signal.aborted) return;

        const missing: string[] = [];
        if (
          place.status === "rejected" &&
          locationEdits === initialLocationEdits
        ) {
          missing.push(uiText("位置", "location"));
        }
        if (
          conditions.status === "rejected" &&
          weatherEdits === initialWeatherEdits
        ) {
          missing.push(uiText("天气", "weather"));
        }
        locationMessage.textContent = missing.length
          ? english
            ? `Could not get ${missing.join(" and ")}. Retry or enter manually.`
            : `未能获取${missing.join("和")}，可以重试或手动填写。`
          : "";
      } catch (error) {
        if (!request.signal.aborted) {
          locationMessage.textContent = (error as Error).message;
        }
      } finally {
        if (locationRequest === request) {
          locate.disabled = false;
          locationRequest = undefined;
        }
      }
    },
    { signal },
  );

  form.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();
      if (!group || submitting) return;

      const activeEditor = editor ?? (await ensureEditor());
      if (!activeEditor || signal.aborted) return;

      if (media.isUploading()) {
        message.textContent = uiText(
          "附件仍在上传中，请稍候片刻再发布。",
          "Wait for uploads to finish.",
        );
        return;
      }

      const selectedTags = tags?.getTags() ?? [];
      const rendered = renderMomentHtml(activeEditor.getHTML(), selectedTags);
      const medium = media.getMedia();

      if (!rendered.hasVisibleContent && medium.length === 0) {
        message.textContent = uiText(
          "请输入瞬间正文或附加至少一项媒体。",
          "Write something or attach media.",
        );
        activeEditor.focus();
        return;
      }

      if (media.hasFailed()) {
        message.textContent = uiText(
          "有未上传成功的媒体项，请先移除后再发布。",
          "Remove failed uploads before publishing.",
        );
        return;
      }

      const formData = new FormData(form);
      const mood = selectedMood;
      const location = locationInput.value.trim();
      const weatherValue = weather.value.trim();
      const visible =
        formData.get("visible") === "PRIVATE" ? "PRIVATE" : "PUBLIC";
      const emotion: MomentEmotion | undefined =
        mood || location || weatherValue
          ? {
              mood: mood || undefined,
              location: location || undefined,
              weather: weatherValue || undefined,
              weatherSource:
                weatherValue && automaticWeather ? "open-meteo" : undefined,
            }
          : undefined;

      submitting = true;
      cancelLocation();
      fields.disabled = true;
      activeEditor.setEditable(false);
      trigger.disabled = true;
      message.textContent = uiText("正在发布…", "Publishing…");

      try {
        draftName ??= createMomentName();
        const { spec } = await publishMoment(
          group,
          {
            name: draftName,
            html: rendered.html,
            tags: rendered.tags,
            medium,
            visible,
            emotion,
          },
          signal,
        );
        if (signal.aborted) return;
        const saved = spec.emotion;
        const missingEmotion =
          emotion &&
          (Object.keys(emotion) as Array<keyof MomentEmotion>).some(
            (field) => emotion[field] && emotion[field] !== saved?.[field],
          );
        const isPrivate = spec.visible === "PRIVATE";
        const approved = spec.approved === true;
        const outcome = approved
          ? isPrivate
            ? uiText("已发布，仅自己可见", "Published privately")
            : uiText("瞬间已发布", "Moment published")
          : uiText("瞬间已提交，等待审核", "Submitted for review");

        form.reset();
        activeEditor.clear();
        media.reset();
        tags?.reset();
        setTool();
        setMood("");
        updateNotes();
        draftName = undefined;
        automaticWeather = false;
        credit.hidden = true;
        locationMessage.textContent = "";
        message.textContent = "";
        setOpen(false);
        trigger.disabled = false;
        trigger.focus({ preventScroll: true });
        if (missingEmotion) {
          toast(
            english
              ? `${outcome}. Extra details could not be saved by this plugin.`
              : `${outcome}。当前瞬间插件未保存附加信息。`,
            "warn",
            4600,
          );
        } else {
          toast(outcome, "success");
        }
        if (approved) {
          navigateTo("/moments", { refresh: true });
        }
      } catch (error) {
        if (!signal.aborted) {
          message.textContent =
            error instanceof TypeError
              ? uiText(
                  "网络异常，可以重试以确认是否已提交。",
                  "Network error. Retry to check the submission.",
                )
              : (error as Error).message;
        }
      } finally {
        submitting = false;
        fields.disabled = false;
        activeEditor.setEditable(true);
        trigger.disabled = false;
      }
    },
    { signal },
  );

  return () => {
    controller.abort();
    editor?.destroy();
    editor = undefined;
    setOpen(false);
    trigger.hidden = true;
  };
}
