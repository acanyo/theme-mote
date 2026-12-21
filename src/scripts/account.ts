interface HaloRole {
  metadata?: {
    name?: string;
    annotations?: Record<string, string>;
  };
}

export interface DetailedUser {
  user?: {
    metadata?: { name?: string };
    spec?: { displayName?: string; avatar?: string };
  };
  roles?: HaloRole[];
}

const disallowConsole = "rbac.authorization.halo.run/disallow-access-console";

// Follow Halo UC's role policy. Without a resolved role, keep the shortcut hidden.
export function canAccessConsole({ roles }: DetailedUser): boolean {
  return (
    Array.isArray(roles) &&
    roles.some((role) => {
      const metadata = role?.metadata;
      return (
        metadata?.name === "super-role" ||
        (!!metadata?.name && metadata.annotations?.[disallowConsole] !== "true")
      );
    })
  );
}

export async function currentAccount(): Promise<DetailedUser | null> {
  const response = await fetch("/apis/uc.api.halo.run/v1alpha1/users/-", {
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error(`UC current user: HTTP ${response.status}`);
  const data: DetailedUser = await response.json();
  const username = data?.user?.metadata?.name?.trim();
  return username && username !== "anonymousUser" ? data : null;
}
