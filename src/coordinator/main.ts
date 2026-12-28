import { CoordinatorServiceService } from "../generated/traffic/v1/traffic.ts";
import { PORTS } from "../shared/config.ts";
import { createServer, exitOnSignal, listen } from "../shared/grpc-server.ts";
import { createLogger } from "../shared/log.ts";
import { createCoordinator } from "./coordinator-service.ts";

const log = createLogger("coordinator");
const { service, moveAmbulance } = createCoordinator(log);

const server = createServer();
server.addService(CoordinatorServiceService, service);
await listen(server, PORTS.coordinator);
setInterval(moveAmbulance, 100);

exitOnSignal();
// If the supervisor dies, do not stay behind and block the port.
process.on("disconnect", () => process.exit(0));
log("GRPC", `listening on port ${PORTS.coordinator}, process ${process.pid}`);
