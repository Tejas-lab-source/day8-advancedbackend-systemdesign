# gRPC, explained from zero

## 1. The problem, with one everyday example

Think of four traffic police officers at four crossings, and one control room.

If they send **letters**, every message needs an envelope, an address and a wait for the answer.
Also, each officer writes in a free style. The control room must guess what each letter means.

If they use a **phone line with an agreed form**, it is different. The line stays open. Both sides can speak at any time.
Everybody uses the same form, so nobody has to guess.

Services in a backend have the same problem. They talk all day. They need calls that are fast, that stay open, and that both sides understand in the same way.

## 2. The simple idea

1. You write down the messages and the calls in one file. This is the contract.
2. A tool turns this file into code for the client and for the server.
3. Your code calls a method on another computer almost like a local function.
4. The data travels as small binary messages over one open connection.

This is **gRPC**. It is an open source framework, first made at Google.

### The words you need

- **RPC** (Remote Procedure Call): calling a function that runs in another process or on another computer.
- **Client**: the side that starts the call. **Server**: the side that answers.
- **Protocol Buffers** (short: **Protobuf**): the language for the contract, and also the binary format of the messages.
- **Binary**: raw bytes for machines, not text for humans.
- **Stream**: a call that carries many messages, one after another, instead of just one.
- **HTTP/2**: the version of HTTP that gRPC uses to move its bytes.

### RPC and REST

**REST** thinks in *things*: `GET /intersections/A`. You use a few fixed verbs (GET, POST, PUT, DELETE), and usually JSON.
**RPC** thinks in *actions*: `RequestGreenCorridor(...)`. You name the action yourself.

Neither is "better". REST is easy to open to the whole world. gRPC is comfortable between your own services.

## 3. How it works, step by step

### Protocol Buffers and field numbers

This is a message from our contract, `proto/traffic/v1/traffic.proto`:

```proto
message SignalPlan {
  string intersection_id = 1;
  uint32 version = 2;
  uint32 north_south_green_seconds = 3;
  uint32 east_west_green_seconds = 4;
}
```

`= 1` is not a value. It is the **field number**. On the network, Protobuf sends the number and not the name.
Here is the same plan in both formats (from `npm run measure:size`):

```text
JSON, 87 bytes:    {"intersectionId":"A","version":7,"northSouthGreenSeconds":4,"eastWestGreenSeconds":16}
Protobuf, 9 bytes: 0a 01 41   10 07   18 04   20 10
```

How to read the 9 bytes:

| Bytes | Meaning |
|---|---|
| `0a 01 41` | Field 1, a text, length 1, the letter `A` |
| `10 07` | Field 2, a number, value 7 |
| `18 04` | Field 3, a number, value 4 |
| `20 10` | Field 4, a number, value 16 (10 in hexadecimal) |

So the names cost nothing. But without the contract the bytes are hard to understand. That is the price.

### HTTP/2 multiplexing

With HTTP/1.1, one connection handles one request at a time. For more, the client opens more connections.

HTTP/2 cuts everything into small pieces called **frames**. Each frame has a stream number.
So many calls can share **one TCP connection** at the same time. This is **multiplexing**.
Our intersections use this: each one runs three streams to the coordinator over one connection.

One limit: below HTTP/2 there is still one TCP connection. If one packet is lost, all streams on that connection wait for it.

### The four call types

| Type | Messages | In our project |
|---|---|---|
| **Unary** | 1 request, 1 response | `GetCityStatus`: how is the city? |
| **Client streaming** | many requests, 1 response | `ReportVehicleCounts`: 5 readings, then 1 summary |
| **Server streaming** | 1 request, many responses | `WatchSignalPlan`: tell me each new plan |
| **Bidirectional streaming** | many in both directions, at any time | `Coordinate`: heartbeats up, orders down |

In the `.proto` file, only the word `stream` makes the difference:

```proto
rpc GetCityStatus(GetCityStatusRequest) returns (GetCityStatusResponse);
rpc ReportVehicleCounts(stream ReportVehicleCountsRequest) returns (ReportVehicleCountsResponse);
rpc WatchSignalPlan(WatchSignalPlanRequest) returns (stream WatchSignalPlanResponse);
rpc Coordinate(stream CoordinateRequest) returns (stream CoordinateResponse);
```

