import type { AgentRun } from "../../types/domain";
import { Alert } from "../ui/Alert";
import { Card } from "../ui/Card";

/** What was done on the website, with a link to the page, and first what the client should look into there. */
export function WebsiteResult({ run, url }: { run: Pick<AgentRun, "note" | "warning">; url: string | null }) {
  return (
    <>
      {run.warning && (
        <Alert tone="warning" title="Check this on your website">
          {run.warning}
        </Alert>
      )}
      {run.note && (
        <Card className="p-5">
          <h2 className="font-semibold">On your website</h2>
          <p className="mt-1 text-sm text-muted">{run.note}</p>
          {url && /^https?:\/\//i.test(url) && (
            <a className="mt-3 inline-block font-medium text-brand-700 underline" href={url} target="_blank" rel="noreferrer">
              See the product on your website
            </a>
          )}
        </Card>
      )}
    </>
  );
}
