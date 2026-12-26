"use client";

import type { MatchScoreboard } from "@/lib/types";

/**
 * Deterministic Star Sports-style live Win Probability / Momentum bar.
 * Zero LLM calls — recomputes smoothly on every single delivery.
 */
function computeWinProb(sb: MatchScoreboard): { teamAPct: number; teamBPct: number } {
  if (sb.resultText) {
    const r = sb.resultText.toLowerCase();
    if (r.includes("tied")) return { teamAPct: 50, teamBPct: 50 };
    if (r.includes(sb.teamA.toLowerCase())) return { teamAPct: 100, teamBPct: 0 };
    if (r.includes(sb.teamB.toLowerCase())) return { teamAPct: 0, teamBPct: 100 };
  }

  const wicketsInHand = Math.max(0, 10 - sb.totalWickets);

  if (sb.currentInnings === 1) {
    // Setting a total: par pace ~9.5 rpo in short demo format, adjusted by wickets in hand
    const parRate = 9.5;
    const rateDelta = sb.legalBalls >= 3 ? sb.runRate - parRate : 0;
    const wicketBonus = (wicketsInHand - 7) * 3.5;
    const rawA = 50 + rateDelta * 3.5 + wicketBonus;
    const teamAPct = Math.round(Math.max(20, Math.min(80, rawA)));
    return { teamAPct, teamBPct: 100 - teamAPct };
  }

  // Innings 2: chasing target
  const required = sb.requiredRuns ?? 0;
  const remaining = sb.remainingBalls ?? 0;
  if (required <= 0) return { teamAPct: 0, teamBPct: 100 };
  if (remaining <= 0 || wicketsInHand <= 0) return { teamAPct: 100, teamBPct: 0 };

  const rrr = (required * 6) / remaining;
  const crr = sb.runRate || 9.0;
  // Combine chase rate pressure + wickets in hand + cushion vs required
  const pressure = (crr - rrr) * 5.0;
  const wktAdjust = (wicketsInHand - 6) * 5.5;
  const ballFactor = Math.min(1.4, (sb.oversLimit * 6) / Math.max(6, remaining));
  const rawB = 50 + pressure * ballFactor + wktAdjust;
  const teamBPct = Math.round(Math.max(4, Math.min(96, rawB)));
  return { teamAPct: 100 - teamBPct, teamBPct };
}

export function WinProbBar({ scoreboard }: { scoreboard: MatchScoreboard }) {
  const { teamAPct, teamBPct } = computeWinProb(scoreboard);

  return (
    <div
      aria-label="Live win probability"
      className="mt-3 rounded-xl border border-slate-700/60 bg-stadium-950/60 px-3 py-2"
    >
      <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
        <span className="truncate text-emerald-400">
          {scoreboard.teamA} <span className="tabular-nums">{teamAPct}%</span>
        </span>
        <span className="mx-2 shrink-0 text-[9px] font-semibold uppercase tracking-widest text-slate-400">
          Win Prob
        </span>
        <span className="truncate text-sky-300">
          <span className="tabular-nums">{teamBPct}%</span> {scoreboard.teamB}
        </span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className="h-full bg-gradient-to-r from-emerald-600 to-emerald-400 transition-all duration-500"
          style={{ width: `${teamAPct}%` }}
        />
        <div
          className="h-full bg-gradient-to-r from-sky-400 to-sky-600 transition-all duration-500"
          style={{ width: `${teamBPct}%` }}
        />
      </div>
    </div>
  );
}
