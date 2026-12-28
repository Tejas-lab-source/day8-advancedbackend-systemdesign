// Starts the real services as separate processes and watches their lights over gRPC.
import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { Metadata } from "@grpc/grpc-js";
import {
  DemoControlServiceClient,
  type KillCoordinatorResponse,
  type StartCoordinatorResponse,
} from "../../src/generated/demo/v1/demo_control.ts";
import {
  CoordinatorServiceClient,
  IntersectionServiceClient,
  type IntersectionStatus,
  type RequestGreenCorridorResponse,
  type WatchStatusResponse,
} from "../../src/generated/traffic/v1/traffic.ts";
import { INTERSECTION_IDS } from "../../src/shared/config.ts";
import { CLIENT_OPTIONS, deadlineIn, INSECURE, unary } from "../../src/shared/grpc-client.ts";

// Free ports, so tests can run next to each other and next to "npm start".
async function freePorts(count: number): Promise<number[]> {
  const sockets = Array.from({ length: count }, () => createServer().listen(0, "127.0.0.1"));
  await Promise.all(sockets.map((socket) => new Promise((resolve) => socket.once("listening", resolve))));
  const ports = sockets.map((socket) => (socket.address() as { port: number }).port);
  await Promise.all(sockets.map((socket) => new Promise((resolve) => socket.close(resolve))));
  return ports;
}

export async function startCity() {
  const [supervisorPort, coordinatorPort, a, b, c, d] = await freePorts(6);
  const intersectionPorts = [a, b, c, d];
  const env = {
    ...process.env,
    SUPERVISOR_PORT: `${supervisorPort}`,
    COORDINATOR_PORT: `${coordinatorPort}`,
    INTERSECTION_A_PORT: `${a}`,
    INTERSECTION_B_PORT: `${b}`,
    INTERSECTION_C_PORT: `${c}`,
    INTERSECTION_D_PORT: `${d}`,
  };
  const processes: ChildProcess[] = [
    spawn(process.execPath, ["src/supervisor/main.ts"], { env, stdio: "ignore" }),
    ...INTERSECTION_IDS.map((id) => spawn(process.execPath, ["src/intersection/main.ts", id], { env, stdio: "ignore" })),
  ];

  const demo = new DemoControlServiceClient(`127.0.0.1:${supervisorPort}`, INSECURE, CLIENT_OPTIONS);
  const coordinator = new CoordinatorServiceClient(`127.0.0.1:${coordinatorPort}`, INSECURE, CLIENT_OPTIONS);
  const watchers = intersectionPorts.map((port) => new IntersectionServiceClient(`127.0.0.1:${port}`, INSECURE, CLIENT_OPTIONS));

  // Every status message from every intersection, in the order it arrived.
  const history: IntersectionStatus[] = [];
  const latest = new Map<string, IntersectionStatus>();
  for (const watcher of watchers) {
    watcher.waitForReady(deadlineIn(20_000), (error) => {
      if (error) return; // the test then fails in "until" with a clear message
      const stream = watcher.watchStatus({}, new Metadata(), { deadline: deadlineIn(120_000) });
      stream.on("error", () => {});
      stream.on("data", ({ status }: WatchStatusResponse) => {
        if (!status) return;
        history.push(status);
        latest.set(status.intersectionId, status);
      });
    });
  }

  const options = () => ({ deadline: deadlineIn(3_000) });
  return {
    history,
    latest,
    kill: () => unary<KillCoordinatorResponse>((callback) => demo.killCoordinator({}, new Metadata(), options(), callback)),
    start: () => unary<StartCoordinatorResponse>((callback) => demo.startCoordinator({}, new Metadata(), options(), callback)),
    sendAmbulance: (corridorId: string) =>
      unary<RequestGreenCorridorResponse>((callback) =>
        coordinator.requestGreenCorridor({ corridorId }, new Metadata(), options(), callback),
      ),
    // Waits until all four intersections match, or fails.
    async until(what: string, matches: (status: IntersectionStatus) => boolean, timeoutMs: number): Promise<number> {
      const startedAt = performance.now();
      while (latest.size < 4 || ![...latest.values()].every(matches)) {
        if (performance.now() - startedAt > timeoutMs) throw new Error(`timeout: ${what}`);
        await sleep(50);
      }
      return performance.now() - startedAt;
    },
    async stop() {
      // The supervisor first gets a normal signal, so it can stop its coordinator.
      for (const child of processes) child.kill();
      for (const c of [demo, coordinator, ...watchers]) c.close();
      await Promise.all(processes.map((child) => child.exitCode ?? child.signalCode ?? new Promise((resolve) => child.once("exit", resolve))));
    },
  };
}

export type City = Awaited<ReturnType<typeof startCity>>;
