"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Radio,
  ArrowRight,
  Sparkles,
  Zap,
  ShieldCheck,
  Mic,
  Trophy,
  Target,
  Globe2,
  Users,
} from "lucide-react";
import { api } from "@/lib/api";
import { MatchWSClient, type WSStatus } from "@/lib/wsClient";
import type { BallEvent, LeaderboardEntry, MatchSummary, WSEvent } from "@/lib/types";
import { eventBadgeClass } from "@/components/Scoreboard";
import { FaqSection } from "@/components/FaqSection";

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [recentBalls, setRecentBalls] = useState<BallEvent[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [wsStatus, setWsStatus] = useState<WSStatus>("connecting");
  const lastSeqRef = useRef(0);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    async function load() {
      try {
        const [mRes, bRes, lbRes] = await Promise.all([
          api.listMatches(),
          api.getBalls("demo", 0),
          api.getLeaderboard("demo"),
        ]);
        setMatches(mRes.matches);
        const recent = bRes.balls.slice(-8);
        setRecentBalls(recent);
        if (recent.length > 0) lastSeqRef.current = recent[recent.length - 1].seq;
        setLeaderboard(lbRes.leaderboard.slice(0, 5));
      } catch {
        // silent offline fallback
      }
    }
    void load();

    const ws = new MatchWSClient({
      matchId: "demo",
      getLastSeq: () => lastSeqRef.current,
      getPreferences: () => ({ lang: "en", voice: false }),
      onStatus: setWsStatus,
      onEvent: (event: WSEvent) => {
        if (event.type === "ball") {
          lastSeqRef.current = Math.max(lastSeqRef.current, event.seq);
          setRecentBalls((prev) => (prev.some((b) => b.seq === event.seq) ? prev : [...prev.slice(-7), event]));
          setMatches((prev) =>
            prev.map((m) =>
              m.id === event.matchId
                ? {
                    ...m,
                    innings: event.innings,
                    totalRuns: event.totalRuns,
                    totalWickets: event.totalWickets,
                    overs: event.overs,
                    runRate: event.runRate,
                    lastSeq: event.seq,
                  }
                : m
            )
          );
        } else if (event.type === "leaderboard_update") {
          api
            .getLeaderboard("demo")
            .then((r) => setLeaderboard(r.leaderboard.slice(0, 5)))
            .catch(() => undefined);
        }
      },
    });
    ws.connect();
    return () => ws.disconnect();
  }, []);

  const demo = matches.find((m) => m.id === "demo") || matches[0];
  const latestBall = recentBalls[recentBalls.length - 1];

  return (
    <div className="min-h-screen bg-stadium-950">
      {/* Hero Section with Live Score Preview */}
      <section className="relative overflow-hidden border-b border-slate-800/80 bg-gradient-to-b from-pitch-950/60 via-stadium-950 to-stadium-950">
        <div className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[48rem] -translate-x-1/2 rounded-full bg-pitch-600/15 blur-3xl" />

        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 py-12 lg:grid-cols-12 lg:py-20">
          <div className="mx-auto w-full max-w-2xl text-center lg:col-span-7 lg:mx-0 lg:max-w-none lg:text-left">
            <span className="inline-flex items-center gap-2 rounded-full border border-pitch-500/30 bg-pitch-500/10 px-3 py-1 text-xs font-semibold text-pitch-300">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              Sub-second WebSockets · Groq AI · Sarvam Multilingual Voice
            </span>
            <h1 className="mt-4 text-4xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl">
              Every ball, every roar,{" "}
              <span className="bg-gradient-to-r from-emerald-700 to-teal-600 bg-clip-text text-transparent dark:from-emerald-400 dark:to-teal-300">
                in real time.
              </span>
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg lg:mx-0">
              Follow an always-live cricket match with instant ball-by-ball updates, over run predictions,
              AI-moderated fan chat, strictly grounded Q&amp;A, and Hindi/Tamil/Telugu voice commentary.
            </p>

            <div className="mt-7 flex flex-wrap justify-center gap-3 lg:justify-start">
              <Link
                href="/live"
                className="inline-flex items-center gap-2 rounded-xl bg-pitch-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-pitch-900/50 transition hover:bg-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-400"
              >
                <Radio className="h-4 w-4" />
                Watch Live Match
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/live?tab=ask"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-stadium-900 px-5 py-3 text-sm font-semibold text-slate-100 transition hover:border-pitch-500 hover:text-pitch-300"
              >
                <Mic className="h-4 w-4 text-pitch-400" />
                Ask AI by Voice
              </Link>
              <Link
                href="/leaderboard"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-stadium-900/60 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:border-slate-600 hover:text-white"
              >
                <Trophy className="h-4 w-4 text-amber-400" />
                Leaderboard
              </Link>
            </div>
          </div>

          {/* Live Featured Match Card */}
          <div className="mx-auto w-full max-w-xl lg:col-span-5 lg:max-w-none">
            <Link
              href="/live"
              className="group block rounded-3xl border border-pitch-600/40 bg-gradient-to-br from-pitch-950 via-stadium-900 to-stadium-900 p-6 shadow-2xl transition hover:border-pitch-400/70"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  {wsStatus === "live" ? "LIVE NOW" : wsStatus.toUpperCase()}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                  <Users className="h-3.5 w-3.5" />
                  {demo?.activeViewers ?? 0} watching
                </span>
              </div>

              <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-pitch-400">
                {demo ? demo.title : "Mumbai Mavericks vs Bengaluru Blasters"}
              </p>

              <div className="mt-2 flex items-baseline gap-3">
                <span className="text-5xl font-black tracking-tight text-white tabular-nums">
                  {demo ? `${demo.totalRuns}/${demo.totalWickets}` : "—/—"}
                </span>
                <span className="text-lg font-semibold text-slate-300 tabular-nums">
                  ({demo?.overs ?? "0.0"} ov)
                </span>
              </div>

              <div className="mt-2 flex items-center gap-3 text-xs text-slate-400 tabular-nums">
                <span>CRR {demo ? demo.runRate.toFixed(2) : "0.00"}</span>
                <span>·</span>
                <span>Innings {demo?.innings ?? 1}</span>
                <span>·</span>
                <span>Seq #{demo?.lastSeq ?? 0}</span>
              </div>

              {latestBall?.commentary && (
                <p className="mt-4 line-clamp-2 rounded-xl border border-slate-800 bg-stadium-950/70 px-3.5 py-2.5 text-xs leading-relaxed text-slate-200">
                  {latestBall.commentary}
                </p>
              )}

              <div className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1">
                {recentBalls.slice(-6).map((b) => (
                  <span
                    key={b.seq}
                    className={`inline-flex h-7 min-w-[1.75rem] shrink-0 items-center justify-center rounded-full border px-1.5 text-xs font-bold tabular-nums ${eventBadgeClass(b.eventLabel)}`}
                  >
                    {b.eventLabel}
                  </span>
                ))}
                <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-bold text-pitch-400 transition group-hover:translate-x-0.5">
                  Open Match Centre
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
          </div>
        </div>
      </section>

      {/* Active Matches Section */}
      <section id="matches" className="mx-auto max-w-7xl px-4 py-12">
        <div className="mb-6 flex flex-col items-center justify-between gap-2 text-center lg:flex-row lg:items-end lg:text-left">
          <div>
            <h2 className="text-2xl font-black tracking-tight text-white">Live Matches</h2>
            <p className="mt-1 text-sm text-slate-400">Powered directly by PostgreSQL and the always-live simulator.</p>
          </div>
          <Link href="/live" className="text-xs font-semibold text-pitch-400 hover:text-pitch-300">
            Jump to Demo Match →
          </Link>
        </div>

        <div className="mx-auto grid max-w-xl grid-cols-1 gap-4 md:max-w-3xl md:grid-cols-2 lg:max-w-none lg:grid-cols-3">
          {(matches.length > 0 ? matches : []).map((m) => (
            <Link
              key={m.id}
              href="/live"
              className="rounded-2xl border border-slate-800 bg-stadium-900 p-5 transition hover:border-pitch-500/50"
            >
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                  {m.status}
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums">Round #{m.currentRound}</span>
              </div>
              <h3 className="mt-3 text-base font-bold text-white">{m.title}</h3>
              <p className="mt-2 text-2xl font-black text-white tabular-nums">
                {m.totalRuns}/{m.totalWickets}{" "}
                <span className="text-sm font-medium text-slate-400">({m.overs} / {m.oversLimit} ov)</span>
              </p>
              <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
                <span>CRR {m.runRate.toFixed(2)}</span>
                <span className="font-semibold text-pitch-400">Enter Match →</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Features Section (scroll-target for navbar 'Features' tab) */}
      <section id="features" className="border-y border-slate-800/80 bg-stadium-900/40">
        <div className="mx-auto max-w-7xl px-4 py-14">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
              Built for Live Stadium Speed &amp; Grounded AI
            </h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-400">
              Every delivery, prediction, chat message, and AI response runs through a single-origin FastAPI architecture.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                <Zap className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-white">Sub-Second WebSockets</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Pre-serialized JSON fan-out hits 50+ concurrent fans in under 50ms, with gap-free `since=seq` replay on reconnect.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-white">Grounded Ask the Match</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Deterministic SQL stats feed Groq at temperature 0 with numeric claim checks — zero hallucinated stats.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-white">Moderated Fan Chat</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Sliding-window rate limit (5 msgs / 10s → HTTP 429) plus fast blocklist and Groq AI moderation (HTTP 422).
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400">
                <Globe2 className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-white">Multilingual Voice AI</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Sarvam AI powers English, Hindi, Tamil &amp; Telugu commentary, cached TTS audio, and Hinglish voice STT.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Predictions & Top Leaderboard Preview */}
      <section className="mx-auto grid max-w-3xl grid-cols-1 gap-6 px-4 py-14 lg:max-w-7xl lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-6 lg:col-span-6">
          <div className="flex items-center gap-2 text-pitch-400">
            <Target className="h-5 w-5" />
            <h2 className="text-lg font-black text-white">How Over Predictions Work</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            Before each over starts, predict the total runs scored in that over. Predictions lock automatically on the first ball.
          </p>
          <div className="mt-5 grid grid-cols-3 gap-3 text-center">
            {["0-5", "6-10", "11+"].map((bucket) => (
              <div key={bucket} className="rounded-xl border border-slate-700 bg-stadium-950 p-3">
                <div className="text-lg font-black text-white tabular-nums">{bucket}</div>
                <div className="text-[11px] text-slate-400">runs / over</div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-3 text-xs">
            <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-300">
              Exact bucket = 10 pts
            </span>
            <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 font-semibold text-amber-300">
              Adjacent bucket = 3 pts
            </span>
            <span className="rounded-lg border border-slate-700 bg-stadium-950 px-3 py-1.5 font-semibold text-slate-400">
              Otherwise = 0 pts
            </span>
          </div>
          <Link
            href="/live?tab=predict"
            className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-pitch-400 hover:text-pitch-300"
          >
            Make a Prediction Now →
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-stadium-900 p-6 lg:col-span-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-amber-400" />
              <h2 className="text-lg font-black text-white">Top Predictors</h2>
            </div>
            <Link href="/leaderboard" className="text-xs font-semibold text-pitch-400 hover:text-pitch-300">
              View All →
            </Link>
          </div>
          {leaderboard.length === 0 ? (
            <p className="mt-6 rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
              No scores yet — predict the next over in the Match Centre to claim #1!
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-800">
              {leaderboard.map((row) => (
                <div key={row.userId} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="flex items-center gap-3">
                    <span className="w-5 font-black text-slate-400 tabular-nums">#{row.rank}</span>
                    <span className="font-semibold text-white">{row.name}</span>
                  </div>
                  <div className="flex items-center gap-4 text-xs tabular-nums">
                    <span className="text-slate-400">{row.exactHits} exact</span>
                    <span className="font-black text-amber-300">{row.points} pts</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <FaqSection />

      <footer className="border-t border-slate-800/80 py-6 text-center text-xs text-slate-500">
        Krikbuzz Live · FastAPI + PostgreSQL + WebSockets + Next.js + Groq + Sarvam AI
      </footer>
    </div>
  );
}
