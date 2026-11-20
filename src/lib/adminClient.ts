/**
 * Browser-side helpers for the admin screens. The admin token lives in
 * sessionStorage (cleared when the tab closes) and is sent as x-admin-token.
 */

const TOKEN_KEY = "atlasAdminToken";

export function getAdminToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setAdminToken(token: string): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

export class AdminRequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public details: string[] = []
  ) {
    super(message);
    this.name = "AdminRequestError";
  }
}

/** fetch with the admin token; throws AdminRequestError with the API message. */
export async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
      "x-admin-token": getAdminToken(),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new AdminRequestError(
      (data as { error?: string }).error ?? `Request failed (${response.status})`,
      response.status,
      (data as { errors?: string[] }).errors ?? []
    );
  }
  return data as T;
}
