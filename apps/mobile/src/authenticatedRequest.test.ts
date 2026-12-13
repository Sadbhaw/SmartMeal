import assert from "node:assert/strict";
import test from "node:test";
import { ApiRequestError, createAuthenticatedRequester, type AuthTokenStorage, type ResponseLike, type StoredAuthTokens } from "./authenticatedRequest";

const response = (status: number, body: unknown): ResponseLike => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});
const setup = (fetcher: (url: string, init?: RequestInit) => Promise<ResponseLike>, onSessionExpired?: () => void) => {
  let tokens: StoredAuthTokens | null = { access_token: "old-access", refresh_token: "old-refresh" };
  const storage: AuthTokenStorage = {
    getAccessToken: async () => tokens?.access_token ?? null,
    getRefreshToken: async () => tokens?.refresh_token ?? null,
    storeTokens: async (value) => { tokens = value; },
    clearTokens: async () => { tokens = null; },
  };
  return { client: createAuthenticatedRequester({ baseUrl: "http://test", storage, fetcher, onSessionExpired }), storage, getTokens: () => tokens };
};

test("sends an authenticated request with the stored access token", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const { client } = setup(async (url, init) => { calls.push({ url, init }); return response(200, { data: "ok" }); });
  assert.deepEqual(await client.request("/api/test"), { data: "ok" });
  assert.equal(new Headers(calls[0].init?.headers).get("Authorization"), "Bearer old-access");
});

test("refreshes once, persists rotated tokens, and retries the original body and headers", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const { client, getTokens } = setup(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/api/auth/refresh")) return response(200, { access_token: "new-access", refresh_token: "new-refresh" });
    if (calls.filter((call) => call.url === url).length === 1) return response(401, { message: "expired" });
    return response(200, { data: "ok" });
  });
  const init = { method: "POST", headers: { "X-Trace": "trace-1", "Content-Type": "application/json" }, body: JSON.stringify({ value: 1 }) };
  assert.deepEqual(await client.request("/api/test", init), { data: "ok" });
  assert.deepEqual(getTokens(), { access_token: "new-access", refresh_token: "new-refresh" });
  assert.equal(calls.length, 3);
  assert.equal(new Headers(calls[2].init?.headers).get("X-Trace"), "trace-1");
  assert.equal(calls[2].init?.body, init.body);
  assert.equal(new Headers(calls[2].init?.headers).get("Authorization"), "Bearer new-access");
});

test("concurrent 401 responses share a single refresh", async () => {
  let refreshCount = 0;
  const attempts = new Map<string, number>();
  let releaseRefresh!: () => void;
  const refreshGate = new Promise<void>((resolve) => { releaseRefresh = resolve; });
  const { client } = setup(async (url) => {
    if (url.endsWith("/api/auth/refresh")) {
      refreshCount += 1;
      await refreshGate;
      return response(200, { access_token: "new", refresh_token: "new-r" });
    }
    const attempt = (attempts.get(url) ?? 0) + 1;
    attempts.set(url, attempt);
    return attempt === 1 ? response(401, { message: "expired" }) : response(200, { ok: true });
  });
  const first = client.request("/retry/one");
  const second = client.request("/retry/two");
  while (refreshCount === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  releaseRefresh();
  assert.deepEqual(await Promise.all([first, second]), [{ ok: true }, { ok: true }]);
  assert.equal(refreshCount, 1);
});

test("failed refresh clears tokens and notifies the existing auth lifecycle", async () => {
  let expired = 0;
  const { client, getTokens } = setup(async (url) => url.endsWith("/api/auth/refresh")
    ? response(401, { status: "error", code: "invalid_refresh", message: "Please sign in" })
    : response(401, { message: "expired" }), () => { expired += 1; });
  await assert.rejects(client.request("/private"), (error: unknown) => error instanceof ApiRequestError && error.code === "session_expired" && error.status === 401);
  assert.equal(getTokens(), null);
  assert.equal(expired, 1);
});

test("does not retry indefinitely after a refreshed request remains unauthorized", async () => {
  let requestCount = 0;
  let refreshCount = 0;
  const { client } = setup(async (url) => {
    if (url.endsWith("/api/auth/refresh")) { refreshCount += 1; return response(200, { access_token: "new", refresh_token: "new-r" }); }
    requestCount += 1;
    return response(401, { error: "still unauthorized", code: "unauthorized" });
  });
  await assert.rejects(client.request("/private"), (error: unknown) => error instanceof ApiRequestError && error.status === 401 && error.code === "unauthorized");
  assert.equal(requestCount, 2);
  assert.equal(refreshCount, 1);
});

test("normalizes network failures and backend error envelopes without losing codes", async () => {
  const offline = setup(async () => { throw new Error("socket down"); }).client;
  await assert.rejects(offline.request("/offline"), (error: unknown) => error instanceof ApiRequestError && error.status === 0 && error.code === "network_error");
  const failed = setup(async () => response(409, { success: false, error: "Conflict", code: "nutrition_setup_required" })).client;
  await assert.rejects(failed.request("/recommendations"), (error: unknown) => error instanceof ApiRequestError && error.status === 409 && error.message === "Conflict" && error.code === "nutrition_setup_required");
});
