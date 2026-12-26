"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, clearAuth, getStoredUser, saveAuth } from "@/lib/api";
import type { User } from "@/lib/types";
import { AuthModal } from "./AuthModal";
import { ProfileModal } from "./ProfileModal";

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  openAuth: (mode?: "login" | "signup") => void;
  openProfile: () => void;
  logout: () => void;
  setUserDirect: (u: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    const stored = getStoredUser();
    if (stored) {
      setUser(stored);
      api
        .me()
        .then((res) => {
          setUser(res.user);
        })
        .catch(() => {
          clearAuth();
          setUser(null);
        })
        .finally(() => setAuthReady(true));
    } else {
      setAuthReady(true);
    }
  }, []);

  const openAuth = useCallback((mode: "login" | "signup" = "login") => {
    setAuthMode(mode);
    setAuthOpen(true);
  }, []);

  const openProfile = useCallback(() => {
    setProfileOpen(true);
  }, []);

  const logout = useCallback(() => {
    clearAuth();
    setUser(null);
    setProfileOpen(false);
  }, []);

  const setUserDirect = useCallback((u: User) => {
    setUser(u);
  }, []);

  const handleProfileSaved = useCallback((token: string, updatedUser: User) => {
    saveAuth(token, updatedUser);
    setUser(updatedUser);
  }, []);

  return (
    <AuthContext.Provider value={{ user, authReady, openAuth, openProfile, logout, setUserDirect }}>
      {children}
      <AuthModal
        open={authOpen}
        initialMode={authMode}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(u) => setUser(u)}
      />
      <ProfileModal
        open={profileOpen}
        user={user}
        onClose={() => setProfileOpen(false)}
        onUpdated={handleProfileSaved}
      />
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
