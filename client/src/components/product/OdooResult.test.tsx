// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OdooResult } from "./OdooResult";

afterEach(cleanup);

describe("what was done in Odoo", () => {
  it("warns about missing variants only when there are any", () => {
    render(<OdooResult run={{ note: "Already in Odoo as NFC-CST-001.", warning: "We did not find 1 of them on this product in Odoo: Adult Hand." }} />);
    expect(screen.getByRole("status").textContent).toBe("Some variants are missing in OdooWe did not find 1 of them on this product in Odoo: Adult Hand.");
    expect(screen.getByText("Already in Odoo as NFC-CST-001.")).toBeTruthy();
    cleanup();
    render(<OdooResult run={{ note: "Created in Odoo as NFC-BST-001." }} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
