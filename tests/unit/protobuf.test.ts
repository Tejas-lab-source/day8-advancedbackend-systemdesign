import { BinaryWriter } from "@bufbuild/protobuf/wire";
import { describe, expect, it } from "vitest";
import { DemoControlServiceService } from "../../src/generated/demo/v1/demo_control.ts";
import { CoordinatorServiceService, SignalPlan } from "../../src/generated/traffic/v1/traffic.ts";
import { RETRY_CONFIG } from "../../src/shared/grpc-client.ts";
import { measureStatus } from "../../src/shared/message-size.ts";

const plan: SignalPlan = { intersectionId: "A", version: 7, northSouthGreenSeconds: 4, eastWestGreenSeconds: 16 };

describe("schema evolution", () => {
  it("an old client ignores a new field it does not know", () => {
    // A future server adds "string reason = 5". Tag = field number 5, wire type 2 (text).
    const fromNewServer = new BinaryWriter().raw(SignalPlan.encode(plan).finish()).tag(5, 2).string("rush hour").finish();
    expect(SignalPlan.decode(fromNewServer)).toEqual(plan);
  });

  it("a new client reads a missing field as its default value", () => {
    const fromOldServer = new BinaryWriter().tag(1, 2).string("A").finish();
    expect(SignalPlan.decode(fromOldServer)).toEqual({
      intersectionId: "A",
      version: 0,
      northSouthGreenSeconds: 0,
      eastWestGreenSeconds: 0,
    });
  });
});

describe("message size", () => {
  it("is smaller in Protobuf than in JSON for our status message", () => {
    const size = measureStatus({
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
    });
    expect(size.protobufBytes).toBeLessThan(size.jsonBytes);
  });
});

describe("retry list", () => {
  const retried = RETRY_CONFIG.methodConfig.flatMap((config) => config.name.map((name) => `/${name.service}/${name.method}`));

  it("only names methods that really exist", () => {
    const paths = [...Object.values(CoordinatorServiceService), ...Object.values(DemoControlServiceService)].map((method) => method.path);
    for (const path of retried) expect(paths).toContain(path);
  });

  it("leaves out calls that are not safe to repeat", () => {
    expect(retried).not.toContain(DemoControlServiceService.killCoordinator.path);
    expect(retried).not.toContain(CoordinatorServiceService.reportVehicleCounts.path);
  });
});
