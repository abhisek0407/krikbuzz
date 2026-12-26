"use client";

import { useState } from "react";
import { Trophy, Lock, CheckCircle2, Loader2, Target } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { LeaderboardEntry, MatchScoreboard, PredictionRecord, User } from "@/lib/types";

interface PredictionPanelProps {
  matchId: string;
  scoreboard: MatchScoreboard | null;
  user: User | null;
  myPredictions: PredictionRecord[];
  leaderboard: LeaderboardEntry[];
  onRequireAuth: () => void;
  onPredicted: (pred: PredictionRecord) => void;
}

const BUCKETS: Array<{ value: "0-5" | "6-10" | "11+"; desc: string }> = [
  { value: "0-5", desc: "Tight over" },
  { value: "6-10", desc: "Steady flow" },
  { value: "11+", desc: "Big over!" },
];

export function PredictionPanel({
  matchId,
  scoreboard,
  user,
  myPredictions,
  leaderboard,
  onRequireAuth,
  onPredicted,
}: PredictionPanelProps) {
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const targetInnings = scoreboard?.currentInnings ?? 1;
  const targetOver = scoreboard?.nextOpenOver ?? 1;
  const overLimit = scoreboard?.oversLimit ?? 6;
  const isRoundComplete = targetOver > overLimit;

  const existingForTarget = myPredictions.find(
    (p) => p.innings === targetInnings && p.over === targetOver
  );

  async function submitBucket(bucket: "0-5" | "6-10" | "11+") {
    if (!user) {
      onRequireAuth();
      return;
    }
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await api.submitPrediction(matchId, targetInnings, targetOver, bucket);
      onPredicted(res.prediction);
      setMessage({ type: "ok", text: `Locked in ${bucket} runs for Innings ${targetInnings}, Over ${targetOver}!` });
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof ApiError ? err.message : "Could not save prediction.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <section className="rounded-2xl border border-slate-800 bg-stadium-900 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-pitch-400" />
            <h2 className="text-sm font-bold text-white">Predict Next Over Runs</h2>
          </div>
          <span className="rounded-full border border-slate-700 bg-stadium-950 px-2.5 py-0.5 text-[11px] font-semibold text-pitch-300">
            Inn {targetInnings} · Over {isRoundComplete ? "—" : targetOver}
          </span>
        </div>

        <p className="mb-3 text-xs text-slate-400">
          Exact bucket = <strong className="text-emerald-400">10 pts</strong> · Adjacent ={" "}
          <strong className="text-amber-300">3 pts</strong> · Locks the instant the over begins.
        </p>

        {!user ? (
          <div className="rounded-xl border border-pitch-700/40 bg-stadium-950/70 p-4 text-center">
            <Lock className="mx-auto h-5 w-5 text-pitch-400" />
            <p className="mt-2 text-xs font-semibold text-white">Sign in to lock in your prediction</p>
            <p className="mt-0.5 text-[11px] text-slate-400">Pick 0-5, 6-10, or 11+ before each over starts.</p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="mt-3 rounded-xl bg-pitch-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-pitch-500"
            >
              Sign in to Predict
            </button>
          </div>
        ) : isRoundComplete ? (
          <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-stadium-950 p-3 text-xs text-slate-300">
            <Lock className="h-4 w-4 text-amber-400" />
            Final over underway — new round predictions open shortly!
          </div>
        ) : existingForTarget ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs font-medium text-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            You predicted <strong>{existingForTarget.bucket} runs</strong> for Innings {targetInnings}, Over {targetOver}.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => (
              <button
                key={b.value}
                type="button"
                disabled={submitting}
                onClick={() => submitBucket(b.value)}
                className="flex flex-col items-center rounded-xl border border-slate-700 bg-stadium-950 px-2 py-3 transition hover:border-pitch-500 hover:bg-pitch-950/60 focus:outline-none focus:ring-2 focus:ring-pitch-500 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin text-pitch-400" />
                ) : (
                  <span className="text-base font-black text-white tabular-nums">{b.value}</span>
                )}
                <span className="mt-0.5 text-[10px] text-slate-400">{b.desc}</span>
              </button>
            ))}
          </div>
        )}

        {message && (
          <div
            role="status"
            className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
              message.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/40 bg-red-500/10 text-red-200"
            }`}
          >
            {message.text}
          </div>
        )}

        {/* Recent user predictions */}
        {myPredictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800 pt-3">
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Your Predictions</h3>
            <div className="space-y-1.5">
              {myPredictions.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg bg-stadium-950/70 px-3 py-1.5 text-xs"
                >
                  <span className="text-slate-300">
                    Inn {p.innings} · Ov {p.over} · <strong className="text-white">{p.bucket}</strong>
                  </span>
                  {p.status === "scored" ? (
                    <span className="font-bold text-emerald-400 tabular-nums">
                      {p.actualRuns} runs · +{p.pointsAwarded} pts
                    </span>
                  ) : (
                    <span className="text-amber-300">Pending</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Leaderboard */}
      <section className="rounded-2xl border border-slate-800 bg-stadium-900 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-bold text-white">Live Leaderboard</h2>
        </div>

        {leaderboard.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
            No predictions scored yet — lock in the next over to claim #1!
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-2">Fan</th>
                  <th className="py-2 pr-2 text-right">Exact</th>
                  <th className="py-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {leaderboard.map((entry) => (
                  <tr key={entry.userId} className={entry.userId === user?.id ? "bg-pitch-950/50" : ""}>
                    <td className="py-2 pr-2 font-bold text-slate-400 tabular-nums">{entry.rank}</td>
                    <td className="py-2 pr-2 font-semibold text-white">
                      {entry.name}
                      {entry.userId === user?.id && (
                        <span className="ml-1.5 rounded bg-pitch-600/30 px-1.5 py-0.5 text-[9px] text-pitch-300">YOU</span>
                      )}
                    </td>
                    <td className="py-2 pr-2 text-right text-slate-300 tabular-nums">{entry.exactHits}</td>
                    <td className="py-2 text-right font-black text-amber-300 tabular-nums">{entry.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
