import { Navigate, Outlet, useLocation } from "react-router";

import type { UserRole } from "@/api/types";
import { LoadingState } from "@/components/ui/States";
import { hasRole } from "@/lib/roles";

import { useAuth } from "./AuthContext";

export function RequireAuth() {
  const { status, signedOut } = useAuth();
  const location = useLocation();
  if (status === "loading") return <LoadingState label="Signing you in…" fullPage />;
  // After an expired session, come back to the same page; after "Sign out", start fresh.
  if (status === "anonymous")
    return <Navigate to="/login" replace state={signedOut ? undefined : { from: location }} />;
  return <Outlet />;
}

export function RequireRole({ minimum }: { minimum: UserRole }) {
  const { user } = useAuth();
  if (!hasRole(user?.role, minimum)) return <Navigate to="/" replace />;
  return <Outlet />;
}
