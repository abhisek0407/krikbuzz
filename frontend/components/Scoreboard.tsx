"use client";

import { Bell, BellOff, Volume2, VolumeX, Wifi, WifiOff, RefreshCw, Globe2, RotateCcw } from "lucide-react";
import type { BallEvent, LanguageOption, MatchScoreboard } from "@/lib/types";
import type { WSStatus } from "@/lib/wsClient";
import { WinProbBar } from "./WinProbBar";

interface ScoreboardProps {
  scoreboard: MatchScoreboard | null;
  recentBalls: BallEvent[];
  wsStatus: WSStatus;
  activeViewers: number;
  isOfflineSnapshot: boolean;
  lang: string;
  languages: LanguageOption[];
  onLangChange: (lang: string) => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  onTestReplay?: () => void;
  replayCountdown?: number | null;
}

export function eventBadgeClass(label: string): string {
  if (label === "W") return "bg-red-600 text-white border-red-400";
  if (label === "6") return "bg-amber-500 text-slate-950 border-amber-300 font-extrabold";
  if (label === "4") return "bg-pitch-500 text-slate-950 border-pitch-300 font-extrabold";
  if (label.toLowerCase().includes("wd") || label.toLowerCase().includes("nb")) {
    return "bg-sky-600/80 text-white border-sky-400/60";
  }
  if (label === "0") return "bg-slate-800 text-slate-300 border-slate-700";
  return "bg-slate-700 text-white border-slate-600";
}

