// The processor. No graphics and no page code: give next() a state and it
// returns the next register transfer and the state after it. It never changes
// the state it is given, so stepping back is just keeping the old states.

import { START_ADDRESS, MIN, MAX } from "./assembler.js";

export function createState(cells) {
  return {
    PC: START_ADDRESS,
    MAR: null,
    MDR: null,
    CIR: null,
    ACC: 0,
    IX: 0,
    SR: null, // result of the last compare: true, false or not used yet
    memory: cells.slice(),
    output: "",
    halted: false,
    tick: 0, // position inside the current fetch-decode-execute cycle
    current: null, // address of the instruction in this cycle
  };
}

export class RunError extends Error {}

// One register transfer.
//   rtn    the notation, e.g. "MAR ← [PC]"
//   say    the same thing in a sentence
//   moves  what travels where. Moves with the same "beat" happen together.
//   set    the parts of the state that change
const transfer = (rtn, say, moves, set) => ({ rtn, say, moves, set });
const move = (from, to, value, beat = 0, via = "inside") => ({ from, to, value, beat, via });

export const show = (value) => {
  if (value === null) return "";
  return typeof value === "object" ? value.text : String(value);
};

// ---- Memory ----

const cellName = (address) => `M${address}`;

function checkAddress(state, address) {
  if (address < START_ADDRESS || address >= START_ADDRESS + state.memory.length) {
    throw new RunError(`Address ${address} is outside memory (${START_ADDRESS} to ${START_ADDRESS + state.memory.length - 1}).`);
  }
}

function readMemory(state) {
  checkAddress(state, state.MAR);
  const value = state.memory[state.MAR - START_ADDRESS];
  return transfer(
    "MDR ← [[MAR]]",
    `The contents of address ${state.MAR}, the address held in the MAR, are copied to the MDR.`,
    [
      move("MAR", cellName(state.MAR), String(state.MAR), 0, "address bus"),
      move("CU", "RAM", "read", 0, "control bus"),
      move(cellName(state.MAR), "MDR", show(value), 1, "data bus"),
    ],
    { MDR: value },
  );
}

function writeMemory(state) {
  checkAddress(state, state.MAR);
  const memory = state.memory.slice();
  memory[state.MAR - START_ADDRESS] = state.MDR;
  return transfer(
    "[MAR] ← [MDR]",
    `The contents of the MDR are copied to address ${state.MAR}, the address held in the MAR.`,
    [
      move("MAR", cellName(state.MAR), String(state.MAR), 0, "address bus"),
      move("CU", "RAM", "write", 0, "control bus"),
      move("MDR", cellName(state.MAR), show(state.MDR), 1, "data bus"),
    ],
    { memory },
  );
}

// ---- Fetch and decode: the same for every instruction ----

const FETCH = [
  (s) => transfer("MAR ← [PC]", "The contents of the PC are copied to the MAR.",
    [move("PC", "MAR", String(s.PC))], { MAR: s.PC, current: s.PC }),
  (s) => transfer("PC ← [PC] + 1", "The address in the PC is incremented.",
    [move("PC", "PC", "+1")], { PC: s.PC + 1 }),
  readMemory,
  (s) => transfer("CIR ← [MDR]", "The contents of the MDR are copied to the CIR.",
    [move("MDR", "CIR", show(s.MDR))], { CIR: s.MDR }),
];

function decode(s) {
  if (s.CIR === null || typeof s.CIR !== "object") {
    throw new RunError(`Address ${s.current} holds the number ${show(s.CIR)}, not an instruction. Is END missing?`);
  }
  return transfer("Decode [CIR]", `The control unit decodes the instruction ${s.CIR.text}.`,
    [move("CIR", "CU", s.CIR.op)], {});
}

// ---- Execute: each instruction is a short list of transfers ----

const operandToMAR = (s) => transfer("MAR ← [CIR] address",
  `The address part of the instruction, ${s.CIR.operand}, is copied to the MAR.`,
  [move("CIR", "MAR", String(s.CIR.operand))], { MAR: s.CIR.operand });

function number(s, value, where) {
  if (typeof value !== "number") throw new RunError(`${where} holds the instruction ${show(value)}, not a number.`);
  return value;
}

function inRange(value) {
  if (value < MIN || value > MAX) throw new RunError(`${value} does not fit in 16 bits.`);
  return value;
}

