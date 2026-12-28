import { Axis, LightColor, type Lights } from "../generated/traffic/v1/traffic.ts";

// THE safety rule. A light that is yellow still lets cars through,
// so a road counts as "closed" only when it is red.
export function isSafe(lights: Lights): boolean {
  return lights.northSouth === LightColor.LIGHT_COLOR_RED || lights.eastWest === LightColor.LIGHT_COLOR_RED;
}

export function isGreen(lights: Lights | undefined, axis: Axis): boolean {
  const color = axis === Axis.AXIS_NORTH_SOUTH ? lights?.northSouth : lights?.eastWest;
  return color === LightColor.LIGHT_COLOR_GREEN;
}

export function axisName(axis: Axis): string {
  return axis === Axis.AXIS_NORTH_SOUTH ? "north-south" : "east-west";
}
