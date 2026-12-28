import { Server, ServerCredentials } from "@grpc/grpc-js";
import { HealthImplementation } from "grpc-health-check";
import { BIND_HOST } from "./config.ts";

// Every gRPC server also answers the standard health check (grpc.health.v1).
// Docker Compose uses it to know when a service is ready.
export function createServer(): Server {
  const server = new Server();
  new HealthImplementation({ "": "SERVING" }).addToServer(server);
  return server;
}

export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.bindAsync(`${BIND_HOST}:${port}`, ServerCredentials.createInsecure(), (error, boundPort) =>
      error ? reject(error) : resolve(boundPort),
    );
  });
}

// Node as the main process of a container ignores "docker stop" unless we handle the signal.
export function exitOnSignal(cleanup: () => void = () => {}): void {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      cleanup();
      process.exit(0);
    });
  }
}