// ACC and another value go into the ALU and the answer comes back to the ACC.
const calculate = (symbol, work, sentence) => (s, amount, notation, source) => {
  const answer = inRange(work(s.ACC, amount));
  return transfer(`ACC ← [ACC] ${symbol} ${notation}`, sentence(s.ACC, amount, answer),
    [move("ACC", "ALU", String(s.ACC)), move(source, "ALU", String(amount)), move("ALU", "ACC", String(answer), 1)],
    { ACC: answer });
};
const add = calculate("+", (a, b) => a + b, (a, b, c) => `The ALU adds ${b} to ${a} and the ACC now holds ${c}.`);
const subtract = calculate("-", (a, b) => a - b, (a, b, c) => `The ALU subtracts ${b} from ${a} and the ACC now holds ${c}.`);

// The lowest bits of a number, in groups of four so they can be read.
export const bits = (value, width = 16) => (value & (2 ** width - 1)).toString(2).padStart(width, "0").replace(/(.{4})(?=.)/g, "$1 ");
const signed = (value) => (value << 16) >> 16; // read the lowest 16 bits as two's complement
const bitwise = (name, work) => calculate(name, (a, b) => signed(work(a, b)),
  (a, b, c) => `The ALU does ${name} on each pair of bits. The ACC now holds ${bits(c)}, which is ${c}.`);

function compare(s, amount, notation, source) {
  const same = s.ACC === amount;
  return transfer(`SR ← ([ACC] = ${notation})`,
    `The ALU compares ${s.ACC} with ${amount}. The status register records ${same ? "True" : "False"}.`,
    [move("ACC", "ALU", String(s.ACC)), move(source, "ALU", String(amount)), move("ALU", "SR", same ? "True" : "False", 1)],
    { SR: same });
}

// ---- Addressing: how an instruction finds its number ----

const direct = [operandToMAR, readMemory];

// The first read fetches an address, and the second read uses it.
const indirect = [
  ...direct,
  (s) => {
    const address = number(s, s.MDR, "The MDR");
    return transfer("MAR ← [MDR]", `The number that was read, ${address}, is itself an address, so it is copied to the MAR.`,
      [move("MDR", "MAR", String(address))], { MAR: address });
  },
  readMemory,
];

const indexed = [
  (s) => {
    const address = s.CIR.operand + s.IX;
    return transfer("MAR ← [CIR] address + [IX]", `The ALU adds the IX, ${s.IX}, to the address ${s.CIR.operand}. The MAR now holds ${address}.`,
      [move("CIR", "ALU", String(s.CIR.operand)), move("IX", "ALU", String(s.IX)), move("ALU", "MAR", String(address), 1)], { MAR: address });
  },
  readMemory,
];

const useMDR = (use) => (s) => use(s, number(s, s.MDR, "The MDR"), "[MDR]", "MDR");
const useOperand = (use) => (s) => use(s, s.CIR.operand, String(s.CIR.operand), "CIR");
// With an address the number comes from memory. With #n it is already in the CIR.
const either = (use) => (instruction) => (instruction.mode === "immediate" ? [useOperand(use)] : [...direct, useMDR(use)]);

const loadACC = (s, value) => transfer("ACC ← [MDR]", "The contents of the MDR are copied to the ACC.",
  [move("MDR", "ACC", String(value))], { ACC: value });

// ---- Steps shared by a pair of instructions ----

const loadNumber = (register) => () => [
  (s) => transfer(`${register} ← ${s.CIR.operand}`, `The number ${s.CIR.operand} in the instruction is loaded into the ${register}.`,
    [move("CIR", register, String(s.CIR.operand))], { [register]: s.CIR.operand }),
];

const changeByOne = (amount) => () => [
  (s) => {
    const register = s.CIR.operand;
    const total = inRange(s[register] + amount);
    const sentence = amount > 0 ? "adds 1 to" : "subtracts 1 from";
    return transfer(`${register} ← [${register}] ${amount > 0 ? "+" : "-"} 1`, `The ALU ${sentence} the ${register}, which now holds ${total}.`,
      [move(register, "ALU", String(s[register])), move("ALU", register, String(total), 1)], { [register]: total });
  },
];

// Shifts work on 8 bits, as exam questions on them usually do. Bits pushed off either end are lost.
const shift = (direction, work) => () => [
  (s) => {
    const places = s.CIR.operand;
    if (places < 0) throw new RunError("A shift needs a number of places that is 0 or more.");
    if (s.ACC < -128 || s.ACC > 255) throw new RunError(`Shifts work on 8 bits, and ${s.ACC} does not fit in 8 bits.`);
    const answer = places > 7 ? 0 : work(s.ACC & 0xff, places) & 0xff;
    return transfer(`ACC ← [ACC] shifted ${direction} ${places}`,
      `${bits(s.ACC, 8)} moves ${places} to the ${direction} and zeros fill the gap. The ACC now holds ${bits(answer, 8)}, which is ${answer}.`,
      [move("ACC", "ALU", String(s.ACC)), move("CIR", "ALU", String(places)), move("ALU", "ACC", String(answer), 1)], { ACC: answer });
  },
];

