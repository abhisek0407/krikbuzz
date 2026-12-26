"use client";

import { useEffect, useState, type FormEvent } from "react";
import { X, Shield, Loader2, KeyRound, ArrowLeft, CheckCircle2 } from "lucide-react";
import { api, ApiError, saveAuth } from "@/lib/api";
import type { User } from "@/lib/types";

type AuthMode = "login" | "signup" | "forgot" | "reset";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: User) => void;
  initialMode?: "login" | "signup";
}

export function AuthModal({ open, onClose, onAuthenticated, initialMode = "login" }: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setInfoMsg(null);
      setDemoCode(null);
    }
  }, [open, initialMode]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      if (mode === "login" || mode === "signup") {
        const res =
          mode === "signup"
            ? await api.signup(email, password, name)
            : await api.login(email, password);
        saveAuth(res.token, res.user);
        onAuthenticated(res.user);
        onClose();
        setPassword("");
      } else if (mode === "forgot") {
        const res = await api.forgotPassword(email);
        setInfoMsg(res.message);
        setDemoCode(res.demoCode ?? null);
        if (res.demoCode) setResetCode(res.demoCode);
        setMode("reset");
      } else if (mode === "reset") {
        const res = await api.resetPassword(email, resetCode, newPassword);
        setMode("login");
        setPassword("");
        setNewPassword("");
        setResetCode("");
        setDemoCode(null);
        setInfoMsg(res.message);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const isAuthTabs = mode === "login" || mode === "signup";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-stadium-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-pitch-700/30 text-pitch-500">
              {isAuthTabs ? <Shield className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
            </div>
            <div>
              <h2 id="auth-modal-title" className="text-lg font-bold text-white">
                {mode === "signup"
                  ? "Join Krikbuzz Live"
                  : mode === "login"
                    ? "Sign in"
                    : mode === "forgot"
                      ? "Forgot password"
                      : "Reset password"}
              </h2>
              <p className="text-xs text-slate-400">
                {isAuthTabs
                  ? "Predict overs, climb the board, and join live fan chat"
                  : "Enter your account email to receive a 6-digit reset code"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white focus:outline-none focus:ring-2 focus:ring-pitch-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isAuthTabs ? (
          <div className="mb-5 grid grid-cols-2 rounded-xl bg-stadium-950 p-1 text-sm font-medium">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
                setInfoMsg(null);
              }}
              className={`rounded-lg py-2 transition ${
                mode === "login" ? "bg-pitch-700 text-white shadow" : "text-slate-400 hover:text-white"
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
                setInfoMsg(null);
              }}
              className={`rounded-lg py-2 transition ${
                mode === "signup" ? "bg-pitch-700 text-white shadow" : "text-slate-400 hover:text-white"
              }`}
            >
              Sign up
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
              setInfoMsg(null);
              setDemoCode(null);
            }}
            className="mb-4 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign in
          </button>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-slate-300">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Virat Fan"
                className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-slate-300">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
            />
          </div>

          {isAuthTabs && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="auth-password" className="text-xs font-medium text-slate-300">
                  Password
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("forgot");
                      setError(null);
                      setInfoMsg(null);
                    }}
                    className="text-xs font-medium text-pitch-400 hover:text-pitch-300"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === "signup" ? 6 : 1}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "Minimum 6 characters" : "Enter your password"}
                className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
              />
            </div>
          )}

          {mode === "reset" && (
            <>
              {demoCode && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <span className="font-semibold">Demo mode (no email server configured):</span> your reset code is{" "}
                  <strong className="font-mono text-sm tracking-widest text-amber-100">{demoCode}</strong>
                </div>
              )}
              <div>
                <label htmlFor="reset-code" className="mb-1 block text-xs font-medium text-slate-300">
                  6-digit reset code
                </label>
                <input
                  id="reset-code"
                  type="text"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 font-mono text-sm tracking-widest text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
                />
              </div>
              <div>
                <label htmlFor="reset-new-password" className="mb-1 block text-xs font-medium text-slate-300">
                  New password
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
                />
              </div>
            </>
          )}

          {infoMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{infoMsg}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-pitch-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500 focus:ring-offset-2 focus:ring-offset-stadium-900 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "signup"
              ? "Create Fan Account"
              : mode === "login"
                ? "Sign In"
                : mode === "forgot"
                  ? "Send Reset Code"
                  : "Update Password"}
          </button>
        </form>
      </div>
    </div>
  );
}
