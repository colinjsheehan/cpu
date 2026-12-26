import test from "node:test";
import assert from "node:assert/strict";
import { assemble } from "../src/assembler.js";
import { createState, next, needsKey, bits, RunError } from "../src/cpu.js";
import { EXAMPLES } from "../src/program.js";

const PROGRAM = EXAMPLES[0].source;

function run(source, { keys = "", limit = 5000 } = {}) {
  let typed = 0;
  let state = createState(assemble(source).cells);
  const steps = [];
  const cycles = []; // state after each whole instruction
  while (!state.halted) {
    assert.ok(steps.length < limit, "program did not end");
    const result = next(state, needsKey(state) ? keys[typed++] : undefined);
    steps.push(result.step);
    state = result.state;
    if (state.tick === 0) cycles.push(state);
  }
  return { state, steps, cycles };
}
const notation = (source) => run(source).steps.map((s) => s.rtn);
const executed = (source) => run(source).steps.filter((s) => s.phase === "Execute").map((s) => s.rtn);

test("fetch uses the notation in the 9618 Paper 1 mark schemes, in order", () => {
  assert.deepEqual(notation("END").slice(0, 4), ["MAR ← [PC]", "PC ← [PC] + 1", "MDR ← [[MAR]]", "CIR ← [MDR]"]);
});

test("each fetch transfer changes only its own register", () => {
  let s = createState(assemble("LDM #7\nEND").cells);
  const expected = [
    { PC: 100, MAR: 100, MDR: null, CIR: null },
    { PC: 101, MAR: 100, MDR: null, CIR: null },
    { PC: 101, MAR: 100, MDR: "LDM #7", CIR: null },
    { PC: 101, MAR: 100, MDR: "LDM #7", CIR: "LDM #7" },
  ];
  for (const want of expected) {
    s = next(s).state;
    assert.deepEqual({ PC: s.PC, MAR: s.MAR, MDR: s.MDR?.text ?? null, CIR: s.CIR?.text ?? null }, want);
  }
});

test("a memory read uses all three buses, address before data", () => {
  let s = createState(assemble("END").cells);
  s = next(next(s).state).state;
  assert.deepEqual(next(s).step.moves.map((m) => [m.via, m.beat]), [["address bus", 0], ["control bus", 0], ["data bus", 1]]);
});

test("execute transfers for every instruction and operand type", () => {
  const cases = [
    ["LDM #7", ["ACC ← 7"]],
    ["LDD x", ["MAR ← [CIR] address", "MDR ← [[MAR]]", "ACC ← [MDR]"]],
    ["STO x", ["MAR ← [CIR] address", "MDR ← [ACC]", "[MAR] ← [MDR]"]],
    ["ADD x", ["MAR ← [CIR] address", "MDR ← [[MAR]]", "ACC ← [ACC] + [MDR]"]],
    ["ADD #4", ["ACC ← [ACC] + 4"]],
    ["INC ACC", ["ACC ← [ACC] + 1"]],
    ["INC IX", ["IX ← [IX] + 1"]],
    ["CMP x", ["MAR ← [CIR] address", "MDR ← [[MAR]]", "SR ← ([ACC] = [MDR])"]],
    ["CMP #4", ["SR ← ([ACC] = 4)"]],
    ["LDR #4", ["IX ← 4"]],
    ["MOV IX", ["IX ← [ACC]"]],
    ["LDI p", ["MAR ← [CIR] address", "MDR ← [[MAR]]", "MAR ← [MDR]", "MDR ← [[MAR]]", "ACC ← [MDR]"]],
    ["CMI p", ["MAR ← [CIR] address", "MDR ← [[MAR]]", "MAR ← [MDR]", "MDR ← [[MAR]]", "SR ← ([ACC] = [MDR])"]],
    ["LDX x", ["MAR ← [CIR] address + [IX]", "MDR ← [[MAR]]", "ACC ← [MDR]"]],
    ["SUB x", ["MAR ← [CIR] address", "MDR ← [[MAR]]", "ACC ← [ACC] - [MDR]"]],
    ["SUB #4", ["ACC ← [ACC] - 4"]],
    ["DEC ACC", ["ACC ← [ACC] - 1"]],
    ["DEC IX", ["IX ← [IX] - 1"]],
    ["JMP on", ["PC ← [CIR] address"]],
    ["AND #6", ["ACC ← [ACC] AND 6"]],
    ["OR x", ["MAR ← [CIR] address", "MDR ← [[MAR]]", "ACC ← [ACC] OR [MDR]"]],
    ["XOR #6", ["ACC ← [ACC] XOR 6"]],
    ["LSL #2", ["ACC ← [ACC] shifted left 2"]],
    ["LSR #2", ["ACC ← [ACC] shifted right 2"]],
  ];
  for (const [line, want] of cases) {
    assert.deepEqual(executed(`${line}\non: END\nx: 5\np: 102`), [...want, "Program ends"], line);
  }
});

