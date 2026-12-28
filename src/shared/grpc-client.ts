import { credentials, type ClientOptions, type ServiceError } from "@grpc/grpc-js";

// gRPC has retries built in. We turn them on ONLY for the methods listed here,
// because repeating them does no harm. KillCoordinator and ReportVehicleCounts
// are left out on purpose: repeating them could kill twice or count cars twice.
export const RETRY_CONFIG = {
  methodConfig: [
    {
      name: [
        { service: "traffic.v1.CoordinatorService", method: "GetCityStatus" },
        { service: "traffic.v1.CoordinatorService", method: "RequestGreenCorridor" },
        { service: "demo.v1.DemoControlService", method: "StartCoordinator" },
      ],
      retryPolicy: {
        maxAttempts: 4,
        initialBackoff: "0.1s",
        maxBackoff: "0.5s",
        backoffMultiplier: 2,
        retryableStatusCodes: ["UNAVAILABLE"],
      },
    },
  ],
};

export const CLIENT_OPTIONS: ClientOptions = {
  "grpc.service_config": JSON.stringify(RETRY_CONFIG),
  // By default gRPC waits longer and longer (up to 2 minutes) before it reconnects.
  // We cap the wait so an intersection rejoins soon after the coordinator returns.
  "grpc.initial_reconnect_backoff_ms": 300,
  "grpc.max_reconnect_backoff_ms": 2_000,
  // A restarted container can get a new IP address, so ask DNS again quickly (default: 30 s).
  "grpc.dns_min_time_between_resolutions_ms": 1_000,
  // These are private service-to-service calls. Do not send them through a web proxy.
  "grpc.enable_http_proxy": 0,
};

// Plain text, no TLS. Fine on one laptop, wrong for production (see README, known limits).
export const INSECURE = credentials.createInsecure();

export function deadlineIn(ms: number): Date {
  return new Date(Date.now() + ms);
}

// Turns gRPC's callback style into a promise.
export function unary<Response>(
  call: (callback: (error: ServiceError | null, response: Response) => void) => void,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    call((error, response) => (error ? reject(error) : resolve(response)));
  });
}
