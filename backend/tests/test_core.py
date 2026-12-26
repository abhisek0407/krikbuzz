import pytest

from app.ai_service import (
    check_local_moderation,
    deterministic_ask_fallback,
    verify_numeric_claims,
)
from app.auth import create_access_token, decode_access_token, hash_password, verify_password
from app.cricket import (
    build_match_facts,
    calc_run_rate,
    format_overs,
    runs_to_bucket,
    score_prediction,
    template_commentary,
)
from app.rate_limit import SlidingWindowRateLimiter
from app.voice_service import AudioLRUCache, digits_preserved


def test_overs_and_run_rate():
    assert format_overs(0) == "0.0"
    assert format_overs(1) == "0.1"
    assert format_overs(6) == "1.0"
    assert format_overs(13) == "2.1"
    assert calc_run_rate(0, 0) == 0.0
    assert calc_run_rate(12, 6) == 12.0
    assert calc_run_rate(25, 18) == 8.33


def test_prediction_buckets_and_scoring():
    assert runs_to_bucket(0) == "0-5"
    assert runs_to_bucket(5) == "0-5"
    assert runs_to_bucket(6) == "6-10"
    assert runs_to_bucket(10) == "6-10"
    assert runs_to_bucket(11) == "11+"
    assert runs_to_bucket(24) == "11+"

    # Exact = 10, Adjacent = 3, Non-adjacent = 0
    assert score_prediction("0-5", 4) == (10, "0-5")
    assert score_prediction("0-5", 8) == (3, "6-10")
    assert score_prediction("0-5", 15) == (0, "11+")
    assert score_prediction("6-10", 3) == (3, "0-5")
    assert score_prediction("6-10", 9) == (10, "6-10")
    assert score_prediction("6-10", 12) == (3, "11+")
    assert score_prediction("11+", 2) == (0, "0-5")
    assert score_prediction("11+", 7) == (3, "6-10")
    assert score_prediction("11+", 18) == (10, "11+")

    with pytest.raises(ValueError):
        score_prediction("99+", 5)


def test_rate_limiter_5_per_10s():
    rl = SlidingWindowRateLimiter(max_requests=5, window_seconds=10)
    for i in range(5):
        allowed, retry = rl.check("fan-1", now=100.0 + i * 0.5)
        assert allowed is True
        assert retry == 0

    # 6th message within 10s must be blocked
    allowed, retry = rl.check("fan-1", now=103.0)
    assert allowed is False
    assert retry >= 1

    # Different user is unaffected
    allowed_other, _ = rl.check("fan-2", now=103.0)
    assert allowed_other is True

    # After 10s window passes from the oldest hit (100.0), slot frees up
    allowed_after, _ = rl.check("fan-1", now=110.1)
    assert allowed_after is True


def test_local_moderation():
    ok, reason = check_local_moderation("What a brilliant six from Kohli!")
    assert ok is True
    assert reason is None

    bad, reason = check_local_moderation("You are such an idiot moron")
    assert bad is False
    assert reason is not None