test("JPN jumps on False and carries on after True", () => {
  assert.equal(run("LDM #1\nCMP #2\nJPN skip\nLDM #9\nskip: END").state.ACC, 1);
  assert.equal(run("LDM #2\nCMP #2\nJPN skip\nLDM #9\nskip: END").state.ACC, 9);
});

// Worked by hand: ACC, letter, count, gap, output after each instruction.
test("the example program matches a hand-worked trace table", () => {
  const want = [
    [65, 0, 0, ""], [65, 65, 0, ""],
    [65, 65, 0, ""], [65, 65, 0, "A"], [67, 65, 0, "A"], [67, 67, 0, "A"], [0, 67, 0, "A"], [1, 67, 0, "A"], [1, 67, 1, "A"], [1, 67, 1, "A"], [1, 67, 1, "A"],
    [67, 67, 1, "A"], [67, 67, 1, "AC"], [69, 67, 1, "AC"], [69, 69, 1, "AC"], [1, 69, 1, "AC"], [2, 69, 1, "AC"], [2, 69, 2, "AC"], [2, 69, 2, "AC"], [2, 69, 2, "AC"],
    [69, 69, 2, "AC"], [69, 69, 2, "ACE"], [71, 69, 2, "ACE"], [71, 71, 2, "ACE"], [2, 71, 2, "ACE"], [3, 71, 2, "ACE"], [3, 71, 3, "ACE"], [3, 71, 3, "ACE"], [3, 71, 3, "ACE"],
    [3, 71, 3, "ACE"],
  ];
  const got = run(PROGRAM).cycles.map((s) => [s.ACC, s.memory[12], s.memory[13], s.output]);
  assert.deepEqual(got, want);
});

test("next() never changes the state it is given", () => {
  const freeze = (s) => { Object.freeze(s.memory); return Object.freeze(s); };
  let s = freeze(createState(assemble(PROGRAM).cells));
  while (!s.halted) s = freeze(next(s).state);
  assert.equal(next(s), null);
});

test("JPE jumps on True and carries on after False", () => {
  assert.equal(run("LDM #2\nCMP #2\nJPE skip\nLDM #9\nskip: END").state.ACC, 2);
  assert.equal(run("LDM #1\nCMP #2\nJPE skip\nLDM #9\nskip: END").state.ACC, 9);
});

test("addressing modes find the right number", () => {
  const data = "\nEND\na: 10\nb: 20\nc: 30\np: 0";
  assert.equal(run(`LDD b${data}`).state.ACC, 20);
  assert.equal(run(`LDR #2\nLDX a${data}`).state.ACC, 30);
  assert.equal(run("LDI p\nEND\na: 10\nb: 20\np: 103").state.ACC, 20);
  assert.equal(run("LDM #20\nCMI p\nEND\na: 10\nb: 20\np: 104").state.SR, true);
});

test("bit operations, worked by hand", () => {
  const acc = (lines) => run(`${lines}\nEND`).state.ACC;
  assert.equal(acc("LDM B11001010\nAND B00001111"), 0b1010);
  assert.equal(acc("LDM B11001010\nOR B00001111"), 0b11001111);
  assert.equal(acc("LDM B11001010\nXOR B11111111"), 0b00110101);
  assert.equal(acc("LDM B00000101\nLSL #3"), 0b00101000);
  assert.equal(acc("LDM B00101101\nLSR #2"), 0b1011);
  assert.equal(acc("LDM B10110101\nLSL #1"), 0b01101010); // the 1 on the left is lost
  assert.equal(acc("LDM #-1\nLSR #7"), 1); // logical, so zeros come in on the left
  assert.equal(acc("LDM #1\nLSL #7"), 128);
  assert.equal(acc("LDM #1\nLSL #8"), 0);
  assert.equal(acc("LDM #255\nLSR #0"), 255);
  assert.throws(() => acc("LDM #256\nLSR #1"), /8 bits/);
  assert.throws(() => acc("LDM #-129\nLSL #1"), /8 bits/);
  assert.equal(bits(65), "0000 0000 0100 0001");
});

test("IN waits for a key and stores its ASCII value", () => {
  let s = createState(assemble("IN\nEND").cells);
  for (let i = 0; i < 5; i++) { assert.equal(needsKey(s), false); s = next(s).state; }
  assert.equal(needsKey(s), true);
  assert.equal(next(s, "A").state.ACC, 65);
  assert.throws(() => next(s, "é"), /not an ASCII/);
});

test("each example prints what it should", () => {
  assert.deepEqual(EXAMPLES.map((e) => run(e.source, { keys: "Q" }).state.output), ["ACE", "K", "q", "HI"]);
});

