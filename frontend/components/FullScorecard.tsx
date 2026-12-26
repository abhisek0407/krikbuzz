"use client";

import { useState } from "react";
import type { MatchScoreboard } from "@/lib/types";

export function FullScorecard({ scoreboard }: { scoreboard: MatchScoreboard | null }) {
  const [selectedInn, setSelectedInn] = useState<string>(String(scoreboard?.currentInnings ?? 1));

  if (!scoreboard) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-6 text-center text-xs text-slate-400">
        Loading scorecard…
      </div>
    );
  }

  const available = Object.keys(scoreboard.innings).sort();
  const activeKey = scoreboard.innings[selectedInn] ? selectedInn : available[available.length - 1];
  const inn = activeKey ? scoreboard.innings[activeKey] : null;

  if (!inn) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-stadium-900 p-8 text-center text-xs text-slate-400">
        No deliveries bowled yet in this round.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Innings selector */}
      <div className="flex gap-2">
        {available.map((key) => {
          const data = scoreboard.innings[key];
          const active = key === activeKey;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedInn(key)}
              className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                active
                  ? "border-pitch-500 bg-pitch-700/25 text-pitch-300"
                  : "border-slate-800 bg-stadium-900 text-slate-400 hover:text-white"
              }`}
            >
              {data.battingTeam} ·{" "}
              <span className="tabular-nums">
                {data.runs}/{data.wickets} ({data.overs})
              </span>
            </button>
          );
        })}
      </div>

      {/* Batting table */}
      <section className="overflow-hidden rounded-2xl border border-slate-800 bg-stadium-900">
        <div className="border-b border-slate-800 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-pitch-400">
          Batting — {inn.battingTeam}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2">Batter</th>
                <th className="px-2 py-2 text-right">R</th>
                <th className="px-2 py-2 text-right">B</th>
                <th className="px-2 py-2 text-right">4s</th>
                <th className="px-2 py-2 text-right">6s</th>
                <th className="px-4 py-2 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {inn.batters.map((b) => (
                <tr key={b.name}>
                  <td className="px-4 py-2">
                    <p className="font-semibold text-white">{b.name}</p>
                    <p className="text-[10px] text-slate-400">{b.out ? b.dismissal : "not out"}</p>
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-white tabular-nums">{b.runs}</td>
                  <td className="px-2 py-2 text-right text-slate-300 tabular-nums">{b.balls}</td>
                  <td className="px-2 py-2 text-right text-slate-300 tabular-nums">{b.fours}</td>
                  <td className="px-2 py-2 text-right text-slate-300 tabular-nums">{b.sixes}</td>
                  <td className="px-4 py-2 text-right text-slate-300 tabular-nums">{b.strikeRate.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-stadium-950/60 px-4 py-2.5 text-xs">
          <span className="text-slate-400">
            Extras: <strong className="text-white tabular-nums">{inn.extras.total}</strong>{" "}
            <span className="text-[11px]">
              (wd {inn.extras.wide}, nb {inn.extras.noball}, b {inn.extras.bye}, lb {inn.extras.legbye})
            </span>
          </span>
          <span className="font-black text-white tabular-nums">
            Total: {inn.runs}/{inn.wickets} ({inn.overs} ov, RR {inn.runRate.toFixed(2)})
          </span>
        </div>
      </section>

      {/* Bowling table */}
      <section className="overflow-hidden rounded-2xl border border-slate-800 bg-stadium-900">
        <div className="border-b border-slate-800 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-sky-300">
          Bowling — {inn.bowlingTeam}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2">Bowler</th>
                <th className="px-2 py-2 text-right">O</th>
                <th className="px-2 py-2 text-right">R</th>
                <th className="px-2 py-2 text-right">W</th>
                <th className="px-4 py-2 text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {inn.bowlers.map((bw) => (
                <tr key={bw.name}>
                  <td className="px-4 py-2 font-semibold text-white">{bw.name}</td>
                  <td className="px-2 py-2 text-right text-slate-300 tabular-nums">{bw.overs}</td>
                  <td className="px-2 py-2 text-right text-slate-300 tabular-nums">{bw.runs}</td>
                  <td className="px-2 py-2 text-right font-bold text-amber-300 tabular-nums">{bw.wickets}</td>
                  <td className="px-4 py-2 text-right text-slate-300 tabular-nums">{bw.economy.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Fall of Wickets */}
      {inn.fallOfWickets && inn.fallOfWickets.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-stadium-900 p-4">
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-red-300">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {inn.fallOfWickets.map((fw) => (
              <span
                key={`${fw.wicket}-${fw.over}`}
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] text-slate-200"
              >
                <strong className="text-red-300">{fw.score}</strong> ({fw.batter}, {fw.over} ov)
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
