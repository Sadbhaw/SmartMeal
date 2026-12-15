import axios, { AxiosInstance } from "axios";
import * as SecureStore from "expo-secure-store";
import { createAuthenticatedRequester, type AuthTokenStorage } from "./authenticatedRequest";

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
}

// Use EXPO_PUBLIC_API_URL for development (must be prefixed with EXPO_PUBLIC_)
// Fallback to localhost for development environments where LAN is not applicable
const API_URL = process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000";

const axiosInstance: AxiosInstance = axios.create({
  baseURL: API_URL,
  timeout: 10000,
});

const tokenStorage: AuthTokenStorage = {
  getAccessToken: () => SecureStore.getItemAsync("access_token"),
  getRefreshToken: () => SecureStore.getItemAsync("refresh_token"),
  storeTokens: async (tokens) => {
    await SecureStore.setItemAsync("access_token", tokens.access_token);
    await SecureStore.setItemAsync("refresh_token", tokens.refresh_token);
  },
  clearTokens: async () => {
    await Promise.all([
      SecureStore.deleteItemAsync("access_token"),
      SecureStore.deleteItemAsync("refresh_token"),
    ]);
  },
};
const expiredSessionListeners = new Set<() => void>();
const authenticatedRequester = createAuthenticatedRequester({
  baseUrl: API_URL,
  storage: tokenStorage,
  onSessionExpired: () => expiredSessionListeners.forEach((listener) => listener()),
});

export const authClient = {
  register: async (email: string, password: string): Promise<AuthTokens> => {
    const response = await axiosInstance.post("/api/auth/register", {
      email,
      password,
    });
    return {
      access_token: response.data.access_token,
      refresh_token: response.data.refresh_token,
    };
  },

  login: async (email: string, password: string): Promise<AuthTokens> => {
    const response = await axiosInstance.post("/api/auth/login", {
      email,
      password,
    });
    return {
      access_token: response.data.access_token,
      refresh_token: response.data.refresh_token,
    };
  },

  logout: async (): Promise<void> => {
    // Invalidate outstanding work before awaiting network revocation.
    const previous = await authenticatedRequester.signOut();
    if (previous) {
      const { access_token: access, refresh_token: refresh } = previous;
      try {
        await axiosInstance.post("/api/auth/logout", { refresh_token: refresh },
          { headers: { Authorization: `Bearer ${access}` } });
      } catch {
        // Local sign-out remains effective offline.
      }
    }
  },

  getCurrentUser: async (): Promise<{ id: number; email: string }> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await authenticatedRequester.request<{ data: { id: number; email: string } }>(
        "/api/auth/me", { signal: controller.signal });
      return response.data;
    } finally {
      clearTimeout(timeout);
    }
  },

  storeTokens: authenticatedRequester.replaceSession,

  getStoredTokens: async (): Promise<AuthTokens | null> => {
    const accessToken = await SecureStore.getItemAsync("access_token");
    const refreshToken = await SecureStore.getItemAsync("refresh_token");

    if (!accessToken || !refreshToken) {
      return null;
    }

    return { access_token: accessToken, refresh_token: refreshToken };
  },

  clearTokens: () => authenticatedRequester.replaceSession(null),

  // Keep existing domain-specific response decoding and error messages.
  send: (path: string, init: RequestInit): Promise<Pick<Response, "ok" | "status" | "json">> =>
    authenticatedRequester.sendAuthenticated(path, init),

  request: <T>(path: string, init?: RequestInit): Promise<T> => authenticatedRequester.request<T>(path, init),

  subscribeSessionExpired: (listener: () => void): (() => void) => {
    expiredSessionListeners.add(listener);
    return () => expiredSessionListeners.delete(listener);
  },
};
