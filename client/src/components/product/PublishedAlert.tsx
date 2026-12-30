import type { ApiInfo } from "../../types/domain";
import { Alert } from "../ui/Alert";

/**
 * What the end of the road means for this product. While the last steps are
 * simulated it says so, instead of saying the product is on the website.
 */
export function PublishedAlert({ info, odooNote, websiteNote }: { info: ApiInfo | null; odooNote: string | null; websiteNote: string | null }) {
  if (!info) return null;
  // The notes are from the runs themselves, so they hold for a product made before Odoo or the website was switched on.
  const inOdoo = info.data === "server" && info.liveAgents.includes("catalog") && !/^simulated/i.test(odooNote ?? "");
  const onWebsite = info.data === "server" && info.liveAgents.includes("publisher") && websiteNote !== null && !/^simulated/i.test(websiteNote);
  if (inOdoo && onWebsite) {
    return (
      <Alert tone="success" title="This product is live on your website">
        It is in Odoo and published in your shop.
      </Alert>
    );
  }
  if (inOdoo) {
    return (
      <Alert tone="warning" title="This product is in Odoo, but not on your website">
        Publishing to the website was simulated, so we did not change your shop.
      </Alert>
    );
  }
  return (
    <Alert tone="warning" title="This was a trial run">
      Nothing was added to Odoo or to your website. Those steps are still simulated.
    </Alert>
  );
}
