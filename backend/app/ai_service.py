import json
import logging
import re
from typing import Any

import httpx

from app.config import get_settings
from app.cricket import template_commentary

logger = logging.getLogger(__name__)

# Fast local pre-filter for obvious abuse, slurs, threats, and hate speech.
# Caught immediately without burning LLM quota or failing if Groq is down.
ABUSE_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"\b(idiot|moron|stupid|dumbass|asshole|bastard|bitch|fuck(?:ing|er|ed)?|shit(?:ty)?|dickhead|motherfucker|slut|whore|cunt|retard(?:ed)?|loser)\b", re.IGNORECASE),
    re.compile(r"\b(kill yourself|kys|go die|i will kill you|die bitch|shoot you|burn in hell)\b", re.IGNORECASE),
    re.compile(r"\b(madarchod|behenchod|bhosdike|chutiya|gaandu|harami|kamina|kutte|randi|mc\b|bc\b)", re.IGNORECASE),
]

REFUSAL_MARKERS = (
    "don't have",
    "do not have",
    "not available",
    "cannot answer",
    "can't answer",
    "not in the match data",
    "no data",
    "no record",
    "unable to answer",
    "only answer",
    "outside the match data",
)


def extract_numbers(text: str) -> set[str]:
    """Extract normalized numeric tokens (integers and decimals) from text."""
    raw = re.findall(r"\b\d+(?:\.\d+)?\b", text)
    normalized: set[str] = set()
    for token in raw:
        normalized.add(token)
        if "." in token:
            stripped = token.rstrip("0").rstrip(".")
            if stripped:
                normalized.add(stripped)
            try:
                normalized.add(f"{float(token):.1f}")
                normalized.add(f"{float(token):.2f}")
            except ValueError:
                pass
    return normalized


def collect_allowed_numbers(facts: dict[str, Any]) -> set[str]:
    """Collect every number present in the deterministic SQL facts JSON (plus small ordinals)."""
    serialized = json.dumps(facts)
    allowed = extract_numbers(serialized)
    # Also allow trivial phrasing numbers (e.g., "1st", "2nd", "last 12 balls", "6 balls", "10 wickets")
    allowed.update({"0", "1", "2", "3", "4", "6", "10", "12", "100"})
    return allowed


def verify_numeric_claims(answer: str, facts: dict[str, Any]) -> tuple[bool, list[str]]:
    """Return (is_grounded, ungrounded_numbers)."""
    answer_nums = extract_numbers(answer)
    if not answer_nums:
        return True, []
    allowed = collect_allowed_numbers(facts)
    bad: list[str] = []
    for num in answer_nums:
        if num in allowed:
            continue
        # Tolerate rounding differences of +/-0.1 on floats (e.g. 150.0 vs 150)
        try:
            val = float(num)
            if val.is_integer() and str(int(val)) in allowed:
                continue
        except ValueError:
            pass
        bad.append(num)
    return len(bad) == 0, bad


def check_local_moderation(text: str) -> tuple[bool, str | None]:
    for pat in ABUSE_PATTERNS:
        if pat.search(text):
            return False, "Message blocked by moderation (abusive or hateful language)."
    return True, None


