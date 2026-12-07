// The laboratory room: walls, floor, main bench, safety station, cabinet, fume hood, learning wall.
// Units are metres. Student "home" stands at (0, 0, 0) facing -Z. Bench top is at y = 0.92.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { benchTopTexture, floorTexture, wallTexture, contactShadow, brushedTexture } from './textures.js';
import { makeTextTexture, FONT, fillFit } from '../ui/canvasText.js';
import { reactivitySeries, EQUATION, LOCATIONS } from '../chem/content.js';
import { t, tx, isRTL } from '../i18n/index.js';

// Formulas are always drawn left-to-right, whatever the page language.
function ltrText(x, text, px, py) {
  const d = x.direction;
  x.direction = 'ltr';
  x.fillText(text, px, py);
  x.direction = d;
}

export const ROOM = { minX: -3.3, maxX: 3.3, minZ: -2.8, maxZ: 2.6, height: 2.9 };
export const BENCH = { x: 0, z: -0.72, w: 2.4, d: 0.8, top: 0.92 };
export const SAFETY_TABLE = { x: -2.98, z: 0.35, w: 0.5, d: 1.0, top: 0.9 };

// Floor areas the player cannot teleport into (furniture footprints, padded by 0.25 m).
export const BLOCKERS = [
  { minX: BENCH.x - BENCH.w / 2 - 0.25, maxX: BENCH.x + BENCH.w / 2 + 0.25, minZ: BENCH.z - BENCH.d / 2 - 0.25, maxZ: BENCH.z + BENCH.d / 2 + 0.2 },
  { minX: -3.3, maxX: -2.45, minZ: -0.4, maxZ: 1.1 }, // safety table
  { minX: -2.4, maxX: -0.7, minZ: -2.8, maxZ: -2.05 }, // chemical cabinet
  { minX: 0.75, maxX: 2.45, minZ: -2.8, maxZ: -1.75 }, // fume hood
  { minX: 2.85, maxX: 3.3, minZ: -1.3, maxZ: 1.6 }, // learning wall sink/console
];

// Surfaces that released objects can rest on: { minX,maxX,minZ,maxZ,y }.
export const SURFACES = [
  { minX: BENCH.x - BENCH.w / 2, maxX: BENCH.x + BENCH.w / 2, minZ: BENCH.z - BENCH.d / 2, maxZ: BENCH.z + BENCH.d / 2, y: BENCH.top },
  {
    minX: SAFETY_TABLE.x - SAFETY_TABLE.w / 2,
    maxX: SAFETY_TABLE.x + SAFETY_TABLE.w / 2,
    minZ: SAFETY_TABLE.z - SAFETY_TABLE.d / 2,
    maxZ: SAFETY_TABLE.z + SAFETY_TABLE.d / 2,
    y: SAFETY_TABLE.top,
  },
];

const M = {
  wall: () => new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.92, metalness: 0 }),
  cabinet: new THREE.MeshStandardMaterial({ color: 0x8593a2, roughness: 0.62, metalness: 0.05 }),
  cabinetDark: new THREE.MeshStandardMaterial({ color: 0x5b6774, roughness: 0.7, metalness: 0.05 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xaab3bb, roughness: 0.32, metalness: 0.85, map: brushedTexture('#b8c0c7') }),
  handle: new THREE.MeshStandardMaterial({ color: 0x8d969e, roughness: 0.3, metalness: 0.9 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x3d8f92, roughness: 0.5, metalness: 0.2 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x9aa6b2, roughness: 0.95 }),
  lightPanel: new THREE.MeshStandardMaterial({ color: 0xe9eef2, emissive: 0xf4f7fa, emissiveIntensity: 0.8, roughness: 0.6 }),
  glass: new THREE.MeshStandardMaterial({
    color: 0x9fb8c8,
    roughness: 0.05,
    metalness: 0.0,
    transparent: true,
    opacity: 0.16,
    envMapIntensity: 1.4,
    depthWrite: false,
  }),
  red: new THREE.MeshStandardMaterial({ color: 0x8e2a26, roughness: 0.45, metalness: 0.2 }),
  green: new THREE.MeshStandardMaterial({ color: 0x2f7a55, roughness: 0.5 }),
  white: new THREE.MeshStandardMaterial({ color: 0xc9d1d8, roughness: 0.6 }),
  accentStrip: new THREE.MeshStandardMaterial({ color: 0x3a6f70, emissive: 0x2bb3ad, emissiveIntensity: 0.15 }),
};

