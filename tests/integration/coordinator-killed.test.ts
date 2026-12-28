import { afterAll, beforeAll, expect, it } from "vitest";
import { Axis, type IntersectionStatus, SignalMode } from "../../src/generated/traffic/v1/traffic.ts";
import { isGreen, isSafe } from "../../src/shared/lights.ts";
import { type City, startCity } from "./city.ts";

const coordinated = (status: IntersectionStatus) => status.mode === SignalMode.SIGNAL_MODE_COORDINATED;
const fixedTime = (status: IntersectionStatus) => status.mode === SignalMode.SIGNAL_MODE_FIXED_TIME;

let city: City;
beforeAll(async () => {
  city = await startCity();
});
afterAll(() => city.stop());

it("kill the coordinator: safe mode, lights keep changing, rejoin, never both roads open", async () => {
  await city.until("all follow the coordinator", coordinated, 20_000);
  const watchedSince = performance.now();

  const { killedProcessId } = await city.kill();
  expect(killedProcessId).toBeGreaterThan(0);
  const fallbackMs = await city.until("all in safe mode", fixedTime, 6_000);
  console.log(`all 4 in safe mode ${(fallbackMs / 1_000).toFixed(1)} s after the kill`);

  // With no coordinator at all, both roads of every intersection still get green.
  const from = city.history.length;
  const gotGreen = (id: string, axis: Axis) =>
    city.history.slice(from).some((status) => status.intersectionId === id && isGreen(status.lights, axis));
  await city.until(
    "both roads get green in safe mode",
    ({ intersectionId }) => gotGreen(intersectionId, Axis.AXIS_NORTH_SOUTH) && gotGreen(intersectionId, Axis.AXIS_EAST_WEST),
    30_000,
  );
  expect(city.history.slice(from).every(fixedTime)).toBe(true);

  const { processId } = await city.start();
  expect(processId).not.toBe(killedProcessId);
  const rejoinMs = await city.until("all rejoin on their own", coordinated, 10_000);
  console.log(`all 4 rejoined ${(rejoinMs / 1_000).toFixed(1)} s after the start command`);

  // Make sure we really watched all the time: about 16 messages per second arrive.
  // We ask for 8, because timers are less exact on some systems.
  const watchedSeconds = (performance.now() - watchedSince) / 1_000;
  expect(city.history.length).toBeGreaterThan(watchedSeconds * 8);
  expect(city.history.filter((status) => !status.lights || !isSafe(status.lights))).toEqual([]);
});
