type ApiEnvelope<T> = {
  meta?: { status_code?: number; trace_id?: string };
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
let rateLimitChain: Promise<void> = Promise.resolve();
let inFlightTokenPromise: Promise<string> | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function baseUrl() {
  return (process.env.IOL_BASE_URL?.trim() || "https://api.iolinversiones.com").replace(/\/$/, "");
}

function waitForRateLimit(): Promise<void> {
  const minGap = 70;
  rateLimitChain = rateLimitChain.then(async () => {
    const elapsed = Date.now() - lastRequestAt;
    if (elapsed < minGap) await sleep(minGap - elapsed);
    lastRequestAt = Date.now();
  });
  return rateLimitChain;
}

async function parseEnvelope<T>(response: Response): Promise<ApiEnvelope<T> | null> {
  try {
    return (await response.json()) as ApiEnvelope<T>;
  } catch {
    return null;
  }
}

function storeToken(data: TokenData): string {
  accessToken = data.access_token;
  refreshToken = data.refresh_token || refreshToken;
  const expiry = Date.parse(data.expires_at);
  expiresAt = Number.isFinite(expiry) ? expiry : Date.now() + data.expires_in * 1000;
  return accessToken;
}

async function login(): Promise<string> {
  const username = process.env.IOL_USERNAME?.trim();
  const password = process.env.IOL_PASSWORD?.trim();
  if (!username || !password) {
    throw new IolApiError(
      "Faltan IOL_USERNAME o IOL_PASSWORD en las variables de entorno (.env.local)",
      401,
    );
  }

  await waitForRateLimit();
  const response = await fetch(`${baseUrl()}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "password", username, password }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  const envelope = await parseEnvelope<TokenData>(response);
  if (!response.ok || envelope?.error || !envelope?.data?.access_token) {
    throw new IolApiError(
      envelope?.error?.message || `IOL login failed (${response.status})`,
      response.status || 401,
      envelope?.error?.details,
    );
  }

  return storeToken(envelope.data);
}

async function ensureToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && accessToken && expiresAt - Date.now() >= 60_000) {
    return accessToken;
  }

  if (inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  inFlightTokenPromise = (async () => {
    try {
      if (forceRefresh && refreshToken) {
        await waitForRateLimit();
        const response = await fetch(`${baseUrl()}/auth/token`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        });
        const envelope = await parseEnvelope<TokenData>(response);
        if (response.ok && !envelope?.error && envelope?.data?.access_token) {
          return storeToken(envelope.data);
        }
      }

      return await login();
    } finally {
      inFlightTokenPromise = null;
    }
  })();

  return inFlightTokenPromise;
}

export async function verifyIolAuth(): Promise<boolean> {
  await ensureToken(false);
  return true;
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
    if (requestInit.body && !requestHeaders.has("Content-Type")) {
      requestHeaders.set("Content-Type", "application/json");
    }

    const response = await fetch(`${baseUrl()}${path}`, {
      ...requestInit,
      headers: requestHeaders,
      cache: "no-store",
      signal: requestInit.signal ?? AbortSignal.timeout(15_000),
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

    const envelope = await parseEnvelope<T>(response);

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
