import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { ConnectionForm } from "../components/setup/ConnectionForm";
import { SetupHelp } from "../components/setup/SetupHelp";
import { StoreProfileForm } from "../components/setup/StoreProfileForm";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ErrorState, LoadingState } from "../components/ui/States";
import { APP_NAME } from "../config";
import { useAsync } from "../hooks/useAsync";
import { usePageTitle } from "../hooks/usePageTitle";
import { cx } from "../lib/format";
import type { Store } from "../types/domain";

const STEPS = ["Your store", "Connect Odoo", "Connect WooCommerce"] as const;

/** First-run setup: name the store, then connect the two systems or ask us to. */
export function SetupPage() {
  usePageTitle("Set up your store");
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const loaded = useAsync(useCallback(() => api.getStore(), []));
  const [store, setStore] = useState<Store | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  // Copy the store in once it has loaded. After that, this screen holds the newest copy itself.
  const loadedStore = loaded.status === "ready" ? loaded.data : null;
  useEffect(() => {
    if (loadedStore) setStore(loadedStore);
  }, [loadedStore]);

  if (loaded.status === "error") return <ErrorState message={loaded.message} onRetry={loaded.reload} />;
  if (!store) return <LoadingState />;
  if (store.setupComplete) return <Navigate to="/" replace />;

  const refresh = async () => setStore(await api.getStore());
  const odooDone = store.connections.odoo === "connected";
  const wooDone = store.connections.woocommerce === "connected";
  const canFinish = Boolean(store.name) && ((odooDone && wooDone) || store.setupHelpRequested);
  const done = [Boolean(store.name), odooDone, wooDone];

  const finish = async () => {
    setFinishing(true);
    setError(null);
    try {
      await api.completeSetup();
      navigate("/", { replace: true });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Setup could not be finished. Try again.");
      setFinishing(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <header className="flex items-center justify-between gap-3">
        <span className="text-[17px] font-semibold tracking-tight">{APP_NAME}</span>
        <Button variant="ghost" size="sm" onClick={() => void signOut()}>
          Sign out
        </Button>
      </header>

      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Set up your store</h1>
        <p className="text-muted">Three short steps. After this you can upload your first product.</p>
      </div>

      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {STEPS.map((label, index) => (
          <li key={label}>
            <button
              type="button"
              aria-current={step === index ? "step" : undefined}
              onClick={() => setStep(index)}
              className={cx(
                "flex w-full items-center justify-between gap-2 rounded-control border px-3 py-2 text-left text-sm font-medium",
                step === index ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-surface hover:bg-canvas",
              )}
            >
              <span>
                {index + 1}. {label}
              </span>
              {done[index] && <Badge tone="ok">Done</Badge>}
            </button>
          </li>
        ))}
      </ol>

      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        {step === 0 && (
          <>
            <h2 className="text-lg font-semibold">Your store</h2>
            <StoreProfileForm
              store={store}
              submitLabel="Save and continue"
              onSaved={(saved) => {
                setStore(saved);
                setStep(1);
              }}
            />
          </>
        )}
        {step === 1 && (
          <>
            <div>
              <h2 className="text-lg font-semibold">Connect Odoo</h2>
              <p className="text-muted">Odoo is where your products, prices and stock are kept. We add each product there once you have confirmed it.</p>
            </div>
            {odooDone ? (
              <Alert tone="success" action={<Button onClick={() => setStep(2)}>Continue</Button>}>
                Odoo is connected.
              </Alert>
            ) : (
              <ConnectionForm system="odoo" onConnected={() => void refresh()} />
            )}
          </>
        )}
        {step === 2 && (
          <>
            <div>
              <h2 className="text-lg font-semibold">Connect WooCommerce</h2>
              <p className="text-muted">WooCommerce is your website's shop. We fill in each product page there and publish it.</p>
            </div>
            {wooDone ? <Alert tone="success">WooCommerce is connected.</Alert> : <ConnectionForm system="woocommerce" onConnected={() => void refresh()} />}
          </>
        )}
      </Card>

      {step > 0 && !(odooDone && wooDone) && <SetupHelp store={store} onStore={setStore} />}

      <div className="flex flex-col gap-3 border-t border-line pt-5">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[46ch] text-sm text-muted">
            {canFinish
              ? store.setupHelpRequested && !(odooDone && wooDone)
                ? "You can start uploading now. Products are published once your systems are connected."
                : "Everything is ready."
              : "To finish, name your store and connect both systems, or ask us to set them up."}
          </p>
          <Button onClick={finish} disabled={!canFinish || finishing}>
            {finishing ? "Finishing" : "Finish setup"}
          </Button>
        </div>
      </div>
    </main>
  );
}
