import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Axis, type IntersectionStatus, SignalMode } from "../../src/generated/traffic/v1/traffic.ts";
import { isGreen, isSafe } from "../../src/shared/lights.ts";
import { AMBULANCE_LEG_MS } from "../../src/shared/timing.ts";
import { type City, startCity } from "./city.ts";

const ROUTE: Record<string, Axis> = { A: Axis.AXIS_EAST_WEST, B: Axis.AXIS_EAST_WEST, D: Axis.AXIS_NORTH_SOUTH };
const routeIsGreen = (status: IntersectionStatus) => {
  const axis = ROUTE[status.intersectionId];
  return axis === undefined || (status.holdGreenAxis === axis && isGreen(status.lights, axis));
};
const noHold = (status: IntersectionStatus) => status.holdGreenAxis === Axis.AXIS_UNSPECIFIED;

let city: City;
beforeAll(async () => {
  city = await startCity();
});
afterAll(() => city.stop());

it("opens a green corridor, and closes it when the coordinator dies in the middle", async () => {
  await city.until("all follow the coordinator", (s) => s.mode === SignalMode.SIGNAL_MODE_COORDINATED, 20_000);

  await city.sendAmbulance("trip-1");
  await city.until("the whole route is green", routeIsGreen, 20_000);
  await city.until("the corridor closes after the trip", noHold, 20_000);
  await sleep(AMBULANCE_LEG_MS + 500); // the ambulance still drives from D to the edge of the map

  await city.sendAmbulance("trip-2");
  await city.until("the whole route is green again", routeIsGreen, 20_000);
  await city.kill();
  await city.until("the old order is dropped", (s) => noHold(s) && s.mode === SignalMode.SIGNAL_MODE_FIXED_TIME, 6_000);

  expect(city.history.every((status) => status.lights && isSafe(status.lights))).toBe(true);
});