### Deadlines and cancellation

A **deadline** is the moment when the client stops waiting. After it, the call ends with the status `DEADLINE_EXCEEDED`.
By default a gRPC call has **no deadline**. It could wait forever. So we set one on every call.

**Cancellation** means "I do not need the answer any more". The client can cancel a call, and a passed deadline also cancels it.
The server hears about it (in Node: the `cancelled` event). But the server must stop its own work. gRPC cannot stop it for you.

### All of it in one picture

```mermaid
sequenceDiagram
  participant V as Gateway
  participant I as Intersection A
  participant C as Coordinator

  I->>C: Coordinate (bidirectional stream opens)
  loop every 500 ms
    I->>C: heartbeat: my lights
    C->>I: order: no hold
  end
  I->>C: WatchSignalPlan (one request)
  C-->>I: plan v1: 10 s and 10 s
  I->>C: ReportVehicleCounts (5 readings, one per second)
  C-->>I: summary: 5 readings
  C-->>I: plan v2: 8 s and 12 s, east-west is busy
  V->>C: RequestGreenCorridor (unary)
  C-->>V: corridor is clearing
  C->>I: order: hold east-west green
  Note over C: coordinator is killed
  Note over I: 3 s of silence, so fixed-time mode
  I->>C: open the streams again, with backoff
  C->>I: order: no hold
  Note over I: follows the coordinator again
```

## 4. How our code does it

**The contract** is `proto/traffic/v1/traffic.proto`. The command `npm run proto:generate` turns it into `src/generated/`.

**The server** implements the generated interface, in `src/coordinator/coordinator-service.ts`. Forget a method and TypeScript complains:

```ts
watchSignalPlan(call) {
  const { intersectionId } = call.request;
  const watchers = planStreams.get(intersectionId) ?? new Set();
  planStreams.set(intersectionId, watchers.add(call));
  sendPlan(call, planFor(intersectionId));
  // "cancelled" also fires when the deadline passes or the connection breaks.
  call.on("cancelled", () => watchers.delete(call));
},
```

**The client** gets a class with typed methods, in `src/intersection/coordinator-link.ts`:

```ts
const stream = this.#client.watchSignalPlan({ intersectionId: this.#id }, new Metadata(), {
  deadline: deadlineIn(LONG_STREAM_DEADLINE_MS),
});
```

**Longer green for busy roads** is in `src/coordinator/planner.ts`. Two roads share 20 seconds of green.
The busy road gets more, but each road gets at least 4 seconds.

**The green corridor** is in `src/coordinator/corridor.ts`. The route is A → B → D. The coordinator asks these three to hold green.
It waits until their heartbeats say "my light is green". Then the ambulance drives, and each intersection is freed after it passed.

**The safety rule** is in `src/intersection/signal-controller.ts`. The signal is always in exactly one of six phases:

```ts
const PHASES = [
  { axis: AXIS_NORTH_SOUTH, color: GREEN },
  { axis: AXIS_NORTH_SOUTH, color: YELLOW },
  { axis: AXIS_NORTH_SOUTH, color: RED }, // all red
  { axis: AXIS_EAST_WEST, color: GREEN },
  { axis: AXIS_EAST_WEST, color: YELLOW },
  { axis: AXIS_EAST_WEST, color: RED }, // all red
];
```

A phase has one active road. The other road is always red. So "both green" cannot even be written down.
The coordinator can only change **how long** a green lasts. It can never skip yellow or change the order.

**The browser** cannot call gRPC directly. gRPC needs low-level control of HTTP/2, and it sends the final status in **trailers** (headers that come after the body).
JavaScript in a browser gives no access to these parts. So `src/gateway/main.ts` speaks gRPC to the services, and sends JSON to the browser with **Server-Sent Events** (one long HTTP response that keeps sending text).
Other solutions are **gRPC-Web** (usually with a proxy such as Envoy) and **Connect**.

## 5. What happens when things fail

### The coordinator is killed

