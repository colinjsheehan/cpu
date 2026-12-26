// Where everything stands on the chip. x is right, z is towards the viewer.

export const PANEL = { width: 3.8, height: 2.6, tilt: 0.8 };

export const STATIONS = {
  IX: { title: "Index register", at: [-9, -5.4] },
  PC: { title: "Program counter", at: [-4.5, -5.4] },
  MAR: { title: "Memory address register", at: [0, -5.4] },
  CU: { title: "Control unit", at: [-9, 0] },
  CIR: { title: "Current instruction register", at: [-4.5, 0] },
  MDR: { title: "Memory data register", at: [0, 0] },
  SR: { title: "Status register", at: [-9, 5.4] },
  ALU: { title: "Arithmetic and logic unit", at: [-4.5, 5.4] },
  ACC: { title: "Accumulator", at: [0, 5.4] },
  OUT: { title: "Screen", at: [8.55, 6.5], width: 3.6 },
  KEY: { title: "Keyboard", at: [12.25, 6.5], width: 3.6 },
};

export const MEMORY = { at: [10.4, 1.6], columns: 2, rows: 10, cellWidth: 3.6, cellHeight: 0.86, gap: 0.1 };

// Wires inside the CPU. A move the simulator reports must use one of these.
export const WIRES = [
  ["PC", "MAR"], ["MDR", "CIR"], ["CIR", "CU"], ["CIR", "MAR"], ["CIR", "PC"], ["CIR", "ACC"], ["CIR", "ALU"],
  ["MDR", "ACC"], ["ACC", "MDR"], ["MDR", "ALU"], ["ACC", "ALU"], ["ALU", "ACC"], ["ALU", "SR"], ["SR", "CU"],
  ["IX", "ALU"], ["ALU", "IX"], ["ACC", "OUT"],
];

// Wires for the less common instructions. They are drawn only while in use,
// so the floor stays easy to read.
export const EXTRA_WIRES = [["MDR", "MAR"], ["ALU", "MAR"], ["CIR", "IX"], ["ACC", "IX"], ["KEY", "ACC"]];

export const BUS_EDGE = 6.1; // where the buses meet memory

// The buses, as points on the floor. Each ends at memory. The last stretch is
// wide enough for the name; any stretch before it is a narrow track.
export const BUSES = {
  "address bus": { title: "Address bus", colour: "#F3C969", points: [[1.95, -5.4], [BUS_EDGE, -5.4]] },
  "data bus": { title: "Data bus", colour: "#82C9BE", points: [[1.95, 0], [BUS_EDGE, 0]] },
  "control bus": { title: "Control bus", colour: "#F0806A", points: [[-10.6, -0.9], [-12.1, -0.9], [-12.1, -9.9], [1.95, -9.9], [BUS_EDGE, -9.9]] },
};

// ---- Where each wire runs on the floor ----
// Wires follow circuit-board style: straight runs joined by 45 degree turns.
// Each wire gets its own port on a unit, so two wires never share a line.

const ALL = [];
for (const [a, b] of [...WIRES, ...EXTRA_WIRES]) if (!ALL.some(([x, y]) => x === b && y === a)) ALL.push([a, b]);

export const wireKey = (a, b) => [a, b].sort().join("-");

function port(name, partner) {
  const place = (n) => STATIONS[n].at[0] * 100 + STATIONS[n].at[1];
  const partners = ALL.filter((w) => w.includes(name)).map(([a, b]) => (a === name ? b : a)).sort((a, b) => place(a) - place(b));
  return STATIONS[name].at[0] + (partners.indexOf(partner) - (partners.length - 1) / 2) * 0.55;
}

export function wireRoute(a, b) {
  const [az, bz] = [STATIONS[a].at[1], STATIONS[b].at[1]];
  const [ax, bx] = [port(a, b), port(b, a)];
  if (Math.abs(az - bz) < 2) {
    // Same row: out of the front, along, and back in.
    const front = Math.max(az, bz) + (Math.abs(ax - bx) > 6 ? 1.15 : 0.7);
    const turn = 0.3 * Math.sign(bx - ax);
    return [[ax, az], [ax, front - 0.3], [ax + turn, front], [bx - turn, front], [bx, front - 0.3], [bx, bz]];
  }
  // Different rows: straight, one diagonal, straight. The far end goes under the unit in front.
  const down = az < bz;
  const [x0, z0, x1, z1] = down ? [ax, az, bx, bz - 1.6] : [bx, bz, ax, az - 1.6];
  const slope = Math.max(0.9, Math.abs(x1 - x0)); // very short diagonals would pinch the lanes
  const run = Math.max(0.3, (z1 - z0 - slope) / 2);
  const points = [[x0, z0], [x0, z0 + run], [x1, z1 - run], [x1, z1]];
  return down ? points : points.reverse();
}

export const ROUTES = new Map(ALL.map(([a, b]) => [wireKey(a, b), { from: a, points: wireRoute(a, b) }]));
