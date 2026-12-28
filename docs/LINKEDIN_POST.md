🚀 Day 08/21 (Advanced Backend & System Design) — gRPC → Traffic Coordination System

❓ Problem

Four traffic signals must agree with each other all day. If every update is a separate request with a big text message, that is a lot of waiting and guessing. And what happens when the control room dies?

Signal A ──►
Signal B ──►  Coordinator ❌ down. Now what?
Signal C ──►
Signal D ──►

💡 The concept

1. One .proto file is the contract. Client and server code is generated from it.
2. Messages are binary. My signal plan is 9 bytes in Protobuf and 87 bytes in JSON (measured, message only).
3. HTTP/2 keeps one connection open and runs many calls on it.
4. Four call types: unary, client streaming, server streaming, bidirectional.
5. Every call gets a deadline. Only calls that are safe to repeat are retried.

📖 Definitions

RPC: calling a function that runs in another service.
Deadline: the moment when the client stops waiting.
Backoff: waiting longer after each failed try.
Lease: "this order is valid for 3 seconds, then decide on your own."

🛠️ The Project

4 intersection services and 1 coordinator, each a separate process, talking only over gRPC (Node.js + TypeScript). A small gateway feeds a live React dashboard, because browsers cannot speak native gRPC.

✅ Busy roads get longer green time
✅ An ambulance gets a green corridor
✅ I kill the coordinator with SIGKILL: after 3 seconds of silence, every signal uses a safe fixed timer
✅ I start it again: all four rejoin on their own
✅ A test checks that two crossing roads are never green together

📜 Real logs

[DEMO] coordinator process 16 is gone (SIGKILL)
[GRPC] Coordinate stream lost (UNAVAILABLE), retry 1 in 291 ms
[SAFE-MODE] ON: coordinator is silent, using fixed 8s / 8s green
[SAFE-MODE] OFF: following the coordinator again

My lesson: do not ask only "is it fast?". Also ask "is it safe when the other side is silent?"

(This is a simulation, not a real traffic safety system.)

💼 Open to Backend & Distributed Systems opportunities

Code -> https://github.com/Tejas-lab-source/day8-advancedbackend-systemdesign

#gRPC #SystemDesign #BackendDevelopment #DistributedSystems #NodeJS #TypeScript
