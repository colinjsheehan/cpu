// Joins the simulator, the 3D view and the page.

import { assemble, AssemblyError, START_ADDRESS } from "./assembler.js";
import { createState, next, needsKey, show, RunError } from "./cpu.js";
import { EXAMPLES } from "./program.js";
import { HELP } from "./help.js";
import { createView } from "./view.js";

const $ = (id) => document.getElementById(id);
const SPEED = { slow: [1700, 1900], normal: [850, 900], fast: [260, 120] }; // [travel, pause] in ms

let source = EXAMPLES[0].source;
let history = []; // every state so far, newest last
let running = false;
let busy = false;
let epoch = 0; // goes up when the user interrupts, so old animations stop mattering

const here = () => history.at(-1);

let view = null;
try {
  // ?draw=0 (everything on) to ?draw=3 (plainest) fixes the quality. Without it the page decides.
  const draw = new URLSearchParams(location.search).get("draw");
  view = createView($("stage"), /^[0-3]$/.test(draw) ? Number(draw) : null);
  document.fonts?.load('600 40px Spectral').then(() => view.redrawText(), () => {});
} catch (error) {
  $("stage").classList.add("none");
  console.warn(error);
  $("stage").textContent = "This device can't draw the 3D view. The steps, registers and program still work.";
}

// Assemble a program and put it in memory. Throws AssemblyError if it has a mistake.
function load(text) {
  const { cells, lines, labels } = assemble(text);
  source = text;
  history = [{ state: createState(cells), step: null }];
  $("listing").replaceChildren(...lines.map(({ address, label, text: line }) => {
    const row = document.createElement("li");
    row.dataset.address = address;
    for (const part of [address, label ? `${label}:` : "", line]) {
      const span = document.createElement("span");
      span.textContent = part;
      row.append(span);
    }
    return row;
  }));
  view?.setLabels(labels);
  interrupt();
}

const REGISTERS = ["PC", "MAR", "MDR", "CIR", "ACC", "IX", "SR"];
$("registers").replaceChildren(...REGISTERS.map((name) => {
  const box = document.createElement("div");
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = name;
  dd.id = `r-${name}`;
  box.append(dt, dd);
  return box;
}));

function writePhase(phase) {
  document.querySelectorAll("#phases li").forEach((li) => {
    if (li.textContent === phase) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  });
}

function writeStep(step, message = "") {
  writePhase(step?.phase);
  $("rtn").textContent = message ? "Stopped" : step?.rtn ?? "Ready";
  $("say").textContent = message || step?.say || "Press Step to carry out one register transfer, or Run to watch the whole program.";
}

function writeState(state) {
  for (const name of REGISTERS) {
    const value = name === "SR" ? (state.SR === null ? "" : state.SR ? "True" : "False") : show(state[name]);
    const cell = $(`r-${name}`);
    cell.classList.toggle("changed", history.length > 1 && here().state === state && history.at(-2).state[name] !== state[name]);
    cell.textContent = value || "–";
  }
  $("output").textContent = state.output || "Nothing yet";
  $("listing").querySelectorAll("li").forEach((row) => {
    const address = Number(row.dataset.address);
    const cell = state.memory[address - START_ADDRESS];
    if (typeof cell === "number") row.lastChild.textContent = cell; // data can change as the program runs
    if (address === state.current) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  });
}

function writeButtons() {
  const { state } = here();
  $("run").textContent = running ? "Pause" : "Run";
  $("step").disabled = $("instruction").disabled = $("run").disabled = state.halted;
  $("back").disabled = $("restart").disabled = history.length === 1;
}

function refresh() {
  writeStep(here().step);
  writeState(here().state);
  view?.showState(here().state, here().step);
  writeButtons();
}

// If an animation is still going, finish it at once.
function interrupt() {
  epoch++;
  answerKey?.(null);
  running = false;
  busy = false;
  refresh();
}

