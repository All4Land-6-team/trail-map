import {
  authHeaders,
  clearAuthSession,
  getAuthSession,
  type AuthSession,
  type AuthUser,
} from "../store/authStore.ts";
import { clearScheduleCache } from "../store/scheduleCache.ts";
import { clearHikeSnapshot } from "../store/hikeSessionSnapshot.ts";
import { discardPendingHikeActions } from "../store/hikeOfflineSync.ts";
import { discardHikePositionQueues } from "../hooks/useHikeTracking.ts";

const DEFAULT_API_BASE_URL = "http://localhost:8080";

type Envelope<T> = { data: T };
type ErrorEnvelope = { message?: string };

export class AuthApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function apiBaseUrl() {
  return (import.meta.env?.VITE_API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, "");
}

async function request<T>(path: string, init: RequestInit = {}, authenticated = false): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}/api/v1/auth${path}`, {
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(authenticated ? authHeaders(init.headers) : init.headers),
      },
    });
  } catch {
    throw new AuthApiError(0, "서버에 연결하지 못했어요.");
  }
  const body = await response.json().catch(() => null) as Envelope<T> | ErrorEnvelope | null;
  if (response.ok && body && "data" in body) return body.data;
  if (authenticated && response.status === 401) clearAuthSession();
  const message = body && "message" in body ? body.message : undefined;
  throw new AuthApiError(response.status, message ?? "요청을 처리하지 못했어요.");
}

export function signup(nickname: string, email: string, password: string) {
  return request<AuthSession>("/signup", {
    method: "POST",
    body: JSON.stringify({ nickname, email, password }),
  });
}

export function login(email: string, password: string) {
  return request<AuthSession>("/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function fetchCurrentUser() {
  return request<AuthUser>("/me", {}, true);
}

export async function logout() {
  if (!getAuthSession()) return;
  try {
    await request<null>("/logout", { method: "POST" }, true);
  } finally {
    clearAuthSession();
    // 휴대폰에 남긴 일정·진행 중 등산 저장본도 지운다 (같은 기기에서 다른 계정으로 로그인할 때 보이지 않도록).
    // 서버에 아직 못 보낸 위치·하산·종료 대기열은 기록이 사라지지 않도록 남긴다.
    clearScheduleCache();
    clearHikeSnapshot();
  }
}

/**
 * 회원 탈퇴. 서버는 내 일정 · 기록 · 스팟 · 후기를 삭제 표시하고 계정을 다시 로그인할 수 없게 비운다.
 * 성공하면 이 기기의 로그인 정보와 저장본, 보내지 못한 위치 · 하산 · 종료 대기열까지 모두 지운다.
 */
export async function withdraw() {
  if (!getAuthSession()) return;
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}/api/v1/users/me`, { method: "DELETE", headers: authHeaders() });
  } catch {
    throw new AuthApiError(0, "서버에 연결하지 못했어요.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as ErrorEnvelope | null;
    throw new AuthApiError(response.status, body?.message ?? "회원 탈퇴를 처리하지 못했어요.");
  }
  discardPendingHikeActions();
  discardHikePositionQueues();
  clearScheduleCache();
  clearHikeSnapshot();
  clearAuthSession();
}