def deterministic_ask_fallback(question: str, facts: dict[str, Any]) -> tuple[str, bool]:
    """Safe, strictly grounded fallback when Groq is unavailable or numeric check fails."""
    q = question.lower().strip()
    if facts.get("totalBallsRecorded", 0) == 0:
        return "No balls have been bowled in the current round yet, so I don't have match stats to answer that.", True

    cur_inn = str(facts["currentInnings"])
    inn = facts["innings"].get(cur_inn) or {}

    if any(k in q for k in ("top scorer", "highest scorer", "most runs", "leading run")):
        top = facts.get("overallTopScorer") or inn.get("topScorer")
        if top:
            f = top["fours"]
            sx = top["sixes"]
            return (
                f"{top['name']} is the top scorer with {top['runs']} runs off {top['balls']} balls "
                f"({f} four{'s' if f != 1 else ''}, {sx} six{'es' if sx != 1 else ''}, SR {top['strikeRate']}).",
                False,
            )
    if any(k in q for k in ("best bowler", "most wickets", "leading wicket", "top bowler")):
        bw = facts.get("overallBestBowler") or inn.get("bestBowler")
        if bw:
            return (
                f"{bw['name']} is the best bowler with {bw['wickets']} wicket(s) in {bw['overs']} overs "
                f"for {bw['runs']} runs (Econ {bw['economy']}).",
                False,
            )
    if any(k in q for k in ("score", "wickets", "overs", "run rate", "crr", "rrr", "target", "need")):
        base = (
            f"{facts['battingTeam']} are {facts['totalRuns']}/{facts['totalWickets']} "
            f"in {facts['overs']} overs (run rate {facts['runRate']})."
        )
        if facts.get("target") is not None and facts.get("requiredRuns") is not None:
            base += f" Target is {facts['target']}; they need {facts['requiredRuns']} runs from {facts['remainingBalls']} balls."
        return base, False
    if any(k in q for k in ("extra", "wide", "no ball", "noball", "bye")):
        ex = inn.get("extras") or {}
        return (
            f"Extras in innings {cur_inn}: {ex.get('total', 0)} total "
            f"(wides: {ex.get('wide', 0)}, no-balls: {ex.get('noball', 0)}, "
            f"byes: {ex.get('bye', 0)}, leg-byes: {ex.get('legbye', 0)}).",
            False,
        )
    if any(k in q for k in ("six", "6s", "four", "4s", "boundar")):
        return (
            f"In innings {cur_inn}, {facts['battingTeam']} have hit "
            f"{inn.get('totalFours', 0)} fours and {inn.get('totalSixes', 0)} sixes.",
            False,
        )

    # Explicit refusal for questions not backed by match data (weather, history, future, unrelated)
    return (
        "I can only answer questions backed by the live match data (score, run rate, batters, bowlers, "
        "extras, wickets, boundaries, and recent balls). I don't have data to answer that.",
        True,
    )


def deterministic_innings_summary(facts: dict[str, Any], innings: int) -> dict[str, Any]:
    inn = facts.get("innings", {}).get(str(innings))
    if not inn:
        return {"summary": f"Innings {innings} completed.", "highlights": []}
    team = inn["battingTeam"]
    score_line = f"{team} finished on {inn['runs']}/{inn['wickets']} in {inn['overs']} overs (run rate {inn['runRate']})."
    highlights: list[str] = []
    if inn.get("topScorer"):
        t = inn["topScorer"]
        highlights.append(f"Top scorer: {t['name']} with {t['runs']} ({t['balls']} balls, SR {t['strikeRate']}).")
    if inn.get("bestBowler"):
        b = inn["bestBowler"]
        highlights.append(f"Best bowling: {b['name']} took {b['wickets']}/{b['runs']} in {b['overs']} overs.")
    fours = inn.get("totalFours", 0)
    sixes = inn.get("totalSixes", 0)
    extras_total = inn.get("extras", {}).get("total", 0)
    highlights.append(
        f"Boundary count: {fours} four{'s' if fours != 1 else ''} and {sixes} six{'es' if sixes != 1 else ''}, "
        f"with {extras_total} extra{'s' if extras_total != 1 else ''}."
    )
    return {"summary": score_line, "highlights": highlights[:3]}


