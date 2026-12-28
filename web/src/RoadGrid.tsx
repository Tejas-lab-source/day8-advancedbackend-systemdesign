import type { DashboardSnapshot, IntersectionView, Light, RoadView } from "../../src/shared/dashboard.ts";

// The map is drawn on a 1000 x 1000 canvas. All four roads are one-way:
// top goes right, right goes down, bottom goes left, left goes up.
type Direction = "right" | "down" | "left" | "up";
const NEAR = 300;
const FAR = 700;
const HALF_ROAD = 42;
const CAR_GAP = 33;
const MAX_CARS_DRAWN = 7;
const ANGLE: Record<Direction, number> = { right: 0, down: 90, left: 180, up: 270 };

interface Place {
  x: number;
  y: number;
  eastWest: Direction;
  northSouth: Direction;
  cardX: number;
  cardY: number;
}
const PLACES: Record<string, Place> = {
  A: { x: NEAR, y: NEAR, eastWest: "right", northSouth: "up", cardX: 0, cardY: 0 },
  B: { x: FAR, y: NEAR, eastWest: "right", northSouth: "down", cardX: 756, cardY: 0 },
  C: { x: NEAR, y: FAR, eastWest: "left", northSouth: "up", cardX: 0, cardY: 756 },
  D: { x: FAR, y: FAR, eastWest: "left", northSouth: "down", cardX: 756, cardY: 756 },
};

// One road coming into one intersection. It is drawn as if it always goes to the
// right, and then the whole group is rotated.
function Approach({ road, direction, held }: { road: RoadView; direction: Direction; held: boolean }) {
  // Each car has a number: cars below "passed" have crossed, the rest are waiting.
  // The position comes from that number, and CSS animates between positions.
  const firstLeaving = Math.max(0, road.passed - 4);
  const lastWaiting = road.passed + Math.min(road.queue, MAX_CARS_DRAWN);
  const cars = Array.from({ length: lastWaiting - firstLeaving }, (_, index) => firstLeaving + index);
  return (
    <g transform={`rotate(${ANGLE[direction]})`}>
      {held && <rect className="held" x={-358} y={-HALF_ROAD} width={400} height={HALF_ROAD * 2} />}
      <rect className={`stop-line ${road.light}`} x={-HALF_ROAD - 10} y={-HALF_ROAD} width={9} height={HALF_ROAD * 2} />
      {cars.map((car) => {
        const place = car - road.passed;
        const crossed = place < 0;
        const x = crossed ? 150 : -HALF_ROAD - 30 - place * CAR_GAP;
        return (
          <rect
            key={car}
            className={crossed ? "car crossed" : "car"}
            style={{ transform: `translateX(${x}px)` }}
            x={-13}
            y={-10}
            width={26}
            height={20}
            rx={5}
          />
        );
      })}
      <TrafficLight light={road.light} />
    </g>
  );
}

// Three lamps, so the position tells the color too (helps color-blind viewers).
function TrafficLight({ light }: { light: Light }) {
  return (
    <g transform={`translate(${-HALF_ROAD - 92}, ${HALF_ROAD + 22})`}>
      <rect className="lamp-box" x={-15} y={-15} width={86} height={30} rx={9} />
      {(["red", "yellow", "green"] as const).map((color, index) => (
        <circle key={color} className={`lamp ${color === light ? color : "off"}`} cx={index * 28} r={11} />
      ))}
    </g>
  );
}

const ARROW: Record<Direction, string> = { right: "→", down: "↓", left: "←", up: "↑" };

function InfoCard({ view, place }: { view: IntersectionView; place: Place }) {
  const label = !view.online
    ? "✕ OFFLINE"
    : view.heldForAmbulance
      ? "✚ AMBULANCE"
      : view.mode === "coordinated"
        ? "● COORDINATED"
        : "▲ SAFE MODE";
  const style = !view.online ? "offline" : view.heldForAmbulance ? "ambulance" : view.mode;
  return (
    <g transform={`translate(${place.cardX}, ${place.cardY})`}>
      <rect className={`card ${style}`} x={3} y={3} width={238} height={238} rx={16} />
      <text className="card-name" x={22} y={64}>
        {view.id}
      </text>
      <text className="card-timer" x={222} y={62} textAnchor="end">
        {view.heldForAmbulance ? "hold" : `${view.secondsLeft}s`}
      </text>
      <text className="card-mode" x={22} y={106}>
        {label}
      </text>
      {([["eastWest", view.eastWest], ["northSouth", view.northSouth]] as const).map(([axis, road], index) => (
        <g key={axis} transform={`translate(22, ${156 + index * 48})`}>
          <text className="card-green">
            {ARROW[place[axis]]} {road.greenSeconds}s
          </text>
          <text className="card-queue" x={200} textAnchor="end">
            {road.queue} waiting
          </text>
        </g>
      ))}
    </g>
  );
}

