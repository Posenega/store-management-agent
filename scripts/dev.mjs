// Starts the server and the web app together, for work on your own machine.
//
//   npm run dev:full    The server keeps everything in memory, with sample
//                       accounts and simulated connections. Needs no database.
//   npm run dev:odoo    The same, but the sample store works with the test copy
//                       of Odoo in server/.env (ODOO_TEST_*), and confirmed
//                       products are REALLY created there. No other Odoo can be
//                       connected. The website stays simulated.
//   npm run dev:shop    As dev:odoo, and confirmed products are REALLY published
//                       on the test copy of a website in server/.env
//                       (WEBSITE_TEST_*). No other website can be connected.
//   npm run dev:mongo   The server uses MongoDB and the settings in server/.env.
//
// Stop both with Ctrl+C.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const mode = ["mongo", "odoo", "shop"].includes(process.argv[2]) ? process.argv[2] : "memory";
const root = fileURLToPath(new URL("..", import.meta.url));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const sample = { DATA_STORE: "memory", DEMO_ACCOUNTS: "true", STORAGE_DIR: "./.data/demo-files" };
const testOdoo = { ...sample, SIMULATE_CONNECTIONS: "false", DEMO_TEST_ODOO: "true", ODOO_WRITES: "true" };
// The website switch is always set here, so a value in server/.env cannot turn it on by surprise.
const serverEnv = {
  memory: { ...sample, SIMULATE_CONNECTIONS: "true", ODOO_WRITES: "false", WEBSITE_WRITES: "false" },
  odoo: { ...testOdoo, WEBSITE_WRITES: "false" },
  shop: { ...testOdoo, WEBSITE_WRITES: "true", DEMO_TEST_WEBSITE: "true" },
  mongo: { DATA_STORE: "mongo" },
}[mode];

const children = [
  spawn(npm, ["--prefix", "server", "run", "dev"], { cwd: root, stdio: "inherit", env: { ...process.env, ...serverEnv } }),
  // VITE_API_URL tells the web app to use the server instead of the in-browser mock.
  spawn(npm, ["--prefix", "client", "run", "dev"], { cwd: root, stdio: "inherit", env: { ...process.env, VITE_API_URL: "/api" } }),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500);
}
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
