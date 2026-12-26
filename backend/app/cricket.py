from typing import Any

PREDICTION_BUCKETS = ("0-5", "6-10", "11+")
BUCKET_INDEX = {bucket: idx for idx, bucket in enumerate(PREDICTION_BUCKETS)}


def format_overs(legal_balls: int) -> str:
    overs = legal_balls // 6
    balls = legal_balls % 6
    return f"{overs}.{balls}"


def calc_run_rate(total_runs: int, legal_balls: int) -> float:
    if legal_balls <= 0:
        return 0.0
    return round((total_runs * 6.0) / legal_balls, 2)


def calc_required_run_rate(target: int, total_runs: int, legal_balls: int, overs_limit: int) -> float | None:
    remaining_runs = max(0, target - total_runs)
    remaining_balls = max(0, overs_limit * 6 - legal_balls)
    if remaining_runs == 0:
        return 0.0
    if remaining_balls == 0:
        return None
    return round((remaining_runs * 6.0) / remaining_balls, 2)


def runs_to_bucket(runs: int) -> str:
    if runs <= 5:
        return "0-5"
    if runs <= 10:
        return "6-10"
    return "11+"


def score_prediction(predicted_bucket: str, actual_runs: int) -> tuple[int, str]:
    """Return (points_awarded, actual_bucket). Exact=10, adjacent=3, else=0."""
    actual_bucket = runs_to_bucket(actual_runs)
    if predicted_bucket not in BUCKET_INDEX:
        raise ValueError(f"Invalid bucket: {predicted_bucket}")
    diff = abs(BUCKET_INDEX[predicted_bucket] - BUCKET_INDEX[actual_bucket])
    if diff == 0:
        return 10, actual_bucket
    if diff == 1:
        return 3, actual_bucket
    return 0, actual_bucket


def template_commentary(ball: dict[str, Any]) -> str:
    """Fast, deterministic English 1-line fallback commentary grounded strictly in ball data."""
    bowler = ball["bowler"]
    batter = ball["batter"]
    runs_batter = int(ball.get("runs_batter", ball.get("runsBatter", 0)))
    extras = int(ball.get("extras", 0))
    extra_type = ball.get("extra_type", ball.get("extraType"))
    is_wicket = bool(ball.get("is_wicket", ball.get("isWicket", False)))
    wicket_type = ball.get("wicket_type", ball.get("wicketType")) or "out"
    total_runs = int(ball.get("total_runs", ball.get("totalRuns", 0)))
    total_wickets = int(ball.get("total_wickets", ball.get("totalWickets", 0)))

    if is_wicket:
        return f"WICKET! {batter} is {wicket_type} off {bowler} — score moves to {total_runs}/{total_wickets}!"
    if extra_type == "wide":
        return f"Wide ball from {bowler}, {extras} extra run{'s' if extras != 1 else ''} added to the total ({total_runs}/{total_wickets})."
    if extra_type == "noball":
        if runs_batter > 0:
            return f"No ball from {bowler}! {batter} smashes {runs_batter} off it, total {total_runs}/{total_wickets}."
        return f"No ball called against {bowler}, extra run gifted ({total_runs}/{total_wickets})."
    if extra_type in ("bye", "legbye"):
        label = "leg bye" if extra_type == "legbye" else "bye"
        return f"{extras} {label}{'s' if extras != 1 else ''} taken off {bowler}, keeping the board ticking at {total_runs}/{total_wickets}."
    if runs_batter == 6:
        return f"SIX! {batter} launches {bowler} high over the rope — now {total_runs}/{total_wickets}!"
    if runs_batter == 4:
        return f"FOUR! Crisp stroke from {batter} off {bowler} races to the boundary ({total_runs}/{total_wickets})."
    if runs_batter == 0:
        return f"Dot ball. {bowler} keeps {batter} quiet, score stays {total_runs}/{total_wickets}."
    if runs_batter == 1:
        return f"{batter} taps {bowler} for a single to rotate the strike ({total_runs}/{total_wickets})."
    return f"{batter} picks up {runs_batter} runs off {bowler}, moving to {total_runs}/{total_wickets}."


