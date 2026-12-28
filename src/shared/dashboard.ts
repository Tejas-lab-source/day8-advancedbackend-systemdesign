// What the gateway sends to the browser, as JSON. Both sides import these types.
export type Light = "red" | "yellow" | "green";

export interface RoadView {
  light: Light;
  greenSeconds: number;
  queue: number; // simulated vehicles
  passed: number; // simulated vehicles
}

export interface IntersectionView {
  id: string;
  online: boolean;
  mode: "coordinated" | "fixed-time";
  secondsLeft: number;
  heldForAmbulance: "north-south" | "east-west" | null;
  northSouth: RoadView;
  eastWest: RoadView;
}

export interface CallCountsView {
  unaryCalls: number;
  clientStreamMessages: number;
  serverStreamMessages: number;
  bidiStreamMessages: number;
}

export interface CoordinatorView {
  online: boolean;
  processId: number | null;
  connected: string[];
  callCounts: CallCountsView | null;
}

export interface EventView {
  id: number;
  time: string;
  kind: "good" | "bad" | "info";
  text: string;
}

export interface DashboardSnapshot {
  coordinator: CoordinatorView;
  ambulance: { state: "clearing" | "driving"; intersectionsPassed: number } | null;
  intersections: IntersectionView[];
  // Every status message is checked: is at least one of the two roads red?
  safety: { checks: number; unsafe: number };
  // The latest status message, really encoded in both formats.
  messageSize: { protobufBytes: number; jsonBytes: number } | null;
  events: EventView[];
}