def test_build_match_facts_and_illegal_deliveries():
    match = {
        "id": "demo",
        "title": "A vs B",
        "team_a": "Team A",
        "team_b": "Team B",
        "overs_limit": 6,
        "current_round": 1,
        "last_seq": 3,
        "is_simulating": True,
    }
    balls = [
        {
            "seq": 1, "innings": 1, "over_number": 1, "ball_in_over": 1,
            "batter": "R. Sharma", "non_striker": "I. Kishan", "bowler": "M. Siraj",
            "runs_batter": 4, "extras": 0, "extra_type": None, "is_legal": True,
            "is_wicket": False, "wicket_type": None, "total_runs": 4, "total_wickets": 0,
            "legal_balls_total": 1, "run_rate": 24.0, "commentary": "Four!",
        },
        {
            # Wide ball: increments seq & runs, NOT legal_balls_total!
            "seq": 2, "innings": 1, "over_number": 1, "ball_in_over": 1,
            "batter": "R. Sharma", "non_striker": "I. Kishan", "bowler": "M. Siraj",
            "runs_batter": 0, "extras": 1, "extra_type": "wide", "is_legal": False,
            "is_wicket": False, "wicket_type": None, "total_runs": 5, "total_wickets": 0,
            "legal_balls_total": 1, "run_rate": 30.0, "commentary": "Wide!",
        },
        {
            "seq": 3, "innings": 1, "over_number": 1, "ball_in_over": 2,
            "batter": "R. Sharma", "non_striker": "I. Kishan", "bowler": "M. Siraj",
            "runs_batter": 0, "extras": 0, "extra_type": None, "is_legal": True,
            "is_wicket": True, "wicket_type": "bowled", "total_runs": 5, "total_wickets": 1,
            "legal_balls_total": 2, "run_rate": 15.0, "commentary": "Wicket!",
        },
    ]
    facts = build_match_facts(match, balls)
    assert facts["totalRuns"] == 5
    assert facts["totalWickets"] == 1
    assert facts["legalBalls"] == 2
    assert facts["overs"] == "0.2"
    assert facts["innings"]["1"]["extras"]["wide"] == 1
    assert facts["overallTopScorer"]["name"] == "R. Sharma"
    assert facts["overallBestBowler"]["wickets"] == 1

    # Numeric grounding verification
    ok, bad = verify_numeric_claims("R. Sharma scored 4 runs and M. Siraj took 1 wicket.", facts)
    assert ok is True
    assert bad == []

    ok_bad, bad_nums = verify_numeric_claims("R. Sharma scored 78 runs in 2023.", facts)
    assert ok_bad is False
    assert "78" in bad_nums
    assert "2023" in bad_nums

    # Fallback refuses out-of-scope questions cleanly
    refusal, refused = deterministic_ask_fallback("What is the weather forecast tomorrow?", facts)
    assert refused is True
    assert "match data" in refusal.lower()

    ans, refused2 = deterministic_ask_fallback("Who is the top scorer?", facts)
    assert refused2 is False
    assert "R. Sharma" in ans


def test_template_commentary_and_digits_guard():
    c = template_commentary({
        "bowler": "J. Bumrah", "batter": "V. Kohli", "runs_batter": 6,
        "extras": 0, "extra_type": None, "is_wicket": False,
        "total_runs": 42, "total_wickets": 1,
    })
    assert "SIX" in c and "42/1" in c

    assert digits_preserved("Score moves to 42/1!", "स्कोर 42/1 हो गया!") is True
    assert digits_preserved("Score moves to 42/1!", "स्कोर 49/1 हो गया!") is False


def test_audio_lru_cache_eviction():
    cache = AudioLRUCache(max_items=2)
    cache.put("a", b"1")
    cache.put("b", b"2")
    assert cache.get("a") == (b"1", "audio/wav")  # promotes 'a'
    cache.put("c", b"3")  # evicts 'b'
    assert cache.get("b") is None
    assert cache.get("a") is not None
    assert cache.get("c") is not None


def test_password_and_jwt_roundtrip():
    pw = "SuperSecret123!"
    hashed = hash_password(pw)
    assert verify_password(pw, hashed) is True
    assert verify_password("wrong", hashed) is False

    token = create_access_token("u-123", "fan@example.com", "Fan One", "fan")
    payload = decode_access_token(token)
    assert payload["sub"] == "u-123"
    assert payload["role"] == "fan"
    assert payload["email"] == "fan@example.com"


def test_ws_hub_register_and_camelcase_commentary():
    from app.ws_hub import WebSocketHub

    hub = WebSocketHub()
    conn = hub.register(object(), "demo", since_seq=0)  # type: ignore[arg-type]
    assert hub.client_count("demo") == 1
    hub.update_preferences(conn, lang="hi", voice=True)
    assert hub.active_languages("demo") == {"hi": {"text": 1, "voice": 1}}
    hub.unregister(conn)
    assert hub.client_count("demo") == 0

    c = template_commentary({
        "bowler": "J. Bumrah", "batter": "V. Kohli", "runsBatter": 4,
        "extras": 0, "extraType": None, "isWicket": False,
        "totalRuns": 18, "totalWickets": 0,
    })
    assert "FOUR" in c and "18/0" in c


def test_reset_code_hash_is_deterministic_and_scoped():
    from app.routes.auth import _hash_reset_code

    h1 = _hash_reset_code("user-a", "123456")
    h2 = _hash_reset_code("user-a", "123456")
    h3 = _hash_reset_code("user-b", "123456")
    h4 = _hash_reset_code("user-a", "654321")
    assert h1 == h2
    assert h1 != h3
    assert h1 != h4
