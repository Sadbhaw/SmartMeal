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

  const refreshTokens = async (): Promise<string> => {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      const refreshToken = await options.storage.getRefreshToken();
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
      if (typeof payload.access_token !== "string" || typeof payload.refresh_token !== "string") {
        throw new ApiRequestError("The session refresh response was invalid.", 502, "invalid_refresh_response");
      }
      await options.storage.storeTokens({ access_token: payload.access_token, refresh_token: payload.refresh_token });
      return payload.access_token;
    })();
    try {
      return await refreshInFlight;
    } catch {
      await options.storage.clearTokens();
      options.onSessionExpired?.();
      throw new ApiRequestError("Your session has expired. Please sign in again.", 401, "session_expired");
    } finally {
      refreshInFlight = null;
    }
  };

  const refreshAfterUnauthorized = async (rejectedAccessToken: string | null): Promise<string> => {
    const latestAccessToken = await options.storage.getAccessToken();
    // A concurrent request may already have completed refresh while this 401 was in flight.
    if (latestAccessToken && rejectedAccessToken && latestAccessToken !== rejectedAccessToken) return latestAccessToken;
    return refreshTokens();
  };

  const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const accessToken = await options.storage.getAccessToken();
    if (!accessToken) throw new ApiRequestError("No access token available", 401, "unauthorized");

    const send = async (token: string): Promise<ResponseLike> => {
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${token}`);
      try {
        return await fetcher(`${options.baseUrl}${path}`, { ...init, headers });
      } catch {
        throw new ApiRequestError("Unable to connect. Check your connection and try again.", 0, "network_error");
      }
    };

    let response = await send(accessToken);
    if (response.status === 401) {
      const freshToken = await refreshAfterUnauthorized(accessToken);
      response = await send(freshToken);
    }
    if (!response.ok) throw await errorFromResponse(response);
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  };

  return { request, refreshAfterUnauthorized };
}
