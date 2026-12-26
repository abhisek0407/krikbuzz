import type {
  AskResponse,
  ChatMessage,
  InningsSummary,
  LanguageOption,
  LeaderboardEntry,
  MatchScoreboard,
  MatchSummary,
  PredictionRecord,
  User,
} from "./types";

const TOKEN_KEY = "krikbuzz_token";
const USER_KEY = "krikbuzz_user";
const SNAPSHOT_KEY = "krikbuzz_scorecard_snapshot_v1";

export function getApiBase(): string {
  if (typeof window === "undefined") return "";
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl) return envUrl.replace(/\/$/, "");
  // Same-origin in single-container production; fallback to :8000 if running next dev on :3000
  if (window.location.port === "3000") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "";
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function saveAuth(token: string, user: User): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage errors
  }
}

export function clearAuth(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

export function saveScorecardSnapshot(scoreboard: MatchScoreboard): void {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ scoreboard, savedAt: Date.now() }));
  } catch {
    // ignore
  }
}

export function loadScorecardSnapshot(): { scoreboard: MatchScoreboard; savedAt: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  retryAfter?: number;

  constructor(message: string, status: number, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) detail = String(data.detail);
    } catch {
      // non-JSON response
    }
    const ra = res.headers.get("Retry-After");
    throw new ApiError(detail, res.status, ra ? Number(ra) : undefined);
  }

  return (await res.json()) as T;
}

export const api = {
  signup: (email: string, password: string, name: string) =>
    apiFetch<{ token: string; user: User }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password, name }),
    }),

  login: (email: string, password: string) =>
    apiFetch<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  me: () => apiFetch<{ user: User }>("/api/auth/me"),

  updateProfile: (payload: { name?: string; currentPassword?: string; newPassword?: string }) =>
    apiFetch<{ token: string; user: User; passwordChanged: boolean }>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  forgotPassword: (email: string) =>
    apiFetch<{ message: string; demoCode?: string; note?: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  resetPassword: (email: string, code: string, newPassword: string) =>
    apiFetch<{ message: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ email, code, newPassword }),
    }),

  listMatches: () => apiFetch<{ matches: MatchSummary[] }>("/api/matches"),

  getMatch: (matchId: string) =>
    apiFetch<{
      match: MatchSummary;
      scoreboard: MatchScoreboard;
      inningsSummaries: InningsSummary[];
      languages: LanguageOption[];
    }>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBalls: (matchId: string, since = 0) =>
    apiFetch<{ balls: import("./types").BallEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    ),

  getLocalizedCommentary: (matchId: string, seq: number, lang: string, voice = false) =>
    apiFetch<{ seq: number; lang: string; text: string; audioUrl: string | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/commentary?seq=${seq}&lang=${encodeURIComponent(lang)}&voice=${voice}`
    ),

  getChat: (matchId: string) =>
    apiFetch<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  postChat: (matchId: string, text: string) =>
    apiFetch<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),

  submitPrediction: (matchId: string, innings: number, over: number, bucket: "0-5" | "6-10" | "11+") =>
    apiFetch<{ prediction: PredictionRecord }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: "POST",
      body: JSON.stringify({ innings, over, bucket }),
    }),

  getMyPredictions: (matchId: string) =>
    apiFetch<{ predictions: PredictionRecord[] }>(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`),

  getLeaderboard: (matchId: string) =>
    apiFetch<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),

  askMatch: (matchId: string, question: string, lang = "en", voice = false) =>
    apiFetch<AskResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: "POST",
      body: JSON.stringify({ question, lang, voice }),
    }),

  transcribeVoice: (blob: Blob, lang = "auto") => {
    const form = new FormData();
    form.append("file", blob, "recording.webm");
    form.append("lang", lang);
    return apiFetch<{ text: string; lang: string; provider: string; fallback: boolean; detail?: string }>(
      "/api/voice/transcribe",
      { method: "POST", body: form }
    );
  },

  simulate: (matchId: string, action: "start" | "stop" | "step", count = 1, interval = 3.0) =>
    apiFetch<{ status: string; isSimulating?: boolean; lastSeq?: number; count?: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: "POST",
        body: JSON.stringify({ action, count, interval }),
      }
    ),
};
