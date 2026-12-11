import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { api, SIGNED_OUT_EVENT } from "../api";
import { LoadingState } from "../components/ui/States";
import type { Role, Session } from "../types/domain";

interface AuthValue {
  session: Session | null;
  /** False until we know whether someone is signed in. */
  ready: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  /** Sets a new client's password from their invitation and signs them in. */
  acceptInvite: (token: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Where each kind of account lands after signing in. */
export const HOME: Record<Role, string> = { client: "/", operator: "/operator/stores" };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.getSession().then(
      (found) => {
        if (cancelled) return;
        setSession(found);
        setReady(true);
      },
      () => {
        if (!cancelled) setReady(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // A sign-in that has expired on the server ends here too, which sends the person to the sign-in screen.
  useEffect(() => {
    const ended = () => setSession(null);
    window.addEventListener(SIGNED_OUT_EVENT, ended);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, ended);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setSession(await api.signIn(email, password));
  }, []);

  const acceptInvite = useCallback(async (token: string, password: string) => {
    setSession(await api.acceptInvite(token, password));
  }, []);

  const signOut = useCallback(async () => {
    await api.signOut();
    setSession(null);
  }, []);

  const value = useMemo(() => ({ session, ready, signIn, acceptInvite, signOut }), [session, ready, signIn, acceptInvite, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

/** Wraps every screen that needs someone signed in. Anyone else is sent to sign in. */
export function RequireAuth() {
  const { session, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <LoadingState />;
  if (!session) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Keeps clients out of the operator's screens, and sends the operator to their own. */
export function RequireRole({ role }: { role: Role }) {
  const { session } = useAuth();
  if (!session) return null;
  if (session.role !== role) return <Navigate to={HOME[session.role]} replace />;
  return <Outlet />;
}
