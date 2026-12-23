import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "../../api";
import { useApiInfo } from "../../hooks/useApiInfo";
import { formatDate } from "../../lib/format";
import type { AiProviderId, StoreInvite, StoreSummary } from "../../types/domain";
import { SelectField, TextField } from "../form/Field";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

const message = (failure: unknown, fallback: string) => (failure instanceof Error ? failure.message : fallback);

/** Reads a monthly cap the operator typed. Null when it is not a whole number, zero or more. */
function readCap(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,6}$/.test(value)) return null;
  return Number(value);
}

/**
 * The invitation link, shown once. The server keeps only a fingerprint of it,
 * so a lost link cannot be shown again, only replaced.
 */
function InviteLink({ invite }: { invite: StoreInvite }) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<"no" | "yes" | "select">("no");
  const onSampleData = useApiInfo()?.data === "mock";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.inviteLink);
      setCopied("yes");
    } catch {
      // The browser refused. Select the link so it can be copied by hand.
      field.current?.select();
      setCopied("select");
    }
  };

  return (
    <div className="flex flex-col gap-4 text-ink">
      <p className="text-muted">
        Send this link to <strong className="font-semibold text-ink">{invite.email}</strong>. It lets them choose a password and then set up their store.
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          Invitation link
        </label>
        <div className="flex gap-2">
          <input
            id={id}
            ref={field}
            readOnly
            value={invite.inviteLink}
            onFocus={(event) => event.target.select()}
            className="h-10 min-w-0 flex-1 rounded-control border border-line-strong bg-canvas px-3 font-mono text-sm text-ink"
          />
          <Button onClick={copy}>{copied === "yes" ? "Copied" : "Copy link"}</Button>
        </div>
        <p role="status" className="text-sm text-muted">
          {copied === "yes" && "The link is copied. Paste it into a message to your client."}
          {copied === "select" && "The link is selected. Copy it with Ctrl+C, or Cmd+C on a Mac."}
        </p>
      </div>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
        <li>It works once, and until {formatDate(invite.expiresAt)}.</li>
        <li>This is the only time it is shown. If it gets lost, use New link next to the store.</li>
        <li>Anyone who has the link can set the password, so send it only to your client.</li>
      </ul>
      {onSampleData && <Alert tone="info">Sample data: this link stops working as soon as the page is reloaded, so it cannot be opened in another tab.</Alert>}
    </div>
  );
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Called when something was saved, so the list can be read again. */
  onChanged: () => void;
}

