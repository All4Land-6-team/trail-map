import { useSyncExternalStore } from "react";

const STORAGE_KEY = "trail-map.auth-session";
const listeners = new Set<() => void>();

export type AuthUser = {
  userId: number;
  nickname: string;
  email: string;
};

export type AuthSession = {
  accessToken: string;
  tokenType: "Bearer";
  expiresAt: string;
  user: AuthUser;
};

function readStoredSession(): AuthSession | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const session = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as AuthSession | null;
    if (!session?.accessToken || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return session;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

let currentSession = readStoredSession();

// 계정별로 메모리에 둔 목록(일정·기록, 진행 중 등산)은 로그아웃하거나 다른 계정으로 바뀌면 비워야 한다.
// 페이지를 새로 불러오지 않고 계정이 바뀌므로, 각 저장소가 여기에 비우는 함수를 등록한다.
const userChangeListeners = new Set<() => void>();
let lastUserId = currentSession?.user.userId;

/** 로그인한 계정이 바뀌면(로그아웃 포함) 부른다. 같은 계정의 정보만 바뀌면 부르지 않는다. */
export function onAuthUserChange(listener: () => void) {
  userChangeListeners.add(listener);
  return () => { userChangeListeners.delete(listener); };
}

function emit() {
  const userId = currentSession?.user.userId;
  // 화면이 다시 그려지기 전에 이전 계정의 목록을 먼저 비운다.
  if (userId !== lastUserId) {
    lastUserId = userId;
    userChangeListeners.forEach(listener => listener());
  }
  listeners.forEach(listener => listener());
}

export function getAuthSession() {
  return currentSession;
}

export function saveAuthSession(session: AuthSession) {
  currentSession = session;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  emit();
}

export function updateAuthUser(user: AuthUser) {
  if (!currentSession) return;
  saveAuthSession({ ...currentSession, user });
}

export function clearAuthSession() {
  currentSession = null;
  if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  emit();
}

export function useAuthSession() {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => listeners.delete(listener); },
    getAuthSession,
    () => null,
  );
}

export function authHeaders(headers?: HeadersInit) {
  const result = new Headers(headers);
  if (currentSession) result.set("Authorization", `Bearer ${currentSession.accessToken}`);
  return Object.fromEntries(result.entries());
}
