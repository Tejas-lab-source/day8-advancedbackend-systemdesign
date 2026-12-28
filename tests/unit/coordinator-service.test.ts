// A real gRPC server and client in one process: all four call types.
import { once } from "node:events";
import { Metadata, Server, ServerCredentials, status } from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCoordinator } from "../../src/coordinator/coordinator-service.ts";
import {
  type CoordinateResponse,
  CoordinatorServiceClient,
  CoordinatorServiceService,
  type GetCityStatusResponse,
  type ReportVehicleCountsResponse,
  type RequestGreenCorridorResponse,
  type WatchSignalPlanResponse,
} from "../../src/generated/traffic/v1/traffic.ts";
import { CLIENT_OPTIONS, deadlineIn, INSECURE, unary } from "../../src/shared/grpc-client.ts";

const server = new Server();
let client: CoordinatorServiceClient;
const options = () => ({ deadline: deadlineIn(5_000) });

beforeAll(async () => {
  server.addService(CoordinatorServiceService, createCoordinator(() => {}).service);
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync("127.0.0.1:0", ServerCredentials.createInsecure(), (error, bound) => (error ? reject(error) : resolve(bound))),
  );
  client = new CoordinatorServiceClient(`127.0.0.1:${port}`, INSECURE, CLIENT_OPTIONS);
});
afterAll(() => {
  client.close();
  server.forceShutdown();
});

const requestCorridor = (corridorId: string) =>
  unary<RequestGreenCorridorResponse>((callback) => client.requestGreenCorridor({ corridorId }, new Metadata(), options(), callback));

describe("coordinator over real gRPC", () => {
  it("client stream changes the plan, and the server stream delivers it", async () => {
    const watch = client.watchSignalPlan({ intersectionId: "A" }, new Metadata(), options());
    watch.on("error", () => {}); // we cancel it below
    const [first] = (await once(watch, "data")) as [WatchSignalPlanResponse];
    expect(first.plan).toMatchObject({ version: 1, northSouthGreenSeconds: 10, eastWestGreenSeconds: 10 });

    const nextPlan = once(watch, "data") as Promise<[WatchSignalPlanResponse]>;
    const summary = await unary<ReportVehicleCountsResponse>((callback) => {
      const counts = client.reportVehicleCounts(new Metadata(), options(), callback);
      counts.write({ intersectionId: "A", northSouthArrivals: 1, eastWestArrivals: 4 });
      counts.write({ intersectionId: "A", northSouthArrivals: 1, eastWestArrivals: 4 });
      counts.end();
    });
    expect(summary).toEqual({ readingsReceived: 2, totalVehicles: 10 });
    expect((await nextPlan)[0].plan).toMatchObject({ version: 2, northSouthGreenSeconds: 7, eastWestGreenSeconds: 13 });
    watch.cancel();
  });

  it("refuses an ambulance while the intersections are not connected", async () => {
    await expect(requestCorridor("too-early")).rejects.toMatchObject({ code: status.FAILED_PRECONDITION });
  });

  it("bidirectional stream carries the corridor order, and a repeated request is harmless", async () => {
    const streams = ["A", "B", "D"].map((intersectionId) => {
      const stream = client.coordinate(new Metadata(), options());
      stream.on("error", () => {});
      stream.write({ intersectionId, lights: undefined });
      return stream;
    });
    const replies = await Promise.all(streams.map((stream) => once(stream, "data") as Promise<[CoordinateResponse]>));
    expect(replies.map(([reply]) => reply.holdGreenAxis)).toEqual([0, 0, 0]);

    const orders = streams.map((stream) => once(stream, "data") as Promise<[CoordinateResponse]>);
    const firstTry = await requestCorridor("trip-1");
    const retry = await requestCorridor("trip-1");
    expect(retry).toEqual(firstTry);
    expect((await Promise.all(orders)).map(([order]) => order.holdGreenAxis)).toEqual([2, 2, 1]);
    await expect(requestCorridor("trip-2")).rejects.toMatchObject({ code: status.FAILED_PRECONDITION });

    const city = await unary<GetCityStatusResponse>((callback) => client.getCityStatus({}, new Metadata(), options(), callback));
    expect(city.connectedIntersections).toEqual(["A", "B", "D"]);
    for (const stream of streams) stream.cancel();
  });

  it("a stream ends when its deadline passes", async () => {
    const watch = client.watchSignalPlan({ intersectionId: "B" }, new Metadata(), { deadline: deadlineIn(300) });
    watch.on("data", () => {});
    const [error] = await new Promise<[{ code: number }]>((resolve) => watch.on("error", (e) => resolve([e as never])));
    expect(error.code).toBe(status.DEADLINE_EXCEEDED);
  });
});
