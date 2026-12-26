"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Trophy, Target, Medal, ArrowRight, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import type { LeaderboardEntry } from "@/lib/types";
import { useAuth } from "@/components/AuthContext";

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function load(manual = false) {
    if (manual) setRefreshing(true);
    try {
      const res = await api.getLeaderboard("demo");
      setEntries(res.leaderboard);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => clearInterval(timer);
  }, []);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 lg:max-w-5xl">
      <div className="flex flex-col items-center justify-between gap-4 text-center md:flex-row md:items-end md:text-left">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
            <Trophy className="h-3.5 w-3.5" />
            Live Prediction Standings
          </div>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-white">Fan Leaderboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            Ranked by total points, then exact bucket hits, then adjacent hits. Auto-refreshes every 10s.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stadium-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-pitch-500"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <Link
            href="/live?tab=predict"
            className="inline-flex items-center gap-1.5 rounded-xl bg-pitch-600 px-4 py-2 text-xs font-bold text-white hover:bg-pitch-500"
          >
            <Target className="h-3.5 w-3.5" />
            Predict Next Over
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Scoring rules banner */}
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">Exact Bucket</p>
          <p className="mt-1 text-2xl font-black text-white">+10 pts</p>
          <p className="mt-0.5 text-xs text-slate-300">e.g. predicted 6-10, scored 8</p>
        </div>
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-300">Adjacent Bucket</p>
          <p className="mt-1 text-2xl font-black text-white">+3 pts</p>
          <p className="mt-0.5 text-xs text-slate-300">e.g. predicted 6-10, scored 12</p>
        </div>
        <div className="rounded-2xl border border-slate-700 bg-stadium-900 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Lock Rule</p>
          <p className="mt-1 text-2xl font-black text-white">1 / over</p>
          <p className="mt-0.5 text-xs text-slate-400">Locked instantly when the over begins</p>
        </div>
      </div>

      {/* Table */}
      <section className="mt-6 overflow-hidden rounded-2xl border border-slate-800 bg-stadium-900">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading standings…</div>
        ) : entries.length === 0 ? (
          <div className="p-12 text-center">
            <Medal className="mx-auto h-10 w-10 text-slate-600" />
            <p className="mt-3 text-sm font-semibold text-slate-200">No scored predictions yet</p>
            <p className="mt-1 text-xs text-slate-400">Head to the live match and predict the next over!</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-stadium-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Rank</th>
                  <th className="px-5 py-3.5">Fan</th>
                  <th className="px-5 py-3.5 text-right">Overs Scored</th>
                  <th className="px-5 py-3.5 text-right">Exact (+10)</th>
                  <th className="px-5 py-3.5 text-right">Adjacent (+3)</th>
                  <th className="px-5 py-3.5 text-right">Total Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {entries.map((entry) => {
                  const isMe = entry.userId === user?.id;
                  return (
                    <tr
                      key={entry.userId}
                      className={`transition hover:bg-stadium-800/40 ${isMe ? "bg-pitch-950/50" : ""}`}
                    >
                      <td className="px-5 py-3.5 font-black tabular-nums">
                        <span
                          className={
                            entry.rank === 1
                              ? "text-amber-400"
                              : entry.rank === 2
                                ? "text-slate-300"
                                : entry.rank === 3
                                  ? "text-amber-600"
                                  : "text-slate-500"
                          }
                        >
                          #{entry.rank}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-white">
                        {entry.name}
                        {isMe && (
                          <span className="ml-2 rounded bg-pitch-600/30 px-1.5 py-0.5 text-[10px] font-bold text-pitch-300">
                            YOU
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right text-slate-300 tabular-nums">{entry.predictions}</td>
                      <td className="px-5 py-3.5 text-right text-emerald-400 tabular-nums">{entry.exactHits}</td>
                      <td className="px-5 py-3.5 text-right text-amber-300 tabular-nums">{entry.adjacentHits}</td>
                      <td className="px-5 py-3.5 text-right text-base font-black text-amber-300 tabular-nums">
                        {entry.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