class AIService:
    async def _groq_chat(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 200,
        json_mode: bool = False,
    ) -> str | None:
        settings = get_settings()
        if not settings.has_groq:
            return None

        payload: dict[str, Any] = {
            "model": model or settings.groq_fast_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}

        headers = {
            "Authorization": f"Bearer {settings.groq_api_key.strip()}",
            "Content-Type": "application/json",
        }
        url = f"{settings.groq_base_url.rstrip('/')}/chat/completions"

        try:
            async with httpx.AsyncClient(timeout=settings.groq_timeout_seconds) as client:
                resp = await client.post(url, headers=headers, json=payload)
                resp.raise_for_status()
                data = resp.json()
                return data["choices"][0]["message"]["content"].strip()
        except Exception as exc:
            logger.warning("Groq API call failed: %s", exc)
            return None

    async def generate_commentary(self, ball: dict[str, Any]) -> str:
        """One punchy line of commentary generated strictly from ball data."""
        fallback = template_commentary(ball)
        settings = get_settings()
        if not settings.has_groq:
            return fallback

        ball_facts = {
            "batter": ball["batter"],
            "bowler": ball["bowler"],
            "over": ball["over"],
            "ballInOver": ball["ballInOver"],
            "runsBatter": ball["runsBatter"],
            "extras": ball["extras"],
            "extraType": ball.get("extraType"),
            "isWicket": ball["isWicket"],
            "wicketType": ball.get("wicketType"),
            "totalRuns": ball["totalRuns"],
            "totalWickets": ball["totalWickets"],
            "overs": ball["overs"],
        }
        messages = [
            {
                "role": "system",
                "content": (
                    "You are an energetic live cricket commentator. Write EXACTLY ONE short sentence "
                    "(max 18 words) describing this delivery. Use ONLY the provided JSON facts. "
                    "Do NOT invent fielders, speeds, stadiums, shot angles, or extra stats."
                ),
            },
            {"role": "user", "content": json.dumps(ball_facts)},
        ]
        out = await self._groq_chat(messages, model=settings.groq_fast_model, temperature=0.4, max_tokens=60)
        if not out:
            return fallback
        cleaned = out.replace("\n", " ").strip().strip('"')
        # Guard against overly long or malformed outputs
        if not cleaned or len(cleaned) > 220:
            return fallback
        return cleaned

    async def moderate_chat(self, text: str) -> tuple[bool, str | None]:
        """Fast blocklist + Groq AI moderation. Returns (allowed, reason)."""
        allowed, reason = check_local_moderation(text)
        if not allowed:
            return False, reason

        settings = get_settings()
        if not settings.has_groq:
            return True, None

        messages = [
            {
                "role": "system",
                "content": (
                    "You are a strict chat moderator for a family-friendly live cricket app. "
                    "Block hate speech, slurs, profanity, harassment, insults aimed at players/users, "
                    "threats, spam, or sexually explicit content. Allow passionate normal cricket banter "
                    "(e.g. 'What a six!', 'Kohli is on fire', 'Oh no, bad bowling!'). "
                    'Respond ONLY as JSON: {"flagged": true|false, "reason": "short reason"}.'
                ),
            },
            {"role": "user", "content": text},
        ]
        raw = await self._groq_chat(
            messages,
            model=settings.groq_fast_model,
            temperature=0.0,
            max_tokens=80,
            json_mode=True,
        )
        if not raw:
            return True, None
        try:
            parsed = json.loads(raw)
            if parsed.get("flagged") is True:
                return False, str(parsed.get("reason") or "Message blocked by AI moderation.")
        except (ValueError, TypeError):
            logger.debug("Could not parse moderation JSON: %s", raw)
        return True, None

    async def answer_match_question(self, question: str, facts: dict[str, Any]) -> dict[str, Any]:
        """Grounded 'Ask the match' Q&A using deterministic SQL facts + temp=0 + numeric check."""
        settings = get_settings()
        if not settings.has_groq:
            answer, refused = deterministic_ask_fallback(question, facts)
            return {"answer": answer, "grounded": True, "refused": refused, "provider": "deterministic"}

        if facts.get("totalBallsRecorded", 0) == 0:
            return {
                "answer": "No balls have been bowled in the current round yet, so I don't have stats to answer that.",
                "grounded": True,
                "refused": True,
                "provider": "deterministic",
            }

        compact_facts = {
            "title": facts["title"],
            "battingTeam": facts["battingTeam"],
            "bowlingTeam": facts["bowlingTeam"],
            "currentInnings": facts["currentInnings"],
            "score": f"{facts['totalRuns']}/{facts['totalWickets']}",
            "overs": facts["overs"],
            "oversLimit": facts["oversLimit"],
            "runRate": facts["runRate"],
            "target": facts["target"],
            "requiredRuns": facts["requiredRuns"],
            "remainingBalls": facts["remainingBalls"],
            "requiredRunRate": facts["requiredRunRate"],
            "resultText": facts["resultText"],
            "overallTopScorer": facts["overallTopScorer"],
            "overallBestBowler": facts["overallBestBowler"],
            "innings": facts["innings"],
            "last12Balls": facts["last12Balls"],
        }
        messages = [
            {
                "role": "system",
                "content": (
                    "You are Krikbuzz Live's grounded match analyst. Answer the user's question in 1-2 concise sentences "
                    "using ONLY the numbers and facts in the JSON below. "
                    "CRITICAL RULES:\n"
                    "1. NEVER invent, guess, or recall external cricket stats, career records, weather, pitch reports, venues, or future outcomes.\n"
                    "2. Every single number in your answer MUST appear in the provided JSON facts.\n"
                    "3. If the JSON does not contain the answer (e.g. historical stats, players not in the match, predictions, unrelated questions), "
                    "politely refuse and say you don't have that data in the live match feed."
                ),
            },
            {
                "role": "user",
                "content": f"MATCH_FACTS_JSON:\n{json.dumps(compact_facts)}\n\nQUESTION: {question}",
            },
        ]
        raw = await self._groq_chat(
            messages,
            model=settings.groq_smart_model,
            temperature=0.0,
            max_tokens=180,
        )
        if not raw:
            answer, refused = deterministic_ask_fallback(question, facts)
            return {"answer": answer, "grounded": True, "refused": refused, "provider": "deterministic"}

        is_ok, bad_nums = verify_numeric_claims(raw, compact_facts)
        if not is_ok:
            logger.warning("Ask AI numeric guardrail triggered; ungrounded=%s; raw=%s", bad_nums, raw)
            answer, refused = deterministic_ask_fallback(question, facts)
            return {"answer": answer, "grounded": True, "refused": refused, "provider": "guardrail_fallback"}

        lowered = raw.lower()
        refused = any(m in lowered for m in REFUSAL_MARKERS)
        return {"answer": raw, "grounded": True, "refused": refused, "provider": "groq"}

    async def generate_innings_summary(self, facts: dict[str, Any], innings: int) -> dict[str, Any]:
        """G2: AI innings summary with exactly 3 highlights grounded in SQL facts."""
        fallback = deterministic_innings_summary(facts, innings)
        settings = get_settings()
        inn = facts.get("innings", {}).get(str(innings))
        if not settings.has_groq or not inn:
            return fallback

        messages = [
            {
                "role": "system",
                "content": (
                    "Summarize this completed cricket innings using ONLY the provided JSON facts. "
                    "Return ONLY JSON with keys: "
                    '{"summary": "1 concise sentence", "highlights": ["highlight 1", "highlight 2", "highlight 3"]}. '
                    "Every number MUST exist in the JSON."
                ),
            },
            {"role": "user", "content": json.dumps(inn)},
        ]
        raw = await self._groq_chat(
            messages,
            model=settings.groq_smart_model,
            temperature=0.2,
            max_tokens=260,
            json_mode=True,
        )
        if not raw:
            return fallback
        try:
            parsed = json.loads(raw)
            summary = str(parsed.get("summary", "")).strip()
            highlights = [str(h).strip() for h in parsed.get("highlights", []) if str(h).strip()][:3]
            if not summary or len(highlights) == 0:
                return fallback
            ok_sum, _ = verify_numeric_claims(summary + " " + " ".join(highlights), inn)
            if not ok_sum:
                return fallback
            return {"summary": summary, "highlights": highlights}
        except (ValueError, TypeError):
            return fallback


ai_service = AIService()
