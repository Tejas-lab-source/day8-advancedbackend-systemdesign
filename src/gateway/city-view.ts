import {
  Axis,
  CorridorState,
  type GetCityStatusResponse,
  type IntersectionStatus,
  LightColor,
  SignalMode,
} from "../generated/traffic/v1/traffic.ts";
import type { DashboardSnapshot, EventView, IntersectionView, Light, RoadView } from "../shared/dashboard.ts";
import { isSafe } from "../shared/lights.ts";
import { measureStatus } from "../shared/message-size.ts";

const OFFLINE_AFTER_MS = 2_000;
const EVENTS_TO_KEEP = 30;

const LIGHT_NAMES: Record<LightColor, Light> = {
  [LightColor.LIGHT_COLOR_UNSPECIFIED]: "red",
  [LightColor.LIGHT_COLOR_RED]: "red",
  [LightColor.LIGHT_COLOR_YELLOW]: "yellow",
  [LightColor.LIGHT_COLOR_GREEN]: "green",
};

// Collects everything the gateway hears over gRPC and turns it into one
// snapshot for the browser. It has no network code, only state.
export class CityView {
  #coordinator: GetCityStatusResponse | undefined;
  #coordinatorLostAt = Date.now();
  readonly #statuses = new Map<string, { status: IntersectionStatus; receivedAt: number }>();
  readonly #events: EventView[] = [];
  #eventCount = 0;
  #checks = 0;
  #unsafe = 0;

  // Pass undefined when the coordinator did not answer.
  setCoordinator(answer: GetCityStatusResponse | undefined): void {
    const before = this.#coordinator;
    this.#coordinator = answer;
    if (before && !answer) {
      this.#coordinatorLostAt = Date.now();
      this.addEvent("bad", "Coordinator is DOWN");
    }
    if (!before && answer) {
      this.addEvent("good", `Coordinator is UP (process ${answer.processId})`);
    }
    if (answer?.corridor && answer.corridor.state !== before?.corridor?.state) {
      this.#describeCorridor(answer.corridor.state);
    }
  }

  setIntersection(status: IntersectionStatus): void {
    const before = this.#statuses.get(status.intersectionId)?.status;
    this.#statuses.set(status.intersectionId, { status, receivedAt: Date.now() });
    if (status.lights) {
      this.#checks += 1;
      if (!isSafe(status.lights)) this.#unsafe += 1;
    }
    if (before && before.mode !== status.mode) {
      if (status.mode === SignalMode.SIGNAL_MODE_FIXED_TIME) {
        const seconds = ((Date.now() - this.#coordinatorLostAt) / 1_000).toFixed(1);
        this.addEvent("bad", `${status.intersectionId} in safe mode, ${seconds} s after the coordinator was lost`);
      } else {
        this.addEvent("good", `${status.intersectionId} follows the coordinator`);
      }
    }
  }

  addEvent(kind: EventView["kind"], text: string): void {
    this.#eventCount += 1;
    this.#events.unshift({ id: this.#eventCount, time: new Date().toISOString(), kind, text });
    this.#events.length = Math.min(this.#events.length, EVENTS_TO_KEEP);
  }

  snapshot(): DashboardSnapshot {
    const statuses = [...this.#statuses.values()].sort((a, b) =>
      a.status.intersectionId.localeCompare(b.status.intersectionId),
    );
    const latest = statuses[0]?.status;
    const corridor = this.#coordinator?.corridor;
    const ambulanceIsActive = corridor && corridor.state !== CorridorState.CORRIDOR_STATE_DONE;
    return {
      coordinator: {
        online: this.#coordinator !== undefined,
        processId: this.#coordinator?.processId ?? null,
        connected: this.#coordinator?.connectedIntersections ?? [],
        callCounts: this.#coordinator?.callCounts ?? null,
      },
      ambulance: ambulanceIsActive
        ? {
            state: corridor.state === CorridorState.CORRIDOR_STATE_DRIVING ? "driving" : "clearing",
            intersectionsPassed: corridor.intersectionsPassed,
          }
        : null,
      intersections: statuses.map(({ status, receivedAt }) =>
        toIntersectionView(status, Date.now() - receivedAt < OFFLINE_AFTER_MS),
      ),
      safety: { checks: this.#checks, unsafe: this.#unsafe },
      messageSize: latest ? measureStatus(latest) : null,
      events: this.#events,
    };
  }

  #describeCorridor(state: CorridorState): void {
    if (state === CorridorState.CORRIDOR_STATE_CLEARING) this.addEvent("info", "Ambulance: clearing the road A → B → D");
    if (state === CorridorState.CORRIDOR_STATE_DRIVING) this.addEvent("good", "Green corridor is open, ambulance is driving");
    if (state === CorridorState.CORRIDOR_STATE_DONE) this.addEvent("info", "Green corridor closed, normal traffic again");
  }
}

function toIntersectionView(status: IntersectionStatus, online: boolean): IntersectionView {
  const northSouth: RoadView = {
    light: LIGHT_NAMES[status.lights?.northSouth ?? LightColor.LIGHT_COLOR_RED],
    greenSeconds: status.northSouthGreenSeconds,
    queue: status.northSouthQueue,
    passed: status.northSouthPassed,
  };
  const eastWest: RoadView = {
    light: LIGHT_NAMES[status.lights?.eastWest ?? LightColor.LIGHT_COLOR_RED],
    greenSeconds: status.eastWestGreenSeconds,
    queue: status.eastWestQueue,
    passed: status.eastWestPassed,
  };
  return {
    id: status.intersectionId,
    online,
    mode: status.mode === SignalMode.SIGNAL_MODE_COORDINATED ? "coordinated" : "fixed-time",
    secondsLeft: Math.ceil(status.phaseRemainingMs / 1_000),
    heldForAmbulance:
      status.holdGreenAxis === Axis.AXIS_NORTH_SOUTH
        ? "north-south"
        : status.holdGreenAxis === Axis.AXIS_EAST_WEST
          ? "east-west"
          : null,
    northSouth,
    eastWest,
  };
}
