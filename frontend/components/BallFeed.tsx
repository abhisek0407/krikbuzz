"use client";

import { Sparkles, Volume2 } from "lucide-react";
import type { BallEvent, InningsSummary } from "@/lib/types";
import { eventBadgeClass } from "./Scoreboard";

interface BallFeedProps {
  balls: BallEvent[];
  localizedCommentary: Record<number, { text: string; audioUrl?: string | null; lang: string }>;
  inningsSummaries: InningsSummary[];
  lang: string;
  onPlayClip: (text: string, audioUrl?: string | null) => void;
}

export function BallFeed({ balls, localizedCommentary, inningsSummaries, lang, onPlayClip }: BallFeedProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq).slice(0, 60);

  return (
    <div className="space-y-4">
      {/* G2: AI Innings Summary Highlights */}
      {inningsSummaries.map((sum) => (
        <div
          key={`summary-${sum.innings}`}
          className="rounded-2xl border border-amber-500/35 bg-gradient-to-r from-amber-500/10 to-stadium-900 p-4"
        >
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
            Innings {sum.innings} AI Summary
          </div>
          <p className="text-sm font-semibold text-white">{sum.summary}</p>
          {sum.highlights.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-slate-300">
              {sum.highlights.map((h, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      {/* Live ball-by-ball commentary */}
      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Live ball-by-ball commentary"
        className="space-y-2.5"
      >
        {ordered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700 bg-stadium-900/60 p-8 text-center">
            <p className="text-sm font-medium text-slate-300">Waiting for the next delivery…</p>
            <p className="mt-1 text-xs text-slate-500">The live demo match bowls every 3 seconds automatically.</p>
          </div>
        ) : (
          ordered.map((ball) => {
            const loc = localizedCommentary[ball.seq];
            const commentText = loc && loc.lang === lang ? loc.text : ball.commentary;
            const audioUrl = loc && loc.lang === lang ? loc.audioUrl : null;
            return (
              <article
                key={ball.seq}
                className="flex items-start gap-3 rounded-2xl border border-slate-800/90 bg-stadium-900 p-3.5 transition hover:border-slate-700"
              >
                <div className="flex shrink-0 flex-col items-center gap-1">
                  <span
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-full border text-sm font-black tabular-nums ${eventBadgeClass(ball.eventLabel)}`}
                  >
                    {ball.eventLabel}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                    {ball.over - 1}.{ball.ballInOver}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-200">
                      {ball.bowler} <span className="font-normal text-slate-500">to</span> {ball.batter}
                      {!ball.isLegal && (
                        <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                          {ball.extraType}
                        </span>
                      )}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                      <span>
                        {ball.totalRuns}/{ball.totalWickets}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span>seq #{ball.seq}</span>
                    </div>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-slate-100">
                    {commentText || `${ball.totalBallRuns} run(s) on this delivery.`}
                  </p>
                </div>

                {commentText && (
                  <button
                    type="button"
                    onClick={() => onPlayClip(commentText, audioUrl)}
                    title="Play commentary audio"
                    aria-label={`Play audio for ball ${ball.seq}`}
                    className="shrink-0 rounded-lg border border-slate-700/80 bg-stadium-950 p-2 text-slate-400 hover:border-pitch-500 hover:text-pitch-400 focus:outline-none focus:ring-2 focus:ring-pitch-500"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
