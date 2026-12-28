import { describe, expect, it } from "vitest";
import { AMBULANCE_ROUTE, Corridor } from "../../src/coordinator/corridor.ts";
import { DemandEstimate, splitGreenTime } from "../../src/coordinator/planner.ts";
import { Axis, CorridorState, LightColor, type Lights } from "../../src/generated/traffic/v1/traffic.ts";
import { backoffMs } from "../../src/shared/backoff.ts";
import { AMBULANCE_LEG_MS, CORRIDOR_TIMEOUT_MS } from "../../src/shared/timing.ts";

describe("green time", () => {
  it("is longer for the busy road", () => {
    expect(splitGreenTime(3, 7)).toEqual({ northSouthGreenSeconds: 6, eastWestGreenSeconds: 14 });
  });
  it("is equal when there is no data", () => {
    expect(splitGreenTime(0, 0)).toEqual({ northSouthGreenSeconds: 10, eastWestGreenSeconds: 10 });
  });
  it("never forgets the quiet road", () => {
    expect(splitGreenTime(0, 100)).toEqual({ northSouthGreenSeconds: 4, eastWestGreenSeconds: 16 });
  });
  it("does not jump because of one burst", () => {
    const demand = new DemandEstimate();
    demand.add(12, 2); // 12 cars instead of the usual 2
    expect(demand.northSouth).toBeCloseTo(5);
    expect(demand.eastWest).toBeCloseTo(2);
  });
});

describe("green corridor", () => {
  const eastWestGreen: Lights = { northSouth: LightColor.LIGHT_COLOR_RED, eastWest: LightColor.LIGHT_COLOR_GREEN };
  const northSouthGreen: Lights = { northSouth: LightColor.LIGHT_COLOR_GREEN, eastWest: LightColor.LIGHT_COLOR_RED };

  it("waits for every light, then frees each intersection after the ambulance passed", () => {
    const corridor = new Corridor("trip-1", 0);
    corridor.tick(100, () => eastWestGreen); // D needs north-south, so the route is not clear
    expect(corridor.state).toBe(CorridorState.CORRIDOR_STATE_CLEARING);

    const allClear = (id: string) => (id === "D" ? northSouthGreen : eastWestGreen);
    corridor.tick(200, allClear);
    expect(corridor.state).toBe(CorridorState.CORRIDOR_STATE_DRIVING);
    expect(corridor.holdFor("A")).toBe(Axis.AXIS_EAST_WEST);
    expect(corridor.holdFor("C")).toBe(Axis.AXIS_UNSPECIFIED); // not on the route

    corridor.tick(200 + AMBULANCE_LEG_MS, allClear);
    expect(corridor.holdFor("A")).toBe(Axis.AXIS_UNSPECIFIED);
    expect(corridor.holdFor("B")).toBe(Axis.AXIS_EAST_WEST);

    for (let leg = 2; leg <= AMBULANCE_ROUTE.length + 1; leg += 1) corridor.tick(200 + leg * AMBULANCE_LEG_MS, allClear);
    expect(corridor.state).toBe(CorridorState.CORRIDOR_STATE_DONE);
  });

  it("gives up if the route never becomes clear", () => {
    const corridor = new Corridor("trip-2", 0);
    corridor.tick(CORRIDOR_TIMEOUT_MS + 1, () => undefined);
    expect(corridor.isActive).toBe(false);
  });
});

describe("backoff", () => {
  it("grows, has a limit, and always keeps at least half of the wait", () => {
    expect([0, 1, 2, 3, 20].map((failures) => backoffMs(failures, () => 1))).toEqual([300, 600, 1200, 2000, 2000]);
    expect(backoffMs(1, () => 0)).toBe(300);
  });
});
