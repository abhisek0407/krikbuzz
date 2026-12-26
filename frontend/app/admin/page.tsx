"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Play, Square, StepForward, ShieldCheck, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { MatchSummary } from "@/lib/types";
import { useAuth } from "@/components/AuthContext";

export default function AdminPage() {
  const { user, openAuth } = useAuth();
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function refresh() {
    try {
      const res = await api.listMatches();
      setMatches(res.matches);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function runAction(matchId: string, action: "start" | "stop" | "step", count = 1) {
    setBusy(`${matchId}-${action}-${count}`);
    setStatusMsg(null);
    try {
      const res = await api.simulate(matchId, action, count, 3.0);
      setStatusMsg({
        type: "ok",
        text: `Match '${matchId}': ${res.status}${res.lastSeq ? ` (lastSeq=${res.lastSeq})` : ""}`,
      });
      await refresh();
    } catch (err) {
      setStatusMsg({
        type: "err",
        text: err instanceof ApiError ? err.message : "Action failed",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <Link
          href="/live"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Live Match
        </Link>
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Admin Console
        </span>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-6">
        <h1 className="text-xl font-black text-white">Simulator Control</h1>
        <p className="mt-1 text-xs text-slate-400">
          Server-enforced admin endpoint (`POST /api/matches/:id/simulate`). Fan accounts receive HTTP 403.
        </p>

        {!user || user.role !== "admin" ? (
          <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            <p>
              {user
                ? `Signed in as ${user.email} (${user.role}). Admin role is required.`
                : "Sign in with your admin account to control the match simulator."}
            </p>
            <button
              type="button"
              onClick={() => openAuth("login")}
              className="mt-3 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              Sign in as Admin
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {matches.map((m) => (
              <div key={m.id} className="rounded-xl border border-slate-700 bg-stadium-950 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      {m.title} <span className="text-xs text-slate-400">({m.id})</span>
                    </h2>
                    <p className="text-xs text-slate-400 tabular-nums">
                      {m.totalRuns}/{m.totalWickets} ({m.overs} ov) · Round #{m.currentRound} · Seq #{m.lastSeq} ·{" "}
                      {m.activeViewers} watching
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      m.isSimulating ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {m.isSimulating ? "Running" : "Paused"}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void runAction(m.id, "start")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {busy === `${m.id}-start-1` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    Start Loop (3s)
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void runAction(m.id, "stop")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600/90 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop Loop
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void runAction(m.id, "step", 1)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-stadium-900 px-3 py-2 text-xs font-semibold text-slate-100 hover:border-pitch-500 disabled:opacity-50"
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    Step 1 Ball
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void runAction(m.id, "step", 6)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-stadium-900 px-3 py-2 text-xs font-semibold text-slate-100 hover:border-pitch-500 disabled:opacity-50"
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    Step 6 Balls
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            className={`mt-4 rounded-xl border px-3 py-2 text-xs ${
              statusMsg.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/40 bg-red-500/10 text-red-200"
            }`}
          >
            {statusMsg.text}
          </div>
        )}
      </div>
    </main>
  );
}