1. The connections break. Each stream ends with the status `UNAVAILABLE`.
2. The signal does not care yet. It has a **lease**: each message from the coordinator is valid for 3 seconds.
3. No new message for 3 seconds: the lease ends. The intersection uses its fixed plan, 8 s and 8 s. This decision is local. It needs no network.
4. In the background, `src/shared/keep-open.ts` tries to open the streams again.
5. The coordinator returns. It has a new process and an empty memory. The streams open, a message renews the lease, and the intersection follows again.

Why wait 3 seconds? A short network problem should not change the traffic. The price is a slower reaction. This is a normal trade-off.

### The coordinator is frozen

This is harder. The process still exists and the connection is still open, so there is no error. There is only silence.
The lease handles this in the same way. That is why we watch for **messages**, not for connections.

### Retries

**Backoff** means: wait longer after each failed try. **Jitter** means: add a random part, so not all clients return at the same moment.

Repeat a call only if doing it twice is harmless. Such a call is **idempotent**. In `src/shared/grpc-client.ts`:

| Call | Retry? | Why |
|---|---|---|
| `GetCityStatus` | Yes | It only reads |
| `RequestGreenCorridor` | Yes | The client sends an id. The same id never starts a second trip |
| `StartCoordinator` | Yes | Starting a running process does nothing |
| `ReportVehicleCounts` | No | Cars could be counted twice. The next window is fresher anyway |
| `KillCoordinator` | No | A late retry could kill the new coordinator |

gRPC can retry the short calls for us (the `retryPolicy` setting). It cannot repair a long stream that already delivered messages.
So we open `WatchSignalPlan`, `Coordinate` and `WatchStatus` again in our own code. This is safe, because they only carry the current state.

Important: `DEADLINE_EXCEEDED` and `UNAVAILABLE` do not prove that the server did nothing. Maybe only the answer was lost.

### The contract changes

Services are not updated at the same second. Old and new versions must understand each other. This is **schema evolution**:

- You may **add** a field with a new number. Old code skips numbers it does not know.
- New code that reads an old message gets the default value: `0`, empty text or `false`.
- **Never** change a field number, and never use an old number again. The old bytes would get a new meaning.
- When you delete a field, write `reserved 3;` so nobody uses that number again.
- Do not change a type, unless you know that the two types are compatible.
- The first enum value must be 0. Use it for "unspecified".

`tests/unit/protobuf.test.ts` proves the first two rules. In pull requests, `buf breaking` checks for dangerous changes.

## 6. What changes with many servers and many users

### Load balancing has a trap

A **load balancer** shares the traffic between many servers. A simple one works per **connection** (called layer 4).
But a gRPC client opens one connection and keeps it for hours. All its calls go to the same server.
You add three new servers, and they get almost nothing.

Three solutions:

1. **A proxy that understands HTTP/2** (layer 7, for example Envoy). It shares each *call*, not each connection.
2. **Client-side load balancing.** The client knows all server addresses and takes turns (`round_robin`). The default is `pick_first`: one server only.
3. **A maximum connection age** on the server. Clients must reconnect from time to time, and then find new servers.

A stream that is already open stays on its server. No balancer can move it. This is one more reason for a deadline on streams.
Ours is 5 minutes. After that the client opens a fresh one.

### Other changes

- **One coordinator is not enough.** Split the city: one coordinator for each area. For each area keep a standby, and use **leader election** so only one is active at a time.
- **State.** Our coordinator keeps everything in memory. With several copies, a stream and its state must be on the same server, or the state must move to a shared store.
- **Slow readers.** If a client reads slowly, messages fill the memory of the server. HTTP/2 has **flow control**, but your code must respect it. Our intersections skip a status update when the reader is behind.
- **Everybody returns at once.** After a restart, thousands of clients reconnect together. Jitter spreads them.
- **Security.** Use TLS, and check who is calling.

## 7. When to use it, and when not

**Use gRPC** between your own backend services, when you have many small calls, when you need streaming, or when teams use different languages.

**Do not use it** for a public API for unknown developers, for a simple website with a few requests, or when you want to test everything with just a browser.

