# Krikbuzz Live

A real-time, mobile-first AI cricket match centre built with **FastAPI**, **PostgreSQL**, **native WebSockets**, **Next.js (static export)**, **Groq**, and **Sarvam AI** (Indian-language translation, Bulbul TTS voice commentary, and Saaras STT voice input).

- **Live Demo:** https://krikbuzz-live-bakj.onrender.com
- **API Docs (Swagger):** https://krikbuzz-live-bakj.onrender.com/docs
- **Architecture & Trade-offs:** [ARCHITECTURE.md](./ARCHITECTURE.md)
- **Repository:** https://github.com/abhisek0407/krikbuzz

---

## Live Verification Benchmarks (Render Singapore)

- **Contract Test Suite (`scripts/contract_test.py`):** **12/12 PASSED**
- **50-Client Concurrent WSS Test (`scripts/load_test_ws.py`):**
  - **50/50 clients** received live ball `seq=150`
  - Fan-out spread (first → last client): **`15.9 ms`** *(target: `< 1000 ms`)*
  - Ordered reconnect replay (`since=147` → `[148, 149, 150]`): **PASSED**
- **Unit Tests (`pytest -v`):** **10/10 PASSED**

---

## Feature Status

| Area | Requirement | Status | Notes |
| :--- | :--- | :---: | :--- |
| **M1** | Auth & Roles (`fan` / `admin`) | ✅ Done | Bcrypt + Bearer JWT; public signup always forces `role: "fan"`; admin enforced on `/simulate` (`401`/`403`) |
| **M2** | Live Feed & Accurate Scorecard | ✅ Done | Always-live `demo` match (3s/ball, looping via `round_number` with monotonic `seq`); legal balls only increment overs |
| **M3** | Realtime WebSockets & Replay | ✅ Done | Raw `/ws?matchId=<id>&since=<seq>`; `REPLAYING -> LIVE` buffering; **`15.9 ms`** 50-client spread |
| **M4** | Over Predictions & Leaderboard | ✅ Done | `0-5` / `6-10` / `11+`, exact=`10`, adjacent=`3`, locked on over start, DB `UNIQUE` constraint |
| **M5** | Fan Chat (`429` + `422`) | ✅ Done | Realtime WS chat; `5 msgs / 10s` sliding-window limit (`HTTP 429`); blocklist + Groq AI moderation (`HTTP 422`) |
| **M6a** | Non-blocking AI Commentary | ✅ Done | 1 line from ball data only, async after WS broadcast; template fallback on timeout/rate limit |
| **M6b** | Grounded "Ask the Match" | ✅ Done | Deterministic SQL facts + Groq `temperature=0` + numeric claim verification + refusal guard |
| **M7** | Product Quality & UX | ✅ Done | Mobile/tablet/desktop responsive UI, Light/Dark mode toggle, skeletons, empty/error states, `aria-live`, FAQ |
| **G1** | Redis Pub/Sub Multi-Instance Hook | ✅ Ready | Optional `REDIS_URL` fan-out wired in `backend/app/ws_hub.py` |
| **G2** | AI Innings Summary (3 highlights) | ✅ Done | Auto-generated & broadcast on innings end; deterministic fallback keeps stats exact |
| **Bonus** | **Voice "Ask the Match"** | ✅ Done | Sarvam `saaras:v4` STT (`codemix` for Hinglish/Indic) + browser fallback + spoken TTS reply |
| **Bonus** | **Multilingual Voice Commentary** | ✅ Done | `en`, `hi`, `ta`, `te` via Sarvam Translate + `bulbul:v3` TTS with digit-preservation & shared LRU cache |
| **Bonus** | **PWA Offline Scorecard** | ✅ Done | `manifest.json` + service worker `sw.js` + `localStorage` scorecard snapshot |
| **Bonus** | **Wicket Push Notifications** | ✅ Done | Optional bell toggle using Web Notifications API |
| **Extra** | **Home, Edit Profile, Forgot Password** | ✅ Done | Multi-page hybrid nav (`/`, `/live`, `/leaderboard`, `/admin`), profile/password edit, SHA-256 single-use reset codes |
| **Extra** | **Walkthrough & Stadium Polish** | ✅ Done | One-click **`Test Replay`** button, Full Scorecard tab, Win Probability bar, SVG Manhattan/Worm charts, Live Crowd Reactions |

