import { useState, type FormEvent } from "react";
import { api } from "../../api";
import type { ConnectedSystem, ConnectionInput, ConnectionResult } from "../../types/domain";
import { TextField } from "../form/Field";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";

interface FieldSpec {
  key: string;
  label: string;
  hint?: string;
  placeholder?: string;
  secret?: boolean;
  /** May be left empty. An empty optional field is not sent. */
  optional?: boolean;
}

const SPEC: Record<ConnectedSystem, { name: string; fields: FieldSpec[]; where: string[] }> = {
  odoo: {
    name: "Odoo",
    fields: [
      { key: "address", label: "Your Odoo address", placeholder: "https://your-store.odoo.com" },
      { key: "database", label: "Database name", hint: "Usually the first part of your Odoo address: for your-store.odoo.com it is your-store." },
      { key: "apiKey", label: "API key", secret: true },
      { key: "login", label: "Login email (older Odoo only)", hint: "Leave empty for Odoo 19 or later. Odoo 18 and older also need the email you sign in to Odoo with. If it is needed, the test will say so.", optional: true },
    ],
    where: [
      "In Odoo, open the menu under your name and choose My Profile.",
      "Open the Account Security tab.",
      "Choose New API Key, give it a name such as Store Agent, and copy the key it shows you.",
    ],
  },
  woocommerce: {
    name: "WooCommerce",
    fields: [
      { key: "address", label: "Your website address", placeholder: "https://your-store.com" },
      { key: "consumerKey", label: "Consumer key", secret: true },
      { key: "consumerSecret", label: "Consumer secret", secret: true },
      { key: "wpUser", label: "WordPress username", hint: "The user the application password belongs to: an Administrator or a Shop manager." },
      { key: "wpPassword", label: "WordPress application password", hint: "Not the password you sign in with. We use it to write the page and add the photos.", secret: true },
    ],
    where: [
      "In your website's admin, go to WooCommerce, then Settings, then Advanced, then REST API.",
      "Choose Add key. Set Permissions to Read/Write.",
      "Choose Generate API key and copy the consumer key and the consumer secret. The secret is only shown once.",
      "Then go to Users, then Profile, and find Application Passwords near the bottom.",
      "Type a name such as Store Agent, choose Add Application Password, and copy the password it shows you.",
    ],
  },
};

/** The form for connecting one system. It tests the details and only saves them if they work. */
export function ConnectionForm({ system, onConnected }: { system: ConnectedSystem; onConnected: () => void }) {
  const spec = SPEC[system];
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(spec.fields.map((field) => [field.key, ""])));
  const [missing, setMissing] = useState<string[]>([]);
  const [result, setResult] = useState<ConnectionResult | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const empty = spec.fields.filter((field) => !field.optional && !values[field.key].trim()).map((field) => field.key);
    setMissing(empty);
    if (empty.length) return;
    setBusy(true);
    setResult(null);
    try {
      const filled = Object.fromEntries(spec.fields.filter((field) => !field.optional || values[field.key].trim()).map((field) => [field.key, values[field.key]]));
      const input = { system, values: filled } as unknown as ConnectionInput;
      const outcome = await api.connect(input);
      setResult(outcome);
      if (outcome.ok) onConnected();
    } catch (failure) {
      setResult({ ok: false, message: failure instanceof Error ? failure.message : "We could not test the connection. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <details className="rounded-control border border-line bg-canvas px-4 py-3">
        <summary className="cursor-pointer font-medium">Where do I find these?</summary>
        <ol className="flex list-decimal flex-col gap-1 pl-5 pt-2 text-muted">
          {spec.where.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </details>

      {spec.fields.map((field) => (
        <TextField
          key={field.key}
          label={field.label}
          hint={field.hint}
          placeholder={field.placeholder}
          type={field.secret ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          error={missing.includes(field.key) ? "This is needed to connect." : null}
          value={values[field.key]}
          onChange={(event) => {
            setValues((previous) => ({ ...previous, [field.key]: event.target.value }));
            setMissing((previous) => previous.filter((key) => key !== field.key));
            setResult(null);
          }}
        />
      ))}

      {result && <Alert tone={result.ok ? "success" : "error"}>{result.message}</Alert>}

      <Button type="submit" className="self-start" disabled={busy}>
        {busy ? "Testing the connection" : `Test and connect ${spec.name}`}
      </Button>
      <p className="text-sm text-muted">We test these details first. They are stored encrypted and are never shown again.</p>
    </form>
  );
}
