"use client";

import type { MatchScoreboard } from "@/lib/types";

/**
 * Pure SVG responsive Manhattan (runs/over) & Worm (cumulative score) charts.
 * Zero extra npm bundle size — reads live `runsByOver` & `fallOfWickets` directly from PostgreSQL facts.
 */
export function MatchCharts({ scoreboard }: { scoreboard: MatchScoreboard | null }) {
  if (!scoreboard) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-6 text-center text-xs text-slate-400">
        Loading charts…
      </div>
    );
  }

  const oversLimit = Math.max(1, scoreboard.oversLimit);
  const inn1 = scoreboard.innings["1"];
  const inn2 = scoreboard.innings["2"];

  const overs = Array.from({ length: oversLimit }, (_, i) => i + 1);
  const r1 = overs.map((ov) => Number(inn1?.runsByOver?.[String(ov)] ?? 0));
  const r2 = overs.map((ov) => Number(inn2?.runsByOver?.[String(ov)] ?? 0));
  const hasAny = r1.some((v) => v > 0) || r2.some((v) => v > 0);

  if (!hasAny) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-stadium-900 p-8 text-center text-xs text-slate-400">
        Charts will populate as soon as balls are bowled in this round.
      </div>
    );
  }

  const wktOvers1 = new Set(
    (inn1?.fallOfWickets ?? []).map((fw) => Math.floor(parseFloat(fw.over) - 0.01) + 1)
  );
  const wktOvers2 = new Set(
    (inn2?.fallOfWickets ?? []).map((fw) => Math.floor(parseFloat(fw.over) - 0.01) + 1)
  );

  const maxOverRuns = Math.max(12, ...r1, ...r2);
  const barW = 320;
  const barH = 140;
  const padL = 24;
  const padB = 22;
  const padT = 14;
  const plotW = barW - padL - 10;
  const plotH = barH - padT - padB;
  const groupW = plotW / oversLimit;

  // Cumulative worm points
  const c1: number[] = [];
  const c2: number[] = [];
  const played1 = inn1 ? overs.filter((ov) => inn1.runsByOver?.[String(ov)] !== undefined).length : 0;
  const played2 = inn2 ? overs.filter((ov) => inn2.runsByOver?.[String(ov)] !== undefined).length : 0;
  r1.reduce((acc, v, i) => {
    const next = acc + v;
    if (i < played1) c1.push(next);
    return next;
  }, 0);
  r2.reduce((acc, v, i) => {
    const next = acc + v;
    if (i < played2) c2.push(next);
    return next;
  }, 0);

  const maxCum = Math.max(20, ...c1, ...c2);
  const xFor = (idx: number) => padL + ((idx + 1) / oversLimit) * plotW;
  const yForCum = (val: number) => padT + plotH - (val / maxCum) * plotH;
  const toPath = (arr: number[]) =>
    [`M ${padL} ${padT + plotH}`, ...arr.map((v, i) => `L ${xFor(i).toFixed(1)} ${yForCum(v).toFixed(1)}`)].join(" ");

  return (
    <div className="space-y-4">
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1.5 text-emerald-400">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
          {scoreboard.teamA} (Inn 1)
        </span>
        <span className="inline-flex items-center gap-1.5 text-sky-300">
          <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />
          {scoreboard.teamB} (Inn 2)
        </span>
        <span className="inline-flex items-center gap-1.5 text-red-300">
          <span className="h-2 w-2 rounded-full bg-red-500" />
          Wicket
        </span>
      </div>

      {/* Manhattan Chart */}
      <section className="rounded-2xl border border-slate-800 bg-stadium-900 p-4">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          Manhattan — Runs per Over
        </h3>
        <svg viewBox={`0 0 ${barW} ${barH}`} className="w-full overflow-visible" role="img" aria-label="Runs per over bar chart">
          <line x1={padL} y1={padT + plotH} x2={barW - 6} y2={padT + plotH} stroke="#475569" strokeWidth="1" />
          <text x={padL - 4} y={padT + 4} textAnchor="end" fontSize="9" fill="#94a3b8">
            {maxOverRuns}
          </text>
          <text x={padL - 4} y={padT + plotH} textAnchor="end" fontSize="9" fill="#94a3b8">
            0
          </text>

          {overs.map((ov, i) => {
            const xCenter = padL + i * groupW + groupW / 2;
            const bw = Math.max(6, Math.min(14, groupW * 0.32));
            const h1 = (r1[i] / maxOverRuns) * plotH;
            const h2 = (r2[i] / maxOverRuns) * plotH;
            const show2 = inn2?.runsByOver?.[String(ov)] !== undefined;
            return (
              <g key={ov}>
                {inn1?.runsByOver?.[String(ov)] !== undefined && (
                  <>
                    <rect
                      x={xCenter - bw - 1}
                      y={padT + plotH - h1}
                      width={bw}
                      height={Math.max(2, h1)}
                      rx="2"
                      fill="#10b981"
                    />
                    <text x={xCenter - bw / 2 - 1} y={padT + plotH - h1 - 3} textAnchor="middle" fontSize="8" fill="#6ee7b7">
                      {r1[i]}
                    </text>
                    {wktOvers1.has(ov) && (
                      <circle cx={xCenter - bw / 2 - 1} cy={padT + plotH - h1 - 11} r="2.8" fill="#ef4444" />
                    )}
                  </>
                )}
                {show2 && (
                  <>
                    <rect
                      x={xCenter + 1}
                      y={padT + plotH - h2}
                      width={bw}
                      height={Math.max(2, h2)}
                      rx="2"
                      fill="#38bdf8"
                    />
                    <text x={xCenter + bw / 2 + 1} y={padT + plotH - h2 - 3} textAnchor="middle" fontSize="8" fill="#7dd3fc">
                      {r2[i]}
                    </text>
                    {wktOvers2.has(ov) && (
                      <circle cx={xCenter + bw / 2 + 1} cy={padT + plotH - h2 - 11} r="2.8" fill="#ef4444" />
                    )}
                  </>
                )}
                <text x={xCenter} y={barH - 6} textAnchor="middle" fontSize="9" fill="#94a3b8">
                  Ov {ov}
                </text>
              </g>
            );
          })}
        </svg>
      </section>

      {/* Run Worm Chart */}
      <section className="rounded-2xl border border-slate-800 bg-stadium-900 p-4">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          Run Worm — Cumulative Score
        </h3>
        <svg viewBox={`0 0 ${barW} ${barH}`} className="w-full overflow-visible" role="img" aria-label="Cumulative runs comparison chart">
          <line x1={padL} y1={padT + plotH} x2={barW - 6} y2={padT + plotH} stroke="#475569" strokeWidth="1" />
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#475569" strokeWidth="1" />
          <text x={padL - 4} y={padT + 4} textAnchor="end" fontSize="9" fill="#94a3b8">
            {maxCum}
          </text>
          <text x={padL - 4} y={padT + plotH} textAnchor="end" fontSize="9" fill="#94a3b8">
            0
          </text>

          {c1.length > 0 && (
            <>
              <path d={toPath(c1)} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {c1.map((v, i) => (
                <circle key={`c1-${i}`} cx={xFor(i)} cy={yForCum(v)} r="3" fill="#10b981" />
              ))}
            </>
          )}
          {c2.length > 0 && (
            <>
              <path d={toPath(c2)} fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {c2.map((v, i) => (
                <circle key={`c2-${i}`} cx={xFor(i)} cy={yForCum(v)} r="3" fill="#38bdf8" />
              ))}
            </>
          )}
          {overs.map((ov, i) => (
            <text key={`xl-${ov}`} x={xFor(i)} y={barH - 6} textAnchor="middle" fontSize="9" fill="#94a3b8">
              {ov}
            </text>
          ))}
        </svg>
      </section>
    </div>
  );
}
