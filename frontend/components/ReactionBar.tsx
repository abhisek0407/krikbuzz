"use client";

export interface FloatingReaction {
  id: number;
  emoji: string;
  leftPct: number;
}

const REACTION_EMOJIS = ["🔥", "6️⃣", "👏", "😱", "🏏", "🎉"];

export function ReactionBar({
  onReact,
  reactions,
}: {
  onReact: (emoji: string) => void;
  reactions: FloatingReaction[];
}) {
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-stadium-900 px-3 py-2">
        <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Crowd Reaction
        </span>
        {REACTION_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onReact(emoji)}
            aria-label={`Send ${emoji} reaction`}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-stadium-950 text-base transition hover:scale-110 hover:border-pitch-500 active:scale-95 focus:outline-none focus:ring-2 focus:ring-pitch-500"
          >
            {emoji}
          </button>
        ))}
        <span className="ml-auto hidden text-[10px] text-slate-500 sm:inline">
          Broadcasts live to all connected fans
        </span>
      </div>

      {/* Floating overlay bursts */}
      <div className="pointer-events-none fixed bottom-20 right-4 z-40 h-64 w-36 overflow-hidden">
        {reactions.map((r) => (
          <span
            key={r.id}
            className="animate-float-up absolute bottom-0 text-3xl drop-shadow-lg"
            style={{ left: `${r.leftPct}%` }}
          >
            {r.emoji}
          </span>
        ))}
      </div>
    </>
  );
}