const jump = (s, before, moves = []) => transfer("PC ← [CIR] address", `${before}the PC is set to ${s.CIR.operand}.`,
  [...moves, move("CIR", "PC", String(s.CIR.operand), moves.length ? 1 : 0)], { PC: s.CIR.operand });

const jumpIf = (wanted) => () => [
  (s) => {
    if (s.SR === null) throw new RunError(`${s.CIR.op} needs a compare instruction before it.`);
    const result = s.SR ? "True" : "False";
    const check = [move("SR", "CU", result)];
    if (s.SR === wanted) return jump(s, `The compare was ${result}, so `, check);
    return transfer("PC unchanged", `The compare was ${result}, so there is no jump. The PC already holds the next address.`, check, {});
  },
];

// ---- Execute: each instruction is a short list of transfers ----

const EXECUTE = {
  LDM: loadNumber("ACC"),
  LDR: loadNumber("IX"),
  LDD: () => [...direct, useMDR(loadACC)],
  LDI: () => [...indirect, useMDR(loadACC)],
  LDX: () => [...indexed, useMDR(loadACC)],
  MOV: () => [
    (s) => transfer("IX ← [ACC]", "The contents of the ACC are copied to the IX.", [move("ACC", "IX", String(s.ACC))], { IX: s.ACC }),
  ],
  STO: () => [
    operandToMAR,
    (s) => transfer("MDR ← [ACC]", "The contents of the ACC are copied to the MDR.",
      [move("ACC", "MDR", String(s.ACC))], { MDR: s.ACC }),
    writeMemory,
  ],

  ADD: either(add),
  SUB: either(subtract),
  INC: changeByOne(1),
  DEC: changeByOne(-1),

  CMP: either(compare),
  CMI: () => [...indirect, useMDR(compare)],
  JMP: () => [(s) => jump(s, "There is no condition to check, so ")],
  JPE: jumpIf(true),
  JPN: jumpIf(false),

  AND: either(bitwise("AND", (a, b) => a & b)),
  OR: either(bitwise("OR", (a, b) => a | b)),
  XOR: either(bitwise("XOR", (a, b) => a ^ b)),
  LSL: shift("left", (a, places) => a << places),
  LSR: shift("right", (a, places) => a >>> places),

  IN: () => [
    (s, key) => {
      const value = key.charCodeAt(0);
      if (key.length !== 1 || value > 127) throw new RunError(`${key} is not an ASCII character.`);
      return transfer("ACC ← ASCII value of the key", `The key pressed was ${key}. Its ASCII value, ${value}, is stored in the ACC.`,
        [move("KEY", "ACC", String(value))], { ACC: value });
    },
  ],
  OUT: () => [
    (s) => {
      if (s.ACC < 32 || s.ACC > 126) throw new RunError(`${s.ACC} is not the ASCII value of a character that can be shown.`);
      const character = String.fromCharCode(s.ACC);
      return transfer("Output ← character for [ACC]", `${s.ACC} is the ASCII value of ${character}, so ${character} appears on the screen.`,
        [move("ACC", "OUT", character)], { output: s.output + character });
    },
  ],
  END: () => [
    () => transfer("Program ends", "Control returns to the operating system.", [], { halted: true }),
  ],
};

// Is the next step an IN that is waiting for a key?
export const needsKey = (state) => !state.halted && state.tick === FETCH.length + 1 && state.CIR.op === "IN";

// key is only used by IN: the character that was typed.
export function next(state, key = "") {
  if (state.halted) return null;
  const { tick } = state;
  let phase;
  let make;
  let last = false;
  if (tick < FETCH.length) {
    phase = "Fetch";
    make = FETCH[tick];
  } else if (tick === FETCH.length) {
    phase = "Decode";
    make = decode;
  } else {
    phase = "Execute";
    const steps = EXECUTE[state.CIR.op](state.CIR);
    const index = tick - FETCH.length - 1;
    make = steps[index];
    last = index === steps.length - 1;
  }
  const { set, ...step } = make(state, key);
  return {
    step: { phase, ...step },
    state: { ...state, ...set, tick: last ? 0 : tick + 1 },
  };
}
