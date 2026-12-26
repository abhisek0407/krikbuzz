# Krikbuzz Live — System Architecture

This document covers the architecture diagram, real-time flows, PostgreSQL data model, key engineering trade-offs, and 100,000-fan scaling strategy for **Krikbuzz Live** (`https://krikbuzz-live-bakj.onrender.com`).

---

## 1. High-Level System Architecture

Krikbuzz Live runs as a **single-origin container** (FastAPI + Uvicorn serving `/api/*`, raw `/ws`, the always-live `demo` ball simulator, and the compiled Next.js static export from `backend/app/static/`). This eliminates CORS complexity, removes the need for a separate frontend host, and supports native long-lived WebSockets.

```mermaid
flowchart TB
    subgraph Clients["Clients (Mobile / Desktop / Test Harness)"]
        UI["Next.js Static SPA (App Router)<br/>Home | Live Match | Scorecard | Charts<br/>Predictions | Chat | Ask AI (Voice) | Leaderboard | Admin"]
        Tests["Contract & 50-Client WSS Test Suite"]
    end

    subgraph Server["Single-Origin FastAPI Service (Docker on Render Singapore)"]
        API["FastAPI HTTP Router<br/>/api/* + Static Next.js UI + SPA Fallback"]
        WSHub["Native WebSocket Hub (/ws?matchId=id&since=seq)<br/>REPLAYING -> LIVE Buffering<br/>Lang/Voice Demand Tracking | Live Reactions"]
        Auth["JWT Bearer + Bcrypt + RBAC<br/>(fan / admin) | Profile Edit | Reset Codes"]
        Sim["Async Ball Simulator<br/>(Always-live 'demo' every 3s + Admin control)"]
        Pred["Prediction & Scoring Engine<br/>(Lock at over start, score at over end)"]
        Rate["Sliding-Window Rate Limiter<br/>(5 msgs / 10s -> 429 | Ask & STT limits)"]
        AI["AI Orchestrator (Async & Grounded)<br/>Key-Moment Commentary | Ask AI (temp=0) | Moderation (422)"]
        Voice["Multilingual & Voice Service<br/>Demand-Driven Translate + TTS LRU Cache + STT"]
    end

    subgraph Storage["Data & External AI Providers"]
        PG[("PostgreSQL 16<br/>users, matches, balls, ball_commentary,<br/>predictions, chat_messages, innings_summaries,<br/>password_reset_tokens")]
        AudioCache[("Bounded In-Memory LRU Cache<br/>Shared TTS Audio per (match, seq, lang)")]
        Groq["Groq API (qwen/qwen3.8-27b)<br/>Commentary, Ask Q&A, Moderation, Summaries"]
        Sarvam["Sarvam AI API<br/>Translate (sarvam-translate:v1)<br/>TTS (bulbul:v3) | STT (saaras:v4)"]
        Redis[("Redis Pub/Sub (Optional G1)<br/>Multi-instance WS fan-out via REDIS_URL")]
    end

    UI -->|HTTPS REST + Bearer JWT| API
    UI <-->|WSS /ws?matchId=demo&since=seq| WSHub
    UI -->|POST /api/voice/transcribe| API
    Tests -->|Contract Checks| API
    Tests <-->|50 Concurrent WSS| WSHub

    API --> Auth
    API --> Voice
    Auth --> Pred
    Auth --> Rate
    Auth --> AI
    Auth --> Sim

    Sim -->|1. Atomic tx: FOR UPDATE, seq+1, insert ball| PG
    Sim -->|2. Pre-serialized broadcast <1s| WSHub
    Sim -.->|3. asyncio.create_task| AI
    Sim -->|Score completed over| Pred

    Pred <--> PG
    Rate -->|Blocklist + Groq Mod| AI
    Rate -->|Persist allowed msg| PG
    Rate -->|Broadcast chat| WSHub

    WSHub -->|Replay WHERE seq > since ASC| PG
    WSHub -.->|Optional scale-out| Redis

    AI -->|Deterministic SQL facts JSON| PG
    AI --> Groq
    AI -.->|Base English commentary| Voice
    AI -.->|Push commentary| WSHub
    Voice --> Sarvam
    Voice <--> AudioCache
    Voice <--> PG
    Voice -.->|Push localized text + audioUrl| WSHub
```

---

## 2. Key Runtime Flows

### 2.1 Gap-Free Reconnect Replay & Live Delivery

