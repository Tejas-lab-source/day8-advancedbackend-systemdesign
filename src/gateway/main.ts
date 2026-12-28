// The browser cannot speak native gRPC. This gateway speaks gRPC to the services
// and plain HTTP to the browser: GET /api/stream (Server-Sent Events) and a few POSTs.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Metadata, type ServiceError, status } from "@grpc/grpc-js";
import { DemoControlServiceClient, type KillCoordinatorResponse } from "../generated/demo/v1/demo_control.ts";
import {
  CoordinatorServiceClient,
  IntersectionServiceClient,
  type GetCityStatusResponse,
  type WatchStatusResponse,
} from "../generated/traffic/v1/traffic.ts";
import { ADDRESSES, BIND_HOST, INTERSECTION_IDS, PORTS } from "../shared/config.ts";
import { CLIENT_OPTIONS, deadlineIn, INSECURE, unary } from "../shared/grpc-client.ts";
import { exitOnSignal } from "../shared/grpc-server.ts";
import { keepOpen } from "../shared/keep-open.ts";
import { createLogger } from "../shared/log.ts";
import { LONG_STREAM_DEADLINE_MS, UNARY_DEADLINE_MS } from "../shared/timing.ts";
import { CityView } from "./city-view.ts";

const log = createLogger("gateway");
const city = new CityView();
const coordinator = new CoordinatorServiceClient(ADDRESSES.coordinator, INSECURE, CLIENT_OPTIONS);
const demoControl = new DemoControlServiceClient(ADDRESSES.supervisor, INSECURE, CLIENT_OPTIONS);

// ---- gRPC side ----

for (const id of INTERSECTION_IDS) {
  const client = new IntersectionServiceClient(ADDRESSES.intersections[id], INSECURE, CLIENT_OPTIONS);
  const open = () => {
    const stream = client.watchStatus({}, new Metadata(), { deadline: deadlineIn(LONG_STREAM_DEADLINE_MS) });
    stream.on("data", (message: WatchStatusResponse) => {
      if (message.status) city.setIntersection(message.status);
    });
    return stream;
  };
  void keepOpen(`WatchStatus ${id}`, open, log);
}

async function pollCoordinator(): Promise<never> {
  while (true) {
    try {
      const answer = await unary<GetCityStatusResponse>((callback) =>
        coordinator.getCityStatus({}, new Metadata(), { deadline: deadlineIn(UNARY_DEADLINE_MS) }, callback),
      );
      city.setCoordinator(answer);
    } catch {
      city.setCoordinator(undefined);
    }
    await sleep(500);
  }
}
void pollCoordinator();

// Each button in the UI is one unary gRPC call with a deadline.
const ACTIONS: Record<string, () => Promise<unknown>> = {
  "/api/coordinator/kill": async () => {
    const answer = await unary<KillCoordinatorResponse>((callback) =>
      demoControl.killCoordinator({}, new Metadata(), { deadline: deadlineIn(UNARY_DEADLINE_MS) }, callback),
    );
    log("DEMO", `killed coordinator process ${answer.killedProcessId}`);
    city.setCoordinator(undefined); // do not wait for the next poll to notice
    return answer;
  },
  "/api/coordinator/start": () =>
    unary((callback) =>
      demoControl.startCoordinator({}, new Metadata(), { deadline: deadlineIn(UNARY_DEADLINE_MS) }, callback),
    ),
  "/api/ambulance": () => {
    // The id is created once, before any retry, so a retry cannot send a second ambulance.
    const corridorId = randomUUID();
    return unary((callback) =>
      coordinator.requestGreenCorridor(
        { corridorId },
        new Metadata(),
        { deadline: deadlineIn(UNARY_DEADLINE_MS) },
        callback,
      ),
    );
  },
};

// ---- Browser side ----

const browsers = new Set<ServerResponse>();
setInterval(() => {
  if (browsers.size === 0) return;
  const event = `data: ${JSON.stringify(city.snapshot())}\n\n`;
  for (const browser of browsers) if (!browser.writableNeedDrain) browser.write(event);
}, 250);

const WEB_FOLDER = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};

async function sendFile(urlPath: string, response: ServerResponse): Promise<void> {
  const file = join(WEB_FOLDER, normalize(urlPath === "/" ? "/index.html" : urlPath));
  try {
    if (!file.startsWith(WEB_FOLDER)) throw new Error("outside the web folder");
    const content = await readFile(file);
    response.writeHead(200, { "content-type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(content);
  } catch {
    response.writeHead(404).end("Not found. Did you run: npm run build:web ?");
  }
}

function sendJson(response: ServerResponse, code: number, body: unknown): void {
  response.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body));
}

const web = createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;

  if (request.method === "POST") {
    const action = ACTIONS[path];
    if (!action) return sendJson(response, 404, { error: "unknown action" });
    try {
      sendJson(response, 200, await action());
    } catch (error) {
      const { code, details } = error as ServiceError;
      log("HTTP", `${path} failed: ${status[code]} ${details}`);
      sendJson(response, 502, { error: `${status[code]}: ${details}` });
    }
    return;
  }

  if (path === "/healthz") return sendJson(response, 200, { status: "ok" });
  if (path === "/api/snapshot") return sendJson(response, 200, city.snapshot());
  if (path === "/api/stream") {
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    browsers.add(response);
    request.on("close", () => browsers.delete(response));
    return;
  }
  await sendFile(path, response);
});

web.listen(PORTS.gateway, BIND_HOST, () => log("HTTP", `dashboard ready: http://localhost:${PORTS.gateway}`));
exitOnSignal();
