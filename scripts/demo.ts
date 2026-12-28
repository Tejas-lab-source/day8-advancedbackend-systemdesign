import { PORTS } from "../src/shared/config.ts";

// Runs the demo buttons from a terminal. Usage: npm run demo:kill | demo:start | demo:ambulance
const PATHS: Record<string, string> = {
  kill: "/api/coordinator/kill",
  start: "/api/coordinator/start",
  ambulance: "/api/ambulance",
};
const path = PATHS[process.argv[2] ?? ""];
if (!path) throw new Error(`Use one of: ${Object.keys(PATHS).join(", ")}`);

const url = `http://127.0.0.1:${PORTS.gateway}${path}`;
const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(5_000) });
console.log(response.status, await response.text());
process.exitCode = response.ok ? 0 : 1;