export function Scoreboard({
  scoreboard,
  recentBalls,
  wsStatus,
  activeViewers,
  isOfflineSnapshot,
  lang,
  languages,
  onLangChange,
  voiceEnabled,
  onToggleVoice,
  alertsEnabled,
  onToggleAlerts,
  onTestReplay,
  replayCountdown,
}: ScoreboardProps) {
  if (!scoreboard) {
    return (
      <section className="animate-pulse rounded-2xl border border-slate-800 bg-stadium-900 p-5">
        <div className="mb-3 h-4 w-48 rounded bg-slate-800" />
        <div className="mb-2 h-10 w-36 rounded bg-slate-800" />
        <div className="h-4 w-64 rounded bg-slate-800" />
      </section>
    );
  }

  const inn = scoreboard.innings[String(scoreboard.currentInnings)];
  const recent12 = recentBalls.slice(-12);

  const statusMeta = {
    live: { label: "LIVE", cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/40", icon: <Wifi className="h-3.5 w-3.5" /> },
    connecting: { label: "CONNECTING", cls: "bg-amber-500/15 text-amber-300 border-amber-500/40", icon: <RefreshCw className="h-3.5 w-3.5 animate-spin" /> },
    reconnecting: { label: "RECONNECTING", cls: "bg-amber-500/15 text-amber-300 border-amber-500/40", icon: <RefreshCw className="h-3.5 w-3.5 animate-spin" /> },
    offline: { label: "OFFLINE", cls: "bg-red-500/15 text-red-300 border-red-500/40", icon: <WifiOff className="h-3.5 w-3.5" /> },
  }[wsStatus];

  return (
    <section
      aria-label="Live Match Scoreboard"
      className="relative overflow-hidden rounded-2xl border border-pitch-700/40 bg-gradient-to-br from-pitch-950 via-stadium-900 to-stadium-900 p-4 shadow-xl sm:p-5"
    >
      {/* Top status bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wider ${statusMeta.cls}`}>
            {wsStatus === "live" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />}
            {statusMeta.icon}
            {statusMeta.label}
          </span>
          <span className="rounded-full border border-slate-700 bg-stadium-950/70 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
            Innings {scoreboard.currentInnings} · {scoreboard.oversLimit} overs · Round #{scoreboard.roundNumber}
          </span>
          {isOfflineSnapshot && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
              Cached Offline Scorecard
            </span>
          )}
        </div>

        {/* Language, Voice & Wicket Alert controls */}
        <div className="flex items-center gap-1.5">
          <label className="relative flex items-center">
            <Globe2 className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
            <select
              value={lang}
              onChange={(e) => onLangChange(e.target.value)}
              aria-label="Commentary language"
              className="rounded-lg border border-slate-700 bg-stadium-950 py-1 pl-7 pr-2 text-xs font-medium text-slate-200 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.native}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onToggleVoice}
            aria-pressed={voiceEnabled}
            aria-label={voiceEnabled ? "Mute voice commentary" : "Enable voice commentary"}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-pitch-500 ${
              voiceEnabled
                ? "border-pitch-500 bg-pitch-600/30 text-pitch-200"
                : "border-slate-700 bg-stadium-950 text-slate-300 hover:border-slate-600"
            }`}
          >
            {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{voiceEnabled ? "Voice ON" : "Voice"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleAlerts}
            aria-pressed={alertsEnabled}
            aria-label={alertsEnabled ? "Disable wicket alerts" : "Enable wicket alerts"}
            title="Wicket push notifications"
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-pitch-500 ${
              alertsEnabled
                ? "border-amber-500/70 bg-amber-500/20 text-amber-200"
                : "border-slate-700 bg-stadium-950 text-slate-300 hover:border-slate-600"
            }`}
          >
            {alertsEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
          </button>

          {onTestReplay && (
            <button
              type="button"
              disabled={replayCountdown !== null && replayCountdown !== undefined}
              onClick={onTestReplay}
              title="Simulate a 7s network drop and verify exact WebSocket reconnect replay"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-60"
            >
              <RotateCcw className={`h-3 w-3 ${replayCountdown ? "animate-spin" : ""}`} />
              <span>{replayCountdown ? `Offline ${replayCountdown}s` : "Test Replay"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main score display */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-pitch-400">{scoreboard.title}</p>
          <div className="mt-1 flex items-baseline gap-3">
            <h1 className="text-4xl font-black tracking-tight text-white tabular-nums sm:text-5xl">
              {scoreboard.totalRuns}/{scoreboard.totalWickets}
            </h1>
            <span className="text-lg font-semibold text-slate-300 tabular-nums">({scoreboard.overs} ov)</span>
          </div>
          <p className="mt-1 text-sm font-medium text-slate-200">
            {scoreboard.battingTeam} <span className="text-slate-500">vs</span> {scoreboard.bowlingTeam}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs sm:justify-end">
          <div className="rounded-xl border border-slate-700/70 bg-stadium-950/70 px-3 py-2 text-center">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">CRR</div>
            <div className="mt-0.5 text-sm font-bold text-white tabular-nums">{scoreboard.runRate.toFixed(2)}</div>
          </div>
          {scoreboard.target !== null && (
            <>
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center">
                <div className="text-[10px] uppercase tracking-wider text-amber-300">Target</div>
                <div className="mt-0.5 text-sm font-bold text-amber-200 tabular-nums">{scoreboard.target}</div>
              </div>
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-center">
                <div className="text-[10px] uppercase tracking-wider text-sky-300">RRR</div>
                <div className="mt-0.5 text-sm font-bold text-sky-200 tabular-nums">
                  {scoreboard.requiredRunRate !== null ? scoreboard.requiredRunRate.toFixed(2) : "—"}
                </div>
              </div>
            </>
          )}
          <div className="rounded-xl border border-slate-700/70 bg-stadium-950/70 px-3 py-2 text-center">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Seq</div>
            <div className="mt-0.5 text-sm font-bold text-pitch-400 tabular-nums">#{scoreboard.lastSeq}</div>
          </div>
        </div>
      </div>

      {/* Chase / result banner */}
      {(scoreboard.resultText || (scoreboard.requiredRuns !== null && scoreboard.remainingBalls !== null)) && (
        <div className="mt-3 rounded-xl border border-pitch-700/40 bg-pitch-900/25 px-3 py-1.5 text-xs font-semibold text-pitch-200">
          {scoreboard.resultText
            ? scoreboard.resultText
            : `${scoreboard.battingTeam} need ${scoreboard.requiredRuns} runs from ${scoreboard.remainingBalls} balls`}
        </div>
      )}

      {/* Live Win Probability / Momentum Bar */}
      <WinProbBar scoreboard={scoreboard} />

      {/* Key leaders strip */}
      {inn && (
        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-800/80 pt-3 text-xs sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-lg bg-stadium-950/50 px-3 py-1.5">
            <span className="text-slate-400">Top Batter</span>
            <span className="font-semibold text-white">
              {inn.batters[0] ? `${inn.batters[0].name} ${inn.batters[0].runs}(${inn.batters[0].balls})` : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-stadium-950/50 px-3 py-1.5">
            <span className="text-slate-400">Lead Bowler</span>
            <span className="font-semibold text-white">
              {inn.bowlers[0]
                ? `${inn.bowlers[0].name} ${inn.bowlers[0].wickets}/${inn.bowlers[0].runs} (${inn.bowlers[0].overs})`
                : "—"}
            </span>
          </div>
        </div>
      )}

      {/* Last 12 balls timeline strip */}
      <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400">Recent</span>
        {recent12.length === 0 ? (
          <span className="text-xs text-slate-500">Waiting for first ball…</span>
        ) : (
          recent12.map((b) => (
            <span
              key={b.seq}
              title={`Over ${b.over}.${b.ballInOver} · ${b.bowler} to ${b.batter}`}
              className={`inline-flex h-7 min-w-[1.75rem] shrink-0 items-center justify-center rounded-full border px-1.5 text-xs font-bold tabular-nums ${eventBadgeClass(b.eventLabel)}`}
            >
              {b.eventLabel}
            </span>
          ))
        )}
        <span className="ml-auto shrink-0 text-[10px] text-slate-500">{activeViewers} watching</span>
      </div>
    </section>
  );
}
