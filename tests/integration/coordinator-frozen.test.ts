import { afterAll, beforeAll, expect, it } from "vitest";
import { type IntersectionStatus, SignalMode } from "../../src/generated/traffic/v1/traffic.ts";
import { isSafe } from "../../src/shared/lights.ts";
import { type City, startCity } from "./city.ts";

const inMode = (mode: SignalMode) => (status: IntersectionStatus) => status.mode === mode;
const canFreeze = process.platform !== "win32"; // Windows has no SIGSTOP

let city: City;
beforeAll(async () => {
  if (canFreeze) city = await startCity();
});
afterAll(() => city?.stop());

// Harder than a crash: the process and its connections are still there, but it
// never answers. Only the missing messages show that something is wrong.
it.runIf(canFreeze)("freeze the coordinator: silence also leads to safe mode", async () => {
  await city.until("all follow the coordinator", inMode(SignalMode.SIGNAL_MODE_COORDINATED), 20_000);
  const { processId } = await city.start(); // already running, so this only returns its id

  process.kill(processId, "SIGSTOP");
  await city.until("all in safe mode", inMode(SignalMode.SIGNAL_MODE_FIXED_TIME), 6_000);
  process.kill(processId, "SIGCONT");
  await city.until("all rejoin on their own", inMode(SignalMode.SIGNAL_MODE_COORDINATED), 10_000);

  expect(city.history.every((status) => status.lights && isSafe(status.lights))).toBe(true);
});
