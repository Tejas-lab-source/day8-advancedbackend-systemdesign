// All times in one place. They are short so the demo is easy to watch.
// They are NOT real traffic engineering values.

// Signal phases
export const YELLOW_MS = 2_000;
export const ALL_RED_MS = 1_000; // both roads red, so the crossing can empty
export const MIN_GREEN_SECONDS = 4;
export const MAX_GREEN_SECONDS = 16;
export const FIXED_GREEN_SECONDS = 8; // used in safe fixed-time mode
export const GREEN_BUDGET_SECONDS = 20; // the coordinator splits this between two roads

// Coordinator link
export const HEARTBEAT_MS = 500;
export const LEASE_MS = 3_000; // no word from the coordinator for this long = fixed-time mode
export const COUNT_WINDOW_READINGS = 5; // vehicle readings (one per second) in one client stream

// Deadlines: no call may wait forever, not even a stream.
export const UNARY_DEADLINE_MS = 1_000;
export const COUNT_STREAM_DEADLINE_MS = 10_000;
export const LONG_STREAM_DEADLINE_MS = 5 * 60_000; // then the client opens a fresh stream

// Ambulance (simulated)
export const AMBULANCE_LEG_MS = 2_500; // time to drive from one intersection to the next
export const CORRIDOR_TIMEOUT_MS = 40_000; // give up if the route never becomes clear
