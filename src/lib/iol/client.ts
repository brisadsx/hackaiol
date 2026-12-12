type ApiEnvelope<T> = {
  meta?: { status_code?: number };
  data: T;
  error: null | { message?: string; code?: string; details?: unknown };
};

type TokenData = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at: string;
  token_type: string;
};

export class IolApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "IolApiError";
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let expiresAt = 0;
let lastRequestAt = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function baseUrl() {
  return (process.env.IOL_BASE_URL || "https://api.iolinversiones.com").replace(/\/$/, "");
}

async function waitForRateLimit() {
  const minGap = 70;
  const elapsed = Date.now() - lastRequestAt;
  if (elapsed < minGap) await sleep(minGap - elapsed);
  lastRequestAt = Date.now();
}

async function login(): Promise<void> {
  const username = process.env.IOL_USERNAME;
  const password = process.env.IOL_PASSWORD;
  if (!username || !password) {
    throw new IolApiError("IOL_USERNAME and IOL_PASSWORD are required", 401);
  }

  const response = await fetch(`${baseUrl()}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "password", username, password }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new IolApiError(`IOL login failed (${response.status})`, response.status);
  }

  const envelope = (await response.json()) as ApiEnvelope<TokenData>;
  if (!envelope.data?.access_token) {
    throw new IolApiError(envelope.error?.message || "IOL login returned no token", 401, envelope.error);
  }

  accessToken = envelope.data.access_token;
  refreshToken = envelope.data.refresh_token;
  const expiry = Date.parse(envelope.data.expires_at);
  expiresAt = Number.isFinite(expiry) ? expiry : Date.now() + envelope.data.expires_in * 1000;
}

async function ensureToken(forceRefresh = false): Promise<string> {
  if (!accessToken || forceRefresh || expiresAt - Date.now() < 60_000) {
    if (forceRefresh && refreshToken) {
      const response = await fetch(`${baseUrl()}/auth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
        cache: "no-store",
      });
      if (response.ok) {
        const envelope = (await response.json()) as ApiEnvelope<TokenData>;
        if (envelope.data?.access_token) {
          accessToken = envelope.data.access_token;
          refreshToken = envelope.data.refresh_token || refreshToken;
          const expiry = Date.parse(envelope.data.expires_at);
          expiresAt = Number.isFinite(expiry) ? expiry : Date.now() + envelope.data.expires_in * 1000;
          return accessToken;
        }
      }
    }
    await login();
  }
  if (!accessToken) throw new IolApiError("IOL authentication failed", 401);
  return accessToken;
}

export async function iolRequest<T>(
  path: string,
  init: RequestInit & { authenticated?: boolean } = {},
): Promise<T> {
  const { authenticated = true, headers, ...requestInit } = init;
  let token = authenticated ? await ensureToken() : null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    await waitForRateLimit();
    const requestHeaders = new Headers(headers);
    if (authenticated && token) requestHeaders.set("Authorization", `Bearer ${token}`);
    if (requestInit.body) requestHeaders.set("Content-Type", "application/json");
    const response = await fetch(`${baseUrl()}${path}`, {
      ...requestInit,
      headers: requestHeaders,
      cache: "no-store",
    });

    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("Retry-After"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * (attempt + 1));
      continue;
    }

    if (response.status === 401 && authenticated && attempt === 0) {
      token = await ensureToken(true);
      continue;
    }

    let envelope: ApiEnvelope<T> | null = null;
    try {
      envelope = (await response.json()) as ApiEnvelope<T>;
    } catch {
      if (!response.ok) throw new IolApiError(`IOL request failed (${response.status})`, response.status);
    }

    if (!response.ok || envelope?.error) {
      throw new IolApiError(
        envelope?.error?.message || `IOL request failed (${response.status})`,
        response.status,
        envelope?.error?.details,
      );
    }

    return envelope?.data as T;
  }

  throw new IolApiError("IOL request rate limited after retries", 429);
}
