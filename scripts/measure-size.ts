// Real bytes of the same message in Protobuf and in JSON. Run: npm run measure:size
import { gzipSync } from "node:zlib";
import {
  CoordinateRequest,
  IntersectionStatus,
  ReportVehicleCountsRequest,
  SignalPlan,
} from "../src/generated/traffic/v1/traffic.ts";

// Example values. The size changes a little with the values.
const plan: SignalPlan = { intersectionId: "A", version: 7, northSouthGreenSeconds: 4, eastWestGreenSeconds: 16 };
const heartbeat: CoordinateRequest = { intersectionId: "A", lights: { northSouth: 1, eastWest: 3 } };
const count: ReportVehicleCountsRequest = { intersectionId: "A", northSouthArrivals: 1, eastWestArrivals: 2 };
const status: IntersectionStatus = {
  intersectionId: "A",
  mode: 2,
  lights: { northSouth: 1, eastWest: 3 },
  phaseRemainingMs: 8400,
  northSouthGreenSeconds: 4,
  eastWestGreenSeconds: 16,
  holdGreenAxis: 0,
  northSouthQueue: 3,
  eastWestQueue: 6,
  northSouthPassed: 120,
  eastWestPassed: 480,
};

const messages = [
  { message: "ReportVehicleCountsRequest", binary: ReportVehicleCountsRequest.encode(count).finish(), json: ReportVehicleCountsRequest.toJSON(count) },
  { message: "SignalPlan", binary: SignalPlan.encode(plan).finish(), json: SignalPlan.toJSON(plan) },
  { message: "CoordinateRequest", binary: CoordinateRequest.encode(heartbeat).finish(), json: CoordinateRequest.toJSON(heartbeat) },
  { message: "IntersectionStatus", binary: IntersectionStatus.encode(status).finish(), json: IntersectionStatus.toJSON(status) },
];

console.table(
  messages.map(({ message, binary, json }) => {
    const text = JSON.stringify(json);
    const jsonBytes = Buffer.byteLength(text);
    return {
      message,
      protobuf: binary.length,
      json: jsonBytes,
      "json gzip": gzipSync(text).length,
      "json / protobuf": `${(jsonBytes / binary.length).toFixed(1)}x`,
    };
  }),
);
console.log("Bytes of the message only. On the wire gRPC adds 5 bytes per message, and HTTP/2 or HTTP/1.1 adds headers.");
console.log("\nSignalPlan as JSON:    ", JSON.stringify(SignalPlan.toJSON(plan)));
console.log("SignalPlan as Protobuf:", Buffer.from(SignalPlan.encode(plan).finish()).toString("hex").match(/../g)?.join(" "));