def serialize_ball(row: Any) -> dict[str, Any]:
    """Serialize a DB ball record (dict or asyncpg.Record) into the canonical contract JSON."""
    r = dict(row)
    legal_balls_total = int(r["legal_balls_total"])
    created_at = r.get("created_at")
    created_iso = created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at or "")
    extra_type = r.get("extra_type")
    runs_batter = int(r["runs_batter"])
    extras = int(r["extras"])
    is_wicket = bool(r["is_wicket"])

    if is_wicket:
        event_label = "W"
    elif extra_type == "wide":
        event_label = f"{extras}wd" if extras > 1 else "Wd"
    elif extra_type == "noball":
        event_label = f"{runs_batter}nb" if runs_batter > 0 else "Nb"
    elif extra_type == "bye":
        event_label = f"{extras}b"
    elif extra_type == "legbye":
        event_label = f"{extras}lb"
    else:
        event_label = str(runs_batter)

    return {
        "type": "ball",
        "matchId": str(r["match_id"]),
        "roundNumber": int(r.get("round_number", 1)),
        "seq": int(r["seq"]),
        "innings": int(r["innings"]),
        "over": int(r["over_number"]),
        "ballInOver": int(r["ball_in_over"]),
        "batter": str(r["batter"]),
        "nonStriker": str(r["non_striker"]),
        "bowler": str(r["bowler"]),
        "runsBatter": runs_batter,
        "extras": extras,
        "extraType": extra_type,
        "totalBallRuns": runs_batter + extras,
        "isLegal": bool(r["is_legal"]),
        "isWicket": is_wicket,
        "wicketType": r.get("wicket_type"),
        "totalRuns": int(r["total_runs"]),
        "totalWickets": int(r["total_wickets"]),
        "legalBallsTotal": legal_balls_total,
        "overs": format_overs(legal_balls_total),
        "runRate": float(r["run_rate"]),
        "commentary": r.get("commentary") or "",
        "eventLabel": event_label,
        "createdAt": created_iso,
    }