---

## Test Logins & Access Rules

- **Fan Account (recommended for testing):** Click **Sign in → Sign up** on the live site to create any fan account (public signup always creates `role: "fan"`).
- **What is Public vs. Sign-In Required:**
  - **Public:** Home page, Live Scoreboard, Ball-by-Ball Feed, Full Scorecard, Charts, Innings AI Summary, Leaderboard.
  - **Sign-In Required (UI):** Over Predictions, Live Fan Chat, Voice **Ask the Match**. *(Note: `POST /api/matches/:id/ask` accepts optional auth on the backend so automated contract tests pass with or without a Bearer token.)*
- **Admin Account (`POST /api/matches/:id/simulate` & `/admin`):**
  - Seeded automatically from `ADMIN_EMAIL` (default `admin@krikbuzz.live`) and `ADMIN_PASSWORD` environment variables.
  - Credentials are **never** hardcoded in the repository — evaluators receive/set them via environment variables.

---

## Environment Variables (`.env.example`)

Copy `.env.example` to `.env` (never commit `.env`!):

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`postgres://` or `postgresql://`) |
| `JWT_SECRET` | Yes | Random 32+ char HS256 signing secret (auto-generated on Render) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Yes | Seeded admin login credentials |
| `GROQ_API_KEY` | Recommended | Groq API key (`qwen/qwen3.8-27b` for commentary, Ask AI, moderation, summary) |
| `SARVAM_API_KEY` | Recommended | Sarvam AI key (`sarvam-translate:v1`, `bulbul:v3` TTS, `saaras:v4` STT) |
| `ENABLE_DEMO_SIMULATOR` | No (`true`) | Auto-starts the always-live `demo` match on boot |
| `DEMO_INTERVAL_SECONDS` | No (`3.0`) | Ball delivery interval in seconds |
| `DEMO_OVERS_LIMIT` | No (`6`) | Overs per innings before looping to next `round_number` |
| `REDIS_URL` | Optional | Enables Redis Pub/Sub multi-instance WS fan-out (G1) |

*(If `GROQ_API_KEY` or `SARVAM_API_KEY` are omitted, the app runs smoothly with deterministic templates, local blocklist moderation, grounded fallback Q&A, and browser speech synthesis fallback.)*

---

## Local Setup

### Option 1: Docker Compose (Single-Origin App + PostgreSQL)

```bash
cp .env.example .env
# Edit .env with your JWT_SECRET, ADMIN_PASSWORD, GROQ_API_KEY, SARVAM_API_KEY
docker compose up -d --build
```

Open:
- **App:** `http://localhost:8000`
- **Live Match:** `http://localhost:8000/live`
- **Leaderboard:** `http://localhost:8000/leaderboard`
- **Admin Console:** `http://localhost:8000/admin`
- **Swagger Docs:** `http://localhost:8000/docs`

### Option 2: Separate Dev Servers (Hot Reload)

```bash
# 1. Start PostgreSQL
docker compose up -d postgres

# 2. Backend (Terminal 1)
cd backend
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 3. Frontend (Terminal 2)
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` (automatically connects to `localhost:8000` for REST + WebSockets).

### Deploy to Render (1-Click Blueprint)

The repo ships with [`render.yaml`](./render.yaml) defining both `krikbuzz-live` (Docker web service, Singapore region) and `krikbuzz-db` (managed PostgreSQL). Open **New + → Blueprint** on Render, select this repo, supply `ADMIN_PASSWORD`, `GROQ_API_KEY`, and `SARVAM_API_KEY`, and deploy.

