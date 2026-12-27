import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import type { ApiErrorEnvelope, AuthUser } from "../types/api";

// Access token lives strictly in memory (never localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let onAuthCleared: (() => void) | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setOnAuthCleared(handler: (() => void) | null): void {
  onAuthCleared = handler;
}

export function readCsrfCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("sg_csrf="));
  return match ? decodeURIComponent(match.slice("sg_csrf=".length)) : null;
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? "/api/v1",
  withCredentials: true,
  timeout: 45_000,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (inMemoryAccessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  const csrf = readCsrfCookie();
  if (csrf && config.url?.includes("/auth/")) {
    config.headers["X-CSRF-Token"] = csrf;
  }
  return config;
});

/**
 * Single shared refresh lock: concurrent 401 responses await ONE POST /auth/refresh
 * call so rotating refresh tokens are never accidentally replayed.
 */
export async function refreshAccessTokenShared(): Promise<{
  accessToken: string;
  user: AuthUser;
} | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const csrf = readCsrfCookie();
        const { data } = await axios.post<{ accessToken: string; user: AuthUser }>(
          `${import.meta.env.VITE_API_BASE_URL ?? "/api/v1"}/auth/refresh`,
          {},
          {
            withCredentials: true,
            headers: csrf ? { "X-CSRF-Token": csrf } : {},
          },
        );
        inMemoryAccessToken = data.accessToken;
        return JSON.stringify(data);
      } catch {
        inMemoryAccessToken = null;
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  const raw = await refreshPromise;
  if (!raw) return null;
  return JSON.parse(raw) as { accessToken: string; user: AuthUser };
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorEnvelope>) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const status = error.response?.status;
    const isAuthRoute =
      original?.url?.includes("/auth/login") ||
      original?.url?.includes("/auth/register") ||
      original?.url?.includes("/auth/refresh") ||
      original?.url?.includes("/auth/logout");

    if (status === 401 && original && !original._retry && !isAuthRoute) {
      original._retry = true;
      const refreshed = await refreshAccessTokenShared();
      if (refreshed?.accessToken) {
        original.headers.Authorization = `Bearer ${refreshed.accessToken}`;
        return api(original);
      }
      if (onAuthCleared) {
        onAuthCleared();
      }
    }
    return Promise.reject(error);
  },
);

export function extractApiErrorMessage(err: unknown, fallback = "Something went wrong."): string {
  if (axios.isAxiosError<ApiErrorEnvelope>(err)) {
    return err.response?.data?.error?.message ?? err.message ?? fallback;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

export interface HealthStatus {
  status: string;
  service: string;
  version?: string;
}

export async function fetchApiHealth(): Promise<HealthStatus> {
  const { data } = await api.get<HealthStatus>("/health");
  return data;
}
