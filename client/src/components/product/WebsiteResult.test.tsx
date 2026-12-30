// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { WebsiteResult } from "./WebsiteResult";

afterEach(cleanup);

it("says what was done on the website, what to check, and links to the page", () => {
  render(<WebsiteResult run={{ note: "Published on your website.", warning: "It has no photos." }} url="https://shop.test/product/bath-step/" />);
  expect(screen.getByText("Published on your website.")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("It has no photos.");
  expect(screen.getByRole("link").getAttribute("href")).toBe("https://shop.test/product/bath-step/");
});

it("has no link when nothing was really published, or when the address is not a web address", () => {
  const { rerender } = render(<WebsiteResult run={{ note: "Simulated: nothing was changed on your website.", warning: null }} url={null} />);
  expect(screen.queryByRole("link")).toBeNull();
  rerender(<WebsiteResult run={{ note: "Published.", warning: null }} url="javascript:alert(1)" />);
  expect(screen.queryByRole("link")).toBeNull();
});
