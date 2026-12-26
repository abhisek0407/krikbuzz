"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Radio,
  MessageSquare,
  Sparkles,
  Target,
  AlertTriangle,
  ClipboardList,
  BarChart3,
  CheckCircle2,
} from "lucide-react";
import {
  api,
  getStoredToken,
  loadScorecardSnapshot,
  saveScorecardSnapshot,
} from "@/lib/api";
import { LiveAudioQueue } from "@/lib/audioQueue";
import { MatchWSClient, type WSStatus } from "@/lib/wsClient";
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LanguageOption,
  LeaderboardEntry,
  MatchScoreboard,
  PredictionRecord,
  WSEvent,
} from "@/lib/types";
import { useAuth } from "@/components/AuthContext";
import { Scoreboard } from "@/components/Scoreboard";
import { BallFeed } from "@/components/BallFeed";
import { FullScorecard } from "@/components/FullScorecard";
import { MatchCharts } from "@/components/MatchCharts";
import { PredictionPanel } from "@/components/PredictionPanel";
import { FanChat } from "@/components/FanChat";
import { AskMatch } from "@/components/AskMatch";
import { ReactionBar, type FloatingReaction } from "@/components/ReactionBar";

const DEFAULT_LANGS: LanguageOption[] = [
  { code: "en", label: "English", native: "English" },
  { code: "hi", label: "Hindi", native: "हिन्दी" },
  { code: "ta", label: "Tamil", native: "தமிழ்" },
  { code: "te", label: "Telugu", native: "తెలుగు" },
];

type MobileTab = "feed" | "scorecard" | "charts" | "predict" | "chat" | "ask";
type CenterTab = "feed" | "scorecard" | "charts";

