"use client";

import { useState } from "react";
import { ChevronDown, HelpCircle } from "lucide-react";

interface FAQItem {
  q: string;
  a: string;
}

const FAQ_ITEMS: FAQItem[] = [
  {
    q: "What can I use without signing in?",
    a: "Anyone can watch the live scoreboard, ball-by-ball commentary feed, innings AI summary, and public fan leaderboard without an account. Creating a free fan account unlocks Over Predictions, Live Fan Chat, and the Voice Ask AI assistant.",
  },
  {
    q: "How does the live score stay in sync if my internet drops?",
    a: "Your browser tracks the latest ball sequence number (seq). When you reconnect, it opens /ws?matchId=demo&since=<lastSeq>, replays every missed ball in exact order from PostgreSQL while buffering new live deliveries, and then seamlessly switches back to live updates.",
  },
  {
    q: "How are over predictions locked and scored?",
    a: "Before an over starts, pick a runs bucket: 0-5, 6-10, or 11+. Predictions lock the instant the first ball of that over is bowled (one prediction per fan per over). When the over ends, exact hits earn 10 points, adjacent buckets earn 3 points, and non-adjacent earn 0.",
  },
  {
    q: "How does Ask the Match avoid inventing or hallucinating stats?",
    a: "Every question builds a deterministic JSON fact sheet directly from PostgreSQL ball records (runs, wickets, overs, CRR/RRR, batters, bowlers, extras, and last 12 balls). Groq runs at temperature 0 with strict refusal rules, and a numeric verification check blocks any number that does not exist in the match data.",
  },
  {
    q: "Which languages and voice features are supported?",
    a: "You can switch commentary between English, Hindi, Tamil, and Telugu powered by Sarvam AI translation and Bulbul v3 TTS audio (cached and shared across viewers). Both Ask the Match and Fan Chat also support voice input via Sarvam Saaras STT (including Hinglish code-mix).",
  },
  {
    q: "Why was my chat message blocked or rate-limited?",
    a: "Fan Chat allows up to 5 messages every 10 seconds per account (extra rapid messages return HTTP 429). Messages are also checked by a fast blocklist and Groq AI moderation, which blocks abusive or hateful content with HTTP 422 while allowing normal cricket banter.",
  },
  {
    q: "Can I edit my profile or reset a forgotten password?",
    a: "Yes. When signed in, click your name in the top-right navbar and choose Edit Profile & Password to update your display name or password. If you forget your password, click Forgot password? inside the Sign In modal to generate a single-use 15-minute 6-digit reset code.",
  },
  {
    q: "Does the scoreboard work offline?",
    a: "Yes. Krikbuzz Live is a PWA with a service worker that caches the app shell and saves the latest scoreboard snapshot locally so you can still view the last known score when offline.",
  },
];

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="border-t border-slate-800/80 bg-stadium-900/30">
      <div className="mx-auto max-w-4xl px-4 py-14">
        <div className="mb-8 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-pitch-500/30 bg-pitch-500/10 px-3 py-1 text-xs font-semibold text-pitch-300">
            <HelpCircle className="h-3.5 w-3.5" />
            Got Questions?
          </span>
          <h2 className="mt-3 text-2xl font-black tracking-tight text-white sm:text-3xl">
            Frequently Asked Questions
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Quick answers on live scores, predictions, AI accuracy, voice languages, and accounts.
          </p>
        </div>

        <div className="space-y-2.5">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={item.q}
                className="overflow-hidden rounded-2xl border border-slate-800 bg-stadium-900 transition hover:border-slate-700"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left focus:outline-none focus:ring-2 focus:ring-inset focus:ring-pitch-500"
                >
                  <span className="text-sm font-bold text-white">{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-pitch-400" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="border-t border-slate-800/80 px-5 pb-4 pt-3 text-xs leading-relaxed text-slate-300 sm:text-sm">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
