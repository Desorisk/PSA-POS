"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api, clearToken, getToken } from "../lib/api";
import type { AuthUser } from "../lib/types";
import { Loader2 } from "lucide-react";

type AuthContextValue = {
  user: AuthUser;
  logout: () => void;
};
const AuthContext = createContext<AuthContextValue>({ user: { username: "admin", full_name: "Administrator", role: "super_admin" }, logout: () => {} });

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthGuard({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);

  const logout = useCallback(() => {
    clearToken();
    window.location.href = "/login";
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      window.location.replace("/login");
      return;
    }
    api<AuthUser>("/api/v1/auth/me")
      .then((me) => setUser(me))
      .catch(() => {
        clearToken();
        window.location.replace("/login");
      })
      .finally(() => setChecking(false));
  }, []);

  if (checking || !user) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm text-slate-500"><Loader2 size={19} className="animate-spin text-emerald-600" />Verifying your session…</div>
      </main>
    );
  }
  return <AuthContext.Provider value={{ user, logout }}>{children}</AuthContext.Provider>;
}
