// Usage: node src/shared/health-check.ts host:port
// Exit code 0 = healthy. Docker Compose runs this inside each container.
import { makeGenericClientConstructor, type ServiceError } from "@grpc/grpc-js";
import { service } from "grpc-health-check";
import { CLIENT_OPTIONS, deadlineIn, INSECURE } from "./grpc-client.ts";

const address = process.argv[2] ?? "127.0.0.1:50051";
const HealthClient = makeGenericClientConstructor(service, "Health");
const client = new HealthClient(address, INSECURE, CLIENT_OPTIONS);

client.check!(
  { service: "" },
  { deadline: deadlineIn(2_000) },
  (error: ServiceError | null, response?: { status: string }) => {
    console.log(error ? `unhealthy: ${error.message}` : response?.status);
    process.exit(response?.status === "SERVING" ? 0 : 1);
  },
);
