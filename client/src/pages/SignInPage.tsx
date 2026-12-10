import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { HOME, useAuth } from "../auth/AuthContext";
import { TextField } from "../components/form/Field";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { APP_NAME } from "../config";
import { useApiInfo } from "../hooks/useApiInfo";
import { usePageTitle } from "../hooks/usePageTitle";

export function SignInPage() {
  usePageTitle("Sign in");
  const { session, ready, signIn } = useAuth();
  const location = useLocation();
  // Sample accounts exist only on sample data, or on a server started for trying things out.
  const info = useApiInfo();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Already signed in: go back to where they were headed, or to their home screen.
  if (ready && session) return <Navigate to={from ?? HOME[session.role]} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) return setError("Enter your email and password.");
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      // The redirect above takes over once the session is set.
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We could not sign you in. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-5 px-4 py-10">
      <div className="flex flex-col gap-1">
        <span className="text-[17px] font-semibold tracking-tight">{APP_NAME}</span>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      </div>

      <Card className="p-5">
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(e) => (setEmail(e.target.value), setError(null))} />
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => (setPassword(e.target.value), setError(null))}
          />
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" disabled={busy}>
            {busy ? "Signing in" : "Sign in"}
          </Button>
        </form>
      </Card>

      <p className="text-sm text-muted">Accounts are created by invitation. If you do not have one yet, ask us and we will send you a link.</p>

      {info && info.sampleAccounts.length > 0 && (
        <Card className="flex flex-col gap-3 border-dashed p-4">
          <h2 className="text-sm font-medium">Sample accounts</h2>
          <p className="text-sm text-muted">{info.data === "mock" ? "This is sample data, so pick an account to fill in the form." : "This server was started with sample accounts. Pick one to fill in the form."}</p>
          <div className="flex flex-wrap gap-2">
            {info.sampleAccounts.map((account) => (
              <Button
                key={account.email}
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEmail(account.email);
                  setPassword(account.password);
                  setError(null);
                }}
              >
                {account.label}
              </Button>
            ))}
          </div>
          {info.sampleInviteToken && (
            <p className="text-sm text-muted">
              Or{" "}
              <Link to={`/invite/${info.sampleInviteToken}`} className="font-medium text-brand-700 underline">
                open a sample invitation
              </Link>{" "}
              to see how a new client sets their password.
            </p>
          )}
        </Card>
      )}
    </main>
  );
}