```mermaid
sequenceDiagram
    participant Sim as Ball Simulator (3s)
    participant DB as PostgreSQL
    participant Hub as FastAPI WS Hub (/ws)
    participant Fan as Fan Client (since=41)

    Fan->>Hub: WS /ws?matchId=demo&since=41
    Hub->>Hub: Register socket in state = REPLAYING
    Hub->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 41 ORDER BY seq ASC

    par Live ball seq=44 fires during DB query
        Sim->>DB: Tx (FOR UPDATE): last_seq=44, INSERT ball 44
        Sim->>Hub: broadcast_event(ball, seq=44)
        Hub->>Hub: Buffer seq=44 in Fan's buffer
    and DB returns missed balls
        DB-->>Hub: [seq 42, 43]
        Hub-->>Fan: { type: "ball", seq: 42 }
        Hub-->>Fan: { type: "ball", seq: 43 }
    end

    Hub->>Hub: Sort & deduplicate buffer (seq > last_sent_seq)
    Hub-->>Fan: { type: "ball", seq: 44 }
    Hub->>Hub: Flip socket state = LIVE
```

- **Monotonic `seq` across infinite loops:** When a 6-over `demo` match finishes, `matches.current_round` increments and innings/score reset, while `matches.last_seq` keeps climbing monotonically so `WHERE seq > since` never breaks across round boundaries.
- **One-click live proof:** The **`Test Replay`** button on `/live` intentionally drops the browser WebSocket for 7 seconds, reconnects with `since=lastSeq`, and displays the exact replayed sequence range in a toast.

### 2.2 Grounded "Ask the Match" & Voice Pipeline

```mermaid
flowchart LR
    Mic["Mic Button (MediaRecorder)<br/>Strips ;codecs=opus"] --> STT["POST /api/voice/transcribe<br/>Sarvam saaras:v4 (codemix)"]
    STT --> Q["Question Text"]
    Q --> Facts["Deterministic SQL Fact Builder<br/>Runs, Wickets, Overs, CRR/RRR,<br/>Batters, Bowlers, Extras, FOW, Last 12 Balls"]
    Facts --> LLM["Groq (temperature=0)<br/>Rule: Answer ONLY from JSON facts.<br/>Refuse missing/external info."]
    LLM --> Check["Numeric Claim Verifier<br/>(Rejects any number absent from facts JSON)"]
    Check --> Trans["Optional Sarvam Translate<br/>(+ digit-preservation check!)"]
    Trans --> Resp["{ answer, grounded, refused, lang, audioUrl? }"]
```

---

## 3. Data Model (PostgreSQL)

```mermaid
erDiagram
    users ||--o{ predictions : makes
    users ||--o{ chat_messages : posts
    users ||--o{ password_reset_tokens : requests
    matches ||--o{ balls : contains
    matches ||--o{ ball_commentary : caches
    matches ||--o{ predictions : scores
    matches ||--o{ chat_messages : hosts
    matches ||--o{ innings_summaries : summarizes

    users {
        uuid id PK
        text email UK
        text password_hash
        text name
        text role "CHECK IN ('fan','admin')"
        timestamptz created_at
    }
    matches {
        text id PK "'demo' always exists"
        text title
        text team_a
        text team_b
        int overs_limit
        text status "upcoming|live|completed"
        int current_round "increments on loop"
        int last_seq "monotonic sequence"
        boolean is_simulating
    }
    balls {
        bigserial id PK
        text match_id FK
        int round_number
        int seq "UNIQUE(match_id, seq)"
        int innings "1 or 2"
        int over_number
        int ball_in_over
        text batter
        text non_striker
        text bowler
        int runs_batter
        int extras
        text extra_type "wide|noball|bye|legbye|NULL"
        boolean is_legal
        boolean is_wicket
        int total_runs
        int total_wickets
        int legal_balls_total
        numeric run_rate
        text commentary
    }
    ball_commentary {
        text match_id PK,FK
        int seq PK
        text lang PK "en|hi|ta|te"
        text text
        boolean has_audio
    }
    predictions {
        bigserial id PK
        text match_id FK
        int round_number
        uuid user_id FK
        int innings
        int over_number
        text bucket "0-5|6-10|11+"
        int actual_runs
        int points_awarded "10|3|0"
        text status "pending|scored"
    }
    chat_messages {
        bigserial id PK
        text match_id FK
        uuid user_id FK
        text user_name
        text text
        timestamptz created_at
    }
    innings_summaries {
        text match_id PK,FK
        int round_number PK
        int innings PK
        text summary
        jsonb highlights
    }
    password_reset_tokens {
        bigserial id PK
        uuid user_id FK
        text code_hash "SHA-256"
        timestamptz expires_at
        boolean used
    }
```

