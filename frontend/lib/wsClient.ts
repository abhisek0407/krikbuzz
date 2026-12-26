import type { WSEvent } from "./types";

export type WSStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface WSClientOptions {
  matchId: string;
  getLastSeq: () => number;
  getPreferences: () => { lang: string; voice: boolean };
  onEvent: (event: WSEvent) => void;
  onStatus: (status: WSStatus) => void;
}

function buildWsUrl(matchId: string, since: number): string {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (apiUrl) {
    const u = new URL(apiUrl);
    const proto = u.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${u.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.port === "3000" ? `${window.location.hostname}:8000` : window.location.host;
  return `${proto}//${host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export class MatchWSClient {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private opts: WSClientOptions;

  constructor(opts: WSClientOptions) {
    this.opts = opts;
  }

  connect(): void {
    if (typeof window === "undefined") return;
    this.closedByUser = false;
    this.openSocket();
  }

  sendPreferences(lang: string, voice: boolean): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "preferences", lang, voice }));
    }
  }

  sendReaction(emoji: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "reaction", emoji }));
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private openSocket(): void {
    if (this.closedByUser) return;
    this.opts.onStatus(this.attempt === 0 ? "connecting" : "reconnecting");

    const url = buildWsUrl(this.opts.matchId, this.opts.getLastSeq());
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      this.attempt = 0;
      this.opts.onStatus("live");
      const prefs = this.opts.getPreferences();
      this.sendPreferences(prefs.lang, prefs.voice);
    };

    socket.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as WSEvent;
        this.opts.onEvent(data);
      } catch {
        // ignore malformed frames
      }
    };

    socket.onerror = () => {
      // onclose will trigger reconnect
    };

    socket.onclose = () => {
      this.ws = null;
      if (this.closedByUser) {
        this.opts.onStatus("offline");
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    this.opts.onStatus(navigator.onLine ? "reconnecting" : "offline");
    const base = Math.min(8000, 600 * Math.pow(1.6, this.attempt));
    const jitter = Math.floor(Math.random() * 400);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => this.openSocket(), base + jitter);
  }
}
