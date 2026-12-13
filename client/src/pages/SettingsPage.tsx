import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { AiModelForm } from "../components/setup/AiModelForm";
import { ConnectionForm } from "../components/setup/ConnectionForm";
import { SetupHelp } from "../components/setup/SetupHelp";
import { StoreProfileForm } from "../components/setup/StoreProfileForm";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { ErrorState, LoadingState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import type { Tone } from "../lib/status";
import type { ConnectedSystem, ConnectionState, Store } from "../types/domain";

const STATE: Record<ConnectionState, { label: string; tone: Tone }> = {
  connected: { label: "Connected", tone: "ok" },
  "not-connected": { label: "Not connected", tone: "neutral" },
  error: { label: "Not working", tone: "bad" },
};

const SYSTEMS: { system: ConnectedSystem; name: string; purpose: string }[] = [
  { system: "odoo", name: "Odoo", purpose: "Where your products, prices and stock are kept." },
  { system: "woocommerce", name: "WooCommerce", purpose: "Your website's shop, where product pages are published." },
];

export function SettingsPage() {
  const loaded = useAsync(useCallback(() => api.getStore(), []));
  const [store, setStore] = useState<Store | null>(null);
  const [editing, setEditing] = useState<ConnectedSystem | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  // Copy the store in once it has loaded. After that, this screen holds the newest copy itself.
  const loadedStore = loaded.status === "ready" ? loaded.data : null;
  useEffect(() => {
    if (loadedStore) setStore(loadedStore);
  }, [loadedStore]);

  if (loaded.status === "error") return <ErrorState message={loaded.message} onRetry={loaded.reload} />;
  if (!store) return <LoadingState />;

  const allConnected = SYSTEMS.every(({ system }) => store.connections[system] === "connected");

  return (
    <>
      <PageHeader title="Settings" hint="Your store's details, the systems we publish to, and the AI model your agents use." />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Connections</h2>
        {SYSTEMS.map(({ system, name, purpose }) => {
          const state = STATE[store.connections[system]];
          const open = editing === system;
          return (
            <Card key={system} className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{name}</h3>
                    <Badge tone={state.tone}>{state.label}</Badge>
                  </div>
                  <p className="text-sm text-muted">{purpose}</p>
                </div>
                <Button variant="secondary" size="sm" aria-expanded={open} onClick={() => setEditing(open ? null : system)}>
                  {open ? "Close" : store.connections[system] === "connected" ? "Change details" : "Connect"}
                </Button>
              </div>
              {open && (
                <ConnectionForm
                  system={system}
                  onConnected={async () => {
                    setStore(await api.getStore());
                    setEditing(null);
                  }}
                />
              )}
            </Card>
          );
        })}
        {!allConnected && <SetupHelp store={store} onStore={setStore} />}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">AI model</h2>
        <Card className="p-5">
          <AiModelForm store={store} onSaved={setStore} />
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Your store</h2>
        <Card className="flex flex-col gap-3 p-5">
          <StoreProfileForm
            store={store}
            submitLabel="Save"
            onSaved={(saved) => {
              setStore(saved);
              setProfileSaved(true);
            }}
          />
          {profileSaved && (
            <p role="status" className="text-sm text-ok-700">
              Saved.
            </p>
          )}
        </Card>
      </section>
    </>
  );
}
