import { useState, type FormEvent } from "react";
import { api } from "../../api";
import type { Store } from "../../types/domain";
import { TextField } from "../form/Field";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** The store's name, logo and SKU prefix. Used in first-run setup and in Settings. */
export function StoreProfileForm({ store, submitLabel, onSaved }: { store: Store; submitLabel: string; onSaved: (store: Store) => void }) {
  const [name, setName] = useState(store.name);
  const [logo, setLogo] = useState<File | null>(null);
  const [skuPrefix, setSkuPrefix] = useState(store.skuPrefix);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError("Enter your store's name.");
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.updateStoreProfile({ name, logo: logo ?? undefined, skuPrefix }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "This could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <TextField
        label="Store name"
        hint="Shown in this portal. It does not change anything on your website."
        value={name}
        onChange={(event) => (setName(event.target.value), setError(null))}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="store-logo" className="text-sm font-medium">
          Logo (optional)
        </label>
        <div className="flex flex-wrap items-center gap-3">
          {store.logoUrl && !logo && <img src={store.logoUrl} alt="Current logo" className="size-12 rounded-control border border-line object-contain" />}
          <input
            id="store-logo"
            type="file"
            accept={LOGO_TYPES.join(",")}
            className="text-sm file:mr-3 file:h-9 file:cursor-pointer file:rounded-control file:border file:border-line-strong file:bg-surface file:px-3 file:font-medium"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (file && !LOGO_TYPES.includes(file.type)) {
                event.target.value = "";
                setLogo(null);
                return setError("Use a PNG, JPG or WebP file for the logo.");
              }
              setLogo(file);
              setError(null);
            }}
          />
        </div>
        <p className="text-sm text-muted">Shown in this portal and kept with your brand details.</p>
      </div>
      <TextField
        label="SKU prefix (optional)"
        hint={`When a product's file gives no SKU, we give it one that starts with this, such as ${skuPrefix.trim() ? `${skuPrefix.trim().toUpperCase()}-` : ""}TSF-001. Letters and numbers, 8 at most.`}
        maxLength={8}
        autoCapitalize="characters"
        value={skuPrefix}
        onChange={(event) => (setSkuPrefix(event.target.value), setError(null))}
      />
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" className="self-start" disabled={busy}>
        {busy ? "Saving" : submitLabel}
      </Button>
    </form>
  );
}
