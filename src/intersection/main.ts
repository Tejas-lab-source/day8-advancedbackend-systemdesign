// Usage: node src/intersection/main.ts A
import {
  type IntersectionServiceServer,
  IntersectionServiceService,
  type IntersectionStatus,
  SignalMode,
} from "../generated/traffic/v1/traffic.ts";
import { ADDRESSES, parseIntersectionId, PORTS } from "../shared/config.ts";
import { createServer, exitOnSignal, listen } from "../shared/grpc-server.ts";
import { axisName, isGreen, isSafe } from "../shared/lights.ts";
import { createLogger } from "../shared/log.ts";
import { FIXED_GREEN_SECONDS } from "../shared/timing.ts";
import { CoordinatorLink } from "./coordinator-link.ts";
import { SignalController } from "./signal-controller.ts";
import { SIMULATION_STEP_MS, VehicleSimulator } from "./vehicle-simulator.ts";

const id = parseIntersectionId(process.argv[2]);
const log = createLogger(`intersection-${id}`);
// performance.now() only goes forward. The wall clock can jump, and a signal must not.
const controller = new SignalController(performance.now());
const vehicles = new VehicleSimulator(id);

function currentStatus(): IntersectionStatus {
  return {
    intersectionId: id,
    mode: controller.mode,
    lights: controller.lights,
    phaseRemainingMs: controller.remainingMs(performance.now()),
    northSouthGreenSeconds: controller.greenSeconds.northSouth,
    eastWestGreenSeconds: controller.greenSeconds.eastWest,
    holdGreenAxis: controller.holdGreenAxis,
    northSouthQueue: vehicles.northSouth.queue,
    eastWestQueue: vehicles.eastWest.queue,
    northSouthPassed: vehicles.northSouth.passed,
    eastWestPassed: vehicles.eastWest.passed,
  };
}

// The signal runs on its own timer. It never waits for the network.
function runSignal(): void {
  const before = { mode: controller.mode, lights: controller.lights };
  controller.tick(performance.now());
  const { mode, lights } = controller;

  if (!isSafe(lights)) throw new Error("both roads open"); // must be impossible

  if (mode !== before.mode) {
    log(
      "SAFE-MODE",
      mode === SignalMode.SIGNAL_MODE_FIXED_TIME
        ? `ON: coordinator is silent, using fixed ${FIXED_GREEN_SECONDS}s / ${FIXED_GREEN_SECONDS}s green`
        : "OFF: following the coordinator again",
    );
  }
  for (const axis of [1, 2] as const) {
    if (isGreen(lights, axis) && !isGreen(before.lights, axis)) log("SIGNAL", `${axisName(axis)} is GREEN`);
  }
}

const service: IntersectionServiceServer = {
  // SERVER STREAMING: the dashboard gateway watches this.
  watchStatus(call) {
    const timer = setInterval(() => {
      // Slow reader? Skip this update instead of filling memory. The next one is newer anyway.
      if (!call.writableNeedDrain) call.write({ status: currentStatus() });
    }, 250);
    call.on("cancelled", () => clearInterval(timer));
  },
};

const server = createServer();
server.addService(IntersectionServiceService, service);
await listen(server, PORTS.intersections[id]);
exitOnSignal();
log("GRPC", `listening on port ${PORTS.intersections[id]}`);

setInterval(runSignal, 100);
setInterval(() => vehicles.step(controller.lights), SIMULATION_STEP_MS);
new CoordinatorLink(ADDRESSES.coordinator, id, controller, vehicles, log).start();
