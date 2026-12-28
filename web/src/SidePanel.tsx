import { useState } from "react";
import type { DashboardSnapshot } from "../../src/shared/dashboard.ts";

async function post(path: string): Promise<string | null> {
  try {
    const response = await fetch(path, { method: "POST" });
    return response.ok ? null : (await response.json()).error;
  } catch {
    return "The gateway did not answer.";
  }
}

const EVENT_ICON = { good: "●", bad: "▲", info: "○" };

export function SidePanel({ snapshot }: { snapshot: DashboardSnapshot }) {
  const { coordinator, safety, messageSize, intersections, events } = snapshot;
  const [error, setError] = useState<string | null>(null);
  const run = async (path: string) => setError(await post(path));

  const inSafeMode = intersections.filter((view) => view.online && view.mode === "fixed-time").length;
  const counts = coordinator.callCounts;
  const calls = [
    ["Unary", "get status", counts?.unaryCalls],
    ["Client stream", "vehicle counts ↑", counts?.clientStreamMessages],
    ["Server stream", "signal plans ↓", counts?.serverStreamMessages],
    ["Bidirectional", "live coordination ↕", counts?.bidiStreamMessages],
  ] as const;

  return (
    <aside>
      <div className="buttons">
        {coordinator.online ? (
          <button className="danger" onClick={() => run("/api/coordinator/kill")}>
            Kill coordinator
          </button>
        ) : (
          <button className="primary" onClick={() => run("/api/coordinator/start")}>
            Start coordinator
          </button>
        )}
        <button disabled={!coordinator.online || snapshot.ambulance !== null} onClick={() => run("/api/ambulance")}>
          Send ambulance
        </button>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="tiles">
        <section>
          <h2>Crossing roads open together</h2>
          <strong>{safety.unsafe} times</strong>
          <p>in {safety.checks.toLocaleString("en")} checks</p>
        </section>
        <section>
          <h2>In safe mode</h2>
          <strong>{inSafeMode} of 4</strong>
          <p>fixed 8 s green, no coordinator</p>
        </section>
        <section className="wide">
          <h2>Same status message, measured now</h2>
          <strong>
            {messageSize?.protobufBytes ?? "–"} B <small>Protobuf</small> {messageSize?.jsonBytes ?? "–"} B{" "}
            <small>JSON</small>
          </strong>
        </section>
      </div>

      <section>
        <h2>gRPC traffic at the coordinator</h2>
        <table>
          <tbody>
            {calls.map(([name, use, count]) => (
              <tr key={name}>
                <th>{name}</th>
                <td>{use}</td>
                <td className="number">{count?.toLocaleString("en") ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="events">
        <h2>What just happened</h2>
        <ol>
          {events.map((event) => (
            <li key={event.id}>
              <time>{new Date(event.time).toLocaleTimeString("en-GB")}</time>
              <span className={event.kind}>{EVENT_ICON[event.kind]}</span>
              {event.text}
            </li>
          ))}
        </ol>
      </section>
    </aside>
  );
}
