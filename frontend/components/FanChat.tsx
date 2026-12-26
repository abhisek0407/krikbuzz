"use client";

import { useState, FormEvent } from "react";
import { Send, Loader2, ShieldAlert, Clock } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { ChatMessage, User } from "@/lib/types";
import { MicButton } from "./MicButton";

interface FanChatProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  lang: string;
  onRequireAuth: () => void;
  onMessageSent: (msg: ChatMessage) => void;
}

export function FanChat({ matchId, messages, user, lang, onRequireAuth, onMessageSent }: FanChatProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ status?: number; text: string } | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const cleaned = text.trim();
    if (!cleaned) return;
    setError(null);
    setSending(true);
    try {
      const res = await api.postChat(matchId, cleaned);
      onMessageSent(res.message);
      setText("");
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ status: err.status, text: err.message });
      } else {
        setError({ text: "Could not send message." });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex h-[28rem] flex-col rounded-2xl border border-slate-800 bg-stadium-900">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-bold text-white">Live Fan Chat</h2>
          <p className="text-[11px] text-slate-400">5 msgs / 10s · AI moderated · Voice input ready</p>
        </div>
        <span className="rounded-full bg-stadium-950 px-2 py-0.5 text-[10px] font-medium text-slate-400 tabular-nums">
          {messages.length} msgs
        </span>
      </div>

      {/* Messages */}
      <div role="log" aria-live="polite" className="flex-1 space-y-2.5 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">
            Be the first fan to react to this match!
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.userId === user?.id;
            return (
              <div key={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                <span className="mb-0.5 px-1 text-[10px] font-medium text-slate-400">{mine ? "You" : m.userName}</span>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
                    mine ? "rounded-tr-sm bg-pitch-700 text-white" : "rounded-tl-sm bg-stadium-800 text-slate-100"
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Moderation / Rate limit alert */}
      {error && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
            error.status === 429
              ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
              : "border-red-500/40 bg-red-500/10 text-red-200"
          }`}
        >
          {error.status === 429 ? (
            <Clock className="h-4 w-4 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          )}
          <span>{error.text}</span>
        </div>
      )}

      {/* Composer (gated behind sign-in) */}
      {!user ? (
        <div className="flex items-center justify-between gap-3 border-t border-slate-800 bg-stadium-950/60 px-4 py-3">
          <p className="text-xs text-slate-400">Sign in to post messages or use voice chat.</p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="shrink-0 rounded-xl bg-pitch-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-pitch-500"
          >
            Sign in
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-slate-800 p-3">
          <MicButton
            lang={lang}
            label="Speak chat message"
            onTranscript={(spoken) => {
              setError(null);
              setText((prev) => (prev ? `${prev} ${spoken}` : spoken).slice(0, 300));
            }}
            onError={(msg) => setError({ text: msg })}
          />
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            placeholder="Share your reaction…"
            aria-label="Chat message"
            className="h-10 min-w-0 flex-1 rounded-xl border border-slate-700 bg-stadium-950 px-3.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
          />
          <button
            type="submit"
            disabled={sending}
            aria-label="Send message"
            className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-pitch-600 px-3.5 text-white transition hover:bg-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500 disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      )}
    </section>
  );
}
