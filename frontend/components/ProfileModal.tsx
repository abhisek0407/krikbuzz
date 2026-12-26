"use client";

import { useEffect, useState, type FormEvent } from "react";
import { X, UserPen, Loader2, CheckCircle2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

interface ProfileModalProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
  onUpdated: (token: string, user: User) => void;
}

export function ProfileModal({ open, user, onClose, onUpdated }: ProfileModalProps) {
  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (open && user) {
      setName(user.name);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setError(null);
      setSuccess(null);
    }
  }, [open, user]);

  if (!open || !user) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Display name cannot be empty.");
      return;
    }

    const changingPassword = Boolean(newPassword || currentPassword || confirmPassword);
    if (changingPassword) {
      if (!currentPassword) {
        setError("Enter your current password to change it.");
        return;
      }
      if (newPassword.length < 6) {
        setError("New password must be at least 6 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setError("New password and confirmation do not match.");
        return;
      }
    }

    setLoading(true);
    try {
      const payload: { name?: string; currentPassword?: string; newPassword?: string } = {
        name: trimmedName,
      };
      if (changingPassword) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }
      const res = await api.updateProfile(payload);
      onUpdated(res.token, res.user);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess(
        res.passwordChanged
          ? "Profile name and password updated!"
          : "Display name updated successfully!"
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update profile.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-stadium-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-pitch-700/30 text-pitch-400">
              <UserPen className="h-5 w-5" />
            </div>
            <div>
              <h2 id="profile-modal-title" className="text-lg font-bold text-white">
                Edit Profile
              </h2>
              <p className="text-xs text-slate-400">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit profile dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white focus:outline-none focus:ring-2 focus:ring-pitch-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="profile-name" className="mb-1 block text-xs font-medium text-slate-300">
              Display name
            </label>
            <input
              id="profile-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Shown on live leaderboard & fan chat. Role:{" "}
              <span className="font-semibold uppercase text-slate-300">{user.role}</span>
            </p>
          </div>

          <div className="border-t border-slate-800 pt-4">
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              Change Password (optional)
            </h3>
            <div className="space-y-3">
              <div>
                <label htmlFor="profile-cur-pw" className="mb-1 block text-xs font-medium text-slate-300">
                  Current password
                </label>
                <input
                  id="profile-cur-pw"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Leave blank to keep current password"
                  className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="profile-new-pw" className="mb-1 block text-xs font-medium text-slate-300">
                    New password
                  </label>
                  <input
                    id="profile-new-pw"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 6 chars"
                    className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
                  />
                </div>
                <div>
                  <label htmlFor="profile-confirm-pw" className="mb-1 block text-xs font-medium text-slate-300">
                    Confirm new
                  </label>
                  <input
                    id="profile-confirm-pw"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full rounded-xl border border-slate-700 bg-stadium-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500/30"
                  />
                </div>
              </div>
            </div>
          </div>

          {success && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{success}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-stadium-950 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-pitch-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-pitch-500 disabled:opacity-60"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
