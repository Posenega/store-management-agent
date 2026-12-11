// Reads server/.env into the environment, if the file exists. Anything already
// set in the environment wins, so a deployment's own settings are never
// overridden by a file. Import this before anything that reads settings.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(file)) process.loadEnvFile(file);
