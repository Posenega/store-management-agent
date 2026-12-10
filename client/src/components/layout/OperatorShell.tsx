import { Outlet } from "react-router";
import { ShellFrame, type ShellNavItem } from "./ShellFrame";

const NAV: ShellNavItem[] = [
  { to: "/operator/stores", label: "Stores" },
  { to: "/operator/live", label: "Live" },
  { to: "/operator/agents", label: "Agents" },
  { to: "/operator/runs", label: "Runs" },
  { to: "/operator/costs", label: "Costs" },
];

/** The operator's frame. Clients never reach it. */
export function OperatorShell() {
  return (
    <ShellFrame subtitle="Operator view, all stores" nav={NAV} navLabel="Operator">
      <Outlet />
    </ShellFrame>
  );
}
