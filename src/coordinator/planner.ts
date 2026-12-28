import { GREEN_BUDGET_SECONDS, MAX_GREEN_SECONDS, MIN_GREEN_SECONDS } from "../shared/timing.ts";

export interface GreenSplit {
  northSouthGreenSeconds: number;
  eastWestGreenSeconds: number;
}

// The busier road gets more of the shared green time.
// The minimum makes sure the quiet road is never forgotten.
export function splitGreenTime(northSouthDemand: number, eastWestDemand: number): GreenSplit {
  const total = northSouthDemand + eastWestDemand;
  const northSouthShare = total === 0 ? 0.5 : northSouthDemand / total;
  const wanted = Math.round(GREEN_BUDGET_SECONDS * northSouthShare);
  const northSouth = Math.min(MAX_GREEN_SECONDS, Math.max(MIN_GREEN_SECONDS, wanted));
  return { northSouthGreenSeconds: northSouth, eastWestGreenSeconds: GREEN_BUDGET_SECONDS - northSouth };
}

const WEIGHT_OF_NEW_WINDOW = 0.3;

// Remembers how busy each road is (cars per window). It starts equal, and each new
// window moves it by only 30%, so one lucky burst of cars does not flip the plan.
export class DemandEstimate {
  northSouth = 2;
  eastWest = 2;

  add(northSouthArrivals: number, eastWestArrivals: number): void {
    this.northSouth += WEIGHT_OF_NEW_WINDOW * (northSouthArrivals - this.northSouth);
    this.eastWest += WEIGHT_OF_NEW_WINDOW * (eastWestArrivals - this.eastWest);
  }
}
