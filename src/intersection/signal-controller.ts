import { Axis, LightColor, type Lights, SignalMode } from "../generated/traffic/v1/traffic.ts";
import {
  ALL_RED_MS,
  FIXED_GREEN_SECONDS,
  LEASE_MS,
  MAX_GREEN_SECONDS,
  MIN_GREEN_SECONDS,
  YELLOW_MS,
} from "../shared/timing.ts";

const { AXIS_NORTH_SOUTH, AXIS_EAST_WEST, AXIS_UNSPECIFIED } = Axis;
const { LIGHT_COLOR_RED: RED, LIGHT_COLOR_YELLOW: YELLOW, LIGHT_COLOR_GREEN: GREEN } = LightColor;

// The signal is always in exactly ONE of these six phases, and only moves to the
// next one. A phase names one active road; the other road is always red.
// So "both roads green" cannot even be written down.
const PHASES = [
  { axis: AXIS_NORTH_SOUTH, color: GREEN },
  { axis: AXIS_NORTH_SOUTH, color: YELLOW },
  { axis: AXIS_NORTH_SOUTH, color: RED }, // all red
  { axis: AXIS_EAST_WEST, color: GREEN },
  { axis: AXIS_EAST_WEST, color: YELLOW },
  { axis: AXIS_EAST_WEST, color: RED }, // all red
];

export interface GreenSeconds {
  northSouth: number;
  eastWest: number;
}

const FIXED_TIME: GreenSeconds = { northSouth: FIXED_GREEN_SECONDS, eastWest: FIXED_GREEN_SECONDS };

// Decides the lights of one intersection. It knows nothing about gRPC, so tests
// can run hours of traffic in milliseconds by passing in their own clock.
// The coordinator can only change HOW LONG a green lasts, never the order.
export class SignalController {
  #phaseIndex = 0;
  #phaseStartedAt: number;
  #plan: GreenSeconds | undefined;
  #hold: Axis = AXIS_UNSPECIFIED;
  #lastHeardAt = Number.NEGATIVE_INFINITY;
  #mode: SignalMode = SignalMode.SIGNAL_MODE_FIXED_TIME;

  constructor(now: number) {
    this.#phaseStartedAt = now;
  }

  setPlan(plan: GreenSeconds): void {
    // Do not trust the network: keep the numbers inside safe local limits.
    this.#plan = { northSouth: clampGreen(plan.northSouth), eastWest: clampGreen(plan.eastWest) };
  }

  // Every message from the coordinator renews the lease for LEASE_MS.
  coordinatorHeard(now: number, holdGreenAxis: Axis): void {
    this.#lastHeardAt = now;
    this.#hold = holdGreenAxis;
  }

  tick(now: number): void {
    const leaseIsValid = now - this.#lastHeardAt < LEASE_MS;
    if (leaseIsValid && this.#plan) {
      this.#mode = SignalMode.SIGNAL_MODE_COORDINATED;
    } else {
      this.#mode = SignalMode.SIGNAL_MODE_FIXED_TIME;
      this.#hold = AXIS_UNSPECIFIED; // an old ambulance order must not stay forever
    }

    // One step per tick at most. A slow tick makes a phase longer, never skips one.
    if (now - this.#phaseStartedAt >= this.#phaseDuration()) {
      this.#phaseIndex = (this.#phaseIndex + 1) % PHASES.length;
      this.#phaseStartedAt = now;
    }
  }

  get mode(): SignalMode {
    return this.#mode;
  }

  get holdGreenAxis(): Axis {
    return this.#hold;
  }

  get greenSeconds(): GreenSeconds {
    return this.#mode === SignalMode.SIGNAL_MODE_COORDINATED && this.#plan ? this.#plan : FIXED_TIME;
  }

  get lights(): Lights {
    const { axis, color } = this.#phase;
    return {
      northSouth: axis === AXIS_NORTH_SOUTH ? color : RED,
      eastWest: axis === AXIS_EAST_WEST ? color : RED,
    };
  }

  remainingMs(now: number): number {
    const duration = this.#phaseDuration();
    if (duration === Number.POSITIVE_INFINITY) return 0;
    return Math.max(0, Math.round(this.#phaseStartedAt + duration - now));
  }

  get #phase() {
    return PHASES[this.#phaseIndex]!;
  }

  #phaseDuration(): number {
    const { axis, color } = this.#phase;
    if (color === YELLOW) return YELLOW_MS;
    if (color === RED) return ALL_RED_MS;
    if (this.#hold === axis) return Number.POSITIVE_INFINITY; // ambulance road: stay green
    if (this.#hold !== AXIS_UNSPECIFIED) return MIN_GREEN_SECONDS * 1_000; // other road: end soon
    const seconds = axis === AXIS_NORTH_SOUTH ? this.greenSeconds.northSouth : this.greenSeconds.eastWest;
    return seconds * 1_000;
  }
}

function clampGreen(seconds: number): number {
  return Math.min(MAX_GREEN_SECONDS, Math.max(MIN_GREEN_SECONDS, seconds));
}