def build_match_facts(
    match_row: dict[str, Any],
    balls: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build deterministic SQL-grounded cricket facts for scoreboard & 'Ask the match'."""
    overs_limit = int(match_row["overs_limit"])
    team_a = str(match_row["team_a"])
    team_b = str(match_row["team_b"])

    innings_data: dict[int, dict[str, Any]] = {}
    for inn in (1, 2):
        inn_balls = [b for b in balls if int(b["innings"]) == inn]
        if not inn_balls:
            continue
        batters: dict[str, dict[str, Any]] = {}
        bowlers: dict[str, dict[str, Any]] = {}
        fow: list[dict[str, Any]] = []
        extras_breakdown = {"wide": 0, "noball": 0, "bye": 0, "legbye": 0, "total": 0}
        runs_by_over: dict[int, int] = {}

        for b in inn_balls:
            bat = str(b["batter"])
            bowl = str(b["bowler"])
            rb = int(b["runs_batter"])
            ex = int(b["extras"])
            et = b.get("extra_type")
            is_legal = bool(b["is_legal"])
            is_wicket = bool(b["is_wicket"])
            over_no = int(b["over_number"])

            runs_by_over[over_no] = runs_by_over.get(over_no, 0) + rb + ex

            bat_entry = batters.setdefault(
                bat,
                {"name": bat, "runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": False, "dismissal": "not out"},
            )
            bat_entry["runs"] += rb
            if et != "wide":
                bat_entry["balls"] += 1
            if rb == 4:
                bat_entry["fours"] += 1
            if rb == 6:
                bat_entry["sixes"] += 1
            if is_wicket:
                bat_entry["out"] = True
                bat_entry["dismissal"] = str(b.get("wicket_type") or "out")

            bowl_entry = bowlers.setdefault(
                bowl,
                {"name": bowl, "runs": 0, "legalBalls": 0, "wickets": 0, "wides": 0, "noballs": 0},
            )
            if et in ("bye", "legbye"):
                pass
            else:
                bowl_entry["runs"] += rb + ex
            if is_legal:
                bowl_entry["legalBalls"] += 1
            if et == "wide":
                bowl_entry["wides"] += 1
            if et == "noball":
                bowl_entry["noballs"] += 1
            if is_wicket and str(b.get("wicket_type") or "").lower() != "run out":
                bowl_entry["wickets"] += 1

            if et in extras_breakdown:
                extras_breakdown[et] += ex
                extras_breakdown["total"] += ex

            if is_wicket:
                fow.append(
                    {
                        "wicket": int(b["total_wickets"]),
                        "score": f"{int(b['total_runs'])}/{int(b['total_wickets'])}",
                        "batter": bat,
                        "bowler": bowl,
                        "type": str(b.get("wicket_type") or "out"),
                        "over": format_overs(int(b["legal_balls_total"])),
                    }
                )

        last_b = inn_balls[-1]
        total_runs = int(last_b["total_runs"])
        total_wickets = int(last_b["total_wickets"])
        legal_balls = int(last_b["legal_balls_total"])

        batter_list = []
        for entry in batters.values():
            sr = round((entry["runs"] * 100.0) / entry["balls"], 1) if entry["balls"] > 0 else 0.0
            batter_list.append({**entry, "strikeRate": sr})
        batter_list.sort(key=lambda x: (-x["runs"], x["balls"]))

        bowler_list = []
        for entry in bowlers.values():
            econ = calc_run_rate(entry["runs"], entry["legalBalls"])
            bowler_list.append(
                {
                    **entry,
                    "overs": format_overs(entry["legalBalls"]),
                    "economy": econ,
                }
            )
        bowler_list.sort(key=lambda x: (-x["wickets"], x["economy"]))

        top_scorer = batter_list[0] if batter_list else None
        best_bowler = bowler_list[0] if bowler_list else None
        total_fours = sum(b["fours"] for b in batter_list)
        total_sixes = sum(b["sixes"] for b in batter_list)

        innings_data[inn] = {
            "innings": inn,
            "battingTeam": team_a if inn == 1 else team_b,
            "bowlingTeam": team_b if inn == 1 else team_a,
            "runs": total_runs,
            "wickets": total_wickets,
            "legalBalls": legal_balls,
            "overs": format_overs(legal_balls),
            "runRate": calc_run_rate(total_runs, legal_balls),
            "totalFours": total_fours,
            "totalSixes": total_sixes,
            "extras": extras_breakdown,
            "topScorer": top_scorer,
            "bestBowler": best_bowler,
            "batters": batter_list,
            "bowlers": bowler_list,
            "fallOfWickets": fow,
            "runsByOver": runs_by_over,
            "lastBall": {
                "seq": int(last_b["seq"]),
                "batter": str(last_b["batter"]),
                "nonStriker": str(last_b["non_striker"]),
                "bowler": str(last_b["bowler"]),
                "over": int(last_b["over_number"]),
                "ballInOver": int(last_b["ball_in_over"]),
                "commentary": str(last_b.get("commentary") or ""),
            },
        }

    # Overall leaders across the current round
    all_batters: dict[str, dict[str, Any]] = {}
    all_bowlers: dict[str, dict[str, Any]] = {}
    for inn_info in innings_data.values():
        for b in inn_info["batters"]:
            if b["name"] not in all_batters or b["runs"] > all_batters[b["name"]]["runs"]:
                all_batters[b["name"]] = {**b, "team": inn_info["battingTeam"], "innings": inn_info["innings"]}
        for bw in inn_info["bowlers"]:
            if bw["name"] not in all_bowlers or (bw["wickets"], -bw["economy"]) > (
                all_bowlers[bw["name"]]["wickets"],
                -all_bowlers[bw["name"]]["economy"],
            ):
                all_bowlers[bw["name"]] = {**bw, "team": inn_info["bowlingTeam"], "innings": inn_info["innings"]}

    current_innings = 2 if 2 in innings_data else 1
    current = innings_data.get(current_innings)
    target: int | None = None
    required_runs: int | None = None
    remaining_balls: int | None = None
    required_run_rate: float | None = None
    result_text: str | None = None

    if 1 in innings_data and current_innings == 2 and current:
        target = innings_data[1]["runs"] + 1
        required_runs = max(0, target - current["runs"])
        remaining_balls = max(0, overs_limit * 6 - current["legalBalls"])
        required_run_rate = calc_required_run_rate(target, current["runs"], current["legalBalls"], overs_limit)
        if current["runs"] >= target:
            wkts_left = 10 - current["wickets"]
            result_text = f"{team_b} won by {wkts_left} wicket{'s' if wkts_left != 1 else ''}"
        elif current["wickets"] >= 10 or current["legalBalls"] >= overs_limit * 6:
            if current["runs"] == innings_data[1]["runs"]:
                result_text = "Match tied"
            else:
                margin = innings_data[1]["runs"] - current["runs"]
                result_text = f"{team_a} won by {margin} run{'s' if margin != 1 else ''}"

    last_12 = [
        {
            "seq": int(b["seq"]),
            "innings": int(b["innings"]),
            "over": int(b["over_number"]),
            "ballInOver": int(b["ball_in_over"]),
            "batter": str(b["batter"]),
            "bowler": str(b["bowler"]),
            "runsBatter": int(b["runs_batter"]),
            "extras": int(b["extras"]),
            "extraType": b.get("extra_type"),
            "isLegal": bool(b["is_legal"]),
            "isWicket": bool(b["is_wicket"]),
            "wicketType": b.get("wicket_type"),
            "score": f"{int(b['total_runs'])}/{int(b['total_wickets'])}",
        }
        for b in balls[-12:]
    ]

    overall_top_scorer = max(all_batters.values(), key=lambda x: (x["runs"], -x["balls"]), default=None)
    overall_best_bowler = max(all_bowlers.values(), key=lambda x: (x["wickets"], -x["economy"]), default=None)

    # Determine next open over for predictions
    if not current:
        current_over = 1
        next_open_over = 1
        current_over_started = False
    else:
        legal_in_inn = int(current["legalBalls"])
        if legal_in_inn >= overs_limit * 6 or int(current["wickets"]) >= 10:
            if current_innings == 1:
                current_over = 1
                next_open_over = 1
                current_over_started = False
            else:
                current_over = overs_limit
                next_open_over = overs_limit + 1
                current_over_started = True
        else:
            last_ball_over = int(current["lastBall"]["over"])
            balls_in_last_over = legal_in_inn % 6
            if balls_in_last_over == 0 and legal_in_inn > 0:
                current_over = last_ball_over + 1
                next_open_over = last_ball_over + 1
                current_over_started = False
            else:
                current_over = last_ball_over
                next_open_over = last_ball_over + 1
                current_over_started = True

    return {
        "matchId": str(match_row["id"]),
        "title": str(match_row["title"]),
        "teamA": team_a,
        "teamB": team_b,
        "oversLimit": overs_limit,
        "roundNumber": int(match_row.get("current_round", 1)),
        "lastSeq": int(match_row.get("last_seq", 0)),
        "isSimulating": bool(match_row.get("is_simulating", False)),
        "currentInnings": current_innings,
        "battingTeam": team_a if current_innings == 1 else team_b,
        "bowlingTeam": team_b if current_innings == 1 else team_a,
        "totalRuns": current["runs"] if current else 0,
        "totalWickets": current["wickets"] if current else 0,
        "legalBalls": current["legalBalls"] if current else 0,
        "overs": current["overs"] if current else "0.0",
        "runRate": current["runRate"] if current else 0.0,
        "target": target,
        "requiredRuns": required_runs,
        "remainingBalls": remaining_balls,
        "requiredRunRate": required_run_rate,
        "resultText": result_text,
        "currentOver": current_over,
        "currentOverStarted": current_over_started,
        "nextOpenOver": next_open_over,
        "overallTopScorer": overall_top_scorer,
        "overallBestBowler": overall_best_bowler,
        "innings": {str(k): v for k, v in innings_data.items()},
        "last12Balls": last_12,
        "totalBallsRecorded": len(balls),
    }
