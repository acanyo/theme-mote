const CONSOLE_GROUP = "console.api.moment.halo.run";
const USER_CENTER_GROUP = "uc.api.moment.halo.run";
export type PublishGroup = typeof CONSOLE_GROUP | typeof USER_CENTER_GROUP;

export const PUBLIC_MOMENTS_API = "/apis/api.moment.halo.run/v1alpha1/moments";
const UC_UPLOAD_API =
  "/apis/uc.api.storage.halo.run/v1alpha1/attachments/-/upload";
const CONSOLE_UPLOAD_API = "/apis/api.console.halo.run/v1alpha1/attachments/upload";

export type MomentMediaType = "PHOTO" | "VIDEO" | "AUDIO";

export interface MomentMedia {
  type: MomentMediaType;
  url: string;
  originType?: string;
}

export interface MomentEmotion {
  mood?: string;
  weather?: string;
  location?: string;
  weatherSource?: "open-meteo";
}

interface PolicyRule {
  apiGroups?: string[];
  resources?: string[];
  verbs?: string[];
  resourceNames?: string[];
}

interface PermissionResponse {
  roles?: { rules?: PolicyRule[] }[];
  permissions?: { rules?: PolicyRule[] }[];
}

interface AttachmentPayload {
  metadata?: { name?: string };
  spec?: { mediaType?: string };
  status?: { permalink?: string };
}

function includesRuleValue(values: string[] | undefined, target: string) {
  return values?.includes("*") || values?.includes(target);
}

export async function getMomentPublishGroup(
  signal: AbortSignal,
): Promise<PublishGroup | undefined> {
  const response = await fetch(
    "/apis/api.console.halo.run/v1alpha1/users/-/permissions",
    {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    },
  );
  if (!response.ok) return;

  const { roles = [], permissions = [] }: PermissionResponse =
    await response.json();
  const rules = [...roles, ...permissions].flatMap((role) => role.rules ?? []);
  return ([CONSOLE_GROUP, USER_CENTER_GROUP] as const).find((group) =>
    rules.some(
      (rule) =>
        includesRuleValue(rule.apiGroups, group) &&
        includesRuleValue(rule.resources, "moments") &&
        includesRuleValue(rule.verbs, "create") &&
        (!rule.resourceNames?.length || rule.resourceNames[0] === "*"),
    ),
  );
}

export function inferMediaType(
  mime?: string,
  urlOrName = "",
): MomentMediaType {
  const normalized = (mime ?? "").toLowerCase();
  if (normalized.startsWith("video/")) return "VIDEO";
  if (normalized.startsWith("audio/")) return "AUDIO";
  if (normalized.startsWith("image/")) return "PHOTO";

  const clean = urlOrName.split(/[?#]/, 1)[0].toLowerCase();
  if (/\.(?:mp4|webm|mov|m4v|ogv)$/.test(clean)) return "VIDEO";
  if (/\.(?:mp3|wav|ogg|m4a|flac|aac)$/.test(clean)) return "AUDIO";
  return "PHOTO";
}

export function createMomentMediaFromUrl(
  rawUrl: string,
  forcedType?: MomentMediaType,
): MomentMedia | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const url =
      trimmed.startsWith("/") ? parsed.pathname + parsed.search + parsed.hash : parsed.href;
    return {
      type: forcedType ?? inferMediaType("", url),
      url,
    };
  } catch {
    return null;
  }
}

let cachedConsolePolicy: string | undefined;

async function resolveConsolePolicyName(signal: AbortSignal): Promise<string> {
  if (cachedConsolePolicy) return cachedConsolePolicy;

  try {
    const configRes = await fetch("/apis/v1alpha1/configmaps/system", {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    });
    if (configRes.ok) {
      const config = await configRes.json();
      const rawAttachment = config?.data?.attachment;
      if (typeof rawAttachment === "string") {
        const parsed = JSON.parse(rawAttachment);
        const policy = parsed?.console?.policyName;
        if (typeof policy === "string" && policy.trim()) {
          cachedConsolePolicy = policy.trim();
          return cachedConsolePolicy;
        }
      }
    }
  } catch {
    // Fall through to policies list
  }

  try {
    const listRes = await fetch(
      "/apis/storage.halo.run/v1alpha1/policies?page=1&size=1",
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal,
      },
    );
    if (listRes.ok) {
      const data = await listRes.json();
      const first = data?.items?.[0]?.metadata?.name;
      if (typeof first === "string" && first.trim()) {
        cachedConsolePolicy = first.trim();
        return cachedConsolePolicy;
      }
    }
  } catch {
    // Fall back to default-policy
  }

  cachedConsolePolicy = "default-policy";
  return cachedConsolePolicy;
}