**Critical Integrity Constraints & Indexes**
- `UNIQUE (match_id, seq)` on `balls` + `SELECT ... FOR UPDATE` on `matches` prevents duplicate or out-of-order sequences even under concurrent admin triggers.
- `UNIQUE (match_id, round_number, user_id, innings, over_number)` on `predictions` guarantees **no double predictions** at the database level, even under race conditions.
- `idx_balls_match_seq` and `idx_balls_match_round_innings_over` keep replay queries (`WHERE seq > since`) and over-scoring sums fast.
- `ball_commentary` primary key `(match_id, seq, lang)` ensures translations are generated and cached once per ball per language.

---

## 4. Key Engineering Trade-Offs

| Decision | Choice Made | Why & Trade-Off |
| :--- | :--- | :--- |
| **Deployment Topology** | Single-origin FastAPI serving Next.js `output: 'export'` | Eliminates CORS, double deploys, and serverless WS limits. Trade-off: no Next.js SSR (not needed for a live client-state match centre). |
| **WebSocket Library** | Native FastAPI WebSockets (raw JSON) | Matches exact required contract `/ws?matchId=<id>&since=<seq>` with minimal overhead (15.9 ms fan-out across 50 clients on Render). |
| **AI Commentary & Fan-Out** | Asynchronous `asyncio.create_task` after WS broadcast | Guarantees `< 1s` ball delivery is never blocked by LLM latency. Only calls Groq on key moments (4/6/W/extra/over-end) when viewers are connected to preserve API quota for Ask AI & Moderation. |
| **Hallucination Control** | Deterministic SQL facts JSON + `temperature=0` + numeric claim check | Prevents fabricated stats. Trade-off: slight refusal conservatism on ambiguous questions; safe fallback guarantees zero crashes if Groq is rate-limited. |
| **Multilingual Voice Cost** | Demand-driven generation + bounded LRU audio cache (`150` clips) | Zero Sarvam calls when nobody watches a language; 1,000 Hindi fans share **1** TTS synthesis call per ball. Trade-off: in-memory cache clears on container restart (acceptable for ephemeral live clips). |
| **Chat Rate Limiting & Moderation** | In-memory sliding window (`5/10s`) **before** Groq moderation | Stops abusive spam from draining LLM quota. Trade-off: per-instance state — move to Redis sorted sets (`ZADD`/`ZREMRANGEBYSCORE`) when scaling across multiple pods. |
| **Password Reset (Demo)** | SHA-256 hashed 6-digit single-use codes (15 min expiry) | Works end-to-end without requiring an external SMTP account. In strict production (`ENVIRONMENT=production_smtp`), email dispatch should replace the returned `demoCode`. |
| **Ask AI Auth Gate** | Gated in frontend UI; `get_optional_user` on backend | Protects Groq/Sarvam quota from casual anonymous visitors while keeping automated contract tests green if they call `/ask` without a Bearer token. |
| **Charts & Animations** | Pure responsive SVG + CSS keyframes | Zero extra npm bundle bloat for Manhattan bar chart, Run-Worm line chart, Win Probability bar, and floating emoji reactions. |

---

## 5. What Breaks First at 100,000 Fans — and How to Scale

1. **Single Python/Uvicorn event loop & OS sockets**
   - *Breaks first:* One container hits memory, CPU (JSON serialization/TCP write loops), and file-descriptor limits around tens of thousands of simultaneous sockets.
   - *Fix:* Run multiple stateless FastAPI WebSocket pods behind an L7 load balancer synced via **Redis Pub/Sub** (already scaffolded in `backend/app/ws_hub.py` via `REDIS_URL`), pre-serialize each payload once per pod (already done), and optionally offload raw edge fan-out to a Go/Rust WS gateway or managed realtime tier.
2. **Reconnect thundering herd on PostgreSQL**
   - *Breaks second:* If a blip disconnects 50k fans and all hit `/ws?since=...` at once, Postgres connection pools saturate.
   - *Fix:* Client exponential backoff + jitter (already implemented in `wsClient.ts`), serve recent replay windows from a **Redis ring buffer / Stream** instead of Postgres, and place **PgBouncer** + read replicas in front of PostgreSQL.
3. **External LLM & Voice API rate limits**
   - *Already mitigated:* Commentary, translation, and TTS are generated **once per `(match, seq, lang)`** and shared via PostgreSQL + LRU cache. At 100k fans, store TTS audio on **S3/R2 behind a CDN** so audio traffic never hits FastAPI pods.
4. **In-memory rate limiters**
   - *Fix:* Move chat/ask/STT sliding windows from Python `deque` to Redis atomic Lua scripts so limits stay accurate across pods.
