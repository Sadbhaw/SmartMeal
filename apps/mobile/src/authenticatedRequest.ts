export interface StoredAuthTokens {
  access_token: string;
  refresh_token: string;
}

export interface AuthTokenStorage {
  getAccessToken(): Promise<string | null>;
  getRefreshToken(): Promise<string | null>;
  storeTokens(tokens: StoredAuthTokens): Promise<void>;
  clearTokens(): Promise<void>;
}

export interface ResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<ResponseLike>;

export interface AuthenticatedRequesterOptions {
  baseUrl: string;
  storage: AuthTokenStorage;
  fetcher?: FetchLike;
  onSessionExpired?: () => void;
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

const errorPayload = async (response: ResponseLike): Promise<Record<string, unknown>> => {
  try {
    const body = await response.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  } catch {
    return {};
  }
};

const errorFromResponse = async (response: ResponseLike): Promise<ApiRequestError> => {
  const body = await errorPayload(response);
  const message = [body.message, body.error]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0)
    ?? `Request failed with status ${response.status}`;
  return new ApiRequestError(
    message,
    response.status,
    typeof body.code === "string" ? body.code : undefined,
    body.errors,
  );
};

export function createAuthenticatedRequester(options: AuthenticatedRequesterOptions) {
  const fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
  let refreshInFlight: Promise<string> | null = null;

  // A login/logout changes the session. Rotation within one account does not.
  let generation = 0;
  let writes = Promise.resolve();
  const enqueue = (write: () => Promise<void>) => {
    const next = writes.then(write);
    writes = next.catch(() => {});
    return next;
  };
  const current = (expected: number) => {
    if (generation !== expected) throw new ApiRequestError("Session changed", 401, "session_changed");
  };
  const replaceSession = (tokens: StoredAuthTokens | null) => {
    generation++;
    refreshInFlight = null;
    return enqueue(() => tokens ? options.storage.storeTokens(tokens) : options.storage.clearTokens());
  };

  // Serialize sign-out with any pending SecureStore write, even when offline.
  const signOut = async () => {
    generation++;
    refreshInFlight = null;
    let previous: StoredAuthTokens | undefined;
    await enqueue(async () => {
      try {
        const [access_token, refresh_token] = await Promise.all([
          options.storage.getAccessToken(), options.storage.getRefreshToken(),
        ]);
        if (access_token && refresh_token) previous = { access_token, refresh_token };
      } finally {
        await options.storage.clearTokens();
      }
    });
    return previous;
  };

  const refreshTokens = async (expected: number): Promise<string> => {
    current(expected);
    if (refreshInFlight) return refreshInFlight;
    const pending = (async () => {
      const refreshToken = await options.storage.getRefreshToken();
      current(expected);
      if (!refreshToken) throw new ApiRequestError("Your session has expired. Please sign in again.", 401, "session_expired");
      let response: ResponseLike;
      try {
        response = await fetcher(`${options.baseUrl}/api/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      } catch {
        throw new ApiRequestError("Unable to refresh your session. Check your connection and sign in again.", 0, "network_error");
      }
      if (!response.ok) throw await errorFromResponse(response);
      const payload = await response.json() as Partial<StoredAuthTokens>;
      if (typeof payload.access_token !== "string" || !payload.access_token || typeof payload.refresh_token !== "string" || !payload.refresh_token) {
        throw new ApiRequestError("The session refresh response was invalid.", 502, "invalid_refresh_response");
      }
      const next = { access_token: payload.access_token, refresh_token: payload.refresh_token };
      await enqueue(async () => {
        current(expected);
        await options.storage.storeTokens(next);
      });
      current(expected);
      return payload.access_token;
    })().catch(async () => {
      current(expected);
      try {
        await replaceSession(null);
      } finally {
        if (generation === expected + 1) options.onSessionExpired?.();
      }
      throw new ApiRequestError("Your session has expired. Please sign in again.", 401, "session_expired");
    }).finally(() => {
      if (refreshInFlight === pending) refreshInFlight = null;
    });
    refreshInFlight = pending;
    return pending;
  };

  const refreshAfterUnauthorized = async (rejected: string, expected: number): Promise<string> => {
    const latest = await options.storage.getAccessToken();
    current(expected);
    if (latest && latest !== rejected) return latest;
    return refreshTokens(expected);
  };

  const sendAuthenticated = async (path: string, init: RequestInit = {}): Promise<ResponseLike> => {
    const expected = generation;
    await writes;
    const accessToken = await options.storage.getAccessToken();
    if (!accessToken) throw new ApiRequestError("No access token available", 401, "unauthorized");

    const send = async (token: string): Promise<ResponseLike> => {
      current(expected);
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${token}`);
      try {
        return await fetcher(`${options.baseUrl}${path}`, { ...init, headers });
      } catch {
        throw new ApiRequestError("Unable to connect. Check your connection and try again.", 0, "network_error");
      }
    };

    let response = await send(accessToken);
    current(expected);
    if (response.status === 401) {
      const freshToken = await refreshAfterUnauthorized(accessToken, expected);
      response = await send(freshToken);
    }
    current(expected);
    return {
      ok: response.ok,
      status: response.status,
      json: async () => {
        const body = await response.json();
        current(expected);
        return body;
      },
    };
  };

  const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await sendAuthenticated(path, init);
    if (!response.ok) throw await errorFromResponse(response);
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  };

  return { request, sendAuthenticated, replaceSession, signOut };
}
