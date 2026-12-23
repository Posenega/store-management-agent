import type { AgentRun } from "../../types/domain";
import { Alert } from "../ui/Alert";
import { Card } from "../ui/Card";

/** What was done in Odoo, and first what the client should look into there. */
export function OdooResult({ run }: { run: Pick<AgentRun, "note" | "warning"> }) {
  return (
    <>
      {run.warning && (
        <Alert tone="warning" title="Some variants are missing in Odoo">
          {run.warning}
        </Alert>
      )}
      {run.note && (
        <Card className="p-5">
          <h2 className="font-semibold">In Odoo</h2>
          <p className="mt-1 text-sm text-muted">{run.note}</p>
        </Card>
      )}
    </>
  );
}