// Where the ambulance is heading, by how many intersections it has passed.
const AMBULANCE_STOPS = [
  { x: NEAR, y: NEAR, angle: 0 },
  { x: FAR, y: NEAR, angle: 0 },
  { x: FAR, y: FAR, angle: 90 },
  { x: FAR, y: 1040, angle: 90 },
];

function Ambulance({ ambulance }: { ambulance: NonNullable<DashboardSnapshot["ambulance"]> }) {
  const target =
    ambulance.state === "clearing" ? { x: 34, y: NEAR, angle: 0 } : AMBULANCE_STOPS[ambulance.intersectionsPassed]!;
  return (
    <g className="ambulance" style={{ transform: `translate(${target.x}px, ${target.y}px)` }}>
      <g transform={`rotate(${target.angle})`}>
        <rect className="ambulance-body" x={-34} y={-19} width={68} height={38} rx={8} />
        <path className="ambulance-cross" d="M-20 -4 h8 v-8 h8 v8 h8 v8 h-8 v8 h-8 v-8 h-8 z" />
        <rect className="ambulance-siren" x={14} y={-12} width={10} height={24} rx={4} />
      </g>
    </g>
  );
}

function CoordinatorBox({ coordinator }: { coordinator: DashboardSnapshot["coordinator"] }) {
  return (
    <>
      {Object.entries(PLACES).map(([id, { x, y }]) => {
        const connected = coordinator.online && coordinator.connected.includes(id);
        // Short line from the center box to the corner of the block.
        const cornerX = x === NEAR ? NEAR + HALF_ROAD + 4 : FAR - HALF_ROAD - 4;
        const cornerY = y === NEAR ? NEAR + HALF_ROAD + 4 : FAR - HALF_ROAD - 4;
        return (
          <line key={id} className={connected ? "link" : "link broken"} x1={500} y1={500} x2={cornerX} y2={cornerY} />
        );
      })}
      <rect className={`coordinator ${coordinator.online ? "up" : "down"}`} x={392} y={436} width={216} height={128} rx={16} />
      <text className="coordinator-title" x={500} y={474} textAnchor="middle">
        Coordinator
      </text>
      <text className="coordinator-state" x={500} y={516} textAnchor="middle">
        {coordinator.online ? "● ONLINE" : "✕ DOWN"}
      </text>
      <text className="coordinator-detail" x={500} y={547} textAnchor="middle">
        {coordinator.online ? `process ${coordinator.processId}` : "no process"}
      </text>
    </>
  );
}

export function RoadGrid({ snapshot }: { snapshot: DashboardSnapshot }) {
  return (
    <svg className="grid" viewBox="0 0 1000 1000" role="img" aria-label="Simulated map with four intersections">
      {[NEAR, FAR].map((center) => (
        <g key={center} className="road">
          <rect x={0} y={center - HALF_ROAD} width={1000} height={HALF_ROAD * 2} />
          <rect x={center - HALF_ROAD} y={0} width={HALF_ROAD * 2} height={1000} />
        </g>
      ))}
      <CoordinatorBox coordinator={snapshot.coordinator} />
      {snapshot.intersections.map((view) => {
        const place = PLACES[view.id];
        if (!place) return null;
        return (
          <g key={view.id}>
            <g transform={`translate(${place.x}, ${place.y})`}>
              <Approach road={view.eastWest} direction={place.eastWest} held={view.heldForAmbulance === "east-west"} />
              <Approach road={view.northSouth} direction={place.northSouth} held={view.heldForAmbulance === "north-south"} />
            </g>
            <InfoCard view={view} place={place} />
          </g>
        );
      })}
      {snapshot.ambulance && <Ambulance ambulance={snapshot.ambulance} />}
    </svg>
  );
}
