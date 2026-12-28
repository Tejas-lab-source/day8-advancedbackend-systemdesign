import { useEffect, useState } from "react";
import type { DashboardSnapshot } from "../../src/shared/dashboard.ts";

// Listens to the gateway. EventSource reconnects by itself if the gateway restarts.
export function useDashboard(): DashboardSnapshot | null {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.onmessage = (event) => setSnapshot(JSON.parse(event.data));
    source.onerror = () => setSnapshot(null);
    return () => source.close();
  }, []);
  return snapshot;
}
