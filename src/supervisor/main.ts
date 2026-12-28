// The supervisor starts the coordinator as a child process and can kill it.
// This is how one button in the UI can cause a REAL crash: the coordinator gets
// SIGKILL, so it has no chance to say goodbye or clean up.
import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DemoControlServiceService, type DemoControlServiceServer } from "../generated/demo/v1/demo_control.ts";
import { PORTS } from "../shared/config.ts";
import { createServer, exitOnSignal, listen } from "../shared/grpc-server.ts";
import { createLogger } from "../shared/log.ts";

const log = createLogger("supervisor");
const coordinatorFile = fileURLToPath(new URL("../coordinator/main.ts", import.meta.url));
let coordinator: ChildProcess | undefined;

function start(): ChildProcess {
  if (coordinator) return coordinator;
  const child = spawn(process.execPath, [coordinatorFile], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
  coordinator = child;
  child.on("exit", (code, signal) => {
    log("DEMO", `coordinator process ${child.pid} is gone (${signal ?? `exit code ${code}`})`);
    if (coordinator === child) coordinator = undefined;
  });
  return child;
}

const service: DemoControlServiceServer = {
  killCoordinator(_call, callback) {
    const child = coordinator;
    if (!child) return callback(null, { killedProcessId: 0 });
    child.once("exit", () => callback(null, { killedProcessId: child.pid ?? 0 }));
    child.kill("SIGKILL");
  },
  startCoordinator(_call, callback) {
    callback(null, { processId: start().pid ?? 0 });
  },
};

const server = createServer();
server.addService(DemoControlServiceService, service);
await listen(server, PORTS.supervisor);
exitOnSignal(() => coordinator?.kill("SIGKILL"));
log("DEMO", `listening on port ${PORTS.supervisor}`);
start();
