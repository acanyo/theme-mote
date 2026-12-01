const CONSOLE_GROUP = "console.api.moment.halo.run";
const USER_CENTER_GROUP = "uc.api.moment.halo.run";
type PublishGroup = typeof CONSOLE_GROUP | typeof USER_CENTER_GROUP;

export const PUBLIC_MOMENTS_API = "/apis/api.moment.halo.run/v1alpha1/moments";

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
  { name, html, tags, visible, emotion }: MomentDraft,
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
        content: { raw: html, html, medium: [] },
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
