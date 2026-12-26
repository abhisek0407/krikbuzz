import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.auth import create_access_token, get_client_ip, hash_password, require_auth, verify_password
from app.config import get_settings
from app.db import db
from app.rate_limit import SlidingWindowRateLimiter

router = APIRouter(prefix="/api/auth", tags=["auth"])

reset_rate_limiter = SlidingWindowRateLimiter(max_requests=5, window_seconds=300)


class SignupRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=6, max_length=128)
    name: str = Field(..., min_length=1, max_length=80)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


class ProfileUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    currentPassword: str | None = Field(default=None, max_length=128)
    newPassword: str | None = Field(default=None, min_length=6, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)


class ResetPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    code: str = Field(..., min_length=6, max_length=12)
    newPassword: str = Field(..., min_length=6, max_length=128)


def _normalize_email(email: str) -> str:
    cleaned = email.strip().lower()
    if "@" not in cleaned or "." not in cleaned.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")
    return cleaned


def _hash_reset_code(user_id: str, code: str) -> str:
    settings = get_settings()
    raw = f"{user_id}:{code.strip()}:{settings.jwt_secret}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


@router.post("/signup", status_code=status.HTTP_201_CREATED)
async def signup(body: SignupRequest) -> dict[str, Any]:
    email = _normalize_email(body.email)
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Name is required.")

    existing = await db.fetchrow("SELECT id FROM users WHERE email = $1", email)
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    pw_hash = hash_password(body.password)
    # Role is ALWAYS enforced server-side as 'fan' on public signup.
    row = await db.fetchrow(
        """
        INSERT INTO users (email, password_hash, name, role)
        VALUES ($1, $2, $3, 'fan')
        RETURNING id, email, name, role
        """,
        email,
        pw_hash,
        name,
    )
    user = {
        "id": str(row["id"]),
        "email": str(row["email"]),
        "name": str(row["name"]),
        "role": str(row["role"]),
    }
    token = create_access_token(user["id"], user["email"], user["name"], user["role"])
    return {"token": token, "user": user}


@router.post("/login")
async def login(body: LoginRequest) -> dict[str, Any]:
    email = body.email.strip().lower()
    row = await db.fetchrow(
        "SELECT id, email, name, role, password_hash FROM users WHERE email = $1",
        email,
    )
    if not row or not verify_password(body.password, str(row["password_hash"])):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    user = {
        "id": str(row["id"]),
        "email": str(row["email"]),
        "name": str(row["name"]),
        "role": str(row["role"]),
    }
    token = create_access_token(user["id"], user["email"], user["name"], user["role"])
    return {"token": token, "user": user}


@router.get("/me")
async def me(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
    row = await db.fetchrow("SELECT id, email, name, role FROM users WHERE id = $1::uuid", user["id"])
    if not row:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account no longer exists.")
    return {
        "user": {
            "id": str(row["id"]),
            "email": str(row["email"]),
            "name": str(row["name"]),
            "role": str(row["role"]),
        }
    }


@router.patch("/profile")
async def update_profile(
    body: ProfileUpdateRequest,
    user: dict[str, Any] = Depends(require_auth),
) -> dict[str, Any]:
    row = await db.fetchrow(
        "SELECT id, email, name, role, password_hash FROM users WHERE id = $1::uuid",
        user["id"],
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    new_name = body.name.strip() if body.name is not None else str(row["name"])
    if not new_name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Display name cannot be empty.")

    new_pw_hash: str | None = None
    if body.newPassword is not None:
        if not body.currentPassword:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Please enter your current password to set a new one.",
            )
        if not verify_password(body.currentPassword, str(row["password_hash"])):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Current password is incorrect.",
            )
        new_pw_hash = hash_password(body.newPassword)

    async with db.require_pool().acquire() as conn:
        async with conn.transaction():
            if new_pw_hash:
                updated = await conn.fetchrow(
                    """
                    UPDATE users
                    SET name = $1, password_hash = $2
                    WHERE id = $3::uuid
                    RETURNING id, email, name, role
                    """,
                    new_name,
                    new_pw_hash,
                    user["id"],
                )
            else:
                updated = await conn.fetchrow(
                    """
                    UPDATE users
                    SET name = $1
                    WHERE id = $2::uuid
                    RETURNING id, email, name, role
                    """,
                    new_name,
                    user["id"],
                )
            if new_name != str(row["name"]):
                await conn.execute(
                    "UPDATE chat_messages SET user_name = $1 WHERE user_id = $2::uuid",
                    new_name,
                    user["id"],
                )

    updated_user = {
        "id": str(updated["id"]),
        "email": str(updated["email"]),
        "name": str(updated["name"]),
        "role": str(updated["role"]),
    }
    token = create_access_token(
        updated_user["id"],
        updated_user["email"],
        updated_user["name"],
        updated_user["role"],
    )
    return {
        "token": token,
        "user": updated_user,
        "passwordChanged": new_pw_hash is not None,
    }


