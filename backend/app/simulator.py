import asyncio
import logging
import random
from dataclasses import dataclass, field
from typing import Any

from app.config import get_settings
from app.cricket import (
    calc_run_rate,
    score_prediction,
    serialize_ball,
    template_commentary,
)
from app.db import db
from app.ws_hub import ws_hub

logger = logging.getLogger(__name__)

TEAM_A_BATTERS = [
    "R. Sharma", "I. Kishan", "S. Yadav", "T. Varma", "H. Pandya",
    "T. David", "N. Wadhera", "G. Coetzee", "J. Bumrah", "P. Chawla", "A. Madhwal",
]
TEAM_A_BOWLERS = ["J. Bumrah", "G. Coetzee", "H. Pandya", "P. Chawla", "A. Madhwal"]

TEAM_B_BATTERS = [
    "V. Kohli", "F. du Plessis", "R. Patidar", "G. Maxwell", "D. Karthik",
    "C. Green", "M. Lomror", "M. Siraj", "Y. Dayal", "K. Sharma", "L. Ferguson",
]
TEAM_B_BOWLERS = ["M. Siraj", "Y. Dayal", "L. Ferguson", "K. Sharma", "G. Maxwell"]

WICKET_TYPES = ["caught", "bowled", "lbw", "caught & bowled", "run out"]

# Weighted outcome table: realistic T20 scoring rhythm with exciting boundaries & wickets
OUTCOMES: list[tuple[str, int]] = [
    ("dot", 26),
    ("single", 30),
    ("double", 12),
    ("three", 2),
    ("four", 12),
    ("six", 6),
    ("wide", 4),
    ("noball", 2),
    ("bye", 1),
    ("legbye", 1),
    ("wicket", 4),
]


def _pick_outcome(rng: random.Random) -> str:
    labels = [x[0] for x in OUTCOMES]
    weights = [x[1] for x in OUTCOMES]
    return rng.choices(labels, weights=weights, k=1)[0]


@dataclass
class MatchRuntimeState:
    round_number: int = 1
    innings: int = 1
    total_runs: int = 0
    total_wickets: int = 0
    legal_balls_total: int = 0
    first_innings_runs: int | None = None
    striker_idx: int = 0
    non_striker_idx: int = 1
    next_batter_idx: int = 2
    bowler_idx: int = 0
    last_over_runs: int = 0
    overs_limit: int = 6
    finished_round: bool = False
    rng: random.Random = field(default_factory=random.Random)

    def batting_lineup(self) -> list[str]:
        return TEAM_A_BATTERS if self.innings == 1 else TEAM_B_BATTERS

    def bowling_lineup(self) -> list[str]:
        return TEAM_B_BOWLERS if self.innings == 1 else TEAM_A_BOWLERS


