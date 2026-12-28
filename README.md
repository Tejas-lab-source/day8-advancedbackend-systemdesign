# Day 08/21: gRPC → Traffic Coordination System

Four traffic signal services talk to one coordinator using **typed, binary, streaming calls** (gRPC).
Kill the coordinator and every intersection switches to a safe fixed timer by itself. Start it again and they rejoin.

> **This is a simulation for learning.** All vehicles, the ambulance and the timings are simulated.
> It is not a real traffic safety system.

Part of my series *21 Days of Advanced Backend & System Design*.
New to gRPC? Start with [docs/CONCEPT.md](docs/CONCEPT.md).

## Screenshots and video

<!-- TODO (me): add my files here
![Normal mode](docs/images/normal.png)
![Safe mode after the coordinator was killed](docs/images/safe-mode.png)
Video: https://www.linkedin.com/...
-->
_Screenshots and the video link will go here._

## Architecture

Every box is its own process. Every solid line is gRPC. The dotted lines are not: the browser uses HTTP, and the supervisor controls a child process.

```mermaid
flowchart LR
  subgraph crossings [Intersections]
    A[Intersection A]
    B[Intersection B]
    C[Intersection C]
    D[Intersection D]
  end
  S[Supervisor<br/>demo only] -.->|starts and kills the process| CO[Coordinator]
  crossings -->|client stream: vehicle counts| CO
  CO -->|server stream: signal plans| crossings
  crossings <-->|bidirectional stream: heartbeats and orders| CO
  G[Gateway] -->|unary: city status, ambulance| CO
  crossings -->|server stream: live status| G
  G -->|unary: kill, start| S
  G -.->|HTTP + Server-Sent Events| W[Browser dashboard]
```

The gateway reads the intersections directly. So the dashboard stays alive when the coordinator is dead.

| Call type | Method | Used for |
|---|---|---|
| Unary | `GetCityStatus`, `RequestGreenCorridor` | Ask for status, ask for a green corridor |
| Client streaming | `ReportVehicleCounts` | 5 readings go up, 1 summary comes back |
| Server streaming | `WatchSignalPlan`, `WatchStatus` | New plan each time it changes, live status |
| Bidirectional | `Coordinate` | Heartbeats up, live orders down |

## Run it

### With Docker (Windows, macOS, Linux)

You need Git and [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine with Compose on Linux).
The commands are the same in PowerShell, Terminal and Bash.

```bash
git clone https://github.com/Tejas-lab-source/day8-advancedbackend-systemdesign.git
```

```bash
cd day8-advancedbackend-systemdesign
```

```bash
docker compose up --build
```

Open <http://localhost:8080>. Stop with `Ctrl+C`, then clean up:

```bash
docker compose down
```

### Without Docker