// A second, much simpler CPU that knows nothing about registers or buses, and
// does bit operations on strings of 0s and 1s. Both must agree on random programs.
function simple(cells) {
  const m = cells.slice();
  let acc = 0, ix = 0, pc = 100, flag = null;
  const stop = () => { throw new RunError("stopped"); };
  const read = (address) => (typeof m[address - 100] === "number" ? m[address - 100] : stop());
  const keep = (n) => (n > 32767 || n < -32768 ? stop() : n);
  const toBits = (n) => (n < 0 ? n + 65536 : n).toString(2).padStart(16, "0");
  const toByte = (n) => (n < -128 || n > 255 ? stop() : toBits(n).slice(-8));
  const fromBits = (b) => { const n = parseInt(b, 2); return n > 32767 ? n - 65536 : n; };
  const pair = (rule) => (a, b) => fromBits([...toBits(a)].map((x, i) => (rule(+x + +toBits(b)[i]) ? 1 : 0)).join(""));
  for (;;) {
    const { op, mode, operand: n } = m[pc++ - 100];
    const value = () => (mode === "immediate" ? n : read(n));
    switch (op) {
      case "END": return { acc, ix, pc, flag, m };
      case "LDM": case "LDD": acc = value(); break;
      case "LDI": acc = read(read(n)); break;
      case "LDX": acc = read(n + ix); break;
      case "LDR": ix = n; break;
      case "MOV": ix = acc; break;
      case "STO": m[n - 100] = acc; break;
      case "ADD": acc = keep(acc + value()); break;
      case "SUB": acc = keep(acc - value()); break;
      case "INC": n === "ACC" ? (acc = keep(acc + 1)) : (ix = keep(ix + 1)); break;
      case "DEC": n === "ACC" ? (acc = keep(acc - 1)) : (ix = keep(ix - 1)); break;
      case "CMP": flag = acc === value(); break;
      case "CMI": flag = acc === read(read(n)); break;
      case "JMP": pc = n; break;
      case "JPE": if (flag) pc = n; break;
      case "JPN": if (!flag) pc = n; break;
      case "AND": acc = pair((sum) => sum === 2)(acc, value()); break;
      case "OR": acc = pair((sum) => sum > 0)(acc, value()); break;
      case "XOR": acc = pair((sum) => sum === 1)(acc, value()); break;
      case "LSL": acc = parseInt((toByte(acc) + "0".repeat(n)).slice(-8), 2); break;
      case "LSR": acc = parseInt(("0".repeat(n) + toByte(acc)).slice(0, 8), 2); break;
      default: throw new Error(`simple CPU has no ${op}`);
    }
  }
}
test("5,000 random programs agree with a second, simpler CPU", () => {
  let seed = 9618;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const attempt = (work) => { try { return work(); } catch (e) { if (e instanceof RunError) return "stopped"; throw e; } };
  let finished = 0;
  const seen = new Set();
  for (let n = 0; n < 5000; n++) {
    const lines = [`LDM #${pick(60000) - 30000}`, `CMP #${pick(9)}`];
    for (let i = 2; i < 15; i++) {
      const v = "abc"[pick(3)], later = 100 + i + 1 + pick(15 - i); // jumps only go forward, so every program ends
      const choices = [`LDM #${pick(9)}`, `LDD ${v}`, "LDI p", "LDX a", `LDR #${pick(3)}`, "MOV IX", `STO ${v}`, `ADD ${v}`, `ADD #${pick(99)}`, `SUB ${v}`,
        `SUB #${pick(99)}`, "INC ACC", "INC IX", "DEC ACC", "DEC IX", `JMP ${later}`, `CMP ${v}`, `CMP #${pick(9)}`, "CMI p", `JPE ${later}`, `JPN ${later}`,
        `AND ${v}`, `AND #${pick(999)}`, `OR ${v}`, `OR #${pick(999)}`, `XOR ${v}`, `XOR #-${pick(999)}`, `LSL #${pick(10)}`, `LSR #${pick(10)}`];
      lines.push(choices[pick(choices.length)]);
    }
    const source = [...lines, "END", `a: ${pick(9)}`, `b: ${pick(9)}`, `c: ${pick(9)}`, `p: ${116 + pick(3)}`].join("\n");
    const { cells } = assemble(source);
    const want = attempt(() => simple(cells));
    const got = attempt(() => {
      const { state: s, steps } = run(source);
      steps.forEach((step) => step.phase === "Decode" && seen.add(step.moves[0].value));
      return { acc: s.ACC, ix: s.IX, pc: s.PC, flag: s.SR, m: s.memory };
    });
    assert.deepEqual(got, want, source);
    if (got !== "stopped") finished++;
  }
  assert.ok(finished > 2500, `only ${finished} programs ran to the end`);
  assert.equal(seen.size, 22, "every instruction except IN and OUT is used");
});

test("run-time mistakes stop with a clear message", () => {
  assert.throws(() => run("LDM #1"), /Is END missing/);
  assert.throws(() => run("LDD 500\nEND"), /outside memory/);
  assert.throws(() => run("JPN x\nx: END"), /needs a compare/);
  assert.throws(() => run("LDM #7\nOUT\nEND"), /not the ASCII value/);
  assert.throws(() => run("LDM #32767\nINC ACC\nEND"), /16 bits/);
  assert.throws(() => run("LDD x\nx: END"), /holds the instruction/);
  assert.throws(() => run("LDR #50\nLDX x\nEND\nx: 1"), /outside memory/);
  assert.throws(() => run("LSL #-1\nEND"), /0 or more/);
});
