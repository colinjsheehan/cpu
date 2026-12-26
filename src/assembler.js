// Turns 9618 assembly text into memory cells, in two passes like the
// two-pass assembler in syllabus section 4.2.
//
// A cell is either an instruction { op, mode, operand, text } or a number.

export const START_ADDRESS = 100;
export const MEMORY_SIZE = 20;
export const MIN = -32768; // 16-bit two's complement
export const MAX = 32767;

// Which kinds of operand each opcode takes (syllabus 4.2 and 4.3 instruction tables).
// LDI, LDX and CMI also take an address. How they use it is the CPU's business.
export const INSTRUCTIONS = {
  // Data movement
  LDM: ["immediate"],
  LDD: ["address"],
  LDI: ["address"],
  LDX: ["address"],
  LDR: ["immediate"],
  MOV: ["index"],
  STO: ["address"],
  // Arithmetic
  ADD: ["address", "immediate"],
  SUB: ["address", "immediate"],
  INC: ["register"],
  DEC: ["register"],
  // Compare and jump
  JMP: ["address"],
  CMP: ["address", "immediate"],
  CMI: ["address"],
  JPE: ["address"],
  JPN: ["address"],
  // Input, output and end
  IN: ["none"],
  OUT: ["none"],
  END: ["none"],
  // Bit manipulation
  AND: ["address", "immediate"],
  OR: ["address", "immediate"],
  XOR: ["address", "immediate"],
  LSL: ["immediate"],
  LSR: ["immediate"],
};

const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

export class AssemblyError extends Error {
  constructor(line, message) {
    super(`Line ${line}: ${message}`);
    this.line = line;
  }
}

// #65 is denary, B01000001 is binary, &41 is hexadecimal.
function readNumber(text) {
  if (/^#-?\d+$/.test(text)) return Number(text.slice(1));
  if (/^B[01]+$/.test(text)) return parseInt(text.slice(1), 2);
  if (/^&[0-9A-Fa-f]+$/.test(text)) return parseInt(text.slice(1), 16);
  return null;
}

function checkSize(number, line) {
  if (number < MIN || number > MAX) throw new AssemblyError(line, `${number} does not fit in 16 bits.`);
  return number;
}

// Pass 1: give every line an address and record the labels.
function passOne(source) {
  const lines = [];
  const labels = new Map();
  source.split("\n").forEach((raw, index) => {
    const line = index + 1;
    let text = raw.split("//")[0].trim();
    if (!text) return;

    let label = "";
    const colon = text.indexOf(":");
    if (colon >= 0) {
      label = text.slice(0, colon).trim();
      text = text.slice(colon + 1).trim();
      if (!NAME.test(label)) throw new AssemblyError(line, `"${label}" is not a valid label.`);
      if (labels.has(label)) throw new AssemblyError(line, `the label "${label}" is used twice.`);
    }
    if (!text) throw new AssemblyError(line, `the label "${label}" has nothing after it.`);
    if (lines.length === MEMORY_SIZE) throw new AssemblyError(line, `the program is too long. Memory has ${MEMORY_SIZE} locations.`);

    const address = START_ADDRESS + lines.length;
    if (label) labels.set(label, address);
    lines.push({ line, address, label, text });
  });
  return { lines, labels };
}

// Pass 2: turn each line into an instruction or a number.
function passTwo({ lines, labels }) {
  return lines.map(({ line, text }) => {
    const data = /^-?\d+$/.test(text) ? Number(text) : readNumber(text);
    if (data !== null) return checkSize(data, line);

    const [op, operandText = "", ...extra] = text.split(/\s+/);
    const modes = INSTRUCTIONS[op];
    if (!modes) {
      const hint = INSTRUCTIONS[op.toUpperCase()] ? ` Write it in capitals: ${op.toUpperCase()}.` : "";
      throw new AssemblyError(line, `"${op}" is not an instruction this CPU knows.${hint}`);
    }
    if (extra.length) throw new AssemblyError(line, `${op} has too many operands.`);

    const { mode, operand } = readOperand(operandText, labels, modes, op, line);
    if (!modes.includes(mode)) {
      throw new AssemblyError(line, `${op} cannot take "${operandText || "no operand"}". It needs ${describe(modes)}.`);
    }
    const shown = mode === "address" ? String(operand) : operandText;
    return { op, mode, operand, text: `${op} ${shown}`.trim() };
  });
}

function readOperand(text, labels, modes, op, line) {
  if (!text) return { mode: "none", operand: null };
  if (modes.includes("register") && (text === "ACC" || text === "IX")) return { mode: "register", operand: text };
  if (modes.includes("index") && text === "IX") return { mode: "index", operand: text };
  // A label wins over a binary number, so a label called B1 still works.
  if (labels.has(text)) return { mode: "address", operand: labels.get(text) };
  const number = readNumber(text);
  if (number !== null) return { mode: "immediate", operand: checkSize(number, line) };
  if (/^\d+$/.test(text)) return { mode: "address", operand: Number(text) };
  if (NAME.test(text) && modes.includes("address")) {
    throw new AssemblyError(line, `${op} uses "${text}", but no line has that label.`);
  }
  return { mode: "unknown", operand: null };
}

function describe(modes) {
  const words = {
    immediate: "a number such as #65",
    address: "an address or a label",
    register: "a register, ACC or IX",
    index: "the register IX",
    none: "nothing after it",
  };
  return modes.map((mode) => words[mode]).join(" or ");
}

export function assemble(source) {
  const first = passOne(source);
  const cells = passTwo(first);
  if (!cells.length) throw new AssemblyError(1, "the program is empty.");
  while (cells.length < MEMORY_SIZE) cells.push(0);
  return { cells, lines: first.lines, labels: first.labels };
}
