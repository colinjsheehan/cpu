import test from "node:test";
import assert from "node:assert/strict";
import { assemble, INSTRUCTIONS } from "../src/assembler.js";

test("labels become addresses, including ones used before they appear", () => {
  const { cells, labels } = assemble("LDD x\nJPN top\ntop: END\nx: -5");
  assert.equal(cells[0].text, "LDD 103");
  assert.equal(cells[1].text, "JPN 102");
  assert.equal(cells[3], -5);
  assert.equal(labels.get("top"), 102);
  assert.equal(cells.length, 20);
});

test("denary, binary and hexadecimal numbers", () => {
  const { cells } = assemble("LDM #74\nADD B01001010\nADD &4A\nEND");
  assert.deepEqual(cells.slice(0, 3).map((c) => [c.mode, c.operand]), Array(3).fill(["immediate", 74]));
});

test("comments and blank lines are ignored", () => {
  assert.equal(assemble("// start\n\nEND // stop").cells[0].op, "END");
});

test("mistakes name the line and say what to do", () => {
  const cases = [
    ["ldm #1", /Line 1: .*capitals: LDM/],
    ["LDM 5", /Line 1: LDM cannot take "5"/],
    ["STO #5", /STO cannot take "#5"/],
    ["END\nLDD total", /Line 2: LDD uses "total", but no line has that label/],
    ["INC 100", /ACC or IX/],
    ["MOV ACC", /It needs the register IX/],
    ["LDM #40000", /16 bits/],
    ["x: 40000", /16 bits/],
    ["LDD", /LDD cannot take "no operand"/],
    ["OUT 5", /OUT cannot take/],
    ["a: 1\na: 2", /used twice/],
    ["1x: 5", /not a valid label/],
    ["x:", /nothing after it/],
    ["LDM #1 #2", /too many/],
    ["", /empty/],
    ["0\n".repeat(21), /too long/],
  ];
  for (const [source, want] of cases) assert.throws(() => assemble(source), want, source);
});

test("data can be denary, binary or hexadecimal", () => {
  assert.deepEqual(assemble("END\na: 74\nb: #74\nc: B01001010\nd: &4A").cells.slice(1, 5), [74, 74, 74, 74]);
});

test("every instruction in the 9618 tables (4.2 and 4.3) is here", () => {
  const syllabus = "LDM LDD LDI LDX LDR MOV STO ADD SUB INC DEC JMP CMP CMI JPE JPN IN OUT END AND XOR OR LSL LSR".split(" ");
  assert.deepEqual(Object.keys(INSTRUCTIONS).sort(), syllabus.sort());
});
