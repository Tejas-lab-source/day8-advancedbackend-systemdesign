import { Axis, type Lights } from "../generated/traffic/v1/traffic.ts";
import type { IntersectionId } from "../shared/config.ts";
import { isGreen } from "../shared/lights.ts";

// SIMULATED DATA. Average cars per second on each road. Some roads are busy on
// purpose, so you can see the coordinator give them more green time.
const ARRIVALS_PER_SECOND: Record<IntersectionId, { northSouth: number; eastWest: number }> = {
  A: { northSouth: 0.15, eastWest: 0.7 },
  B: { northSouth: 0.6, eastWest: 0.25 },
  C: { northSouth: 0.4, eastWest: 0.4 },
  D: { northSouth: 0.2, eastWest: 0.65 },
};

export const SIMULATION_STEP_MS = 500; // one car per step can leave on green
const MAX_QUEUE = 30; // the road is full, further cars are not simulated

class Road {
  queue = 0;
  passed = 0;
  arrivedSinceReading = 0;

  step(arrivalChance: number, green: boolean): void {
    if (Math.random() < arrivalChance && this.queue < MAX_QUEUE) {
      this.queue += 1;
      this.arrivedSinceReading += 1;
    }
    if (green && this.queue > 0) {
      this.queue -= 1;
      this.passed += 1;
    }
  }

  takeReading(): number {
    const arrived = this.arrivedSinceReading;
    this.arrivedSinceReading = 0;
    return arrived;
  }
}

export class VehicleSimulator {
  readonly northSouth = new Road();
  readonly eastWest = new Road();
  readonly #rates: { northSouth: number; eastWest: number };

  constructor(id: IntersectionId) {
    this.#rates = ARRIVALS_PER_SECOND[id];
  }

  step(lights: Lights): void {
    const seconds = SIMULATION_STEP_MS / 1_000;
    this.northSouth.step(this.#rates.northSouth * seconds, isGreen(lights, Axis.AXIS_NORTH_SOUTH));
    this.eastWest.step(this.#rates.eastWest * seconds, isGreen(lights, Axis.AXIS_EAST_WEST));
  }
}