async function waitForAttachmentPermalink(
  attachment: AttachmentPayload,
  viaConsole: boolean,
  signal: AbortSignal,
): Promise<string | undefined> {
  if (attachment.status?.permalink) return attachment.status.permalink;
  const name = attachment.metadata?.name;
  if (!name) return undefined;

  const endpoint = viaConsole
    ? `/apis/storage.halo.run/v1alpha1/attachments/${encodeURIComponent(name)}`
    : `/apis/uc.api.storage.halo.run/v1alpha1/attachments/${encodeURIComponent(name)}`;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (signal.aborted) return undefined;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, 350);
      const onAbort = () => {
        window.clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });

    try {
      const res = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal,
      });
      if (res.ok) {
        const latest: AttachmentPayload = await res.json();
        if (latest.status?.permalink) return latest.status.permalink;
      }
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  return undefined;
}

async function postAttachmentUpload(
  url: string,
  formData: FormData,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: formData,
    signal,
  });
}

export async function uploadMomentAttachment(
  group: PublishGroup,
  file: File,
  signal: AbortSignal,
): Promise<MomentMedia> {
  const tryConsole = async () => {
    const policyName = await resolveConsolePolicyName(signal);
    const formData = new FormData();
    formData.append("file", file, file.name || "moment-upload");
    formData.append("policyName", policyName);
    return {
      response: await postAttachmentUpload(CONSOLE_UPLOAD_API, formData, signal),
      viaConsole: true,
    };
  };

  const tryUc = async () => {
    const formData = new FormData();
    formData.append("file", file, file.name || "moment-upload");
    return {
      response: await postAttachmentUpload(UC_UPLOAD_API, formData, signal),
      viaConsole: false,
    };
  };

  let attempt =
    group === CONSOLE_GROUP ? await tryConsole() : await tryUc();

  if (
    !attempt.response.ok &&
    (attempt.response.status === 400 || attempt.response.status === 403)
  ) {
    const fallback =
      attempt.viaConsole ? await tryUc() : await tryConsole();
    if (fallback.response.ok) {
      attempt = fallback;
    }
  }

  const { response, viaConsole } = attempt;
  if (
    response.redirected ||
    response.status === 401 ||
    response.status === 403
  ) {
    throw new Error("当前账号没有附件上传权限，可改用外链添加图片。");
  }
  if (response.status === 413) {
    throw new Error("文件体积超过服务器限制，请压缩后再试。");
  }
  if (!response.ok) {
    throw new Error("附件上传失败，请检查存储策略配置或改用外链。");
  }

  const attachment: AttachmentPayload = await response.json();
  const permalink = await waitForAttachmentPermalink(
    attachment,
    viaConsole,
    signal,
  );
  if (!permalink) {
    throw new Error("附件已上传但暂未生成访问链接，请稍后重试。");
  }

  const originType = attachment.spec?.mediaType || file.type || undefined;
  return {
    type: inferMediaType(originType, file.name || permalink),
    url: permalink,
    originType,
  };
}

type MomentVisibility = "PUBLIC" | "PRIVATE";

export interface MomentResponse {
  metadata: { name: string };
  spec: {
    content?: { raw?: string };
    visible?: MomentVisibility;
    approved?: boolean;
    emotion?: MomentEmotion;
  };
}

interface MomentDraft {
  name: string;
  html: string;
  tags: string[];
  medium?: MomentMedia[];
  visible: MomentVisibility;
  emotion?: MomentEmotion;
}

export function createMomentName(): string {
  const suffix = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  return `moment-${suffix}`;
}

export async function publishMoment(
  group: PublishGroup,
  { name, html, tags, medium = [], visible, emotion }: MomentDraft,
  signal: AbortSignal,
): Promise<MomentResponse> {
  const url = `/apis/${group}/v1alpha1/moments`;
  const response = await fetch(url, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      apiVersion: "moment.halo.run/v1alpha1",
      kind: "Moment",
      metadata: { name },
      spec: {
        content: { raw: html, html, medium },
        visible,
        tags,
        emotion,
      },
    }),
    signal,
  });
  if (
    response.redirected ||
    response.status === 401 ||
    response.status === 403
  ) {
    throw new Error("登录已过期或发布权限已变更，请重新登录后再试。");
  }

  if (response.status === 400 || response.status === 409) {
    // A lost response may leave the same draft on the server. Reuse that result on retry.
    const existing = await fetch(`${url}/${name}`, {
      cache: "no-store",
      signal,
    });
    if (existing.ok && !existing.redirected) {
      const result = await existing.json();
      const moment: MomentResponse | undefined =
        group === CONSOLE_GROUP ? result.moment : result;
      if (
        moment?.metadata?.name === name &&
        moment.spec?.content?.raw === html &&
        moment.spec.visible === visible
      ) {
        return moment;
      }
    }
    if ((existing.ok && !existing.redirected) || response.status === 409) {
      throw new Error("这条瞬间可能已提交，请先查看瞬间列表或个人中心。");
    }
  }

  if (!response.ok) {
    if (response.status === 400 && emotion) {
      throw new Error(
        "瞬间插件未接受这组附加信息，可以检查心情、天气和位置后重试。",
      );
    }
    throw new Error("发布失败，请稍后重试。");
  }

  const created: MomentResponse = await response.json();
  if (created.metadata?.name !== name || !created.spec) {
    throw new Error("未能确认发布结果，请先查看瞬间列表。");
  }
  return created;
}
