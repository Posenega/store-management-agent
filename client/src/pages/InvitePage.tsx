import { useCallback, useState, type FormEvent } from "react";
import { Link, Navigate, useParams } from "react-router";
import { api } from "../api";
import { HOME, useAuth } from "../auth/AuthContext";
import { TextField } from "../components/form/Field";
import { Alert } from "../components/ui/Alert";
import { Button, ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LoadingState } from "../components/ui/States";
import { APP_NAME } from "../config";
import { useAsync } from "../hooks/useAsync";
import { usePageTitle } from "../hooks/usePageTitle";

const MIN_LENGTH = 8;

/** Where a new client lands from their invitation link, to choose a password. */
export function InvitePage() {
  usePageTitle("Set your password");
  const { token = "" } = useParams();
  const { session, acceptInvite } = useAuth();
  const invite = useAsync(useCallback(() => api.getInvite(token), [token]));

  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<{ password?: string; again?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  // Once the password is set the client is signed in, and setup starts.
  if (session) return <Navigate to={HOME[session.role]} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (password.length < MIN_LENGTH) found.password = `Use at least ${MIN_LENGTH} characters.`;
    if (again !== password) found.again = "The two passwords do not match.";
    setErrors(found);
    if (found.password || found.again) return;
    setBusy(true);
    try {
      await acceptInvite(token, password);
    } catch (failure) {
      setErrors({ form: failure instanceof Error ? failure.message : "Your password could not be saved. Try again." });
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-5 px-4 py-10">
      <div className="flex flex-col gap-1">
        <span className="text-[17px] font-semibold tracking-tight">{APP_NAME}</span>
        <h1 className="text-2xl font-semibold tracking-tight">Set your password</h1>
      </div>

      {invite.status === "loading" && <LoadingState label="Checking your invitation" />}

      {invite.status === "error" && (
        <Card className="flex flex-col gap-4 p-5">
          <Alert tone="error" title="This invitation cannot be used">
            {invite.message}
          </Alert>
          <ButtonLink to="/sign-in" variant="secondary" className="self-start">
            Go to sign in
          </ButtonLink>
        </Card>
      )}

      {invite.status === "ready" && (
        <>
          <p className="text-muted">
            You have been invited to {APP_NAME} as <strong className="font-medium text-ink">{invite.data.email}</strong>. Choose a password to get started.
          </p>
          <Card className="p-5">
            <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
              {/* Lets password managers save the new password against the right email. */}
              <input type="email" autoComplete="username" value={invite.data.email} readOnly hidden />
              <TextField
                label="Password"
                type="password"
                autoComplete="new-password"
                hint={`At least ${MIN_LENGTH} characters.`}
                error={errors.password}
                value={password}
                onChange={(e) => (setPassword(e.target.value), setErrors({}))}
              />
              <TextField
                label="Password again"
                type="password"
                autoComplete="new-password"
                error={errors.again}
                value={again}
                onChange={(e) => (setAgain(e.target.value), setErrors({}))}
              />
              {errors.form && <Alert tone="error">{errors.form}</Alert>}
              <Button type="submit" disabled={busy}>
                {busy ? "Saving" : "Set password and continue"}
              </Button>
            </form>
          </Card>
          <p className="text-sm text-muted">
            Already set a password?{" "}
            <Link to="/sign-in" className="font-medium text-brand-700 underline">
              Sign in
            </Link>
          </p>
        </>
      )}
    </main>
  );
}
