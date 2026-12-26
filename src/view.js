// Draws the CPU. It decides nothing about the CPU: it is given a state to
// show, or a step to animate, and reads the "moves" that the simulator lists.

import * as THREE from "../vendor/three.module.min.js";
import { RoundedBoxGeometry } from "../vendor/addons/RoundedBoxGeometry.js";
import { RoomEnvironment } from "../vendor/addons/RoomEnvironment.js";
import { EffectComposer } from "../vendor/addons/EffectComposer.js";
import { RenderPass } from "../vendor/addons/RenderPass.js";
import { UnrealBloomPass } from "../vendor/addons/UnrealBloomPass.js";
import { OutputPass } from "../vendor/addons/OutputPass.js";
import { show } from "./cpu.js";
import { START_ADDRESS } from "./assembler.js";
import { PANEL, STATIONS, MEMORY, EXTRA_WIRES, BUSES, BUS_EDGE, ROUTES, wireKey } from "./layout.js";
import { track } from "./tracks.js";
import { createBoard, createLid, createLogo } from "./board.js";

const FONT = '"Gill Sans", "Gill Sans MT", "Gill Sans Nova", Calibri, "Segoe UI", system-ui, sans-serif';
const TITLE = '"Perpetua", "Perpetua MT", "Spectral", Georgia, serif';
const COLOUR = { ground: "#1A2241", dark: "#1A2241", panelTop: "#3A4880", panelBottom: "#2A3568", ink: "#ffffff", soft: "#C6E3DE", idle: "#4C8F95", teal: "#82C9BE", inside: "#E3F1EE" };
const PULSE_HEIGHT = 0.9;

// What to draw at each quality level. A slow device moves down the list.
const QUALITY = [
  { glow: true, sharpness: 2 },
  { glow: true, sharpness: 1.25 },
  { glow: false, sharpness: 1.5 },
  { glow: false, sharpness: 1 },
];

// A flat surface with text on it, redrawn only when the text changes.
class Face {
  constructor(width, height, draw) {
    this.draw = draw;
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.round(width * 128);
    this.canvas.height = Math.round(height * 128);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true }));
    this.key = null;
  }
  set(text, lit = null) {
    const key = `${text}|${lit}`;
    if (key === this.key) return;
    this.key = key;
    this.last = [text, lit];
    const g = this.canvas.getContext("2d");
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.draw(g, this.canvas.width, this.canvas.height, text, lit);
    this.texture.needsUpdate = true;
  }
  redraw() {
    this.key = null;
    this.set(...this.last);
  }
}

function fitText(g, text, weight, size, maxWidth) {
  do g.font = `${weight} ${size}px ${FONT}`; while (g.measureText(text).width > maxWidth && (size -= 4) > 16);
}

function fillPanel(g, w, h, lit) {
  if (lit) g.fillStyle = lit;
  else {
    g.fillStyle = g.createLinearGradient(0, 0, 0, h);
    g.fillStyle.addColorStop(0, COLOUR.panelTop);
    g.fillStyle.addColorStop(1, COLOUR.panelBottom);
  }
  g.fillRect(0, 0, w, h);
}

function drawPanel(name, title) {
  return (g, w, h, text, lit) => {
    fillPanel(g, w, h, lit);
    const ink = lit ? COLOUR.dark : COLOUR.ink;
    g.fillStyle = ink;
    g.textBaseline = "alphabetic";
    g.font = `700 74px ${FONT}`;
    g.fillText({ OUT: "Output", KEY: "Input" }[name] ?? name, 22, 74);
    g.fillStyle = lit ? COLOUR.dark : COLOUR.soft;
    fitText(g, title, 400, 40, w - 40);
    g.fillText(title, 22, 122);
    g.fillStyle = ink;
    fitText(g, text || " ", 700, 136, w - 44);
    g.fillText(text, 22, h - 54);
  };
}