/** Adds a client: their email, their plan, and then the link to send them. */
export function AddClientDialog({ open, onClose, onChanged }: DialogProps) {
  const [email, setEmail] = useState("");
  const [storeName, setStoreName] = useState("");
  const [planName, setPlanName] = useState("Starter");
  const [cap, setCap] = useState("30");
  const [errors, setErrors] = useState<{ email?: string; planName?: string; cap?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<StoreInvite | null>(null);
  const formId = useId();

  useEffect(() => {
    if (!open) return;
    setEmail("");
    setStoreName("");
    setPlanName("Starter");
    setCap("30");
    setErrors({});
    setFailure(null);
    setInvite(null);
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const productsPerMonth = readCap(cap);
    const found = {
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? undefined : "Enter the client's email address.",
      planName: planName.trim() ? undefined : "Give the plan a name.",
      cap: productsPerMonth === null ? "Enter a whole number, zero or more." : undefined,
    };
    setErrors(found);
    setFailure(null);
    if (found.email || found.planName || productsPerMonth === null) return;
    setBusy(true);
    try {
      setInvite(await api.operator.addStore({ email: email.trim(), storeName: storeName.trim(), planName: planName.trim(), productsPerMonth }));
      onChanged();
    } catch (problem) {
      setFailure(message(problem, "The client could not be added. Try again."));
    } finally {
      setBusy(false);
    }
  };

  if (invite) {
    return (
      <Modal open={open} title="Client added" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
        <InviteLink invite={invite} />
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      title="Add a client"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {busy ? "Adding" : "Add client"}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4 text-ink" onSubmit={submit} noValidate>
        <TextField
          label="Client's email"
          hint="They sign in with this address. You get a link to send them: nothing is emailed for you."
          type="email"
          autoComplete="off"
          value={email}
          error={errors.email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextField label="Store name (optional)" hint="Leave empty to let the client name their store during setup." value={storeName} maxLength={120} onChange={(event) => setStoreName(event.target.value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Plan name" value={planName} maxLength={60} error={errors.planName} onChange={(event) => setPlanName(event.target.value)} />
          <TextField label="Products per month" hint="The most they can start in a month." inputMode="numeric" value={cap} error={errors.cap} onChange={(event) => setCap(event.target.value)} />
        </div>
        {failure && <Alert tone="error">{failure}</Alert>}
      </form>
    </Modal>
  );
}

/** Replaces the invitation of a client who has not joined yet. */
export function NewLinkDialog({ store, onClose, onChanged }: Omit<DialogProps, "open"> & { store: StoreSummary | null }) {
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<StoreInvite | null>(null);
  // Keeps the text in place while the dialog closes.
  const [shown, setShown] = useState<StoreSummary | null>(store);

  useEffect(() => {
    if (!store) return;
    setShown(store);
    setFailure(null);
    setInvite(null);
    // Only when a store is picked: the list refreshes every few seconds, and that must not take the link off the screen.
  }, [store?.tenantId]);

  const make = async () => {
    if (!shown) return;
    setBusy(true);
    setFailure(null);
    try {
      setInvite(await api.operator.newInvite(shown.tenantId));
      onChanged();
    } catch (problem) {
      setFailure(message(problem, "A new link could not be made. Try again."));
    } finally {
      setBusy(false);
    }
  };

  if (invite) {
    return (
      <Modal open={store !== null} title="New invitation link" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
        <InviteLink invite={invite} />
      </Modal>
    );
  }

  return (
    <Modal
      open={store !== null}
      title="Make a new invitation link?"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={make} disabled={busy}>
            {busy ? "Making the link" : "Make new link"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p>
          For <strong className="font-semibold text-ink">{shown?.owner.email ?? "this client"}</strong>
          {shown && shown.name !== "Unnamed store" ? ` (${shown.name})` : ""}. Any link you sent them before stops working.
        </p>
        {failure && <Alert tone="error">{failure}</Alert>}
      </div>
    </Modal>
  );
}

/** Changes what the operator sets for a store: its plan and monthly cap, whose house rules it follows and, where there is a choice, its AI model. */
export function StoreSettingsDialog({ store, onClose, onChanged }: Omit<DialogProps, "open"> & { store: StoreSummary | null }) {
  const [planName, setPlanName] = useState("");
  const [cap, setCap] = useState("");
  // The empty value stands for "no pick": the store uses the default.
  const [model, setModel] = useState<AiProviderId | "">("");
  // The empty value stands for the general rules.
  const [profile, setProfile] = useState("");
  const [errors, setErrors] = useState<{ planName?: string; cap?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<StoreSummary | null>(store);
  const formId = useId();

  useEffect(() => {
    if (!store) return;
    setShown(store);
    setPlanName(store.plan.planName);
    setCap(String(store.plan.productsPerMonth));
    setModel(store.ai.choice ?? "");
    setProfile(store.profile.using ?? "");
    setErrors({});
    setFailure(null);
    // Only when a store is picked: the list refreshes every few seconds and must not reset what is being typed.
  }, [store?.tenantId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!shown) return;
    const productsPerMonth = readCap(cap);
    const found = {
      planName: planName.trim() ? undefined : "Give the plan a name.",
      cap: productsPerMonth === null ? "Enter a whole number, zero or more." : undefined,
    };
    setErrors(found);
    setFailure(null);
    if (found.planName || productsPerMonth === null) return;
    setBusy(true);
    try {
      await api.operator.updatePlan(shown.tenantId, { planName: planName.trim(), productsPerMonth });
      if ((model || null) !== shown.ai.choice) await api.operator.setAiProvider(shown.tenantId, model || null);
      if ((profile || null) !== shown.profile.using) await api.operator.setProfile(shown.tenantId, profile || null);
      onChanged();
      onClose();
    } catch (problem) {
      setFailure(message(problem, "These settings could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const used = shown?.plan.productsUsed ?? 0;
  const typed = readCap(cap);

  return (
    <Modal
      open={store !== null}
      title={`Store settings${shown ? `: ${shown.name}` : ""}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {busy ? "Saving" : "Save"}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4 text-ink" onSubmit={submit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Plan name" value={planName} maxLength={60} error={errors.planName} onChange={(event) => setPlanName(event.target.value)} />
          <TextField label="Products per month" inputMode="numeric" value={cap} error={errors.cap} onChange={(event) => setCap(event.target.value)} />
        </div>
        {shown && (
          <SelectField
            label="House rules"
            hint="The voice, page layout, SKU letters and search endings the agents follow for this store. Pages already written stay as they are."
            value={profile}
            onChange={(event) => setProfile(event.target.value)}
          >
            <option value="">General rules</option>
            {shown.profile.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </SelectField>
        )}
        {shown && shown.ai.options.length > 0 && (
          <SelectField
            label="AI model"
            hint="The client can also change this in their own Settings. It applies to products started from now on."
            value={model}
            onChange={(event) => setModel(event.target.value as AiProviderId | "")}
          >
            <option value="">Default{shown.ai.choice === null && shown.ai.using ? ` (now ${shown.ai.using.label})` : ""}</option>
            {shown.ai.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </SelectField>
        )}
        <p className="text-sm text-muted">
          {used === 1 ? "1 product has" : `${used} products have`} been started this month.
          {typed !== null && typed <= used
            ? " With this cap the client cannot start a new product until next month. Products already under way carry on."
            : " The new cap applies straight away."}
        </p>
        {failure && <Alert tone="error">{failure}</Alert>}
      </form>
    </Modal>
  );
}
