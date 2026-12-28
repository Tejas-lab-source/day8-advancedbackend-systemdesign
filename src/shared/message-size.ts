import { IntersectionStatus } from "../generated/traffic/v1/traffic.ts";

// Encodes the same message in both formats and counts the real bytes.
export function measureStatus(status: IntersectionStatus): { protobufBytes: number; jsonBytes: number } {
  return {
    protobufBytes: IntersectionStatus.encode(status).finish().length,
    jsonBytes: Buffer.byteLength(JSON.stringify(IntersectionStatus.toJSON(status))),
  };
}