function drawCell(address, labelOf) {
  return (g, w, h, text, lit) => {
    const label = labelOf();
    fillPanel(g, w, h, lit);
    g.textBaseline = "middle";
    g.fillStyle = lit ? COLOUR.dark : COLOUR.soft;
    g.font = `400 44px ${FONT}`;
    g.fillText(address, 16, h / 2 + 3);
    g.fillStyle = lit ? COLOUR.dark : COLOUR.ink;
    fitText(g, text, 700, 60, w - 130 - (label ? 130 : 0));
    g.fillText(text, 118, h / 2 + 3);
    if (label) {
      g.textAlign = "right";
      g.fillStyle = lit ? COLOUR.dark : COLOUR.soft;
      g.font = `400 40px ${FONT}`;
      g.fillText(label, w - 14, h / 2 + 3);
      g.textAlign = "left";
    }
  };
}

const centred = (size, colourOf) => (g, w, h, text, lit) => {
  g.fillStyle = colourOf(lit);
  g.font = `700 ${size}px ${FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2);
};

function flat(face, x, y, z) {
  face.mesh.rotation.x = -Math.PI / 2;
  face.mesh.position.set(x, y, z);
  return face.mesh;
}

// A soft round glow, used under lit panels and behind travelling values.
function glowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d");
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, "rgba(255,255,255,1)");
  fade.addColorStop(0.35, "rgba(255,255,255,0.35)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

const ease = (t) => t * t * (3 - 2 * t);
const clamp = THREE.MathUtils.clamp;

export function createView(host, fixedLevel = null) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.domElement.setAttribute("aria-hidden", "true"); // the page says all of this in text
  renderer.info.autoReset = false; // count every pass of a frame together
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLOUR.ground);
  scene.fog = new THREE.Fog(COLOUR.ground, 45, 95);
  const studio = new THREE.PMREMGenerator(renderer);
  scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture; // something for the metal to reflect
  scene.environmentIntensity = 0.3;
  studio.dispose();
  const sun = new THREE.DirectionalLight("#ffffff", 1.6);
  sun.position.set(-8, 16, 8);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 220);

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  // Only colours brighter than white glow, so text stays sharp.
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.45, 1.05));
  composer.addPass(new OutputPass());

  // ---- Board, wires and buses ----
  const time = { value: 0 }; // shared by every moving track
  scene.add(createBoard(time));

  const signs = [];
  for (const [text, x, z] of [["Processor (CPU)", -4.5, 8], ["Immediate access store (IAS)", 10.4, 2.4]]) {
    const sign = new Face(8, 0.9, centred(64, () => COLOUR.soft));
    sign.set(text);
    signs.push(sign);
    scene.add(flat(sign, x, 0.03, z));
  }

  const isExtra = (key) => EXTRA_WIRES.some(([a, b]) => wireKey(a, b) === key);
  const wires = new Map();
  for (const [key, { from, points }] of ROUTES) {
    const mesh = track(points, { width: 0.34, lanes: 3, colour: COLOUR.inside, idle: COLOUR.idle, y: 0.03, time });
    wires.set(key, { mesh, from, points, extra: isExtra(key) });
    scene.add(mesh);
  }
  const buses = new Map();
  for (const [name, bus] of Object.entries(BUSES)) {
    const control = name === "control bus";
    const mesh = track(bus.points, { width: control ? 0.55 : 1.2, lanes: control ? 4 : 8, colour: bus.colour, idle: "#9DB4C8", y: 0.04, time });
    const face = new Face(4, 0.86, centred(76, (lit) => lit ?? COLOUR.soft));
    face.set(bus.title);
    const [x0, x1] = [bus.points.at(-2)[0], bus.points.at(-1)[0]];
    scene.add(mesh, flat(face, (x0 + x1) / 2, 0.06, bus.points.at(-1)[1] + (control ? 0.8 : 1.1)));
    buses.set(name, { ...bus, mesh, face });
  }

  // ---- Registers, units and memory cells ----
  const glow = glowTexture();
  const places = new Map(); // name -> { face, box, width, height, pool, flash }
  const cellShape = new RoundedBoxGeometry(MEMORY.cellWidth, MEMORY.cellHeight, 0.32, 2, 0.07);
  function addPlace(name, parent, x, y, width, height, depth, draw, shape) {
    const metal = new THREE.MeshStandardMaterial({ color: "#2FA08C", metalness: 0.6, roughness: 0.28 });
    const box = new THREE.Mesh(shape ?? new RoundedBoxGeometry(width, height, depth, 4, 0.12), metal);
    box.position.set(x, y, 0);
    const face = new Face(width - 0.16, height - 0.14, draw);
    face.mesh.position.set(0, 0, depth / 2 + 0.012);
    box.add(face.mesh);
    parent.add(box);
    places.set(name, { face, box, width, height, flash: null });
  }
  function stand(at) {
    const group = new THREE.Group();
    group.position.set(at[0], 0.12, at[1]);
    group.rotation.x = -PANEL.tilt;
    scene.add(group);
    return group;
  }
  for (const [name, station] of Object.entries(STATIONS)) {
    addPlace(name, stand(station.at), 0, PANEL.height / 2, station.width ?? PANEL.width, PANEL.height, 0.4, drawPanel(name, station.title));
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(station.at[0], 0.02, station.at[1] - 0.4);
    pool.visible = false;
    scene.add(pool);
    places.get(name).pool = pool; // light on the floor under the panel
  }
  const rack = stand(MEMORY.at);
  let names = new Map(); // address -> label
  for (let i = 0; i < MEMORY.columns * MEMORY.rows; i++) {
    const column = Math.floor(i / MEMORY.rows), row = i % MEMORY.rows, address = START_ADDRESS + i;
    addPlace(`M${address}`, rack,
      (column - 0.5) * (MEMORY.cellWidth + MEMORY.gap),
      (MEMORY.rows - row - 0.5) * (MEMORY.cellHeight + MEMORY.gap),
      MEMORY.cellWidth, MEMORY.cellHeight, 0.32, drawCell(address, () => names.get(address)), cellShape);
  }
  scene.updateMatrixWorld(true);

  // ---- Travelling values: a label with a comet tail ----
  const TAIL = 9;
  const pulses = [0, 1, 2].map(() => {
    const face = new Face(2.6, 0.95, (g, w, h, text, colour) => {
      g.font = `700 74px ${FONT}`;
      const width = Math.min(w - 4, g.measureText(text).width + 60);
      const r = (h - 8) / 2, x = (w - width) / 2;
      g.fillStyle = colour;
      g.beginPath(); // roundRect is missing on older iPads
      g.arc(x + r, h / 2, r, Math.PI / 2, -Math.PI / 2);
      g.arc(x + width - r, h / 2, r, -Math.PI / 2, Math.PI / 2);
      g.fill();
      g.fillStyle = COLOUR.dark;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, w / 2, h / 2 + 4, width - 24);
    });
    const group = new THREE.Group();
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: face.texture, depthTest: false, fog: false }));
    label.scale.set(2.6, 0.95, 1);
    label.renderOrder = 10;
    const light = new THREE.SpriteMaterial({ map: glow, opacity: 0.3, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const tail = Array.from({ length: TAIL }, (_, i) => {
      const sprite = new THREE.Sprite(light);
      sprite.scale.setScalar(i ? 1.5 * (1 - i / TAIL) + 0.2 : 4);
      sprite.renderOrder = 9;
      group.add(sprite);
      return sprite;
    });
    group.add(label);
    group.visible = false;
    scene.add(group);
    return { face, group, label, light, tail };
  });
  const lamp = new THREE.PointLight("#ffffff", 0, 12, 1.6); // lights the metal as a value goes past
  scene.add(lamp);
  const hidePulses = () => { pulses.forEach((p) => (p.group.visible = false)); lamp.intensity = 0; };

  const colourOf = (via) => BUSES[via]?.colour ?? COLOUR.inside;
  function anchor(name) {
    if (name === "RAM") return new THREE.Vector3(BUS_EDGE + 0.6, PULSE_HEIGHT, BUSES["control bus"].points.at(-1)[1]);
    return places.get(name).box.localToWorld(new THREE.Vector3(0, 0, 0.7));
  }
  function route({ from, to, via }) {
    const points = [anchor(from)];
    const wire = wires.get(wireKey(from, to));
    const line = BUSES[via]?.points ?? wire?.points;
    if (line) {
      const middle = line.map(([x, z]) => new THREE.Vector3(x, PULSE_HEIGHT, z));
      const backwards = BUSES[via] ? /^M\d/.test(from) : wire.from !== from;
      points.push(...(backwards ? middle.reverse() : middle));
    } else if (from === to) {
      points.push(points[0].clone().add(new THREE.Vector3(0, 1.6, 0)));
    }
    points.push(anchor(to));
    const lengths = points.slice(1).map((p, i) => p.distanceTo(points[i]));
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    return (t, out) => {
      let left = clamp(t, 0, 1) * total;
      for (let i = 0; i < lengths.length; i++) {
        if (left <= lengths[i] || i === lengths.length - 1) return out.lerpVectors(points[i], points[i + 1], lengths[i] ? Math.min(1, left / lengths[i]) : 1);
        left -= lengths[i];
      }
    };
  }

  // ---- What each place says and whether it is lit ----
  const texts = new Map();
  const lit = new Map();
  const paint = () => places.forEach((p, name) => {
    const colour = lit.get(name) ?? null;
    p.face.set(texts.get(name) ?? "", colour);
    if (p.pool) {
      p.pool.visible = !!colour;
      if (colour) p.pool.material.color.set(colour);
    }
  });
  const flash = (name, colour, delay = 0) => { const p = places.get(name); if (p) p.flash = { colour: new THREE.Color(colour), start: time.value + delay }; };
  // The metal edge of a lit panel shines, and a panel that has just changed flares.
  function shine() {
    let busy = false;
    places.forEach((p, name) => {
      const glowing = p.box.material.emissive;
      glowing.set(lit.get(name) ?? "#000000").multiplyScalar(1.15);
      if (!p.flash) return;
      const age = time.value - p.flash.start;
      if (age >= 0) glowing.add(p.flash.colour.clone().multiplyScalar(1.2 * Math.exp(-4.5 * age)));
      if (age > 1.2) p.flash = null; else busy = true;
    });
    return busy;
  }
  function readState(state) {
    for (const name of ["PC", "MAR", "MDR", "CIR", "ACC", "IX"]) texts.set(name, show(state[name]));
    texts.set("SR", state.SR === null ? "" : state.SR ? "True" : "False");
    texts.set("OUT", state.output);
    state.memory.forEach((cell, i) => texts.set(`M${START_ADDRESS + i}`, show(cell)));
  }
  function clearLights() {
    lit.clear();
    wires.forEach((w) => { w.mesh.material.uniforms.lit.value = 0; w.mesh.visible = !w.extra; });
    buses.forEach((bus) => { bus.mesh.material.uniforms.lit.value = 0; bus.face.set(bus.title); });
    hidePulses();
  }
  function light(moves) {
    for (const { from, to, via } of moves) {
      const colour = colourOf(via);
      if (places.has(from)) lit.set(from, colour);
      if (places.has(to)) lit.set(to, colour);
      const bus = buses.get(via), wire = wires.get(wireKey(from, to));
      const { uniforms } = (bus ?? wire)?.mesh.material ?? {};
      if (!uniforms) continue;
      uniforms.lit.value = 1;
      uniforms.direction.value = (bus ? /^M\d/.test(from) : wire.from !== from) ? -1 : 1;
      if (bus) bus.face.set(bus.title, bus.colour);
      else wire.mesh.visible = true;
    }
  }
  // The ALU and control unit hold nothing between steps, so they show what just reached them.
  function arrive(moves) {
    for (const { to, value } of moves) {
      if (to === "ALU") texts.set("ALU", texts.get("ALU") ? `${texts.get("ALU")}, ${value}` : value);
      if (to === "CU") texts.set("CU", value);
    }
  }

  // ---- Camera ----
  const pose = () => ({ target: new THREE.Vector3(), distance: 30, elevation: 1, turn: 0 });
  const goal = pose(), now = pose(), start = pose();
  const user = { turn: 0, lift: 0, zoom: 1 };
  let follow = false;
  let focus = null;
  const NEXT = ["PC", "MAR"]; // where to look before anything has moved: every fetch starts here
  let chase = null; // the travelling value the camera is following

  function direction({ elevation, turn }) {
    const e = clamp(elevation + user.lift, 0.2, 1.5), a = turn + user.turn;
    return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  }
  // The smallest distance that keeps every given place in the picture.
  function frame() {
    const near = follow;
    goal.elevation = near ? 0.72 : 0.95;
    goal.turn = near ? -0.1 : 0;
    if (near && chase) {
      goal.elevation = 0.52;
      goal.target.copy(chase);
      goal.distance = 9.5;
      return;
    }
    const list = near ? (focus?.length ? focus : NEXT) : [...places.keys()];
    const back = direction(goal);
    const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right);
    const corners = list.flatMap((name) => {
      const p = places.get(name);
      return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => p.box.localToWorld(new THREE.Vector3((x * p.width) / 2, (y * p.height) / 2, 0.2)));
    });
    const middle = (axis) => { const v = corners.map((c) => c.dot(axis)); return (Math.min(...v) + Math.max(...v)) / 2; };
    goal.target.set(0, 0, 0).addScaledVector(right, middle(right)).addScaledVector(up, middle(up)).addScaledVector(back, middle(back));
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), tanH = tanV * camera.aspect;
    const margin = near ? 1.25 : 1.1;
    goal.distance = near ? 9 : 0;
    for (const c of corners) {
      const d = c.clone().sub(goal.target);
      goal.distance = Math.max(goal.distance, (Math.abs(d.dot(right)) * margin) / tanH + d.dot(back), (Math.abs(d.dot(up)) * margin) / tanV + d.dot(back));
    }
  }
  function mixPose(out, a, b, k) {
    out.target.lerpVectors(a.target, b.target, k);
    for (const part of ["distance", "elevation", "turn"]) out[part] = a[part] + (b[part] - a[part]) * k;
  }
  function placeCamera() {
    camera.position.copy(now.target).addScaledVector(direction(now), now.distance * user.zoom);
    camera.lookAt(now.target);
  }

  // ---- Opening shot: the lid lifts and the camera goes in ----
  const lid = createLid(TITLE);
  scene.add(lid.group);
  const logo = createLogo(() => wake());
  scene.add(logo);
  // It stands still over the back of the board, at an angle that shows its depth.
  logo.position.set(1.4, 3.4, -14.5);
  logo.rotation.set(-0.45, 0.24, 0, "YXZ");
  let opening = still.matches ? null : { from: null };
  function endOpening() {
    opening = null;
    lid.fade(0);
  }
  if (!opening) lid.fade(0);
  function openUp() {
    if (opening.from === null) {
      opening.from = time.value;
      Object.assign(start, { distance: Math.max(34, goal.distance * 1.1), elevation: 1.42, turn: -0.5 });
      start.target.copy(lid.group.position);
      [...places.keys()].forEach((name, i) => flash(name, COLOUR.teal, 1.5 + i * 0.045));
    }
    const t = time.value - opening.from;
    const lift = ease(clamp((t - 0.9) / 1.5, 0, 1));
    lid.group.position.y = 2.7 + lift * 13;
    lid.group.rotation.x = -lift * 0.7;
    lid.fade(1 - ease(clamp((t - 1.5) / 0.8, 0, 1)));
    mixPose(now, start, goal, ease(clamp((t - 0.7) / 2.9, 0, 1)));
    if (t > 3.7) endOpening();
  }

  // ---- Drawing, only while something moves ----
  let animation = null;
  let request = 0;
  let previous = 0;
  let restAt = 0; // the tracks keep twinkling for a while after the last action, then the picture rests
  const nowMs = () => performance.now();
  function wake() {
    restAt = nowMs() + 20000;
    if (!request) { previous = nowMs(); request = requestAnimationFrame(tick); }
  }

  let level = 0;
  function setLevel(n) {
    level = n;
    const ratio = Math.min(devicePixelRatio, QUALITY[n].sharpness);
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
    slow = 0;
  }
  // If this device is slow to draw, move down one quality level.
  let slow = 0;
  function easeOff(dt) {
    slow = dt > 1 / 28 ? slow + 1 : Math.max(0, slow - 1);
    if (fixedLevel === null && slow > 20 && level < QUALITY.length - 1) setLevel(level + 1);
  }

  function tick(ms) {
    request = 0;
    const gap = Math.max(0, (ms - previous) / 1000), dt = Math.min(0.1, gap);
    previous = ms;
    time.value += dt;
    if (animation) animation(ms);
    frame();
    if (opening) openUp();
    else mixPose(now, now, goal, still.matches ? 1 : 1 - Math.exp(-(chase ? 3.2 : 4) * dt));
    const flaring = shine();
    placeCamera();
    renderer.info.reset();
    if (QUALITY[level].glow) composer.render(dt); else renderer.render(scene, camera);
    if (gap < 1) easeOff(gap);
    const settling = now.target.distanceTo(goal.target) > 0.01 || Math.abs(now.distance - goal.distance) > 0.01 || Math.abs(now.elevation - goal.elevation) > 0.001;
    const twinkling = !still.matches && QUALITY[level].glow && ms < restAt;
    if (animation || opening || settling || flaring || twinkling) request = requestAnimationFrame(tick);
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    wake();
  }
  setLevel(fixedLevel ?? 0);
  const sizes = new ResizeObserver(resize);
  sizes.observe(host);

  // Drag to look around, pinch or scroll to zoom.
  const fingers = new Map();
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); });
  canvas.addEventListener("pointermove", (e) => {
    const old = fingers.get(e.pointerId);
    if (!old) return;
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
    if (fingers.size === 1) {
      user.turn = clamp(user.turn - (e.clientX - old[0]) * 0.005, -1.2, 1.2);
      user.lift = clamp(user.lift + (e.clientY - old[1]) * 0.004, -0.6, 0.6);
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
    } else {
      const before = spread();
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      user.zoom = clamp((user.zoom * before) / spread(), 0.35, 1.6);
    }
    wake();
  });
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, (e) => fingers.delete(e.pointerId));
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); user.zoom = clamp(user.zoom * Math.exp(e.deltaY * 0.001), 0.35, 1.6); wake(); }, { passive: false });

  const focusOf = (step) => [...new Set(step.moves.filter((m) => m.via !== "control bus").flatMap((m) => [m.from, m.to]))].filter((n) => places.has(n));

  return {
    // Jump straight to a state. With a step, light the parts it used.
    showState(state, step = null) {
      if (step && opening) endOpening();
      animation = null;
      chase = null;
      clearLights();
      readState(state);
      texts.set("ALU", "");
      texts.set("CU", step ? step.phase : "");
      if (step) { light(step.moves); arrive(step.moves); focus = focusOf(step); } else focus = null;
      paint();
      wake();
    },
    // Animate one step, then show the state after it.
    play(step, after, ms) {
      if (opening) endOpening();
      if (still.matches || !step.moves.length) { this.showState(after, step); return Promise.resolve(); }
      return new Promise((resolve) => {
        clearLights();
        texts.set("ALU", "");
        texts.set("CU", step.phase);
        focus = focusOf(step);
        const beats = [0, 1].map((n) => step.moves.filter((m) => m.beat === n)).filter((b) => b.length);
        let beat = -1, begun = 0, paths = [];
        const begin = (t) => {
          beat++;
          begun = t;
          clearLights();
          light(beats[beat]);
          paint();
          paths = beats[beat].map((m, i) => {
            const pulse = pulses[i];
            pulse.face.set(m.value, colourOf(m.via));
            pulse.light.color.set(colourOf(m.via));
            pulse.group.visible = true;
            return { path: route(m), pulse };
          });
          lamp.color.set(colourOf(beats[beat][0].via));
          chase = new THREE.Vector3();
        };
        animation = (clock) => {
          if (beat < 0) begin(clock);
          const t = Math.min(1, (clock - begun) / ms);
          for (const { path, pulse } of paths) {
            path(ease(t), pulse.label.position);
            pulse.tail.forEach((sprite, i) => path(ease(clamp(t - i * 0.022, 0, 1)), sprite.position));
          }
          chase.copy(paths[0].pulse.label.position);
          lamp.position.copy(chase);
          lamp.intensity = 16;
          if (t < 1) return;
          arrive(beats[beat]);
          for (const m of beats[beat]) flash(m.to, colourOf(m.via));
          if (beat < beats.length - 1) return begin(clock);
          hidePulses();
          chase = null;
          light(step.moves);
          readState(after);
          paint();
          animation = null;
          resolve();
        };
        wake();
      });
    },
    // New labels to write beside memory locations: a Map of label -> address.
    setLabels(labels) {
      names = new Map([...labels].map(([label, address]) => [address, label]));
      places.forEach((p) => (p.face.key = null));
    },
    cost: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, level }),
    setFollow(on) { follow = on; Object.assign(user, { turn: 0, lift: 0, zoom: 1 }); wake(); },
    // Panels are pictures of text, so draw them again once the title font has arrived.
    redrawText() { places.forEach((p) => p.face.redraw()); buses.forEach((b) => b.face.redraw()); signs.forEach((s) => s.redraw()); lid.draw(); wake(); },
  };
}
