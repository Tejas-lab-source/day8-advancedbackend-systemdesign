import { Axis, CorridorState, type GreenCorridor, type Lights } from "../generated/traffic/v1/traffic.ts";
import type { IntersectionId } from "../shared/config.ts";
import { isGreen } from "../shared/lights.ts";
import { AMBULANCE_LEG_MS, CORRIDOR_TIMEOUT_MS } from "../shared/timing.ts";

// The ambulance enters at A going east, passes B, turns south, and leaves after D.
export const AMBULANCE_ROUTE: { id: IntersectionId; axis: Axis }[] = [
  { id: "A", axis: Axis.AXIS_EAST_WEST },
  { id: "B", axis: Axis.AXIS_EAST_WEST },
  { id: "D", axis: Axis.AXIS_NORTH_SOUTH },
];

type LightsOf = (id: IntersectionId) => Lights | undefined;

// One ambulance trip: wait until all lights are green, then drive, and give
// each intersection back to normal traffic as soon as it is passed.
export class Corridor {
  readonly id: string;
  state: CorridorState = CorridorState.CORRIDOR_STATE_CLEARING;
  intersectionsPassed = 0;
  #legStartedAt = 0;
  readonly #requestedAt: number;

  constructor(id: string, now: number) {
    this.id = id;
    this.#requestedAt = now;
  }

  get isActive(): boolean {
    return this.state !== CorridorState.CORRIDOR_STATE_DONE;
  }

  // Which road must this intersection hold green right now?
  holdFor(id: string): Axis {
    if (!this.isActive) return Axis.AXIS_UNSPECIFIED;
    const step = AMBULANCE_ROUTE.slice(this.intersectionsPassed).find((candidate) => candidate.id === id);
    return step?.axis ?? Axis.AXIS_UNSPECIFIED;
  }

  // Call this often. Returns true if something changed.
  tick(now: number, lightsOf: LightsOf): boolean {
    if (!this.isActive) return false;

    if (now - this.#requestedAt > CORRIDOR_TIMEOUT_MS) {
      this.state = CorridorState.CORRIDOR_STATE_DONE;
      return true;
    }

    if (this.state === CorridorState.CORRIDOR_STATE_CLEARING) {
      if (!AMBULANCE_ROUTE.every((step) => isGreen(lightsOf(step.id), step.axis))) return false;
      this.state = CorridorState.CORRIDOR_STATE_DRIVING;
      this.#legStartedAt = now;
      return true;
    }

    if (now - this.#legStartedAt < AMBULANCE_LEG_MS) return false;
    const next = AMBULANCE_ROUTE[this.intersectionsPassed];
    if (!next) {
      this.state = CorridorState.CORRIDOR_STATE_DONE; // it has left the map
      return true;
    }
    // The ambulance also obeys the light: no green, no crossing.
    if (!isGreen(lightsOf(next.id), next.axis)) return false;
    this.intersectionsPassed += 1;
    this.#legStartedAt = now;
    return true;
  }

  toMessage(): GreenCorridor {
    return { corridorId: this.id, state: this.state, intersectionsPassed: this.intersectionsPassed };
  }
}
