import logging
from typing import Any

import asyncpg

from app.config import get_settings

logger = logging.getLogger(__name__)

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  team_a TEXT NOT NULL,
  team_b TEXT NOT NULL,
  overs_limit INT NOT NULL DEFAULT 6,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('upcoming', 'live', 'completed')),
  current_round INT NOT NULL DEFAULT 1,
  last_seq INT NOT NULL DEFAULT 0,
  is_simulating BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balls (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round_number INT NOT NULL DEFAULT 1,
  seq INT NOT NULL,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_number INT NOT NULL,
  ball_in_over INT NOT NULL,
  batter TEXT NOT NULL,
  non_striker TEXT NOT NULL,
  bowler TEXT NOT NULL,
  runs_batter INT NOT NULL DEFAULT 0,
  extras INT NOT NULL DEFAULT 0,
  extra_type TEXT CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye') OR extra_type IS NULL),
  is_legal BOOLEAN NOT NULL DEFAULT true,
  is_wicket BOOLEAN NOT NULL DEFAULT false,
  wicket_type TEXT,
  total_runs INT NOT NULL,
  total_wickets INT NOT NULL,
  legal_balls_total INT NOT NULL,
  run_rate NUMERIC(5,2) NOT NULL,
  commentary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_round_innings_over ON balls (match_id, round_number, innings, over_number);

CREATE TABLE IF NOT EXISTS ball_commentary (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  lang TEXT NOT NULL,
  text TEXT NOT NULL,
  has_audio BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq, lang)
);

CREATE TABLE IF NOT EXISTS predictions (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round_number INT NOT NULL DEFAULT 1,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_number INT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  actual_runs INT,
  points_awarded INT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scored')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, round_number, user_id, innings, over_number)
);
CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions (match_id, round_number, innings, over_number, status);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages (match_id, created_at DESC);

CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round_number INT NOT NULL,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  summary TEXT NOT NULL,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, round_number, innings)
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pwd_reset_user ON password_reset_tokens (user_id, used, expires_at);
"""


def _normalize_dsn(url: str) -> str:
    # Support postgres:// and postgresql+asyncpg:// prefixes common on Railway/Render/Neon
    if url.startswith("postgresql+asyncpg://"):
        return "postgresql://" + url[len("postgresql+asyncpg://"):]
    if url.startswith("postgres://"):
        return "postgresql://" + url[len("postgres://"):]
    return url


class Database:
    def __init__(self) -> None:
        self.pool: asyncpg.Pool | None = None

    async def connect(self) -> None:
        settings = get_settings()
        dsn = _normalize_dsn(settings.database_url)
        logger.info("Connecting to PostgreSQL...")
        self.pool = await asyncpg.create_pool(dsn=dsn, min_size=2, max_size=15, command_timeout=15)
        async with self.pool.acquire() as conn:
            # pgcrypto provides gen_random_uuid() on older Postgres versions; Postgres 13+ has it built-in.
            await conn.execute('CREATE EXTENSION IF NOT EXISTS "pgcrypto";')
            await conn.execute(SCHEMA_SQL)
        logger.info("Database schema ready.")

    async def close(self) -> None:
        if self.pool is not None:
            await self.pool.close()
            self.pool = None

    def require_pool(self) -> asyncpg.Pool:
        if self.pool is None:
            raise RuntimeError("Database pool is not initialized")
        return self.pool

    async def fetch(self, query: str, *args: Any) -> list[asyncpg.Record]:
        async with self.require_pool().acquire() as conn:
            return await conn.fetch(query, *args)

    async def fetchrow(self, query: str, *args: Any) -> asyncpg.Record | None:
        async with self.require_pool().acquire() as conn:
            return await conn.fetchrow(query, *args)

    async def fetchval(self, query: str, *args: Any) -> Any:
        async with self.require_pool().acquire() as conn:
            return await conn.fetchval(query, *args)

    async def execute(self, query: str, *args: Any) -> str:
        async with self.require_pool().acquire() as conn:
            return await conn.execute(query, *args)


db = Database()


async def seed_initial_data() -> None:
    """Ensure the always-live 'demo' match and configured admin account exist."""
    from app.auth import hash_password

    settings = get_settings()
    async with db.require_pool().acquire() as conn:
        await conn.execute(
            """
            INSERT INTO matches (id, title, team_a, team_b, overs_limit, status, current_round, last_seq, is_simulating)
            VALUES ($1, $2, $3, $4, $5, 'live', 1, 0, $6)
            ON CONFLICT (id) DO UPDATE
            SET status = CASE WHEN matches.status = 'completed' THEN 'live' ELSE matches.status END
            """,
            settings.demo_match_id,
            "Mumbai Mavericks vs Bengaluru Blasters",
            "Mumbai Mavericks",
            "Bengaluru Blasters",
            settings.demo_overs_limit,
            settings.enable_demo_simulator,
        )

        # Ensure admin account exists (idempotent on email)
        admin_email = settings.admin_email.strip().lower()
        existing = await conn.fetchrow("SELECT id FROM users WHERE email = $1", admin_email)
        if not existing:
            pw_hash = hash_password(settings.admin_password)
            await conn.execute(
                """
                INSERT INTO users (email, password_hash, name, role)
                VALUES ($1, $2, $3, 'admin')
                ON CONFLICT (email) DO NOTHING
                """,
                admin_email,
                pw_hash,
                settings.admin_name,
            )
            logger.info("Seeded admin account: %s", admin_email)
