import { setTimeout as sleep } from "node:timers/promises";
import { Metadata } from "@grpc/grpc-js";
import {
  type CoordinateResponse,
  CoordinatorServiceClient,
  type WatchSignalPlanResponse,
} from "../generated/traffic/v1/traffic.ts";
import type { IntersectionId } from "../shared/config.ts";
import { CLIENT_OPTIONS, deadlineIn, INSECURE } from "../shared/grpc-client.ts";
import { keepOpen, type OpenStream } from "../shared/keep-open.ts";
import type { Logger } from "../shared/log.ts";
import {
  COUNT_STREAM_DEADLINE_MS,
  COUNT_WINDOW_READINGS,
  HEARTBEAT_MS,
  LEASE_MS,
  LONG_STREAM_DEADLINE_MS,
} from "../shared/timing.ts";
import type { SignalController } from "./signal-controller.ts";
import type { VehicleSimulator } from "./vehicle-simulator.ts";

// The three streams from one intersection to the coordinator. It only passes orders
// to the SignalController. It never changes the lights itself.
export class CoordinatorLink {
  readonly #client: CoordinatorServiceClient;
  readonly #id: IntersectionId;
  readonly #controller: SignalController;
  readonly #vehicles: VehicleSimulator;
  readonly #log: Logger;

  constructor(
    address: string,
    id: IntersectionId,
    controller: SignalController,
    vehicles: VehicleSimulator,
    log: Logger,
  ) {
    this.#client = new CoordinatorServiceClient(address, INSECURE, CLIENT_OPTIONS);
    this.#id = id;
    this.#controller = controller;
    this.#vehicles = vehicles;
    this.#log = log;
  }

  start(): void {
    // Opening these two again is safe: a watch only reads, and a heartbeat
    // only says "this is my state now".
    void keepOpen("Coordinate", () => this.#openCoordinate(), this.#log);
    void keepOpen("WatchSignalPlan", () => this.#openPlanWatch(), this.#log);
    void this.#reportCountsForever();
  }

  // BIDIRECTIONAL STREAMING: heartbeats up, orders down.
  #openCoordinate(): OpenStream {
    const stream = this.#client.coordinate(new Metadata(), { deadline: deadlineIn(LONG_STREAM_DEADLINE_MS) });
    const sendHeartbeat = () => stream.write({ intersectionId: this.#id, lights: this.#controller.lights });
    const heartbeat = setInterval(sendHeartbeat, HEARTBEAT_MS);
    // A frozen coordinator keeps the connection open but says nothing. Silence
    // counts as failure too, so cancel the stream and try again.
    const cancelWhenSilent = setTimeout(() => stream.cancel(), LEASE_MS);

    stream.on("data", (order: CoordinateResponse) => {
      cancelWhenSilent.refresh();
      this.#controller.coordinatorHeard(performance.now(), order.holdGreenAxis);
    });
    stream.on("status", () => {
      clearInterval(heartbeat);
      clearTimeout(cancelWhenSilent);
    });
    sendHeartbeat();
    return stream;
  }

  // SERVER STREAMING: one request, many plans.
  #openPlanWatch(): OpenStream {
    const stream = this.#client.watchSignalPlan({ intersectionId: this.#id }, new Metadata(), {
      deadline: deadlineIn(LONG_STREAM_DEADLINE_MS),
    });
    stream.on("data", ({ plan }: WatchSignalPlanResponse) => {
      if (!plan) return;
      this.#controller.setPlan({ northSouth: plan.northSouthGreenSeconds, eastWest: plan.eastWestGreenSeconds });
      this.#log(
        "PLAN",
        `got v${plan.version}: north-south ${plan.northSouthGreenSeconds}s, east-west ${plan.eastWestGreenSeconds}s`,
      );
    });
    return stream;
  }

  // CLIENT STREAMING: one reading per second, one summary at the end.
  // A failed window is dropped, not retried. The coordinator may already have
  // counted it, and the next window brings fresher numbers anyway.
  async #reportCountsForever(): Promise<never> {
    while (true) {
      let failed = false;
      const stream = this.#client.reportVehicleCounts(
        new Metadata(),
        { deadline: deadlineIn(COUNT_STREAM_DEADLINE_MS) },
        (error, summary) => {
          failed = error !== null;
          if (!error) {
            this.#log("GRPC", `sent ${summary.readingsReceived} readings, ${summary.totalVehicles} vehicles (simulated)`);
          }
        },
      );
      for (let reading = 0; reading < COUNT_WINDOW_READINGS; reading += 1) {
        await sleep(1_000);
        const northSouthArrivals = this.#vehicles.northSouth.takeReading();
        const eastWestArrivals = this.#vehicles.eastWest.takeReading();
        if (!failed) stream.write({ intersectionId: this.#id, northSouthArrivals, eastWestArrivals });
      }
      if (!failed) stream.end();
    }
  }
}
