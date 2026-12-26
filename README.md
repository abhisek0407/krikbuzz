# Krikbuzz Live

A real-time, mobile-first cricket match centre powered by **FastAPI**, **PostgreSQL**, **native WebSockets**, **Next.js (static export)**, **Groq**, and **Sarvam AI** (Indian-language translation, TTS voice commentary, and multilingual STT).

---

## Features

- **M1 Auth & RBAC**: Bcrypt + Bearer JWT auth (`/api/auth/signup`, `/api/auth/login`), server-enforced `fan` and `admin` roles (`POST /api/matches/:id/simulate` returns `401`/`403` for non-admins).
- **M2 Live Feed & Scorecard**: Always-live `demo` match (1 ball every 3s, looping forever via `round_number` with strictly monotonic `seq`). Accurate overs (legal balls only — wides/no-balls increment `seq` and runs, not legal balls) and run rate.
- **M3 Realtime WebSockets**: Raw `/ws?matchId=<id>&since=<seq>` hub with `REPLAYING -> LIVE` buffering, deduplication, pre-serialized JSON fan-out (`< 1s` across 50+ clients), and exponential backoff + jitter reconnect.
- **M4 Over Predictions & Leaderboard**: Buckets `0-5`, `6-10`, `11+`. Exact = **10 pts**, adjacent = **3 pts**, non-adjacent = **0**. Locked when the over starts, DB-enforced unique constraint (no double predictions), scored automatically at over end.
- **M5 Fan Chat**: Realtime WebSocket chat with **5 msgs / 10s** sliding-window rate limit (`HTTP 429`) and local blocklist + Groq AI moderation (`HTTP 422`).
- **M6 AI Features**:
  - **M6a**: Non-blocking 1-line ball commentary (Groq + deterministic template fallback).
  - **M6b**: Grounded **"Ask the match"** built from deterministic SQL facts (`temperature=0`, strict refusal prompt, numeric claim verification).
- **M7 Product Quality**: Responsive mobile-first UI, skeleton/empty/error states, `LIVE`/`RECONNECTING`/`OFFLINE` indicator, keyboard focus, `aria-live="polite"`.
- **Bonus & Good-to-Have**:
  - **Voice "Ask the match"** (Sarvam `saaras:v4` STT + browser `SpeechRecognition` fallback + optional spoken TTS reply).
  - **Multilingual commentary + toggleable TTS** (`en`, `hi`, `ta`, `te`) via Sarvam AI — demand-driven generation + bounded LRU audio cache + digit-preservation guard + browser `speechSynthesis` fallback.
  - **PWA offline scorecard** (`manifest.json` + service worker + `localStorage` snapshot).
  - **Wicket push notifications** (optional toggle).
  - **G2**: AI innings summary with 3 highlights on innings end.
  - **G1**: Optional Redis Pub/Sub hook (`REDIS_URL`) for multi-instance WS scaling.

---

## Quick Start

### 1. Configure `.env`

Copy `.env.example` to `.env` and fill in your secrets:

```bash
cp .env.example .env
```

Required / recommended variables:
- `DATABASE_URL` — PostgreSQL URL (Neon, Supabase, Railway, or local `docker-compose`)
- `JWT_SECRET` — random 32+ char secret
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — seeded admin account credentials
- `GROQ_API_KEY` — fast English LLM (commentary, moderation, Ask the Match, innings summary)
- `SARVAM_API_KEY` — Indian-language translation, Bulbul TTS, Saaras STT

*(If `GROQ_API_KEY` or `SARVAM_API_KEY` are blank, the app gracefully runs with deterministic templates, local blocklist moderation, grounded fallback Q&A, and browser speech fallbacks.)*

### 2. Run with Docker Compose (Single-Origin App + Postgres)

```bash
docker compose up --build
```

Open `http://localhost:8000` (API docs at `http://localhost:8000/docs`).

### 3. Local Development (Separate Backend & Frontend)

```bash
# Backend
cd backend
python -m venv .venv
.venv\Scripts\activate      # Windows (or source .venv/bin/activate on macOS/Linux)
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Frontend (new terminal)
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` (auto-proxies API/WS to `localhost:8000`).

---

## Running Tests

```bash
# Unit tests (no Postgres required)
cd backend
pytest -v

# Live / local contract tests
python scripts/contract_test.py --base-url http://localhost:8000

# 50-client concurrent WebSocket fan-out + reconnect replay test
pip install websockets httpx
python scripts/load_test_ws.py --base-url http://localhost:8000 --clients 50
```

---

## Required API & WebSocket Contract

| Endpoint | Auth | Notes |
| :--- | :--- | :--- |
| `GET /api/health` | Public | `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | Always includes `demo` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Strictly `seq > since` ASC |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in order, then streams live `{ type: "ball", seq, ... }` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/leaderboard` | Public | Points DESC, exact hits DESC |
| `POST /api/matches/:id/chat` | Bearer | `5/10s` → `429`, moderation → `422` |
| `POST /api/matches/:id/ask` | Public / Bearer | `{ question, lang?, voice? }` → `{ answer, grounded, refused, audioUrl? }` |
| `POST /api/matches/:id/simulate` | Admin | `{ action: "start"|"stop"|"step", count? }` (`401`/`403` for non-admin) |
| `POST /api/voice/transcribe` | Public / Bearer | Multipart audio upload → Sarvam `saaras:v4` STT |