You need [Node.js](https://nodejs.org) 26 (current LTS). Versions from 22.18 also work.

```bash
npm ci
```

```bash
npm start
```

This builds the web page and starts all processes in one terminal, with all logs mixed together. Open <http://localhost:8080>.

Port already used? Copy `.env.example` to `.env` and change the number.

## Try the failure demo

1. Wait about 20 seconds. Busy roads now have longer green times.
2. Click **Kill coordinator**. The coordinator process really gets `SIGKILL`.
3. About 3 seconds later all four cards say **SAFE MODE**, with 8 s green for both roads. The lights keep changing.
4. Click **Start coordinator**. The process number is new, and all four intersections rejoin on their own.
5. "Crossing roads open together" stays at **0 times** for the whole demo.

The same from a terminal:

| | With `npm start` | With Docker Compose |
|---|---|---|
| Kill | `npm run demo:kill` | `docker compose kill coordinator` |
| Start | `npm run demo:start` | `docker compose start coordinator` |
| Ambulance | `npm run demo:ambulance` | `docker compose exec gateway node scripts/demo.ts ambulance` |

After `docker compose kill` the whole container is gone, supervisor included. Then use `docker compose start coordinator`, not the button.

A harder failure is a coordinator that is **frozen**: its connections stay open, but it never answers.
Try `docker compose pause coordinator`, then `docker compose unpause coordinator`.

The logs tell the same story (from a real run):

```text
[DEMO]      20:43:37.927 supervisor     coordinator process 16 is gone (SIGKILL)
[GRPC]      20:43:37.928 intersection-B Coordinate stream lost (UNAVAILABLE), retry 1 in 291 ms
[GRPC]      20:43:38.220 intersection-B Coordinate stream lost (UNAVAILABLE), retry 2 in 309 ms
[SAFE-MODE] 20:43:40.778 intersection-B ON: coordinator is silent, using fixed 8s / 8s green
[GRPC]      20:43:43.359 coordinator    listening on port 50051, process 103
[GRPC]      20:43:44.183 coordinator    intersection B joined (1/4 connected)
[SAFE-MODE] 20:43:44.187 intersection-B OFF: following the coordinator again
```

## Protobuf and JSON size

Real bytes of the same message, from `npm run measure:size`:

| Message | Protobuf | JSON | JSON + gzip |
|---|---|---|---|
| `ReportVehicleCountsRequest` | 7 | 66 | 78 |
| `SignalPlan` | 9 | 87 | 94 |
| `CoordinateRequest` | 9 | 95 | 102 |
| `IntersectionStatus` | 27 | 287 | 192 |

To be fair: this is the message only, without HTTP headers, and gRPC adds 5 bytes to each message.
JSON is the official Protobuf JSON format, which writes long names like `"LIGHT_COLOR_GREEN"`.
Our messages are mostly small numbers, which is the best case for Protobuf. Long text would show a much smaller difference.

## Tests

| Command | What it checks |
|---|---|
| `npm run test:unit` | Signal logic, green-time split, corridor, retry list, schema evolution, all four call types |
| `npm run test:failure` | Real processes: coordinator killed, coordinator frozen, killed during an ambulance trip |
| `npm test` | Everything |
| `npm run typecheck` | TypeScript |

The most important test runs two simulated hours, five times, with a coordinator that crashes, returns and sends random orders.
On every step one of the two crossing roads must be red. The failure tests check the same rule on live processes.

GitHub Actions runs the tests on Linux, Windows and macOS, and does the failure demo with Docker Compose on Linux.

## Folder structure

```text
proto/                  The contract: traffic.proto and demo_control.proto
src/generated/          TypeScript made from the .proto files (never edit by hand)
src/shared/             Settings, timings, logs, gRPC client options, stream reopening
src/coordinator/        Green-time planner, ambulance corridor, gRPC service
src/intersection/       Signal controller, simulated vehicles, link to the coordinator
src/supervisor/         Starts and kills the coordinator process (demo only)
src/gateway/            gRPC on one side, HTTP and Server-Sent Events on the other
web/                    React dashboard
scripts/                Demo commands and the size measurement
tests/unit/             Fast tests
tests/integration/      Failure tests with real processes
docs/                   Concept, speech, recording plan, LinkedIn post
```

After you change a `.proto` file, run `npm run proto:generate`.

## Main choices

- **`@grpc/grpc-js`** is the official gRPC library for Node.js. **`ts-proto`** makes readable TypeScript types, and **`buf`** checks the `.proto` files.
- **Node runs the `.ts` files directly.** It removes the types by itself, so the backend has no build step.
- **Server-Sent Events, not WebSocket.** Live data only goes from server to browser. The buttons are normal POST requests.
- **No database.** The coordinator learns everything again from the intersections after a restart.

## Known limits

- One coordinator. While it is down there is no adaptive timing and no ambulance corridor.
- A corridor that is active during a crash is lost. It is not saved anywhere.
- No TLS and no login. Everything is plain text on one computer. Real services need both (gRPC works well with mutual TLS).
- The supervisor can kill the coordinator on request. This is only for the demo, never for production. The dashboard port is open only on your own computer.
- The vehicle simulation is simple: cars do not drive from one intersection to the next, and there are no turns and no pedestrians.
- The timings are short for the demo. They are not traffic engineering values.
- "Crossing roads open together" checks the status messages (4 per second per intersection). The intersection also checks itself on every 100 ms step, and the tests check the logic.
- The safe-mode seconds in the event list start when the gateway notices the loss. After a kill from outside the UI that can be up to about 2 seconds late, so the number looks smaller.
