// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiInfo } from "../../types/domain";
import { PublishedAlert } from "./PublishedAlert";

afterEach(cleanup);

const shown = (liveAgents: string[], odooNote: string | null, data = "server", websiteNote: string | null = "Simulated: nothing was changed on your website.") => {
  cleanup();
  render(<PublishedAlert info={{ data, agents: "partly", liveAgents } as unknown as ApiInfo} odooNote={odooNote} websiteNote={websiteNote} />);
  return screen.getByRole("status").textContent;
};

describe("what a finished product says", () => {
  it("never claims a step that was simulated", () => {
    expect(shown(["intake", "content"], "Simulated: nothing was written to Odoo.")).toMatch(/^This was a trial run.*Nothing was added to Odoo or to your website/);
    expect(shown([], null, "mock")).toMatch(/trial run/);
    expect(shown(["catalog"], "Created in Odoo as NFC-PLO-002.")).toMatch(/^This product is in Odoo, but not on your website/);
    // Made before Odoo was switched on.
    expect(shown(["catalog"], "Simulated: nothing was written to Odoo.")).toMatch(/trial run/);
    expect(shown(["catalog", "publisher"], "Created in Odoo as NFC-PLO-002.", "server", "Published on your website.")).toMatch(/^This product is live on your website/);
    // Finished before the website was switched on.
    expect(shown(["catalog", "publisher"], "Created in Odoo as NFC-PLO-002.")).toMatch(/^This product is in Odoo, but not on your website/);
    expect(shown(["catalog", "publisher"], "Created in Odoo as NFC-PLO-002.", "server", null)).toMatch(/not on your website/);
  });
});
