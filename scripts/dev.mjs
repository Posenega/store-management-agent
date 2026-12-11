// Starts the server and the web app together, for work on your own machine.
//
//   npm run dev:full    The server keeps everything in memory, with sample
//                       accounts and simulated connections. Needs no database.
//   npm run dev:mongo   The server uses MongoDB and the settings in server/.env.
//
// Stop both with Ctrl+C.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const mode = process.argv[2] === "mongo" ? "mongo" : "memory";
const root = fileURLToPath(new URL("..", import.meta.url));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const serverEnv =
  mode === "memory"
    ? { DATA_STORE: "memory", DEMO_ACCOUNTS: "true", SIMULATE_CONNECTIONS: "true", STORAGE_DIR: "./.data/demo-files" }
    : { DATA_STORE: "mongo" };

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
