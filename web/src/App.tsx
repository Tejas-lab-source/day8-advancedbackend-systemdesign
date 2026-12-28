import { useState } from "react";
import { RoadGrid } from "./RoadGrid.tsx";
import { SidePanel } from "./SidePanel.tsx";
import { useDashboard } from "./useDashboard.ts";

function ThemeButton() {
  const [dark, setDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  return (
    <button className="quiet" onClick={() => setDark(!dark)}>
      {dark ? "Light mode" : "Dark mode"}
    </button>
  );
}

export function App() {
  const snapshot = useDashboard();
  return (
    <>
      <header>
        <h1>Traffic Coordination System</h1>
        <span className="tag">gRPC</span>
        <span className="tag">Simulated data</span>
        <ThemeButton />
      </header>
      {snapshot ? (
        <main>
          <RoadGrid snapshot={snapshot} />
          <SidePanel snapshot={snapshot} />
        </main>
      ) : (
        <p className="waiting">Waiting for the gateway…</p>
      )}
    </>
  );
}
