export type UserRole = "fan" | "admin";

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface LanguageOption {
  code: string;
  label: string;
  native: string;
}

export interface BallEvent {
  type: "ball";
  matchId: string;
  roundNumber: number;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsBatter: number;
  extras: number;
  extraType: "wide" | "noball" | "bye" | "legbye" | null;
  totalBallRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  totalRuns: number;
  totalWickets: number;
  legalBallsTotal: number;
  overs: string;
  runRate: number;
  commentary: string;
  eventLabel: string;
  createdAt: string;
}

export interface CommentaryEvent {
  type: "commentary";
  matchId: string;
  seq: number;
  lang: string;
  text: string;
  audioUrl?: string | null;
}

export interface ChatMessage {
  type: "chat";
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummary {
  innings: number;
  summary: string;
  highlights: string[];
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal: string;
  strikeRate: number;
}

export interface BowlerStats {
  name: string;
  runs: number;
  legalBalls: number;
  overs: string;
  wickets: number;
  economy: number;
}

export interface FallOfWicket {
  wicket: number;
  score: string;
  batter: string;
  bowler: string;
  type: string;
  over: string;
}

export interface MatchScoreboard {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  oversLimit: number;
  roundNumber: number;
  lastSeq: number;
  isSimulating: boolean;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  totalWickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  remainingBalls: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  currentOver: number;
  currentOverStarted: boolean;
  nextOpenOver: number;
  overallTopScorer: (BatterStats & { team: string; innings: number }) | null;
  overallBestBowler: (BowlerStats & { team: string; innings: number }) | null;
  innings: Record<
    string,
    {
      innings: number;
      battingTeam: string;
      bowlingTeam: string;
      runs: number;
      wickets: number;
      overs: string;
      runRate: number;
      totalFours: number;
      totalSixes: number;
      extras: { wide: number; noball: number; bye: number; legbye: number; total: number };
      batters: BatterStats[];
      bowlers: BowlerStats[];
      fallOfWickets?: FallOfWicket[];
      runsByOver?: Record<string, number>;
    }
  >;
}

export interface MatchSummary {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  oversLimit: number;
  status: string;
  currentRound: number;
  lastSeq: number;
  isSimulating: boolean;
  activeViewers: number;
  innings: number;
  totalRuns: number;
  totalWickets: number;
  overs: string;
  runRate: number;
}

export interface PredictionRecord {
  id: number;
  roundNumber: number;
  innings: number;
  over: number;
  bucket: "0-5" | "6-10" | "11+";
  actualRuns: number | null;
  pointsAwarded: number | null;
  status: "pending" | "scored";
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exactHits: number;
  adjacentHits: number;
}

export interface AskResponse {
  answer: string;
  englishAnswer?: string;
  grounded: boolean;
  refused: boolean;
  lang: string;
  provider: string;
  audioUrl?: string | null;
}

export type WSEvent =
  | BallEvent
  | CommentaryEvent
  | ChatMessage
  | { type: "reaction"; matchId: string; emoji: string }
  | { type: "leaderboard_update"; matchId: string; innings: number; over: number; actualRuns: number; scoredCount: number }
  | { type: "innings_summary"; matchId: string; roundNumber: number; innings: number; summary: string; highlights: string[] }
  | { type: "round_reset"; matchId: string; roundNumber: number }
  | { type: "pong" };