@router.post("/forgot-password")
async def forgot_password(body: ForgotPasswordRequest, request: Request) -> dict[str, Any]:
    email = _normalize_email(body.email)
    allowed, retry_after = reset_rate_limiter.check(f"fp:{get_client_ip(request)}")
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many reset requests. Please try again in {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    settings = get_settings()
    row = await db.fetchrow("SELECT id, email FROM users WHERE email = $1", email)
    response: dict[str, Any] = {
        "message": "If an account exists for that email, a 6-digit reset code has been generated (valid for 15 minutes).",
    }
    if not row:
        return response

    user_id = str(row["id"])
    code = f"{secrets.randbelow(1_000_000):06d}"
    code_hash = _hash_reset_code(user_id, code)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)

    async with db.require_pool().acquire() as conn:
        async with conn.transaction():
            # Invalidate any older unused codes for this user
            await conn.execute(
                "UPDATE password_reset_tokens SET used = true WHERE user_id = $1::uuid AND used = false",
                user_id,
            )
            await conn.execute(
                """
                INSERT INTO password_reset_tokens (user_id, code_hash, expires_at)
                VALUES ($1::uuid, $2, $3)
                """,
                user_id,
                code_hash,
                expires_at,
            )

    # No SMTP configured in this demo app -> return demo code cleanly in non-strict mode
    if settings.environment.lower() != "production_smtp":
        response["demoCode"] = code
        response["note"] = "Demo mode: no email server configured — use the 6-digit code shown above."

    return response


@router.post("/reset-password")
async def reset_password(body: ResetPasswordRequest) -> dict[str, Any]:
    email = _normalize_email(body.email)
    code = body.code.strip()
    if not code.isdigit() or len(code) != 6:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter the 6-digit reset code.")

    user_row = await db.fetchrow("SELECT id FROM users WHERE email = $1", email)
    if not user_row:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired reset code.")

    user_id = str(user_row["id"])
    code_hash = _hash_reset_code(user_id, code)
    now = datetime.now(timezone.utc)

    async with db.require_pool().acquire() as conn:
        async with conn.transaction():
            token_row = await conn.fetchrow(
                """
                SELECT id FROM password_reset_tokens
                WHERE user_id = $1::uuid
                  AND code_hash = $2
                  AND used = false
                  AND expires_at > $3
                ORDER BY created_at DESC
                LIMIT 1
                FOR UPDATE
                """,
                user_id,
                code_hash,
                now,
            )
            if not token_row:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid or expired reset code. Please request a new one.",
                )

            new_hash = hash_password(body.newPassword)
            await conn.execute(
                "UPDATE users SET password_hash = $1 WHERE id = $2::uuid",
                new_hash,
                user_id,
            )
            await conn.execute(
                "UPDATE password_reset_tokens SET used = true WHERE user_id = $1::uuid AND used = false",
                user_id,
            )

    return {"message": "Password reset successfully. You can now sign in with your new password."}
