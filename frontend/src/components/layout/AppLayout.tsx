import clsx from "clsx";
import {
  BarChart3,
  ClipboardCheck,
  Database,
  GitCompareArrows,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Settings,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";

import type { UserRole } from "@/api/types";
import { useAuth } from "@/auth/AuthContext";
import { Badge } from "@/components/ui/Badge";
import { hasRole } from "@/lib/roles";

import { ThemeToggle } from "./ThemeToggle";

const NAV: { to: string; label: string; icon: typeof Inbox; minimum: UserRole; end?: boolean }[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, minimum: "evaluator", end: true },
  { to: "/queue", label: "My tasks", icon: Inbox, minimum: "evaluator" },
  { to: "/history", label: "History", icon: History, minimum: "evaluator" },
  { to: "/tasks", label: "Task management", icon: ListChecks, minimum: "reviewer" },
  { to: "/datasets", label: "Datasets", icon: Database, minimum: "reviewer" },
  { to: "/disagreements", label: "Disagreements", icon: GitCompareArrows, minimum: "reviewer" },
  { to: "/analytics", label: "Analytics", icon: BarChart3, minimum: "reviewer" },
  { to: "/settings", label: "Settings", icon: Settings, minimum: "evaluator" },
];

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {NAV.filter((item) => hasRole(user?.role, item.minimum)).map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            clsx(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
            )
          }
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2 px-3">
      <span className="grid size-8 place-items-center rounded-lg bg-indigo-600 text-white">
        <ClipboardCheck className="size-4" aria-hidden />
      </span>
      <span className="text-sm leading-tight font-semibold">
        AI Evaluation
        <br />
        <span className="font-normal text-slate-500 dark:text-slate-400">Platform</span>
      </span>
    </div>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMobileOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="hidden border-r border-slate-200 bg-white py-5 md:flex md:flex-col md:gap-6 dark:border-slate-800 dark:bg-slate-900">
        <Brand />
        <div className="px-3">
          <Navigation />
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="relative flex h-full w-64 flex-col gap-6 bg-white py-5 dark:bg-slate-900">
            <div className="flex items-center justify-between pr-3">
              <Brand />
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded-md p-1">
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <div className="px-3">
              <Navigation onNavigate={() => setMobileOpen(false)} />
            </div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:px-6 dark:border-slate-800 dark:bg-slate-900/90">
          <button type="button" className="rounded-md p-1.5 md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="size-5" aria-hidden />
          </button>
          <div className="flex-1" />
          <ThemeToggle />
          {user && (
            <div className="flex items-center gap-2 border-l border-slate-200 pl-3 dark:border-slate-800">
              <div className="hidden text-right sm:block">
                <p className="text-sm leading-tight font-medium">{user.full_name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
              </div>
              <Badge tone="accent">{user.role}</Badge>
              <button
                type="button"
                onClick={logout}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <LogOut className="size-4" aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          )}
        </header>
        <main id="main" className="flex-1 px-4 py-6 md:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
