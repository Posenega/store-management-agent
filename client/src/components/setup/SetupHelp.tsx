import { useState } from "react";
import { api } from "../../api";
import type { Store } from "../../types/domain";
import { ChangeRequestModal } from "../product/ChangeRequestModal";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";

/** Lets a client hand the connecting over to us instead of finding the keys themselves. */
export function SetupHelp({ store, onStore }: { store: Store; onStore: (store: Store) => void }) {
  const [open, setOpen] = useState(false);

  if (store.setupHelpRequested) {
    return (
      <Alert tone="info" title="We will set this up for you">
        We have your request and will contact you to connect your systems. You do not need to do anything else here.
      </Alert>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-canvas px-4 py-3">
        <p className="max-w-[48ch] text-muted">Not sure where to find these details? We can connect your systems for you.</p>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Set it up for me
        </Button>
      </div>
      <ChangeRequestModal
        open={open}
        title="Ask us to set it up"
        fieldLabel="Anything we should know?"
        emptyMessage="Tell us how to reach you, or who manages your website."
        hint="For example: the best time to reach you, or who manages your website and Odoo."
        submitLabel="Send request"
        onClose={() => setOpen(false)}
        onSubmit={async (note) => onStore(await api.requestSetupHelp(note))}
      />
    </>
  );
}
