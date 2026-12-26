"use client";

import { useState, FormEvent } from "react";
import { Sparkles, Send, Loader2, ShieldCheck, AlertCircle, Volume2, Lock, LogIn } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { AskResponse, User } from "@/lib/types";
import { MicButton } from "./MicButton";

interface AskMatchProps {
  matchId: string;
  lang: string;
  voiceEnabled: boolean;
  user: User | null;
  onRequireAuth: (mode?: "login" | "signup") => void;
  onPlayReply: (text: string, audioUrl?: string | null) => void;
}

interface QAItem {
  id: number;
  question: string;
  res: AskResponse;
}

const SUGGESTIONS = [
  "Who is the top scorer?",
  "Who is the best bowler?",
  "What is the current score and run rate?",
  "How many extras have been conceded?",
  "What will the weather be tomorrow?",
];

export function AskMatch({ matchId, lang, voiceEnabled, user, onRequireAuth, onPlayReply }: AskMatchProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<QAItem[]>([]);

  async function submitQuestion(qText: string, forceVoice = false) {
    if (!user) {
      onRequireAuth("login");
      return;
    }
    const cleaned = qText.trim();
    if (cleaned.length < 2) return;
    setError(null);
    setLoading(true);
    try {
      const wantVoice = voiceEnabled || forceVoice;
      const res = await api.askMatch(matchId, cleaned, lang, wantVoice);
      setItems((prev) => [{ id: Date.now(), question: cleaned, res }, ...prev].slice(0, 12));
      setQuestion("");
      if (wantVoice) {
        onPlayReply(res.answer, res.audioUrl);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not get an answer right now.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question, false);
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-stadium-900 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-pitch-400" />
            <h2 className="text-sm font-bold text-white">Ask the Match (Voice AI)</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Strictly grounded in live PostgreSQL ball data — never invents stats. Tap the mic to ask by voice!
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
          <ShieldCheck className="h-3 w-3" /> Grounded
        </span>
      </div>

      {/* Auth Gate for unsigned users (keeps backend API contract flexible) */}
      {!user ? (
        <div className="rounded-2xl border border-pitch-700/40 bg-gradient-to-br from-pitch-950/60 to-stadium-950 p-6 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-pitch-700/25 text-pitch-400">
            <Lock className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-white">Sign in to use Voice Ask AI</h3>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
            Ask live questions by typing or voice in English, Hindi, Tamil, or Telugu — backed directly by match stats.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => onRequireAuth("login")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-pitch-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-pitch-500"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onRequireAuth("signup")}
              className="rounded-xl border border-slate-700 bg-stadium-900 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-pitch-500 hover:text-white"
            >
              Create Fan Account
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Suggestion pills */}
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => void submitQuestion(s, false)}
                className="rounded-full border border-slate-700 bg-stadium-950 px-3 py-1 text-[11px] font-medium text-slate-300 transition hover:border-pitch-500 hover:text-pitch-300 focus:outline-none focus:ring-2 focus:ring-pitch-500 disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>

          {/* Composer with Voice STT mic button */}
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <MicButton
              lang={lang}
              label="Ask the match by voice"
              disabled={loading}
              onTranscript={(spoken) => {
                setQuestion(spoken);
                void submitQuestion(spoken, true);
              }}
              onError={(msg) => setError(msg)}
            />
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask by typing or tap mic…"
              aria-label="Ask a question about the match"
              maxLength={300}
              className="h-10 min-w-0 flex-1 rounded-xl border border-slate-700 bg-stadium-950 px-3.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
            />
            <button
              type="submit"
              disabled={loading}
              aria-label="Ask match AI"
              className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-pitch-600 px-3.5 text-white transition hover:bg-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>

          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Answers */}
          <div className="space-y-3">
            {items.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-800 bg-stadium-950/70 p-3.5">
                <p className="text-xs font-semibold text-pitch-300">Q: {item.question}</p>
                <div className="mt-1.5 flex items-start justify-between gap-2">
                  <p className="text-sm leading-relaxed text-slate-100">{item.res.answer}</p>
                  <button
                    type="button"
                    onClick={() => onPlayReply(item.res.answer, item.res.audioUrl)}
                    aria-label="Listen to answer"
                    title="Listen to answer"
                    className="shrink-0 rounded-lg border border-slate-700 bg-stadium-900 p-1.5 text-slate-400 hover:border-pitch-500 hover:text-pitch-400"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      item.res.refused ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {item.res.refused ? "Out of scope — safely refused" : "Verified from match DB"}
                  </span>
                  <span className="uppercase">{item.res.lang}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
