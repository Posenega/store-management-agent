import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
// The sample accounts are only shown while the app runs on the mock API.
// Remove this import, and the box that uses it, when the real backend is connected.
import { SAMPLE_ACCOUNTS } from "../api/mock/fixtures";
import { useAuth } from "../auth/AuthContext";
import { TextField } from "../components/form/Field";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { APP_NAME, USING_MOCK_API } from "../config";

const SAMPLE_PASSWORD = "sample-password";

export function SignInPage() {
  const { session, ready, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && session) return <Navigate to={from} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) return setError("Enter your email and password.");
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      navigate(from, { replace: true });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We could not sign you in. Try again.");
    } finally {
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

      {USING_MOCK_API && (
        <Card className="flex flex-col gap-3 border-dashed p-4">
          <p className="text-sm font-medium">Sample accounts</p>
          <p className="text-sm text-muted">This is sample data, so pick an account to fill in the form.</p>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_ACCOUNTS.map((account) => (
              <Button
                key={account.email}
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEmail(account.email);
                  setPassword(SAMPLE_PASSWORD);
                  setError(null);
                }}
              >
                {account.label}
              </Button>
            ))}
          </div>
        </Card>
      )}
    </main>
  );
}
