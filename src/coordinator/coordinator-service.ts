import { status, type ServerDuplexStream, type ServerWritableStream } from "@grpc/grpc-js";
import type {
  CallCounts,
  CoordinateRequest,
  CoordinateResponse,
  CoordinatorServiceServer,
  Lights,
  ReportVehicleCountsRequest,
  SignalPlan,
  WatchSignalPlanRequest,
  WatchSignalPlanResponse,
} from "../generated/traffic/v1/traffic.ts";
import type { Logger } from "../shared/log.ts";
import { AMBULANCE_ROUTE, Corridor } from "./corridor.ts";
import { DemandEstimate, splitGreenTime } from "./planner.ts";

type LiveStream = ServerDuplexStream<CoordinateRequest, CoordinateResponse>;
type PlanStream = ServerWritableStream<WatchSignalPlanRequest, WatchSignalPlanResponse>;

// All state is in memory. After a crash the coordinator starts empty and learns
// again from the intersections, so there is nothing to restore.
export function createCoordinator(log: Logger) {
  const demand = new Map<string, DemandEstimate>();
  const plans = new Map<string, SignalPlan>();
  const planStreams = new Map<string, Set<PlanStream>>();
  const liveStreams = new Map<string, LiveStream>();
  const latestLights = new Map<string, Lights>();
  let corridor: Corridor | undefined;
  const callCounts: CallCounts = {
    unaryCalls: 0,
    clientStreamMessages: 0,
    serverStreamMessages: 0,
    bidiStreamMessages: 0,
  };

  function planFor(intersectionId: string): SignalPlan {
    let plan = plans.get(intersectionId);
    if (!plan) {
      plan = { intersectionId, version: 1, ...splitGreenTime(0, 0) }; // no data yet: equal time
      plans.set(intersectionId, plan);
    }
    return plan;
  }

  function sendPlan(call: PlanStream, plan: SignalPlan): void {
    call.write({ plan });
    callCounts.serverStreamMessages += 1;
  }

  function learnFrom(intersectionId: string, northSouth: number, eastWest: number): void {
    const estimate = demand.get(intersectionId) ?? new DemandEstimate();
    demand.set(intersectionId, estimate);
    estimate.add(northSouth, eastWest);

    const oldPlan = planFor(intersectionId);
    const split = splitGreenTime(estimate.northSouth, estimate.eastWest);
    if (split.northSouthGreenSeconds === oldPlan.northSouthGreenSeconds) return;

    const plan: SignalPlan = { intersectionId, version: oldPlan.version + 1, ...split };
    plans.set(intersectionId, plan);
    log(
      "PLAN",
      `${intersectionId} v${plan.version}: north-south ${plan.northSouthGreenSeconds}s, east-west ${plan.eastWestGreenSeconds}s green`,
    );
    for (const call of planStreams.get(intersectionId) ?? []) sendPlan(call, plan);
  }

  function sendOrder(intersectionId: string, call: LiveStream): void {
    call.write({ holdGreenAxis: corridor?.holdFor(intersectionId) ?? 0 });
    callCounts.bidiStreamMessages += 1;
  }

  function sendOrderToAll(): void {
    for (const [id, call] of liveStreams) sendOrder(id, call);
  }

  const service: CoordinatorServiceServer = {
    // UNARY
    getCityStatus(_call, callback) {
      callCounts.unaryCalls += 1;
      callback(null, {
        processId: process.pid,
        connectedIntersections: [...liveStreams.keys()].sort(),
        corridor: corridor?.toMessage(),
        callCounts,
      });
    },

    // UNARY, and safe to repeat: the same corridor_id never starts a second trip.
    requestGreenCorridor(call, callback) {
      callCounts.unaryCalls += 1;
      const { corridorId } = call.request;
      if (!corridorId) {
        return callback({ code: status.INVALID_ARGUMENT, details: "corridor_id is required" });
      }
      if (corridor?.id !== corridorId) {
        if (corridor?.isActive) {
          return callback({ code: status.FAILED_PRECONDITION, details: "another ambulance is on the way" });
        }
        const missing = AMBULANCE_ROUTE.filter((step) => !liveStreams.has(step.id)).map((step) => step.id);
        if (missing.length > 0) {
          return callback({ code: status.FAILED_PRECONDITION, details: `not connected: ${missing.join(", ")}` });
        }
        corridor = new Corridor(corridorId, performance.now());
        log("CORRIDOR", `ambulance requested, clearing ${AMBULANCE_ROUTE.map((step) => step.id).join(" -> ")}`);
        sendOrderToAll();
      }
      callback(null, { corridor: corridor.toMessage() });
    },

    // CLIENT STREAMING: read many counts, answer once at the end.
    reportVehicleCounts(call, callback) {
      const readings: ReportVehicleCountsRequest[] = [];
      call.on("data", (reading: ReportVehicleCountsRequest) => {
        readings.push(reading);
        callCounts.clientStreamMessages += 1;
      });
      call.on("end", () => {
        const northSouth = readings.reduce((sum, reading) => sum + reading.northSouthArrivals, 0);
        const eastWest = readings.reduce((sum, reading) => sum + reading.eastWestArrivals, 0);
        const id = readings[0]?.intersectionId;
        if (id) learnFrom(id, northSouth, eastWest);
        callback(null, { readingsReceived: readings.length, totalVehicles: northSouth + eastWest });
      });
      call.on("error", () => {}); // client went away: drop this half-finished window
    },

    // SERVER STREAMING: send the plan now, then again each time it changes.
    watchSignalPlan(call) {
      const { intersectionId } = call.request;
      const watchers = planStreams.get(intersectionId) ?? new Set();
      planStreams.set(intersectionId, watchers.add(call));
      sendPlan(call, planFor(intersectionId));
      // "cancelled" also fires when the deadline passes or the connection breaks.
      call.on("cancelled", () => watchers.delete(call));
    },

    // BIDIRECTIONAL STREAMING: answer every heartbeat with the current order.
    coordinate(call) {
      let id: string | undefined;
      const forget = () => {
        // A newer stream may already have replaced this one. Then keep the newer one.
        if (id && liveStreams.get(id) === call) {
          liveStreams.delete(id);
          latestLights.delete(id);
          log("GRPC", `intersection ${id} left (${liveStreams.size}/4 connected)`);
        }
        id = undefined;
      };
      call.on("data", (heartbeat: CoordinateRequest) => {
        callCounts.bidiStreamMessages += 1;
        if (!id) {
          id = heartbeat.intersectionId;
          liveStreams.set(id, call);
          log("GRPC", `intersection ${id} joined (${liveStreams.size}/4 connected)`);
        }
        if (heartbeat.lights) latestLights.set(id, heartbeat.lights);
        sendOrder(id, call);
      });
      call.on("end", () => {
        forget();
        call.end();
      });
      call.on("cancelled", forget);
      call.on("error", forget);
    },
  };

  function moveAmbulance(): void {
    if (!corridor?.tick(performance.now(), (id) => latestLights.get(id))) return;
    const passed = AMBULANCE_ROUTE[corridor.intersectionsPassed - 1];
    if (!corridor.isActive) log("CORRIDOR", "finished, normal traffic again");
    else if (passed) log("CORRIDOR", `ambulance passed ${passed.id}`);
    else log("CORRIDOR", "all lights on the route are green, ambulance is driving");
    sendOrderToAll();
  }

  return { service, moveAmbulance };
}