---

## Running Tests

```bash
# Unit tests (no Postgres required)
cd backend
pytest -v

# Contract suite (local or live URL)
python scripts/contract_test.py --base-url https://krikbuzz-live-bakj.onrender.com

# 50-client concurrent WebSocket fan-out + reconnect replay test
python scripts/load_test_ws.py --base-url https://krikbuzz-live-bakj.onrender.com --clients 50
```

---

## Required API & WebSocket Contract

| Endpoint | Auth | Response / Status |
| :--- | :--- | :--- |
| `GET /api/health` | Public | `200 { "status": "ok" }` |
| `POST /api/auth/signup` | Public | `201 { token, user: { id, email, name, role: "fan" } }` |
| `POST /api/auth/login` | Public | `200 { token, user }` (`401` invalid) |
| `GET /api/matches` | Public | `200 { matches: [...] }` (always contains `demo`) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `200 { balls: [...] }` strictly `seq > since` ASC (latest 500 when `since=0`) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams missed balls in order before live `{ "type": "ball", "seq": ... }` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) → `201` / `409` locked or dup |
| `GET /api/matches/:id/leaderboard` | Public | `200 { leaderboard: [...] }` (points DESC, exact hits DESC) |
| `POST /api/matches/:id/chat` | Bearer | `201 { message }` (`429` >5/10s; `422` AI moderation block) |
| `POST /api/matches/:id/ask` | Public / Bearer | `{ question, lang?, voice? }` → `{ answer, grounded, refused, audioUrl? }` |
| `POST /api/matches/:id/simulate` | **Admin only** | `200` (`401` unauth, `403` non-admin) |

Additional endpoints: `GET /api/auth/me`, `PATCH /api/auth/profile`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `GET /api/matches/:id`, `GET /api/matches/:id/chat`, `GET /api/matches/:id/summary`, `GET /api/matches/:id/predictions/me`, `GET /api/matches/:id/commentary`, `GET /api/audio/:matchId/:seq/:lang`, `GET /api/audio/ask/:clipId`, `POST /api/voice/transcribe`.

---

## AI Usage Log

### Runtime AI Inside the App
- **Groq (`qwen/qwen3.8-27b`):** Key-moment 1-line ball commentary, chat abuse moderation (`422`), grounded "Ask the Match" Q&A (`temperature=0` + numeric claim verification), and innings summary highlights (G2).
- **Sarvam AI:** `sarvam-translate:v1` (with digit-preservation checks), `bulbul:v3` TTS (`shubh` speaker, shared LRU audio cache), and `saaras:v4` STT (`codemix` mode for Hinglish/Indian-language voice queries).

### AI-Assisted Development Log
- Used an AI coding assistant (Antigravity) during Round 2 to accelerate scaffolding, architecture planning, component implementation, Docker/Render configuration, debugging, and documentation.
- Key engineering reviews and live debugging fixes performed & verified against real containers and Render production:
  - Fixed `TypeError: unhashable type: 'ClientConnection'` on WebSocket registration (`@dataclass(eq=False)` + regression test).
  - Updated Groq models after verifying live `/v1/models` availability (`qwen/qwen3.8-27b`, avoiding empty reasoning output from `openai/gpt-oss-20b` and `404` on retired Llama model IDs).
  - Fixed `GET /api/matches/:id/balls?since=0` to return the newest window instead of stalling at rows `1..500`.
  - Fixed Sarvam STT `400 Invalid file type` by stripping `;codecs=opus` from Chrome `MediaRecorder` MIME types.
  - Added `.dockerignore` (shrinking Docker build context from `441 MB` to `< 120 kB`) and switched key-moment gating on Groq commentary to avoid free-tier `429` throttling.
  - Verified all changes with `pytest` (`10/10`), `next build` (`7/7` static pages), `contract_test.py` (`12/12`), and `load_test_ws.py` (`50/50`, `15.9 ms` spread on Render).
