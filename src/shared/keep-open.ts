import { setTimeout as sleep } from "node:timers/promises";
import { status, type StatusObject } from "@grpc/grpc-js";
import { backoffMs } from "./backoff.ts";
import type { Logger } from "./log.ts";

// The part of a gRPC stream that keepOpen needs.
export interface OpenStream {
  on(event: "data", listener: () => void): unknown;
  on(event: "status", listener: (status: StatusObject) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
}

// gRPC retries single calls for us, but it cannot restart a broken long stream.
// So we open it again ourselves, forever, with backoff.
// Use this only for streams that are safe to open again.
export async function keepOpen(name: string, open: () => OpenStream, log: Logger): Promise<never> {
  let failures = 0;
  while (true) {
    let gotMessage = false;
    const result = await new Promise<StatusObject>((resolve) => {
      const stream = open();
      stream.on("data", () => {
        if (!gotMessage) log("GRPC", `${name} stream open`);
        gotMessage = true;
      });
      stream.on("error", () => {}); // the same information arrives in "status"
      stream.on("status", resolve);
    });

    if (gotMessage) failures = 0;
    if (gotMessage && result.code === status.DEADLINE_EXCEEDED) {
      log("GRPC", `${name} stream reached its deadline, opening a fresh one`);
      continue;
    }
    const wait = backoffMs(failures);
    failures += 1;
    // Three lines are enough to show the growing wait. After that, retry quietly.
    if (failures <= 3) {
      const note = failures === 3 ? ", then I keep trying quietly" : "";
      log("GRPC", `${name} stream lost (${status[result.code]}), retry ${failures} in ${wait} ms${note}`);
    }
    await sleep(wait);
  }
}