class MatchSimulator:
    def __init__(self) -> None:
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self._states: dict[str, MatchRuntimeState] = {}

    def _get_lock(self, match_id: str) -> asyncio.Lock:
        if match_id not in self._locks:
            self._locks[match_id] = asyncio.Lock()
        return self._locks[match_id]

    async def start_demo_if_enabled(self) -> None:
        settings = get_settings()
        if settings.enable_demo_simulator:
            await self.start(settings.demo_match_id, interval=settings.demo_interval_seconds)

    async def stop_all(self) -> None:
        for match_id in list(self._tasks.keys()):
            await self.stop(match_id, update_db=False)

    def is_running(self, match_id: str) -> bool:
        task = self._tasks.get(match_id)
        return task is not None and not task.done()

    async def start(self, match_id: str, interval: float | None = None) -> None:
        settings = get_settings()
        tick = interval if interval is not None else settings.demo_interval_seconds
        if self.is_running(match_id):
            return
        await db.execute("UPDATE matches SET is_simulating = true, status = 'live' WHERE id = $1", match_id)
        self._tasks[match_id] = asyncio.create_task(self._loop(match_id, tick))
        logger.info("Started ball simulator for match '%s' (interval=%.1fs)", match_id, tick)

    async def stop(self, match_id: str, update_db: bool = True) -> None:
        task = self._tasks.pop(match_id, None)
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        if update_db:
            await db.execute("UPDATE matches SET is_simulating = false WHERE id = $1", match_id)
        logger.info("Stopped ball simulator for match '%s'", match_id)

    async def _loop(self, match_id: str, interval: float) -> None:
        try:
            while True:
                try:
                    await self.generate_next_ball(match_id)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    logger.exception("Simulator error on match '%s': %s", match_id, exc)
                await asyncio.sleep(interval)
        except asyncio.CancelledError:
            return

    async def _hydrate_state(self, match_id: str) -> MatchRuntimeState:
        if match_id in self._states:
            return self._states[match_id]

        match_row = await db.fetchrow("SELECT * FROM matches WHERE id = $1", match_id)
        if not match_row:
            raise ValueError(f"Match '{match_id}' not found")

        round_no = int(match_row["current_round"])
        overs_limit = int(match_row["overs_limit"])
        state = MatchRuntimeState(round_number=round_no, overs_limit=overs_limit)

        # Hydrate from existing balls of current round
        inn1_last = await db.fetchrow(
            """
            SELECT * FROM balls
            WHERE match_id = $1 AND round_number = $2 AND innings = 1
            ORDER BY seq DESC LIMIT 1
            """,
            match_id,
            round_no,
        )
        inn2_last = await db.fetchrow(
            """
            SELECT * FROM balls
            WHERE match_id = $1 AND round_number = $2 AND innings = 2
            ORDER BY seq DESC LIMIT 1
            """,
            match_id,
            round_no,
        )
        if inn1_last:
            state.first_innings_runs = int(inn1_last["total_runs"])

        active = inn2_last or inn1_last
        if active:
            state.innings = int(active["innings"])
            state.total_runs = int(active["total_runs"])
            state.total_wickets = int(active["total_wickets"])
            state.legal_balls_total = int(active["legal_balls_total"])
            state.next_batter_idx = min(len(state.batting_lineup()) - 1, state.total_wickets + 2)
            state.striker_idx = min(len(state.batting_lineup()) - 1, state.total_wickets)
            state.non_striker_idx = min(len(state.batting_lineup()) - 1, state.total_wickets + 1)
            state.bowler_idx = (state.legal_balls_total // 6) % len(state.bowling_lineup())

            # Check if previous innings/match already finished
            if state.innings == 1 and (
                state.total_wickets >= 10 or state.legal_balls_total >= overs_limit * 6
            ):
                state.innings = 2
                state.total_runs = 0
                state.total_wickets = 0
                state.legal_balls_total = 0
                state.striker_idx = 0
                state.non_striker_idx = 1
                state.next_batter_idx = 2
                state.bowler_idx = 0
            elif state.innings == 2 and (
                state.total_wickets >= 10
                or state.legal_balls_total >= overs_limit * 6
                or (state.first_innings_runs is not None and state.total_runs > state.first_innings_runs)
            ):
                state.finished_round = True

        self._states[match_id] = state
        return state

    async def generate_next_ball(self, match_id: str) -> dict[str, Any]:
        """Atomically persist one sequenced ball, broadcast <1s, and trigger async AI/scoring."""
        lock = self._get_lock(match_id)
        async with lock:
            state = await self._hydrate_state(match_id)

            # Loop match cleanly when a round finishes (monotonic seq continues forever!)
            if state.finished_round:
                new_round = await db.fetchval(
                    "UPDATE matches SET current_round = current_round + 1, status = 'live' WHERE id = $1 RETURNING current_round",
                    match_id,
                )
                state = MatchRuntimeState(round_number=int(new_round), overs_limit=state.overs_limit)
                self._states[match_id] = state
                await ws_hub.broadcast_event(
                    match_id,
                    {"type": "round_reset", "matchId": match_id, "roundNumber": state.round_number},
                )

            outcome = _pick_outcome(state.rng)
            batting = state.batting_lineup()
            bowling = state.bowling_lineup()
            batter = batting[min(state.striker_idx, len(batting) - 1)]
            non_striker = batting[min(state.non_striker_idx, len(batting) - 1)]
            bowler = bowling[state.bowler_idx % len(bowling)]

            runs_batter = 0
            extras = 0
            extra_type: str | None = None
            is_legal = True
            is_wicket = False
            wicket_type: str | None = None

            if outcome == "dot":
                runs_batter = 0
            elif outcome == "single":
                runs_batter = 1
            elif outcome == "double":
                runs_batter = 2
            elif outcome == "three":
                runs_batter = 3
            elif outcome == "four":
                runs_batter = 4
            elif outcome == "six":
                runs_batter = 6
            elif outcome == "wide":
                extras = 1
                extra_type = "wide"
                is_legal = False
            elif outcome == "noball":
                extras = 1
                extra_type = "noball"
                is_legal = False
                runs_batter = state.rng.choice([0, 0, 1, 2, 4])
            elif outcome == "bye":
                extras = state.rng.choice([1, 2])
                extra_type = "bye"
            elif outcome == "legbye":
                extras = state.rng.choice([1, 2])
                extra_type = "legbye"
            elif outcome == "wicket":
                is_wicket = True
                wicket_type = state.rng.choice(WICKET_TYPES)

            current_over = (state.legal_balls_total // 6) + 1
            new_legal_total = state.legal_balls_total + (1 if is_legal else 0)
            ball_in_over = (new_legal_total - 1) % 6 + 1 if is_legal else state.legal_balls_total % 6
            new_total_runs = state.total_runs + runs_batter + extras
            new_total_wickets = state.total_wickets + (1 if is_wicket else 0)
            new_run_rate = calc_run_rate(new_total_runs, new_legal_total)

            ball_draft = {
                "batter": batter,
                "non_striker": non_striker,
                "bowler": bowler,
                "runs_batter": runs_batter,
                "extras": extras,
                "extra_type": extra_type,
                "is_legal": is_legal,
                "is_wicket": is_wicket,
                "wicket_type": wicket_type,
                "total_runs": new_total_runs,
                "total_wickets": new_total_wickets,
                "over_number": current_over,
                "ball_in_over": ball_in_over,
                "innings": state.innings,
                "round_number": state.round_number,
                "legal_balls_total": new_legal_total,
                "run_rate": new_run_rate,
            }
            initial_commentary = template_commentary(ball_draft)

            # Atomic transaction: lock match row, increment monotonic seq, insert ball
            async with db.require_pool().acquire() as conn:
                async with conn.transaction():
                    match_row = await conn.fetchrow(
                        "SELECT last_seq, current_round FROM matches WHERE id = $1 FOR UPDATE",
                        match_id,
                    )
                    if not match_row:
                        raise ValueError(f"Match '{match_id}' not found")
                    next_seq = int(match_row["last_seq"]) + 1
                    round_no = int(match_row["current_round"])
                    await conn.execute(
                        "UPDATE matches SET last_seq = $1 WHERE id = $2",
                        next_seq,
                        match_id,
                    )
                    inserted = await conn.fetchrow(
                        """
                        INSERT INTO balls (
                            match_id, round_number, seq, innings, over_number, ball_in_over,
                            batter, non_striker, bowler, runs_batter, extras, extra_type,
                            is_legal, is_wicket, wicket_type, total_runs, total_wickets,
                            legal_balls_total, run_rate, commentary
                        ) VALUES (
                            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20
                        )
                        RETURNING *
                        """,
                        match_id,
                        round_no,
                        next_seq,
                        state.innings,
                        current_over,
                        ball_in_over,
                        batter,
                        non_striker,
                        bowler,
                        runs_batter,
                        extras,
                        extra_type,
                        is_legal,
                        is_wicket,
                        wicket_type,
                        new_total_runs,
                        new_total_wickets,
                        new_legal_total,
                        new_run_rate,
                        initial_commentary,
                    )

            ball_payload = serialize_ball(inserted)

            # 1. Immediate WS fan-out (<1s SLA, never blocked by AI!)
            await ws_hub.broadcast_event(match_id, ball_payload, seq=next_seq)

            # 2. Update in-memory simulator cricket state
            completed_innings_no: int | None = None
            over_completed = is_legal and (new_legal_total % 6 == 0)

            state.total_runs = new_total_runs
            state.total_wickets = new_total_wickets
            state.legal_balls_total = new_legal_total

            if is_wicket and new_total_wickets < 10:
                state.striker_idx = min(state.next_batter_idx, len(batting) - 1)
                state.next_batter_idx += 1
            elif runs_batter % 2 == 1 or (extra_type in ("bye", "legbye") and extras % 2 == 1):
                state.striker_idx, state.non_striker_idx = state.non_striker_idx, state.striker_idx

            innings_ended = (
                new_total_wickets >= 10
                or new_legal_total >= state.overs_limit * 6
                or (
                    state.innings == 2
                    and state.first_innings_runs is not None
                    and new_total_runs > state.first_innings_runs
                )
            )

            # Score predictions when an over completes (or innings ends early mid-over)
            if over_completed or innings_ended:
                asyncio.create_task(self.score_over_predictions(match_id, round_no, ball_payload["innings"], current_over))

            if over_completed and not innings_ended:
                state.striker_idx, state.non_striker_idx = state.non_striker_idx, state.striker_idx
                state.bowler_idx = (state.bowler_idx + 1) % len(bowling)

            if innings_ended:
                completed_innings_no = state.innings
                if state.innings == 1:
                    state.first_innings_runs = new_total_runs
                    state.innings = 2
                    state.total_runs = 0
                    state.total_wickets = 0
                    state.legal_balls_total = 0
                    state.striker_idx = 0
                    state.non_striker_idx = 1
                    state.next_batter_idx = 2
                    state.bowler_idx = 0
                else:
                    state.finished_round = True

            # 3. Non-blocking AI commentary (+ demand-driven Sarvam translate/TTS)
            asyncio.create_task(self._dispatch_ai_commentary(match_id, ball_payload, round_no))

            # 4. G2: AI innings summary with 3 highlights on innings end
            if completed_innings_no is not None:
                asyncio.create_task(self._dispatch_innings_summary(match_id, round_no, completed_innings_no))

            return ball_payload

    async def score_over_predictions(self, match_id: str, round_number: int, innings: int, over_number: int) -> int:
        """Compute total runs in the completed over and score all pending predictions for it."""
        try:
            actual_runs = await db.fetchval(
                """
                SELECT COALESCE(SUM(runs_batter + extras), 0)
                FROM balls
                WHERE match_id = $1 AND round_number = $2 AND innings = $3 AND over_number = $4
                """,
                match_id,
                round_number,
                innings,
                over_number,
            )
            actual_runs_int = int(actual_runs or 0)
            pending = await db.fetch(
                """
                SELECT id, bucket
                FROM predictions
                WHERE match_id = $1 AND round_number = $2 AND innings = $3 AND over_number = $4
                  AND status = 'pending'
                """,
                match_id,
                round_number,
                innings,
                over_number,
            )
            if not pending:
                return 0

            async with db.require_pool().acquire() as conn:
                async with conn.transaction():
                    for row in pending:
                        points, _ = score_prediction(str(row["bucket"]), actual_runs_int)
                        await conn.execute(
                            """
                            UPDATE predictions
                            SET actual_runs = $1, points_awarded = $2, status = 'scored'
                            WHERE id = $3
                            """,
                            actual_runs_int,
                            points,
                            row["id"],
                        )

            await ws_hub.broadcast_event(
                match_id,
                {
                    "type": "leaderboard_update",
                    "matchId": match_id,
                    "innings": innings,
                    "over": over_number,
                    "actualRuns": actual_runs_int,
                    "scoredCount": len(pending),
                },
            )
            return len(pending)
        except Exception as exc:
            logger.exception("Error scoring predictions for %s over %s: %s", match_id, over_number, exc)
            return 0

    async def _dispatch_ai_commentary(self, match_id: str, ball: dict[str, Any], round_number: int) -> None:
        from app.ai_service import ai_service
        from app.voice_service import voice_service

        try:
            seq = int(ball["seq"])
            active_langs = ws_hub.active_languages(match_id)
            has_viewers = ws_hub.client_count(match_id) > 0
            is_key_ball = bool(
                ball.get("isWicket")
                or int(ball.get("runsBatter", 0)) >= 4
                or ball.get("extraType") is not None
                or (bool(ball.get("isLegal")) and int(ball.get("legalBallsTotal", 0)) % 6 == 0)
            )
            # Save Groq free-tier quota for Ask AI & Moderation: only call LLM commentary
            # when viewers are connected AND the ball is a key moment (boundaries/wickets/extras/over-end).
            if has_viewers and is_key_ball:
                en_text = await ai_service.generate_commentary(ball)
            else:
                en_text = template_commentary(ball)
            await db.execute(
                "UPDATE balls SET commentary = $1 WHERE match_id = $2 AND seq = $3",
                en_text,
                match_id,
                seq,
            )
            await db.execute(
                """
                INSERT INTO ball_commentary (match_id, seq, lang, text, has_audio)
                VALUES ($1, $2, 'en', $3, false)
                ON CONFLICT (match_id, seq, lang) DO UPDATE SET text = EXCLUDED.text
                """,
                match_id,
                seq,
                en_text,
            )

            # Check active viewer languages (demand-driven!)

            # Push English commentary to English listeners (and generate TTS only if requested)
            en_audio_url: str | None = None
            if active_langs.get("en", {}).get("voice", 0) > 0:
                en_audio_url = await voice_service.ensure_ball_tts(match_id, seq, "en", en_text)
            await ws_hub.broadcast_event(
                match_id,
                {
                    "type": "commentary",
                    "matchId": match_id,
                    "seq": seq,
                    "lang": "en",
                    "text": en_text,
                    "audioUrl": en_audio_url,
                },
                target_lang="en",
            )

            # Demand-driven translation + TTS for every non-English language with >=1 active viewer
            for lang, counts in active_langs.items():
                if lang == "en" or counts["text"] <= 0:
                    continue
                localized = await voice_service.translate_text(en_text, lang)
                audio_url: str | None = None
                if counts["voice"] > 0:
                    audio_url = await voice_service.ensure_ball_tts(match_id, seq, lang, localized)
                await db.execute(
                    """
                    INSERT INTO ball_commentary (match_id, seq, lang, text, has_audio)
                    VALUES ($1, $2, $3, $4, $5)
                    ON CONFLICT (match_id, seq, lang) DO UPDATE
                    SET text = EXCLUDED.text, has_audio = EXCLUDED.has_audio
                    """,
                    match_id,
                    seq,
                    lang,
                    localized,
                    bool(audio_url),
                )
                await ws_hub.broadcast_event(
                    match_id,
                    {
                        "type": "commentary",
                        "matchId": match_id,
                        "seq": seq,
                        "lang": lang,
                        "text": localized,
                        "audioUrl": audio_url,
                    },
                    target_lang=lang,
                )
        except Exception as exc:
            logger.warning("Async commentary pipeline failed for seq %s: %s", ball.get("seq"), exc)

    async def _dispatch_innings_summary(self, match_id: str, round_number: int, innings: int) -> None:
        from app.ai_service import ai_service
        from app.cricket import build_match_facts

        try:
            match_row = await db.fetchrow("SELECT * FROM matches WHERE id = $1", match_id)
            if not match_row:
                return
            rows = await db.fetch(
                "SELECT * FROM balls WHERE match_id = $1 AND round_number = $2 ORDER BY seq ASC",
                match_id,
                round_number,
            )
            facts = build_match_facts(dict(match_row), [dict(r) for r in rows])
            summary_data = await ai_service.generate_innings_summary(facts, innings)
            import json

            await db.execute(
                """
                INSERT INTO innings_summaries (match_id, round_number, innings, summary, highlights)
                VALUES ($1, $2, $3, $4, $5::jsonb)
                ON CONFLICT (match_id, round_number, innings) DO UPDATE
                SET summary = EXCLUDED.summary, highlights = EXCLUDED.highlights
                """,
                match_id,
                round_number,
                innings,
                summary_data["summary"],
                json.dumps(summary_data["highlights"]),
            )
            await ws_hub.broadcast_event(
                match_id,
                {
                    "type": "innings_summary",
                    "matchId": match_id,
                    "roundNumber": round_number,
                    "innings": innings,
                    "summary": summary_data["summary"],
                    "highlights": summary_data["highlights"],
                },
            )
        except Exception as exc:
            logger.warning("Innings summary generation failed: %s", exc)


simulator = MatchSimulator()
