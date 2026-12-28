import { describe, expect, it } from "vitest";
import { Axis, LightColor, SignalMode } from "../../src/generated/traffic/v1/traffic.ts";
import { SignalController } from "../../src/intersection/signal-controller.ts";
import { isGreen, isSafe } from "../../src/shared/lights.ts";
import { ALL_RED_MS, LEASE_MS, YELLOW_MS } from "../../src/shared/timing.ts";

const { AXIS_NORTH_SOUTH, AXIS_EAST_WEST, AXIS_UNSPECIFIED } = Axis;
const { LIGHT_COLOR_RED: RED, LIGHT_COLOR_YELLOW: YELLOW, LIGHT_COLOR_GREEN: GREEN } = LightColor;
const { SIGNAL_MODE_COORDINATED: COORDINATED, SIGNAL_MODE_FIXED_TIME: FIXED_TIME } = SignalMode;
const TICK = 100;

// Repeatable random numbers, so a failing run can be repeated exactly.
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

describe("the safety check itself", () => {
  it("finds unsafe lights", () => {
    expect(isSafe({ northSouth: GREEN, eastWest: GREEN })).toBe(false);
    expect(isSafe({ northSouth: GREEN, eastWest: YELLOW })).toBe(false);
    expect(isSafe({ northSouth: GREEN, eastWest: RED })).toBe(true);
    expect(isSafe({ northSouth: RED, eastWest: RED })).toBe(true);
  });
});

describe("two crossing roads are never both open", () => {
  it.each([1, 2, 3, 4, 5])("with a coordinator that crashes, returns and sends random orders (seed %i)", (seed) => {
    const random = seededRandom(seed);
    const controller = new SignalController(0);
    let coordinatorIsAlive = true;
    let hold: Axis = AXIS_UNSPECIFIED;
    let lastGreen = { axis: AXIS_NORTH_SOUTH as Axis, endedAt: 0 };
    const seen = { modes: new Set<SignalMode>(), changesOfRoad: 0 };

    // Two simulated hours, in steps of 100 ms.
    for (let now = TICK; now <= 2 * 3_600_000; now += TICK) {
      if (random() < 0.005) coordinatorIsAlive = !coordinatorIsAlive;
      if (coordinatorIsAlive && random() < 0.02) {
        // Bad values on purpose: 0 and 60 seconds must be limited locally.
        controller.setPlan({ northSouth: Math.floor(random() * 60), eastWest: Math.floor(random() * 60) });
      }
      if (random() < 0.01) hold = ([AXIS_UNSPECIFIED, AXIS_NORTH_SOUTH, AXIS_EAST_WEST] as const)[Math.floor(random() * 3)]!;
      if (coordinatorIsAlive && random() < 0.2) controller.coordinatorHeard(now, hold);

      controller.tick(now);
      seen.modes.add(controller.mode);
      expect(isSafe(controller.lights)).toBe(true);

      for (const axis of [AXIS_NORTH_SOUTH, AXIS_EAST_WEST]) {
        if (!isGreen(controller.lights, axis)) continue;
        if (axis !== lastGreen.axis) {
          seen.changesOfRoad += 1;
          // The other road had its full yellow and all-red time first.
          expect(now - lastGreen.endedAt).toBeGreaterThanOrEqual(YELLOW_MS + ALL_RED_MS);
        }
        lastGreen = { axis, endedAt: now };
      }
    }
    // Make sure the test really visited both modes and many light changes.
    expect(seen.modes).toEqual(new Set([COORDINATED, FIXED_TIME]));
    expect(seen.changesOfRoad).toBeGreaterThan(100);
  });
});

describe("SignalController", () => {
  it("starts in fixed-time mode, before any coordinator was heard", () => {
    const controller = new SignalController(0);
    controller.tick(TICK);
    expect(controller.mode).toBe(FIXED_TIME);
    expect(controller.greenSeconds).toEqual({ northSouth: 8, eastWest: 8 });
  });

  it("falls back when the lease ends, and rejoins on the next message", () => {
    const controller = new SignalController(0);
    controller.setPlan({ northSouth: 5, eastWest: 15 });
    controller.coordinatorHeard(0, AXIS_UNSPECIFIED);
    controller.tick(LEASE_MS - 1);
    expect(controller.mode).toBe(COORDINATED);
    controller.tick(LEASE_MS);
    expect(controller.mode).toBe(FIXED_TIME);

    controller.coordinatorHeard(LEASE_MS + TICK, AXIS_UNSPECIFIED);
    controller.tick(LEASE_MS + TICK);
    expect(controller.mode).toBe(COORDINATED);
    expect(controller.greenSeconds).toEqual({ northSouth: 5, eastWest: 15 });
  });

  it("holds the ambulance road green, and drops the hold when the coordinator dies", () => {
    const controller = new SignalController(0);
    controller.setPlan({ northSouth: 10, eastWest: 10 });
    let now = 0;
    const run = (ms: number, coordinatorIsAlive: boolean) => {
      for (const end = now + ms; now < end; ) {
        now += TICK;
        if (coordinatorIsAlive) controller.coordinatorHeard(now, AXIS_EAST_WEST);
        controller.tick(now);
      }
    };
    run(30_000, true);
    expect(isGreen(controller.lights, AXIS_EAST_WEST)).toBe(true); // much longer than any plan
    run(30_000, false);
    expect(controller.holdGreenAxis).toBe(AXIS_UNSPECIFIED);
    expect(controller.mode).toBe(FIXED_TIME);
  });

  it("limits green times that come from the network", () => {
    const controller = new SignalController(0);
    controller.setPlan({ northSouth: 0, eastWest: 9_999 });
    controller.coordinatorHeard(0, AXIS_UNSPECIFIED);
    controller.tick(TICK);
    expect(controller.greenSeconds).toEqual({ northSouth: 4, eastWest: 16 });
  });
});