function rbox(w, h, d, mat, r = 0.01) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat);
  m.castShadow = false;
  m.receiveShadow = true;
  return m;
}

function box(w, h, d, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.receiveShadow = true;
  return m;
}

function textPlane(w, h, draw, { pxPerM = 900 } = {}) {
  const tex = makeTextTexture(Math.round(w * pxPerM), Math.round(h * pxPerM), draw);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18 })
  );
  return m;
}

export function buildEnvironment(scene) {
  const root = new THREE.Group();
  root.name = 'labEnvironment';
  scene.add(root);
  const W = ROOM.maxX - ROOM.minX;
  const D = ROOM.maxZ - ROOM.minZ;
  const cx = (ROOM.maxX + ROOM.minX) / 2;
  const cz = (ROOM.maxZ + ROOM.minZ) / 2;

  // ---------- Lighting (kept small for Quest: hemisphere + one shadowed key + one fill) ----------
  // Bright, soft, natural lighting: strong sky/ground fill + one shadowed key + a frontal fill.
  const hemi = new THREE.HemisphereLight(0xeef3f8, 0x7a756e, 1.55);
  root.add(hemi);

  const key = new THREE.DirectionalLight(0xfffaf2, 1.9);
  key.position.set(0.6, 2.85, 0.4);
  key.target.position.set(0, 0.9, -0.7);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -1.4;
  key.shadow.camera.right = 1.4;
  key.shadow.camera.top = 1.0;
  key.shadow.camera.bottom = -1.0;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;
  key.shadow.radius = 6;
  root.add(key, key.target);

  // Soft cool fill from the learning wall side, no shadows.
  const fill = new THREE.DirectionalLight(0xf2f6fa, 0.9);
  fill.position.set(-0.4, 2.2, 2.0);
  fill.target.position.set(0, 0.9, -0.7);
  root.add(fill, fill.target);

  // ---------- Floor, walls, ceiling ----------
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.78, metalness: 0.05 })
  );
  floor.material.map.repeat.set(W / 1.2, D / 1.2);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0, cz);
  floor.receiveShadow = true;
  floor.name = 'floor';
  floor.userData.isFloor = true;
  root.add(floor);

  const wallMat = M.wall();
  const walls = [
    { w: W, pos: [cx, ROOM.height / 2, ROOM.minZ], rot: 0 },
    { w: W, pos: [cx, ROOM.height / 2, ROOM.maxZ], rot: Math.PI },
    { w: D, pos: [ROOM.minX, ROOM.height / 2, cz], rot: Math.PI / 2 },
    { w: D, pos: [ROOM.maxX, ROOM.height / 2, cz], rot: -Math.PI / 2 },
  ];
  for (const wd of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wd.w, ROOM.height), wallMat);
    m.position.set(...wd.pos);
    m.rotation.y = wd.rot;
    m.receiveShadow = true;
    root.add(m);
    // Skirting board for depth cues.
    const sk = box(wd.w, 0.1, 0.02, M.cabinetDark);
    sk.position.set(wd.pos[0], 0.05, wd.pos[2]);
    sk.rotation.y = wd.rot;
    sk.translateZ(0.01);
    root.add(sk);
  }

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), M.ceiling);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(cx, ROOM.height, cz);
  root.add(ceiling);
  for (const [x, z] of [[0, -0.7], [-2.0, 0.3], [2.0, 0.3], [0, 1.6]]) {
    const p = box(1.2, 0.03, 0.3, M.lightPanel);
    p.position.set(x, ROOM.height - 0.02, z);
    root.add(p);
  }

  // ---------- Main bench ----------
  const bench = new THREE.Group();
  bench.position.set(BENCH.x, 0, BENCH.z);
  root.add(bench);
  const topTex = benchTopTexture();
  const top = rbox(BENCH.w, 0.035, BENCH.d, new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.8 }), 0.008);
  top.position.y = BENCH.top - 0.0175;
  top.receiveShadow = true;
  top.name = 'benchTop';
  bench.add(top);
  // Cabinets under bench
  const body = rbox(BENCH.w - 0.06, BENCH.top - 0.12, BENCH.d - 0.08, M.cabinet, 0.01);
  body.position.set(0, (BENCH.top - 0.12) / 2 + 0.085, -0.02);
  bench.add(body);
  const kick = box(BENCH.w - 0.12, 0.085, BENCH.d - 0.16, M.cabinetDark);
  kick.position.set(0, 0.0425, -0.04);
  bench.add(kick);
  for (let i = 0; i < 4; i++) {
    const x = -BENCH.w / 2 + 0.03 + (BENCH.w - 0.06) * (i + 0.5) / 4;
    const door = rbox((BENCH.w - 0.06) / 4 - 0.012, BENCH.top - 0.17, 0.012, M.cabinetDark, 0.004);
    door.position.set(x, (BENCH.top - 0.17) / 2 + 0.1, BENCH.d / 2 - 0.055);
    bench.add(door);
    const h = box(0.12, 0.012, 0.016, M.handle);
    h.position.set(x, BENCH.top - 0.14, BENCH.d / 2 - 0.04);
    bench.add(h);
  }
  // Rear service riser with gas taps (lab realism) and a shelf.
  const riser = rbox(BENCH.w, 0.32, 0.12, M.cabinet, 0.008);
  riser.position.set(0, BENCH.top + 0.16, -BENCH.d / 2 + 0.06);
  bench.add(riser);
  const shelf = rbox(BENCH.w, 0.025, 0.2, M.cabinetDark, 0.005);
  shelf.position.set(0, BENCH.top + 0.33, -BENCH.d / 2 + 0.09);
  bench.add(shelf);
  for (const x of [-0.9, -0.45, 0.45, 0.9]) {
    const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 10), M.steel);
    tap.rotation.x = Math.PI / 2;
    tap.position.set(x, BENCH.top + 0.1, -BENCH.d / 2 + 0.14);
    bench.add(tap);
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 12), M.trim);
    valve.position.set(x, BENCH.top + 0.135, -BENCH.d / 2 + 0.13);
    bench.add(valve);
  }
  // Subtle accent strip under the shelf (soft teal, not neon).
  const strip = box(BENCH.w - 0.1, 0.006, 0.01, M.accentStrip);
  strip.position.set(0, BENCH.top + 0.315, -BENCH.d / 2 + 0.19);
  bench.add(strip);
  const sh = contactShadow(BENCH.w + 0.3, BENCH.d + 0.3, 0.55);
  sh.position.set(0, 0.002, 0);
  bench.add(sh);

  // Bench sign on the shelf front.
  const plaque = textPlane(0.5, 0.06, (x, w, h) => {
    x.fillStyle = '#16202b';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#9fd9d4';
    x.font = `600 ${h * 0.5}px ${FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    fillFit(x, t('posters.plaque'), w / 2, h / 2, w * 0.92);
  });
  plaque.position.set(0, BENCH.top + 0.29, -BENCH.d / 2 + 0.191);
  bench.add(plaque);

  // Reactivity series board on a small stand at the right end of the bench, angled toward the
  // student: readable from the experiment position without walking, turning or looking up.
  const easel = new THREE.Group();
  easel.position.set(0.86, BENCH.top, -0.12); // bench-local: world z ≈ -0.84
  easel.rotation.y = -0.42;
  bench.add(easel);
  const board = textPlane(0.42, 0.52, drawReactivityPoster, { pxPerM: 1300 });
  board.position.set(0, 0.34, 0.012);
  board.rotation.x = -0.12;
  board.name = 'reactivityBoard';
  const boardFrame = rbox(0.45, 0.55, 0.02, M.cabinetDark, 0.006);
  boardFrame.position.set(0, 0.34, 0);
  boardFrame.rotation.x = -0.12;
  const leg = box(0.03, 0.08, 0.12, M.cabinetDark);
  leg.position.set(0, 0.04, 0.02);
  easel.add(board, boardFrame, leg);

  // ---------- Safety station (left wall) ----------
  const st = new THREE.Group();
  root.add(st);
  const table = rbox(SAFETY_TABLE.w, 0.03, SAFETY_TABLE.d, new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.4 }), 0.006);
  table.position.set(SAFETY_TABLE.x, SAFETY_TABLE.top - 0.015, SAFETY_TABLE.z);
  st.add(table);
  const tableBody = rbox(SAFETY_TABLE.w - 0.04, SAFETY_TABLE.top - 0.1, SAFETY_TABLE.d - 0.04, M.cabinet, 0.01);
  tableBody.position.set(SAFETY_TABLE.x, (SAFETY_TABLE.top - 0.1) / 2 + 0.07, SAFETY_TABLE.z);
  st.add(tableBody);
  const stShadow = contactShadow(SAFETY_TABLE.w + 0.2, SAFETY_TABLE.d + 0.2, 0.5);
  stShadow.position.set(SAFETY_TABLE.x, 0.002, SAFETY_TABLE.z);
  st.add(stShadow);
  // Eyewash station
  const ewPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 10), M.steel);
  ewPipe.position.set(-3.25, 0.5, -0.25);
  st.add(ewPipe);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.08, 0.08, 20, 1, true), M.steel);
  bowl.material.side = THREE.DoubleSide;
  bowl.position.set(-3.15, 1.02, -0.25);
  st.add(bowl);
  const ewHead = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), M.green);
  ewHead.position.set(-3.15, 1.0, -0.25);
  st.add(ewHead);
  // Fire extinguisher
  const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.48, 18), M.red);
  ext.position.set(-3.2, 0.42, 1.35);
  st.add(ext);
  const extTop = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.08, 12), M.handle);
  extTop.position.set(-3.2, 0.7, 1.35);
  st.add(extTop);
  // Safety sign
  const safetySign = textPlane(0.62, 0.42, (x, w, h) => {
    x.fillStyle = '#12202a';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#2f7a55';
    x.fillRect(0, 0, w, h * 0.24);
    x.fillStyle = '#e8f4ef';
    x.font = `700 ${h * 0.12}px ${FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    fillFit(x, t('posters.safetyTitle'), w / 2, h * 0.12, w * 0.92);
    x.font = `500 ${h * 0.085}px ${FONT}`;
    x.fillStyle = '#c9d6df';
    tx('posters.safetyRules').forEach((line, i) => fillFit(x, line, w / 2, h * (0.38 + i * 0.16), w * 0.92));
  });
  safetySign.position.set(ROOM.minX + 0.012, 1.62, 0.35);
  safetySign.rotation.y = Math.PI / 2;
  st.add(safetySign);
  // Coat hook
  const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 8), M.steel);
  hook.rotation.z = Math.PI / 2;
  hook.position.set(ROOM.minX + 0.03, 1.78, 1.02);
  st.add(hook);

  // ---------- Chemical cabinet (back-left) ----------
  const cab = new THREE.Group();
  cab.position.set(-1.55, 0, -2.55);
  root.add(cab);
  const cabBody = rbox(1.5, 2.0, 0.45, M.cabinet, 0.01);
  cabBody.position.y = 1.0;
  cab.add(cabBody);
  for (const y of [0.85, 1.3, 1.75]) {
    const s = box(1.42, 0.015, 0.4, M.cabinetDark);
    s.position.set(0, y, 0.01);
    cab.add(s);
    // Stocked reagent bottles (static, low-poly)
    for (let i = 0; i < 7; i++) {
      const tint = [0x2a5d8a, 0x7b4b2a, 0xd8dfe3, 0x7f9f6a, 0x4a3a6a, 0xb8b8a8, 0x2c6b5a][(i + Math.round(y * 10)) % 7];
      const b = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.16, 12),
        new THREE.MeshStandardMaterial({ color: tint, roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.85 })
      );
      b.position.set(-0.6 + i * 0.2, y + 0.09, 0.03);
      cab.add(b);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 10), M.cabinetDark);
      c.position.set(-0.6 + i * 0.2, y + 0.18, 0.03);
      cab.add(c);
    }
  }
  const cabGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.35), M.glass);
  cabGlass.position.set(0, 1.35, 0.228);
  cab.add(cabGlass);
  const cabSign = textPlane(0.7, 0.09, (x, w, h) => {
    x.fillStyle = '#14202b';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#d8b25a';
    x.font = `700 ${h * 0.5}px ${FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    fillFit(x, t('posters.cabinet'), w / 2, h / 2, w * 0.92);
  });
  cabSign.position.set(0, 2.1, 0.23);
  cab.add(cabSign);
  const cabSh = contactShadow(1.8, 0.8, 0.5);
  cabSh.position.y = 0.002;
  cab.add(cabSh);

  // ---------- Fume hood (back-right) ----------
  const hood = new THREE.Group();
  hood.position.set(1.6, 0, -2.4);
  root.add(hood);
  const hoodBase = rbox(1.6, 0.9, 0.8, M.cabinet, 0.01);
  hoodBase.position.y = 0.45;
  hood.add(hoodBase);
  const hoodTop = rbox(1.6, 0.5, 0.8, M.cabinet, 0.01);
  hoodTop.position.y = 2.05;
  hood.add(hoodTop);
  for (const x of [-0.78, 0.78]) {
    const side = box(0.04, 1.1, 0.8, M.cabinet);
    side.position.set(x, 1.45, 0);
    hood.add(side);
  }
  const hoodBack = box(1.52, 1.1, 0.02, M.cabinetDark);
  hoodBack.position.set(0, 1.45, -0.38);
  hood.add(hoodBack);
  const hoodInner = box(1.52, 0.02, 0.76, new THREE.MeshStandardMaterial({ color: 0x9aa5b0, roughness: 0.5 }));
  hoodInner.position.set(0, 0.91, 0);
  hood.add(hoodInner);
  const sash = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.75), M.glass);
  sash.position.set(0, 1.55, 0.39);
  hood.add(sash);
  const sashBar = box(1.52, 0.03, 0.03, M.handle);
  sashBar.position.set(0, 1.18, 0.4);
  hood.add(sashBar);
  const hoodLight = box(1.4, 0.015, 0.06, M.lightPanel);
  hoodLight.position.set(0, 1.98, 0.1);
  hood.add(hoodLight);
  const hoodSh = contactShadow(1.9, 1.1, 0.5);
  hoodSh.position.y = 0.002;
  hood.add(hoodSh);

  // ---------- Learning wall (right wall): reactivity series + equation ----------
  const learn = new THREE.Group();
  learn.position.set(ROOM.maxX - 0.012, 0, 0.35);
  learn.rotation.y = -Math.PI / 2;
  root.add(learn);
  const series = textPlane(0.95, 1.15, drawReactivityPoster, { pxPerM: 1000 });
  series.position.set(-0.55, 1.55, 0);
  learn.add(series);
  const eqBoard = textPlane(0.95, 0.75, drawEquationPoster, { pxPerM: 1000 });
  eqBoard.position.set(0.55, 1.7, 0);
  learn.add(eqBoard);
  // Low console under the posters
  const console_ = rbox(1.9, 0.85, 0.4, M.cabinet, 0.01);
  console_.position.set(0, 0.425, 0.2);
  learn.add(console_);

  // ---------- Rear wall: door and periodic-table style chart ----------
  const door = rbox(1.0, 2.1, 0.05, M.cabinetDark, 0.01);
  door.position.set(-1.6, 1.05, ROOM.maxZ - 0.02);
  root.add(door);
  const doorHandle = box(0.14, 0.02, 0.03, M.handle);
  doorHandle.position.set(-1.25, 1.0, ROOM.maxZ - 0.06);
  root.add(doorHandle);
  const chart = textPlane(1.6, 0.9, drawElementsChart, { pxPerM: 800 });
  chart.position.set(0.9, 1.65, ROOM.maxZ - 0.012);
  chart.rotation.y = Math.PI;
  root.add(chart);

  // Window on back-left wall area (night outside, dark and calm)
  const win = textPlane(1.4, 0.9, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#a9c3db');
    g.addColorStop(1, '#dbe6ee');
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(120,140,160,0.25)';
    for (let i = 0; i < 40; i++) x.fillRect((i * 97) % w, h * 0.55 + ((i * 53) % (h * 0.4)), 4, 3);
    x.strokeStyle = '#7d8b99';
    x.lineWidth = 18;
    x.strokeRect(0, 0, w, h);
    x.beginPath();
    x.moveTo(w / 2, 0);
    x.lineTo(w / 2, h);
    x.stroke();
  });
  win.position.set(ROOM.minX + 0.012, 1.65, -1.6);
  win.rotation.y = Math.PI / 2;
  root.add(win);

  // ---------- Teleport floor markers ----------
  const markers = [];
  for (const [key, loc] of Object.entries(LOCATIONS)) {
    const g = new THREE.Group();
    g.position.set(loc.pos[0], 0.004, loc.pos[2]);
    g.name = `teleport-${key}`;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.27, 40),
      new THREE.MeshBasicMaterial({ color: 0x46b8b2, transparent: true, opacity: 0.55, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    g.add(ring);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.24, 40),
      new THREE.MeshBasicMaterial({ color: 0x1b4a4c, transparent: true, opacity: 0.35, depthWrite: false })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.001;
    g.add(disc);
    const lbl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.09),
      new THREE.MeshBasicMaterial({
        map: makeTextTexture(420, 90, (x, w, h) => {
          x.fillStyle = '#bfe7e3';
          x.font = `600 ${h * 0.55}px ${FONT}`;
          x.textAlign = 'center';
          x.textBaseline = 'middle';
          fillFit(x, t(`locations.${key}`), w / 2, h / 2, w * 0.92);
        }),
        transparent: true,
        depthWrite: false,
      })
    );
    lbl.rotation.x = -Math.PI / 2;
    lbl.rotation.z = loc.yaw;
    lbl.position.y = 0.002;
    // Place the label just in front of the marker, relative to its facing.
    lbl.position.x = -Math.sin(loc.yaw) * 0.38;
    lbl.position.z = -Math.cos(loc.yaw) * 0.38;
    g.add(lbl);
    // Hit target for pointing (invisible, a bit larger)
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.02, 20), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.teleportTarget = key;
    g.add(hit);
    g.userData.ring = ring;
    g.userData.key = key;
    root.add(g);
    markers.push(g);
  }

  return { root, floor, markers, key };
}


function drawReactivityPoster(x, w, h) {
  const rtl = isRTL();
  const series = reactivitySeries();
  x.fillStyle = '#121c27';
  x.fillRect(0, 0, w, h);
  x.fillStyle = '#9fd9d4';
  x.font = `700 ${h * 0.05}px ${FONT}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  fillFit(x, t('posters.seriesTitle'), w / 2, h * 0.055, w * 0.92);
  x.font = `500 ${h * 0.026}px ${FONT}`;
  x.fillStyle = '#8aa0b2';
  fillFit(x, t('posters.seriesSub'), w / 2, h * 0.105, w * 0.92);
  const top = h * 0.14;
  const rowH = (h * 0.82) / series.length;
  // Mirror the layout in Arabic: symbol column on the right, arrow on the left.
  const X = (f) => (rtl ? w * (1 - f) : w * f);
  series.forEach((e, i) => {
    const y = top + i * rowH;
    x.fillStyle = e.highlight ? 'rgba(63,182,176,0.22)' : i % 2 ? '#162230' : '#141f2b';
    x.fillRect(rtl ? w * 0.22 : w * 0.12, y + 2, w * 0.66, rowH - 4);
    x.fillStyle = e.highlight ? '#bff0ea' : e.sym === '(H)' ? '#8aa0b2' : '#d9e3ea';
    x.font = `700 ${rowH * 0.5}px ${FONT}`;
    x.textAlign = rtl ? 'right' : 'left';
    ltrText(x, e.sym, X(0.16), y + rowH / 2);
    x.font = `500 ${rowH * 0.42}px ${FONT}`;
    fillFit(x, e.name, X(0.32), y + rowH / 2, w * 0.44);
  });
  const ax = X(0.87);
  const bottom = top + rowH * series.length;
  x.strokeStyle = '#5fb7c9';
  x.fillStyle = '#5fb7c9';
  x.lineWidth = w * 0.012;
  x.beginPath();
  x.moveTo(ax, top + 10);
  x.lineTo(ax, bottom - 30);
  x.stroke();
  x.beginPath();
  x.moveTo(ax, bottom - 5);
  x.lineTo(ax - w * 0.03, bottom - 40);
  x.lineTo(ax + w * 0.03, bottom - 40);
  x.fill();
  x.save();
  x.translate(X(0.93), top + (rowH * series.length) / 2);
  x.rotate(rtl ? -Math.PI / 2 : Math.PI / 2);
  x.textAlign = 'center';
  x.font = `600 ${h * 0.024}px ${FONT}`;
  fillFit(x, t('ui.lessReactive'), 0, 0, h * 0.8);
  x.restore();
}

function drawEquationPoster(x, w, h) {
  x.fillStyle = '#121c27';
  x.fillRect(0, 0, w, h);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = '#9fd9d4';
  x.font = `700 ${h * 0.075}px ${FONT}`;
  fillFit(x, t('posters.eqTitle'), w / 2, h * 0.1, w * 0.92);
  x.fillStyle = '#d9e3ea';
  x.font = `600 ${h * 0.1}px ${FONT}`;
  ltrText(x, EQUATION.general, w / 2, h * 0.28);
  x.font = `600 ${h * 0.058}px ${FONT}`;
  ltrText(x, EQUATION.symbol, w / 2, h * 0.47);
  x.fillStyle = '#8aa0b2';
  x.font = `500 ${h * 0.048}px ${FONT}`;
  ltrText(x, EQUATION.ionic[0], w / 2, h * 0.62);
  ltrText(x, EQUATION.ionic[1], w / 2, h * 0.72);
  x.fillStyle = '#c9a868';
  x.font = `500 ${h * 0.05}px ${FONT}`;
  fillFit(x, t('posters.eqNote'), w / 2, h * 0.87, w * 0.92);
}

function drawElementsChart(x, w, h) {
  x.fillStyle = '#121c27';
  x.fillRect(0, 0, w, h);
  x.fillStyle = '#9fd9d4';
  x.font = `700 ${h * 0.06}px ${FONT}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  fillFit(x, t('posters.ionsTitle'), w / 2, h * 0.08, w * 0.92);
  const ions = tx('posters.ions');
  const items = [
    ['Fe', 'Fe', ions.fe],
    ['Cu', 'Cu', ions.cu],
    ['Zn', 'Zn', ions.zn],
    ['Mg', 'Mg', ions.mg],
    ['Ag', 'Ag', ions.ag],
    ['Pb', 'Pb', ions.pb],
  ];
  const cols = 3;
  const cw = (w * 0.9) / cols;
  const ch = h * 0.38;
  const rtl = isRTL();
  items.forEach((it, i) => {
    const col = rtl ? cols - 1 - (i % cols) : i % cols;
    const cx = w * 0.05 + col * cw;
    const cy = h * 0.17 + Math.floor(i / cols) * (ch + h * 0.03);
    x.fillStyle = '#18263a';
    x.fillRect(cx + 6, cy, cw - 12, ch);
    x.fillStyle = '#d9e3ea';
    x.font = `700 ${ch * 0.32}px ${FONT}`;
    ltrText(x, it[0], cx + cw / 2, cy + ch * 0.3);
    x.font = `500 ${ch * 0.13}px ${FONT}`;
    x.fillStyle = '#a9bccb';
    fillFit(x, t(`elements.${it[1]}`), cx + cw / 2, cy + ch * 0.6, cw * 0.86);
    x.fillStyle = '#7fb3bf';
    fillFit(x, it[2], cx + cw / 2, cy + ch * 0.8, cw * 0.86);
  });
}
