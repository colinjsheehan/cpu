import test from "node:test";
import assert from "node:assert/strict";
import { assemble } from "../src/assembler.js";
import { createState, next } from "../src/cpu.js";
import { STATIONS, WIRES, EXTRA_WIRES, BUSES, ROUTES, wireRoute } from "../src/layout.js";

// Every move the simulator reports must have a wire or bus to travel along.
test("the drawing has a path for every move", () => {
  const wires = new Set([...WIRES, ...EXTRA_WIRES].map(([a, b]) => `${a}>${b}`));
  const used = new Set();
  const lines = ["LDM #65", "LDD x", "STO x", "ADD x", "ADD #1", "INC ACC", "INC IX", "CMP x", "CMP #1", "OUT", "JPN x", "END",
    "LDI p", "LDX x", "LDR #1", "MOV IX", "SUB x", "DEC IX", "JMP x", "CMI p", "JPE x", "AND x", "OR #1", "XOR #1", "LSL #1", "LSR #1", "IN"];
  for (const line of lines) {
    let state = { ...createState(assemble(`${line}\nx: 65\np: 101`).cells), ACC: 65, SR: false };
    do {
      const result = next(state, "A");
      for (const m of result.step.moves) {
        const wire = `${m.from}>${m.to}`;
        if (m.via !== "inside") assert.ok(BUSES[m.via], m.via);
        else if (m.from !== m.to) assert.ok(wires.has(wire), `${line}: ${wire}`);
        used.add(wire);
        for (const end of [m.from, m.to]) assert.ok(STATIONS[end] || end === "RAM" || /^M1\d\d$/.test(end), end);
      }
      state = result.state;
    } while (state.tick !== 0);
  }
  for (const wire of wires) assert.ok(used.has(wire), `${wire} is drawn but never used`);
});

test("no two wires share a line where they meet a unit", () => {
  const ports = new Map();
  for (const [key, { points }] of ROUTES) {
    const [a, b] = key.split("-");
    for (const [x] of [points[0], points.at(-1)]) {
      const unit = [a, b].find((name) => Math.abs(STATIONS[name].at[0] - x) < 1.8);
      assert.ok(unit, `${key} ends away from its units`);
    }
    for (const name of [a, b]) {
      const x = wireRoute(name, name === a ? b : a)[0][0];
      const used = ports.get(name) ?? [];
      assert.ok(used.every((other) => Math.abs(other - x) > 0.4), `${key} shares a port on ${name}`);
      ports.set(name, [...used, x]);
    }
  }
});