function LiveMatchContent() {
  const matchId = "demo";
  const searchParams = useSearchParams();
  const { user, openAuth } = useAuth();

  const [scoreboard, setScoreboard] = useState<MatchScoreboard | null>(null);
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeViewers, setActiveViewers] = useState(1);
  const [languages, setLanguages] = useState<LanguageOption[]>(DEFAULT_LANGS);

  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [localizedCommentary, setLocalizedCommentary] = useState<
    Record<number, { text: string; audioUrl?: string | null; lang: string }>
  >({});
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummary[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);

  const [wsStatus, setWsStatus] = useState<WSStatus>("connecting");
  const [lang, setLang] = useState("en");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("feed");
  const [centerTab, setCenterTab] = useState<CenterTab>("feed");
  const [sideTab, setSideTab] = useState<"chat" | "ask">("chat");

  // Reconnect Replay demo state
  const [replayCountdown, setReplayCountdown] = useState<number | null>(null);
  const [replayToast, setReplayToast] = useState<string | null>(null);
  const replayTrackingRef = useRef<{ active: boolean; fromSeq: number; replayed: number[] }>({
    active: false,
    fromSeq: 0,
    replayed: [],
  });
  const replayFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lastSeqRef = useRef(0);
  const langRef = useRef(lang);
  const voiceRef = useRef(voiceEnabled);
  const alertsRef = useRef(alertsEnabled);
  const wsClientRef = useRef<MatchWSClient | null>(null);
  const audioQueueRef = useRef<LiveAudioQueue | null>(null);

  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam === "ask") {
      setMobileTab("ask");
      setSideTab("ask");
    } else if (tabParam === "chat") {
      setMobileTab("chat");
      setSideTab("chat");
    } else if (tabParam === "predict") {
      setMobileTab("predict");
    } else if (tabParam === "scorecard") {
      setMobileTab("scorecard");
      setCenterTab("scorecard");
    } else if (tabParam === "charts") {
      setMobileTab("charts");
      setCenterTab("charts");
    } else if (tabParam === "feed") {
      setMobileTab("feed");
      setCenterTab("feed");
    }
  }, [searchParams]);

  useEffect(() => {
    langRef.current = lang;
    wsClientRef.current?.sendPreferences(lang, voiceRef.current);
  }, [lang]);

  useEffect(() => {
    voiceRef.current = voiceEnabled;
    audioQueueRef.current?.setEnabled(voiceEnabled);
    wsClientRef.current?.sendPreferences(langRef.current, voiceEnabled);
  }, [voiceEnabled]);

  useEffect(() => {
    alertsRef.current = alertsEnabled;
  }, [alertsEnabled]);

  const refreshMatchDetail = useCallback(async () => {
    try {
      const detail = await api.getMatch(matchId);
      setScoreboard(detail.scoreboard);
      setActiveViewers(detail.match.activeViewers);
      setInningsSummaries(detail.inningsSummaries);
      if (detail.languages?.length) setLanguages(detail.languages);
      saveScorecardSnapshot(detail.scoreboard);
      setIsOfflineSnapshot(false);
      setLoadError(null);
    } catch {
      const snap = loadScorecardSnapshot();
      if (snap) {
        setScoreboard(snap.scoreboard);
        setIsOfflineSnapshot(true);
      } else {
        setLoadError("Unable to reach Krikbuzz Live API. Make sure the backend is running.");
      }
    }
  }, [matchId]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const res = await api.getLeaderboard(matchId);
      setLeaderboard(res.leaderboard);
    } catch {
      // ignore transient errors
    }
  }, [matchId]);

  const refreshMyPredictions = useCallback(async () => {
    if (!getStoredToken()) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(matchId);
      setMyPredictions(res.predictions);
    } catch {
      // ignore
    }
  }, [matchId]);

  useEffect(() => {
    void refreshMyPredictions();
    void refreshLeaderboard();
  }, [user?.id, refreshMyPredictions, refreshLeaderboard]);

  const spawnReaction = useCallback((emoji: string) => {
    const id = Date.now() + Math.random();
    const leftPct = 10 + Math.floor(Math.random() * 68);
    setReactions((prev) => [...prev.slice(-18), { id, emoji, leftPct }]);
    setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 2300);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    audioQueueRef.current = new LiveAudioQueue();

    async function bootstrap() {
      await refreshMatchDetail();
      try {
        const [ballsRes, chatRes, lbRes] = await Promise.all([
          api.getBalls(matchId, 0),
          api.getChat(matchId),
          api.getLeaderboard(matchId),
        ]);
        const recent = ballsRes.balls.slice(-80);
        setBalls(recent);
        if (recent.length > 0) {
          lastSeqRef.current = recent[recent.length - 1].seq;
        }
        setChatMessages(chatRes.messages);
        setLeaderboard(lbRes.leaderboard);
      } catch {
        // Offline snapshot already handled
      }
      await refreshMyPredictions();
    }

    void bootstrap();

    const handleWSEvent = (event: WSEvent) => {
      if (event.type === "ball") {
        // Track replayed balls during "Test Replay" demo
        if (replayTrackingRef.current.active && event.seq > replayTrackingRef.current.fromSeq) {
          if (!replayTrackingRef.current.replayed.includes(event.seq)) {
            replayTrackingRef.current.replayed.push(event.seq);
          }
        }

        setBalls((prev) => {
          if (prev.some((b) => b.seq === event.seq)) return prev;
          const next = [...prev, event];
          return next.length > 120 ? next.slice(-120) : next;
        });
        if (event.seq > lastSeqRef.current) {
          lastSeqRef.current = event.seq;
        }
        setScoreboard((prev) => {
          if (!prev) return prev;
          const updated: MatchScoreboard = {
            ...prev,
            roundNumber: event.roundNumber,
            lastSeq: Math.max(prev.lastSeq, event.seq),
            currentInnings: event.innings,
            totalRuns: event.totalRuns,
            totalWickets: event.totalWickets,
            legalBalls: event.legalBallsTotal,
            overs: event.overs,
            runRate: event.runRate,
            currentOver: event.over,
            nextOpenOver: event.over + 1,
          };
          saveScorecardSnapshot(updated);
          return updated;
        });

        if (
          event.isWicket &&
          alertsRef.current &&
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          new Notification(`WICKET! ${event.totalRuns}/${event.totalWickets}`, {
            body: `${event.batter} is ${event.wicketType || "out"} off ${event.bowler}`,
            icon: "/icon.svg",
          });
        }

        if (event.isWicket || (event.isLegal && event.legalBallsTotal % 6 === 0)) {
          void refreshMatchDetail();
        }
      } else if (event.type === "reaction") {
        spawnReaction(event.emoji);
      } else if (event.type === "commentary") {
        setLocalizedCommentary((prev) => ({
          ...prev,
          [event.seq]: { text: event.text, audioUrl: event.audioUrl, lang: event.lang },
        }));
        setBalls((prev) =>
          prev.map((b) => (b.seq === event.seq && event.lang === "en" ? { ...b, commentary: event.text } : b))
        );
        if (event.lang === langRef.current && voiceRef.current) {
          audioQueueRef.current?.enqueue({
            text: event.text,
            audioUrl: event.audioUrl,
            lang: event.lang,
          });
        }
      } else if (event.type === "chat") {
        setChatMessages((prev) => (prev.some((m) => m.id === event.id) ? prev : [...prev.slice(-99), event]));
      } else if (event.type === "leaderboard_update") {
        void refreshLeaderboard();
        void refreshMyPredictions();
      } else if (event.type === "innings_summary") {
        setInningsSummaries((prev) => [
          ...prev.filter((s) => s.innings !== event.innings),
          { innings: event.innings, summary: event.summary, highlights: event.highlights },
        ]);
        void refreshMatchDetail();
      } else if (event.type === "round_reset") {
        setInningsSummaries([]);
        setMyPredictions([]);
        void refreshMatchDetail();
      }
    };

    const client = new MatchWSClient({
      matchId,
      getLastSeq: () => lastSeqRef.current,
      getPreferences: () => ({ lang: langRef.current, voice: voiceRef.current }),
      onEvent: handleWSEvent,
      onStatus: setWsStatus,
    });
    wsClientRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      audioQueueRef.current?.clear();
      if (replayFlushTimerRef.current) clearTimeout(replayFlushTimerRef.current);
    };
  }, [matchId, refreshLeaderboard, refreshMatchDetail, refreshMyPredictions, spawnReaction]);

  // One-click live Reconnect Replay demonstration for judges & walkthroughs
  function handleTestReplay() {
    if (replayCountdown !== null || !wsClientRef.current) return;
    const fromSeq = lastSeqRef.current;
    setReplayToast(null);
    replayTrackingRef.current = { active: true, fromSeq, replayed: [] };
    wsClientRef.current.disconnect();

    let left = 7;
    setReplayCountdown(left);
    const interval = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(interval);
        setReplayCountdown(null);
        // Reconnect cleanly with since=fromSeq (lastSeqRef is unchanged while offline!)
        wsClientRef.current?.connect();
        replayFlushTimerRef.current = setTimeout(() => {
          const seqs = [...replayTrackingRef.current.replayed].sort((a, b) => a - b);
          replayTrackingRef.current.active = false;
          if (seqs.length > 0) {
            setReplayToast(
              `Caught up! Replayed ${seqs.length} missed ball${seqs.length !== 1 ? "s" : ""} in exact order (seq #${seqs[0]} → #${seqs[seqs.length - 1]})`
            );
          } else {
            setReplayToast(`Reconnected from since=${fromSeq} with zero missed deliveries.`);
          }
          void refreshMatchDetail();
          setTimeout(() => setReplayToast(null), 6500);
        }, 1600);
      } else {
        setReplayCountdown(left);
      }
    }, 1000);
  }

  async function handleLangChange(nextLang: string) {
    setLang(nextLang);
    if (nextLang === "en") return;
    const latest = [...balls].sort((a, b) => b.seq - a.seq).slice(0, 6);
    for (const ball of latest) {
      try {
        const res = await api.getLocalizedCommentary(matchId, ball.seq, nextLang, voiceEnabled);
        setLocalizedCommentary((prev) => ({
          ...prev,
          [res.seq]: { text: res.text, audioUrl: res.audioUrl, lang: res.lang },
        }));
      } catch {
        // keep English fallback
      }
    }
  }

  function handleToggleAlerts() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (alertsEnabled) {
      setAlertsEnabled(false);
      return;
    }
    if (Notification.permission === "granted") {
      setAlertsEnabled(true);
    } else if (Notification.permission !== "denied") {
      Notification.requestPermission().then((perm) => {
        if (perm === "granted") setAlertsEnabled(true);
      });
    }
  }

  function handlePlayClip(text: string, audioUrl?: string | null) {
    audioQueueRef.current?.playImmediate({ text, audioUrl, lang });
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-4 pb-20 lg:max-w-7xl lg:pb-8">
      {loadError && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {replayToast && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-3 text-xs font-semibold text-emerald-200 shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{replayToast}</span>
        </div>
      )}

      <Scoreboard
        scoreboard={scoreboard}
        recentBalls={balls}
        wsStatus={wsStatus}
        activeViewers={activeViewers}
        isOfflineSnapshot={isOfflineSnapshot}
        lang={lang}
        languages={languages}
        onLangChange={(l) => void handleLangChange(l)}
        voiceEnabled={voiceEnabled}
        onToggleVoice={() => setVoiceEnabled((v) => !v)}
        alertsEnabled={alertsEnabled}
        onToggleAlerts={handleToggleAlerts}
        onTestReplay={handleTestReplay}
        replayCountdown={replayCountdown}
      />

      {/* Live Floating Crowd Reactions */}
      <ReactionBar
        reactions={reactions}
        onReact={(emoji) => wsClientRef.current?.sendReaction(emoji)}
      />

      {/* Mobile & Tablet Tab Switcher */}
      <div
        role="tablist"
        aria-label="Match centre sections"
        className="mt-4 grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-stadium-900 p-1 sm:grid-cols-6 lg:hidden"
      >
        {(
          [
            { id: "feed", label: "Feed", icon: Radio },
            { id: "scorecard", label: "Scorecard", icon: ClipboardList },
            { id: "charts", label: "Charts", icon: BarChart3 },
            { id: "predict", label: "Predict", icon: Target },
            { id: "chat", label: "Chat", icon: MessageSquare },
            { id: "ask", label: "Ask AI", icon: Sparkles },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={mobileTab === id}
            type="button"
            onClick={() => {
              setMobileTab(id);
              if (id === "feed" || id === "scorecard" || id === "charts") setCenterTab(id);
            }}
            className={`flex flex-col items-center gap-0.5 rounded-lg py-2 text-[11px] font-semibold transition ${
              mobileTab === id ? "bg-pitch-700 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Desktop 3-column / Mobile & Tablet tabbed content */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left column on desktop: Feed / Scorecard / Charts */}
        <div
          className={`${
            mobileTab === "feed" || mobileTab === "scorecard" || mobileTab === "charts" ? "block" : "hidden"
          } lg:col-span-5 lg:block`}
        >
          <div className="mb-3 hidden grid-cols-3 rounded-xl border border-slate-800 bg-stadium-900 p-1 text-xs font-semibold lg:grid">
            {(
              [
                { id: "feed", label: "Commentary", icon: Radio },
                { id: "scorecard", label: "Scorecard", icon: ClipboardList },
                { id: "charts", label: "Charts", icon: BarChart3 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setCenterTab(id);
                  if (id === "scorecard" || id === "charts") void refreshMatchDetail();
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                  centerTab === id ? "bg-pitch-700 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {centerTab === "feed" && (
            <BallFeed
              balls={balls}
              localizedCommentary={localizedCommentary}
              inningsSummaries={inningsSummaries}
              lang={lang}
              onPlayClip={handlePlayClip}
            />
          )}
          {centerTab === "scorecard" && <FullScorecard scoreboard={scoreboard} />}
          {centerTab === "charts" && <MatchCharts scoreboard={scoreboard} />}
        </div>

        {/* Center column: Predictions & Leaderboard */}
        <div className={`${mobileTab === "predict" ? "block" : "hidden"} lg:col-span-3 lg:block`}>
          <PredictionPanel
            matchId={matchId}
            scoreboard={scoreboard}
            user={user}
            myPredictions={myPredictions}
            leaderboard={leaderboard}
            onRequireAuth={() => openAuth("login")}
            onPredicted={(pred) => setMyPredictions((prev) => [pred, ...prev])}
          />
        </div>

        {/* Right column on desktop: Chat / Ask AI */}
        <div className="hidden lg:col-span-4 lg:block">
          <div className="mb-3 grid grid-cols-2 rounded-xl border border-slate-800 bg-stadium-900 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setSideTab("chat")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                sideTab === "chat" ? "bg-pitch-700 text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Fan Chat
            </button>
            <button
              type="button"
              onClick={() => setSideTab("ask")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                sideTab === "ask" ? "bg-pitch-700 text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ask AI
            </button>
          </div>
          {sideTab === "chat" ? (
            <FanChat
              matchId={matchId}
              messages={chatMessages}
              user={user}
              lang={lang}
              onRequireAuth={() => openAuth("login")}
              onMessageSent={(msg) =>
                setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-99), msg]))
              }
            />
          ) : (
            <AskMatch
              matchId={matchId}
              lang={lang}
              voiceEnabled={voiceEnabled}
              user={user}
              onRequireAuth={(mode) => openAuth(mode || "login")}
              onPlayReply={handlePlayClip}
            />
          )}
        </div>

        {/* Mobile Chat & Ask AI */}
        <div className={`${mobileTab === "chat" ? "block" : "hidden"} lg:hidden`}>
          <FanChat
            matchId={matchId}
            messages={chatMessages}
            user={user}
            lang={lang}
            onRequireAuth={() => openAuth("login")}
            onMessageSent={(msg) =>
              setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-99), msg]))
            }
          />
        </div>
        <div className={`${mobileTab === "ask" ? "block" : "hidden"} lg:hidden`}>
          <AskMatch
            matchId={matchId}
            lang={lang}
            voiceEnabled={voiceEnabled}
            user={user}
            onRequireAuth={(mode) => openAuth(mode || "login")}
            onPlayReply={handlePlayClip}
          />
        </div>
      </div>
    </main>
  );
}

export default function LiveMatchPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-12 text-center text-sm text-slate-400">
          Loading live match centre…
        </div>
      }
    >
      <LiveMatchContent />
    </Suspense>
  );
}
