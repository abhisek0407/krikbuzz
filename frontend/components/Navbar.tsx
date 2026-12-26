"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Radio,
  Trophy,
  Sparkles,
  Home,
  Layers,
  HelpCircle,
  ShieldCheck,
  LogIn,
  LogOut,
  UserPen,
  Menu,
  X,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "./AuthContext";
import { ThemeToggle } from "./ThemeToggle";

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/live", label: "Live Match", icon: Radio },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/live?tab=ask", label: "Ask AI", icon: Sparkles },
  { href: "/#features", label: "Features", icon: Layers },
  { href: "/#faq", label: "FAQ", icon: HelpCircle },
];

export function Navbar() {
  const pathname = usePathname();
  const { user, openAuth, openProfile, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const normalizedPath = pathname === "/" ? "/" : pathname.replace(/\/$/, "");

  function isActive(href: string): boolean {
    if (href === "/") return normalizedPath === "/";
    if (href === "/live") return normalizedPath === "/live";
    if (href === "/leaderboard") return normalizedPath === "/leaderboard";
    return false;
  }

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-stadium-950/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4">
        {/* Brand */}
        <Link href="/" className="flex shrink-0 items-center gap-2.5 focus:outline-none">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-pitch-500 to-pitch-700 text-white shadow-lg shadow-pitch-900/40">
            <Radio className="h-4.5 w-4.5" />
          </div>
          <div className="leading-tight">
            <span className="text-base font-black tracking-tight text-white">
              Krikbuzz <span className="text-pitch-400">Live</span>
            </span>
            <span className="hidden text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:block">
              AI Match Centre
            </span>
          </div>
        </Link>

        {/* Desktop Nav Tabs (use hamburger drawer on tablet/mobile so tabs never wrap or overflow) */}
        <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-pitch-500 ${
                  active
                    ? "bg-pitch-700/25 text-pitch-300 ring-1 ring-pitch-500/30"
                    : "text-slate-300 hover:bg-stadium-900 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </Link>
            );
          })}
          {user?.role === "admin" && (
            <Link
              href="/admin"
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition ${
                normalizedPath === "/admin"
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40"
                  : "text-amber-300 hover:bg-amber-500/10"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin
            </Link>
          )}
        </nav>

        {/* Right Auth Controls */}
        <div className="flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-stadium-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-pitch-500/60 focus:outline-none focus:ring-2 focus:ring-pitch-500"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-pitch-600 text-[11px] font-black uppercase text-white">
                  {user.name.slice(0, 1)}
                </span>
                <span className="hidden max-w-[120px] truncate sm:inline">{user.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {menuOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close account menu"
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 z-10 cursor-default"
                  />
                  <div className="absolute right-0 z-20 mt-2 w-56 rounded-2xl border border-slate-700 bg-stadium-900 p-2 shadow-2xl">
                    <div className="border-b border-slate-800 px-3 py-2">
                      <p className="truncate text-sm font-bold text-white">{user.name}</p>
                      <p className="truncate text-[11px] text-slate-400">{user.email}</p>
                      <span className="mt-1 inline-block rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold uppercase text-pitch-300">
                        {user.role}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        openProfile();
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-stadium-800 hover:text-white"
                    >
                      <UserPen className="h-3.5 w-3.5 text-pitch-400" />
                      Edit Profile & Password
                    </button>
                    {user.role === "admin" && (
                      <Link
                        href="/admin"
                        onClick={() => setMenuOpen(false)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-amber-300 hover:bg-amber-500/10"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Admin Console
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-300 hover:bg-red-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => openAuth("login")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stadium-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white focus:outline-none focus:ring-2 focus:ring-pitch-500"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in
              </button>
              <button
                type="button"
                onClick={() => openAuth("signup")}
                className="hidden rounded-xl bg-pitch-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-500 sm:inline-flex"
              >
                Sign up
              </button>
            </>
          )}

          {/* Mobile & Tablet Hamburger */}
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-stadium-900 text-slate-200 lg:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileOpen && (
        <nav aria-label="Mobile navigation" className="border-t border-slate-800 bg-stadium-950 px-4 py-3 lg:hidden">
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold ${
                  isActive(href) ? "bg-pitch-700/25 text-pitch-300" : "text-slate-300 hover:bg-stadium-900"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            ))}
            {user?.role === "admin" && (
              <Link
                href="/admin"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-amber-300 hover:bg-amber-500/10"
              >
                <ShieldCheck className="h-4 w-4" />
                Admin Console
              </Link>
            )}
            {!user && (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openAuth("signup");
                }}
                className="mt-2 rounded-xl bg-pitch-600 px-3 py-2.5 text-sm font-semibold text-white"
              >
                Create Fan Account
              </button>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
