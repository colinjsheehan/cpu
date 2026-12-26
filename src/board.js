// The scenery: circuit board, chip bases, pins, parts and the lid.
// Nothing here shows CPU state, so it can change without touching the teaching.

import * as THREE from "../vendor/three.module.min.js";
import { RoundedBoxGeometry } from "../vendor/addons/RoundedBoxGeometry.js";
import { BUS_EDGE } from "./layout.js";
import { track } from "./tracks.js";

// Chip bases: middle x, middle z, width, depth.
const CPU = { x: -4.9, z: -1, w: 16, d: 20 };
const IAS = { x: BUS_EDGE + 4.6, z: -3.8, w: 9, d: 14 };
const SCREEN = { x: BUS_EDGE + 4.6, z: 6.5, w: 9, d: 5.2 }; // input and output are not part of memory
const BASES = [CPU, IAS, SCREEN];
const LEVEL = -0.8; // height of the board under the chips

const BOARD = { x: 2, z: 0, w: 96, d: 76 };

// The same "random" board every time.
function dice(seed) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

// Bundles of tracks leaving the chips. In the picture, red is the track,
// green is how far along it is and blue is a random start, for the glints.
function boardPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = Math.round((2048 * BOARD.d) / BOARD.w);
  const g = canvas.getContext("2d");
  const scale = canvas.width / BOARD.w;
  g.fillStyle = "#000";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.lineCap = "round";
  const roll = dice(9618);
  const at = (x, z) => [(x - BOARD.x + BOARD.w / 2) * scale, (z - BOARD.z + BOARD.d / 2) * scale];

  function line(points) {
    const start = Math.floor(roll() * 255);
    const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    const total = lengths.reduce((a, b) => a + b, 0);
    let done = 0;
    lengths.forEach((length, i) => {
      const pieces = Math.ceil(length / 0.6);
      for (let k = 0; k < pieces; k++) {
        const mix = (t) => [0, 1].map((c) => points[i][c] + (points[i + 1][c] - points[i][c]) * t);
        g.strokeStyle = `rgb(255, ${Math.floor((255 * (done + (length * k) / pieces)) / total)}, ${start})`;
        g.lineWidth = 0.1 * scale;
        g.beginPath();
        g.moveTo(...at(...mix(k / pieces)));
        g.lineTo(...at(...mix((k + 1) / pieces)));
        g.stroke();
      }
      done += length;
    });
    g.fillStyle = `rgb(255, 255, ${start})`; // a round pad where the track ends
    g.beginPath();
    g.arc(...at(...points.at(-1)), 0.2 * scale, 0, 7);
    g.fill();
  }
  function bundle(x, z, dx, dz) {
    const count = 4 + Math.floor(roll() * 5), gap = 0.42;
    const first = 1.5 + roll() * 5, jog = (roll() < 0.5 ? -1 : 1) * (2 + roll() * 5), last = 6 + roll() * 16;
    for (let i = 0; i < count; i++) {
      const o = (i - count / 2) * gap;
      const sx = x + dz * o, sz = z + dx * o;
      const a = first + i * gap * Math.sign(jog) * -0.42;
      const p1 = [sx + dx * a, sz + dz * a];
      const p2 = [p1[0] + dx * Math.abs(jog) + dz * jog, p1[1] + dz * Math.abs(jog) + dx * jog];
      line([[sx, sz], p1, p2, [p2[0] + dx * (last + roll() * 2), p2[1] + dz * (last + roll() * 2)]]);
    }
  }
  for (let i = 0; i < 5; i++) {
    bundle(CPU.x - CPU.w / 2, CPU.z - 8 + i * 4, -1, 0);
    bundle(IAS.x + IAS.w / 2, -9 + i * 4.4, 1, 0);
  }
  for (let i = 0; i < 4; i++) {
    if (i < 3) bundle(CPU.x - 6 + i * 4, CPU.z - CPU.d / 2, 0, -1); // the logo floats over the gap
    bundle(CPU.x - 6 + i * 4, CPU.z + CPU.d / 2, 0, 1);
  }
  bundle(IAS.x + 2.4, IAS.z - IAS.d / 2, 0, -1);
  for (const x of [IAS.x - 2.4, IAS.x + 2.4]) { bundle(x, SCREEN.z + SCREEN.d / 2, 0, 1); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

function boardTracks(time) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { map: { value: boardPicture() }, time, base: { value: new THREE.Color("#2FA893") }, glint: { value: new THREE.Color("#C4F0E8") } },
    vertexShader: `
      varying vec2 vUv; varying vec2 place;
      void main() { vUv = uv; place = (modelMatrix * vec4(position, 1.0)).xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; varying vec2 place;
      uniform sampler2D map; uniform float time; uniform vec3 base, glint;
      void main() {
        vec3 t = texture2D(map, vUv).rgb;
        vec2 where = t.gb / max(t.r, 0.01); // undo the blur at the edge of a track
        float beat = fract(where.x * 0.6 - time * 0.1 + where.y);
        float fade = 1.0 - smoothstep(12.0, 40.0, length(place - vec2(2.0, 0.0)));
        gl_FragColor = vec4((base * 0.5 + glint * 2.2 * smoothstep(0.955, 1.0, beat) * step(beat, 0.995)) * t.r * fade, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.d), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(BOARD.x, LEVEL + 0.02, BOARD.z);
  return mesh;
}

// Many copies of one shape, drawn in one go.
function copies(geometry, material, places) {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  const helper = new THREE.Object3D();
  places.forEach(([x, y, z, turn = 0, size = 1], i) => {
    helper.position.set(x, y, z);
    helper.rotation.set(0, turn, 0);
    helper.scale.setScalar(size);
    helper.updateMatrix();
    mesh.setMatrixAt(i, helper.matrix);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

function pins() {
  const places = [];
  for (const { x, z, w, d } of BASES) {
    for (let i = -w / 2 + 0.8; i <= w / 2 - 0.7; i += 0.62) places.push([x + i, LEVEL + 0.14, z - d / 2], [x + i, LEVEL + 0.14, z + d / 2]);
    for (let i = -d / 2 + 0.8; i <= d / 2 - 0.7; i += 0.62) places.push([x - w / 2, LEVEL + 0.14, z + i, Math.PI / 2], [x + w / 2, LEVEL + 0.14, z + i, Math.PI / 2]);
  }
  return copies(new THREE.BoxGeometry(0.26, 0.16, 0.8), new THREE.MeshStandardMaterial({ color: "#C3CDD6", metalness: 0.75, roughness: 0.35 }), places);
}

function parts() {
  const clear = { x: 17, z: -22, w: 16, d: 22 }; // nothing stands behind the logo
  const roll = dice(4), cans = [], blocks = [];
  while (cans.length < 26 || blocks.length < 22) {
    const x = -34 + roll() * 72, z = -30 + roll() * 52;
    if ([...BASES, clear].some((b) => Math.abs(x - b.x) < b.w / 2 + 2.2 && Math.abs(z - b.z) < b.d / 2 + 2.2)) continue;
    if (cans.length < 26) cans.push([x, LEVEL + 0.6, z, 0, 0.6 + roll() * 0.6]);
    else blocks.push([x, LEVEL + 0.22, z, roll() < 0.5 ? 0 : Math.PI / 2, 0.7 + roll() * 0.9]);
  }
  return [
    copies(new THREE.CylinderGeometry(0.55, 0.55, 1.3, 20), new THREE.MeshStandardMaterial({ color: "#C9D6DC", metalness: 0.7, roughness: 0.3 }), cans),
    copies(new RoundedBoxGeometry(2, 0.5, 1.2, 2, 0.08), new THREE.MeshStandardMaterial({ color: "#1F2A58", metalness: 0.3, roughness: 0.4 }), blocks),
  ];
}

export function createBoard(time) {
  const group = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 220), new THREE.MeshStandardMaterial({ color: "#06565A", metalness: 0.1, roughness: 0.8 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = LEVEL;
  group.add(ground, boardTracks(time), pins(), ...parts());

  const material = new THREE.MeshStandardMaterial({ color: "#1C2650", metalness: 0.35, roughness: 0.38 });
  for (const { x, z, w, d } of BASES) {
    const base = new THREE.Mesh(new RoundedBoxGeometry(w, 0.9, d, 3, 0.18), material);
    base.position.set(x, -0.45, z);
    const [l, r, t, b] = [x - w / 2 + 0.35, x + w / 2 - 0.35, z - d / 2 + 0.35, z + d / 2 - 0.35];
    const trim = track([[l + 1, t], [r, t], [r, b], [l, b], [l, t + 1], [l + 1, t]], { width: 0.12, lanes: 1, colour: "#82C9BE", idle: "#82C9BE", y: 0.012, time });
    group.add(base, trim);
  }
  return group;
}

// The college logo, unaltered, pinned to the top right corner of the picture.
// Without the picture file nothing shows and the page still works.
const SHAPE = 916 / 1024; // the height of the picture for a width of 1

// Add the logo to the camera, so it always faces straight out and never moves.
export function createLogo(ready) {
  const material = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(1, SHAPE), material);
  logo.visible = false;
  logo.renderOrder = 10;
  new THREE.TextureLoader().load(new URL("../brand/epsom-logo.png", import.meta.url).href, (map) => {
    map.colorSpace = THREE.SRGBColorSpace;
    material.map = map;
    material.needsUpdate = logo.visible = true;
    ready();
  }, undefined, () => {});
  // The same size on every page, in a picture this many pixels wide and high.
  logo.place = (camera, wide, high) => {
    const away = 10, pixel = (2 * away * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / high;
    const width = wide < 500 ? 64 : 88, height = width * SHAPE;
    logo.scale.setScalar(width * pixel);
    logo.position.set((wide / 2 - 18 - width / 2) * pixel, (high / 2 - 14 - height / 2) * pixel, -away);
  };
  return logo;
}

// The lid that covers the CPU in the opening shot.
export function createLid(font) {
  const { x, z, w, d } = CPU;
  const lid = new THREE.Group();
  lid.position.set(x, 2.7, z);
  const metal = new THREE.MeshStandardMaterial({ color: "#2B3768", metalness: 0.5, roughness: 0.3, transparent: true });
  lid.add(new THREE.Mesh(new RoundedBoxGeometry(w, 0.8, d, 3, 0.25), metal));
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((1024 * d) / w);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const print = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(w, d), print);
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.41;
  lid.add(top);
  const draw = () => {
    const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = "#82C9BE";
    g.lineWidth = 5;
    g.strokeRect(64, 64, W - 128, H - 128);
    g.fillStyle = "#82C9BE";
    g.beginPath(); // the dot that marks pin 1 on a real chip
    g.arc(122, 122, 20, 0, 7);
    g.fill();
    g.textAlign = "center";
    g.fillStyle = "#fff";
    g.font = `600 330px ${font}`;
    g.fillText("9618", W / 2, H / 2 + 70);
    g.font = `600 64px ${font}`;
    g.fillStyle = "#CDEBE6";
    g.fillText("Central processing unit", W / 2, H / 2 + 190);
    texture.needsUpdate = true;
  };
  draw();
  return { group: lid, draw, fade: (opacity) => { metal.opacity = print.opacity = opacity; lid.visible = opacity > 0.01; } };
}
