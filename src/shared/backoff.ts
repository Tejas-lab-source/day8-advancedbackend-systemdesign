const BASE_MS = 300;
const MAX_MS = 2_000;

// Wait longer after each failure, up to a limit. The random part ("jitter")
// stops all clients from coming back at exactly the same moment.
export function backoffMs(failures: number, random: () => number = Math.random): number {
  const ceiling = Math.min(MAX_MS, BASE_MS * 2 ** failures);
  return Math.round(ceiling / 2 + (ceiling / 2) * random());
}
