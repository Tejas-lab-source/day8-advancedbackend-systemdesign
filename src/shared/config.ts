import { existsSync } from "node:fs";

// Every service reads its settings here. The defaults work without a .env file.
if (existsSync(".env")) process.loadEnvFile(".env");

const env = process.env;

export const INTERSECTION_IDS = ["A", "B", "C", "D"] as const;
export type IntersectionId = (typeof INTERSECTION_IDS)[number];

// 127.0.0.1 means "only this computer". Docker Compose sets 0.0.0.0 so containers can reach each other.
export const BIND_HOST = env.BIND_HOST ?? "127.0.0.1";

// Not the usual gRPC port 50051: Windows often reserves ports in that range (error EACCES).
export const PORTS = {
  gateway: Number(env.GATEWAY_PORT ?? 8080),
  supervisor: Number(env.SUPERVISOR_PORT ?? 7050),
  coordinator: Number(env.COORDINATOR_PORT ?? 7051),
  intersections: {
    A: Number(env.INTERSECTION_A_PORT ?? 7061),
    B: Number(env.INTERSECTION_B_PORT ?? 7062),
    C: Number(env.INTERSECTION_C_PORT ?? 7063),
    D: Number(env.INTERSECTION_D_PORT ?? 7064),
  },
};

// Where clients find each server. In Docker Compose these are service names.
export const ADDRESSES = {
  supervisor: env.SUPERVISOR_ADDRESS ?? `127.0.0.1:${PORTS.supervisor}`,
  coordinator: env.COORDINATOR_ADDRESS ?? `127.0.0.1:${PORTS.coordinator}`,
  intersections: {
    A: env.INTERSECTION_A_ADDRESS ?? `127.0.0.1:${PORTS.intersections.A}`,
    B: env.INTERSECTION_B_ADDRESS ?? `127.0.0.1:${PORTS.intersections.B}`,
    C: env.INTERSECTION_C_ADDRESS ?? `127.0.0.1:${PORTS.intersections.C}`,
    D: env.INTERSECTION_D_ADDRESS ?? `127.0.0.1:${PORTS.intersections.D}`,
  },
};

export function parseIntersectionId(value: string | undefined): IntersectionId {
  const id = INTERSECTION_IDS.find((known) => known === value);
  if (!id) throw new Error(`Intersection must be one of ${INTERSECTION_IDS.join(", ")}, got "${value}"`);
  return id;
}