// Show the box for IN and wait for a character. Gives null if the user does something else.
let answerKey = null;
function askKey() {
  $("rtn").textContent = "Waiting for a key";
  $("say").textContent = "IN needs one character from the keyboard.";
  $("keyform").hidden = false;
  $("key").value = "";
  $("key").focus();
  return new Promise((resolve) => {
    answerKey = (key) => {
      answerKey = null;
      $("keyform").hidden = true;
      if (key !== null) $("step").focus();
      resolve(key);
    };
  });
}
$("key").addEventListener("input", () => { if ($("key").value) answerKey?.($("key").value); });
$("keyform").addEventListener("submit", (event) => event.preventDefault());

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function advance() {
  const mine = epoch;
  let result;
  let key;
  if (needsKey(here().state)) {
    busy = true;
    writePhase("Execute");
    key = await askKey();
    if (mine !== epoch) return false;
    busy = false;
  }
  try {
    result = next(here().state, key);
  } catch (error) {
    if (!(error instanceof RunError)) throw error;
    running = false;
    writeStep(null, error.message);
    writeButtons();
    return false;
  }
  if (!result) return false;
  history.push(result);
  busy = true;
  writeStep(result.step);
  writeButtons();
  if (view) await view.play(result.step, result.state, SPEED[$("speed").value][0]);
  if (mine !== epoch) return false;
  busy = false;
  writeState(result.state);
  return true;
}

async function runWhile(more) {
  const mine = epoch;
  running = true;
  writeButtons();
  while (running && (await advance()) && more(here().state)) {
    await wait(SPEED[$("speed").value][1]);
    if (mine !== epoch) return;
  }
  if (mine !== epoch) return;
  running = false;
  writeButtons();
}

$("step").addEventListener("click", () => {
  if (busy || running) interrupt();
  if (!here().state.halted) advance();
});
$("instruction").addEventListener("click", () => {
  if (busy || running) interrupt();
  runWhile((state) => state.tick !== 0);
});
$("run").addEventListener("click", () => {
  if (running) return interrupt();
  if (busy) interrupt();
  runWhile((state) => !state.halted);
});
$("back").addEventListener("click", () => {
  if (history.length > 1 && !answerKey) history.pop(); // while IN waits, Back only cancels the wait
  interrupt();
});
$("restart").addEventListener("click", () => {
  history = [history[0]];
  interrupt();
});
let zoomed = false;
$("zoom").addEventListener("click", () => {
  zoomed = !zoomed;
  $("zoom").textContent = zoomed ? "Zoom out" : "Zoom in";
  document.body.classList.toggle("zoomed", zoomed);
  view?.setFollow(zoomed);
});
document.addEventListener("keydown", (event) => {
  if (event.target.matches("select, textarea, input") || event.ctrlKey || event.metaKey || event.altKey) return;
  const button = { ArrowRight: "step", ArrowLeft: "back" }[event.key];
  if (button) { event.preventDefault(); $(button).click(); }
});

// ---- The program editor ----

const DRAFT = "walk-inside-cpu:program";
const store = {
  get() { try { return localStorage.getItem(DRAFT); } catch { return null; } },
  set(text) { try { localStorage.setItem(DRAFT, text); } catch { /* private browsing: the page still works */ } },
};

$("example").replaceChildren(...["My program", ...EXAMPLES.map((e) => e.name)].map((name, i) => new Option(name, i)));
$("help").replaceChildren(...HELP.flatMap(([code, meaning]) => {
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = code;
  dd.textContent = meaning;
  return [dt, dd];
}));

function openEditor(open) {
  $("editor").hidden = !open;
  $("listing").hidden = $("edit").hidden = $("controls").hidden = $("values").hidden = $("now").hidden = open;
  $("problem").textContent = "";
}
$("edit").addEventListener("click", () => {
  interrupt();
  $("source").value = source;
  $("example").value = String(EXAMPLES.findIndex((e) => e.source === source) + 1);
  openEditor(true);
  $("source").focus();
  $("source").setSelectionRange(0, 0);
  $("editor").scrollIntoView({ block: "nearest" });
});
$("cancel").addEventListener("click", () => { openEditor(false); $("edit").focus(); });
$("example").addEventListener("change", () => {
  const n = Number($("example").value);
  $("source").value = n ? EXAMPLES[n - 1].source : store.get() ?? "";
  $("problem").textContent = "";
});
$("source").addEventListener("input", () => {
  $("example").value = "0";
  store.set($("source").value);
  $("problem").textContent = "";
});
$("load").addEventListener("click", () => {
  try {
    load($("source").value);
  } catch (error) {
    if (!(error instanceof AssemblyError)) throw error;
    $("problem").textContent = error.message;
    const lines = $("source").value.split("\n");
    const start = lines.slice(0, error.line - 1).join("\n").length + (error.line > 1 ? 1 : 0);
    $("source").focus();
    $("source").setSelectionRange(start, start + lines[error.line - 1].length);
    return;
  }
  openEditor(false);
  $("step").focus({ preventScroll: true });
  document.querySelector("aside").scrollTop = 0;
  scrollTo(0, 0); // on a phone, back up to the 3D view
});

if (matchMedia("(max-width: 820px)").matches) $("zoom").click(); // small screens start close up
load(source);