| | gRPC | REST + JSON | WebSocket | Message queue (Kafka, RabbitMQ) |
|---|---|---|---|---|
| Contract | Required, `.proto` | Optional, OpenAPI | You make your own | Optional |
| Format | Binary | Text, easy to read | Anything | Anything |
| Streaming | 4 call types | Limited (for example SSE) | Both directions | Yes, through the broker |
| From a browser | Needs a proxy or gateway | Yes | Yes | Needs a gateway |
| Simple HTTP caching | No | Yes | No | No |
| Receiver is offline | Call fails | Call fails | Connection fails | Message can wait |
| Good for | Service to service | Public APIs, CRUD | Chat, games, live pages | Work that can happen later |

Why not a queue here? An old traffic order is useless. If the coordinator is dead, we want to know it now.

## 8. Common mistakes and wrong beliefs

- **"gRPC is always faster than REST."** Not always. Small binary messages and one connection help. But a slow database query is slow in both. Measure your own case.
- **"Protobuf is encrypted."** No. It is only hard to read. You still need TLS.
- **"A dead server always gives an error quickly."** No. A frozen server gives only silence. You need deadlines and heartbeats.
- **Forgetting the deadline.** The default is to wait forever.
- **Retrying everything.** Some calls do damage when they run twice.
- **Using a field number again** after deleting a field.
- **Opening a new connection for each call.** Create the client once and keep it.
- **Forgetting the reconnect limit.** By default, gRPC can wait up to 2 minutes between connection attempts. We set 2 seconds, so the intersections rejoin quickly.
- **"Streaming is always better."** A unary call is easier to retry, balance and debug. Stream only when you have a reason.

## 9. Eight interview questions

**1. What is the difference between REST and gRPC?**
REST works with resources and usually JSON over any HTTP version. gRPC calls methods from a strict contract, with binary messages over HTTP/2, and has streaming. I would use REST for public APIs and gRPC between internal services.

**2. Why do Protobuf fields have numbers?**
The number identifies the field on the network instead of the name. This makes messages small. It also lets old and new versions work together, as long as a number never changes its meaning.

**3. What is HTTP/2 multiplexing?**
Many calls share one TCP connection at the same time. The data is cut into frames, and each frame has a stream number. A lost TCP packet can still delay all of them.

**4. Name the four call types with an example.**
Unary: get status. Client streaming: send many vehicle counts, get one summary. Server streaming: receive plan updates. Bidirectional: heartbeats and orders at the same time.

**5. What happens when a deadline passes?**
The client gets `DEADLINE_EXCEEDED`, and the call is cancelled. The server is told, but its code must stop the work. The work may already be done, so a retry must be safe.

**6. Why can a normal load balancer be a problem for gRPC?**
It balances connections, but gRPC keeps one connection for a long time. So all calls go to one server. Use a layer 7 proxy or client-side balancing, and limit the connection age.

**7. Why can a browser not call gRPC directly?**
Browser JavaScript cannot control HTTP/2 frames or read trailers, and native gRPC needs them. Use gRPC-Web, Connect or a gateway.

**8. How does your project stay safe when the coordinator dies?**
Each message from the coordinator is a 3-second lease. When it ends, the intersection uses a local fixed plan. The signal is one state machine where only one road can be open, so no network failure can make both green.

## 10. Read this just before recording

1. gRPC lets one service call a method in another service, almost like a local function.
2. The `.proto` file is the contract. Code for both sides is generated from it.
3. Messages are binary. Field numbers travel, names do not. Our signal plan is 9 bytes, and 87 bytes as JSON.
4. HTTP/2 puts many calls on one connection. This is multiplexing.
5. Four call types: unary, client streaming, server streaming, bidirectional.
6. Every call has a deadline. Only calls that are safe to repeat are retried, with backoff.
7. The coordinator gives busy roads more green, and opens a green corridor for the ambulance.
8. Kill it: after 3 seconds of silence, each intersection uses its own fixed timer. Then it rejoins by itself.
9. Both roads can never be green, because the signal has only one active road at a time.
10. At scale: balance calls, not connections. Browsers need a gateway.
