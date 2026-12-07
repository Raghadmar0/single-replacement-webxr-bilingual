// Interactive laboratory equipment with realistic proportions (metres).
// Every interactive object is an Item; its root group's origin sits at the object's bottom centre.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BENCH, SAFETY_TABLE } from './environment.js';
import { contactShadow, growthNoiseTexture, copperDepositTexture, brushedTexture } from './textures.js';
import { makeTextTexture, FONT, roundRect, fillFit } from '../ui/canvasText.js';
import { CHEMICALS, COLORS, chemText } from '../chem/content.js';
import { LiquidBody, addFresnel } from './liquid.js';
import { t, tx } from '../i18n/index.js';

import { isRTL } from '../i18n/index.js';
const getComputedDir = () => (isRTL() ? 'rtl' : 'ltr');
const iso = (s) => `\u2066${s}\u2069`; // keep formulas left-to-right inside Arabic text

const TOP = BENCH.top;

// Test tube: 16 mm × 150 mm. Inner radius 7.2 mm.
export const TUBE = { r: 0.008, rIn: 0.0072, h: 0.15 };
const ML = 1e-6; // m³
const HEMI_VOL = ((2 / 3) * Math.PI * TUBE.rIn ** 3) / ML; // ≈0.78 mL
/** Liquid height (m) inside a tube for a given volume (mL). */
export function tubeLiquidHeight(mL) {
  if (mL <= 0) return 0;
  if (mL <= HEMI_VOL) return TUBE.rIn * Math.cbrt(mL / HEMI_VOL); // approximation inside the round bottom
  return TUBE.rIn + ((mL - HEMI_VOL) * ML) / (Math.PI * TUBE.rIn ** 2);
}
export const FILL_TARGET_ML = 10;
export const POUR_TO_ML = 8; // pour to the lower mark, then the dropper adds the last 2 mL

const glassMaterial = () =>
  addFresnel(
    new THREE.MeshStandardMaterial({
      color: 0xd2e4ee,
      roughness: 0.05,
      metalness: 0.0,
      transparent: true,
      opacity: 0.16,
      envMapIntensity: 1.8,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    0.6,
    0.85
  );

// Outline shell: the same geometry drawn back-faced and pushed out along its normals.
function makeOutlineMaterial(width) {
  const m = new THREE.MeshBasicMaterial({ color: 0x36d1c4, side: THREE.BackSide, transparent: true, opacity: 0.95, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uOutline = { value: width };
    shader.vertexShader = 'uniform float uOutline;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * uOutline;');
  };
  m.customProgramCacheKey = () => 'outline';
  return m;
}

const OUTLINE = { hover: 0x36d1c4, held: 0xffffff, target: 0xffc23d };

// Invisible, generous hit volume so thin objects (glass tube, nail, goggles) are easy to point at,
// click or touch: students never need pixel-precise aiming.
const PROXY_MAT = new THREE.MeshBasicMaterial({ visible: false });
export function addHitProxy(root, geometry, position) {
  const m = new THREE.Mesh(geometry, PROXY_MAT);
  m.position.copy(position);
  m.userData.noHighlight = true;
  m.userData.noShadow = true;
  m.userData.isProxy = true;
  root.add(m);
  return m;
}

export class Item {
  constructor({ id, kind, name, root, grabbable = true, touchable = false, grabRadius = 0.05, height = 0.1, info = [], outline = 0.0016 }) {
    this.id = id;
    this.kind = kind;
    this.name = name;
    this.root = root;
    this.grabbable = grabbable;
    this.touchable = touchable;
    this.grabRadius = grabRadius;
    this.height = height;
    // `info` is a function returning localized lines, so labels follow the current language.
    this._info = info;
    this.state = 'idle'; // idle | held | returning | snapped | locked
    this.heldBy = null;
    root.userData.item = this;
    this._emissive = [];
    this._hl = 0;
    this.target = false;
    this.outlineMat = makeOutlineMaterial(outline);
    this.outlines = [];
    const meshes = [];
    root.traverse((o) => {
      if (o.isMesh) meshes.push(o);
    });
    for (const o of meshes) {
      o.castShadow = !o.userData.noShadow;
      if (o.material && 'emissive' in o.material && !o.userData.noHighlight) {
        o.material = o.material.clone();
        this._emissive.push({ m: o.material, base: o.material.emissive.clone(), bi: o.material.emissiveIntensity });
      }
      if (!o.userData.noHighlight && !o.userData.noOutline && o.geometry?.attributes?.normal) {
        const sh = new THREE.Mesh(o.geometry, this.outlineMat);
        sh.userData.noRaycast = true;
        sh.userData.isOutline = true;
        sh.renderOrder = (o.renderOrder || 0) - 1;
        sh.visible = false;
        sh.castShadow = false;
        o.add(sh);
        this.outlines.push(sh);
      }
    }
  }

  get info() {
    return typeof this._info === 'function' ? this._info() : this._info;
  }

  saveHome() {
    this.home = {
      parent: this.root.parent,
      position: this.root.position.clone(),
      quaternion: this.root.quaternion.clone(),
    };
  }

  /** Grab-centre in world space (middle of the object). */
  getCenter(out = new THREE.Vector3()) {
    return this.root.localToWorld(out.set(0, this.height * 0.5, 0));
  }

  /** 0 = none, 1 = hand/pointer near (teal), 2 = held (white). */
  setHighlight(level) {
    if (level === this._hl) return;
    this._hl = level;
    this.refresh();
  }

  /** "Use this next" (gold, pulsing). */
  setTarget(on) {
    if (on === this.target) return;
    this.target = on;
    this.refresh();
  }

  refresh() {
    const lvl = this._hl;
    const show = lvl > 0 || this.target;
    for (const o of this.outlines) o.visible = show;
    this.outlineMat.color.setHex(lvl === 2 ? OUTLINE.held : lvl === 1 ? OUTLINE.hover : OUTLINE.target);
    for (const e of this._emissive) {
      if (!show) {
        e.m.emissive.copy(e.base);
        e.m.emissiveIntensity = e.bi;
      } else {
        e.m.emissive.setHex(lvl ? 0x2aa7a0 : 0xb8862a);
        e.m.emissiveIntensity = lvl === 2 ? 0.22 : 0.14;
      }
    }
  }

  /** Gentle pulse for targets (called every frame by the guide system). */
  pulse(time) {
    if (!this.target || this._hl) {
      this.outlineMat.opacity = 0.95;
      return;
    }
    this.outlineMat.opacity = 0.55 + 0.4 * (0.5 + 0.5 * Math.sin(time * 4));
  }
}

// ---------------------------------------------------------------- Test tube
export class Tube extends Item {
  constructor(id) {
    const root = new THREE.Group();
    root.name = id;
    // Glass profile (outer surface) with rounded bottom and lip.
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const a = (-Math.PI / 2) * (1 - i / 8);
      pts.push(new THREE.Vector2(Math.cos(a) * TUBE.r, TUBE.r + Math.sin(a) * TUBE.r));
    }
    pts.push(new THREE.Vector2(TUBE.r, TUBE.h - 0.002));
    pts.push(new THREE.Vector2(TUBE.r + 0.0009, TUBE.h));
    pts.push(new THREE.Vector2(TUBE.rIn, TUBE.h));
    const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), glassMaterial());
    glass.renderOrder = 6;
    glass.userData.noShadow = true;
    root.add(glass);
    // Fill line at 10 mL (white printed graduation).
    const lineY = tubeLiquidHeight(FILL_TARGET_ML);
    // Lower mark (8 mL): pour up to here, then finish with the dropper.
    const mark8 = new THREE.Mesh(
      new THREE.CylinderGeometry(TUBE.r + 0.0002, TUBE.r + 0.0002, 0.0008, 24, 1, true, -0.5, 1.0),
      new THREE.MeshBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })
    );
    mark8.position.y = tubeLiquidHeight(POUR_TO_ML);
    mark8.renderOrder = 7;
    mark8.userData.noHighlight = true;
    mark8.userData.noShadow = true;
    root.add(mark8);
    const line = new THREE.Mesh(
      new THREE.CylinderGeometry(TUBE.r + 0.0002, TUBE.r + 0.0002, 0.0012, 24, 1, true, -0.9, 1.8),
      new THREE.MeshBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
    );
    line.position.y = lineY;
    line.renderOrder = 7;
    line.userData.noHighlight = true;
    line.userData.noShadow = true;
    root.add(line);

    // Liquid: round bottom + unit cylinder scaled to height + meniscus disc.
    const liqMat = addFresnel(
      new THREE.MeshStandardMaterial({
        color: 0x1f74d6,
        roughness: 0.1,
        metalness: 0,
        transparent: true,
        opacity: 0.84,
        envMapIntensity: 1.2,
        depthWrite: false,
      }),
      0.2,
      0.97
    );
    const liquid = new THREE.Group();
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(TUBE.rIn, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), liqMat);
    bottom.position.y = TUBE.rIn + 0.0006;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(TUBE.rIn, TUBE.rIn, 1, 18, 1, true), liqMat);
    const surface = new THREE.Mesh(new THREE.CircleGeometry(TUBE.rIn, 18), liqMat);
    surface.rotation.x = -Math.PI / 2;
    for (const m of [bottom, column, surface]) {
      m.userData.noHighlight = true;
      m.userData.noShadow = true;
      m.renderOrder = 5;
    }
    liquid.add(bottom, column, surface);
    liquid.visible = false;
    root.add(liquid);
    addHitProxy(root, new THREE.CylinderGeometry(0.026, 0.026, TUBE.h + 0.02, 10), new THREE.Vector3(0, TUBE.h / 2, 0));

    super({
      id,
      kind: 'tube',
      name: 'Test tube',
      root,
      grabRadius: 0.035,
      height: TUBE.h,
      info: () => tx('items.tube'),
    });
    this.liqMat = liqMat;
    this.liquid = liquid;
    this.column = column;
    this.surface = surface;
    this.volume = 0;
    this.contents = null;
    this.insert = null;
    this.slot = null;
    this.mouthLocal = new THREE.Vector3(0, TUBE.h, 0);
    this.setVolume(0); // initialise the (hidden) liquid column at zero height
  }

  setVolume(mL) {
    this.volume = Math.max(0, mL);
    const h = tubeLiquidHeight(this.volume);
    this.liquid.visible = h > 0.0005;
    const colH = Math.max(0, h - TUBE.rIn);
    this.column.scale.y = Math.max(colH, 0.0001);
    this.column.position.y = TUBE.rIn + 0.0006 + colH / 2;
    this.column.visible = colH > 0.0002;
    this.surface.position.y = Math.max(h, 0.001) + 0.0006;
    this.surface.scale.setScalar(h < TUBE.rIn ? Math.max(0.2, Math.sqrt(1 - ((TUBE.rIn - h) / TUBE.rIn) ** 2)) : 1);
    this.liquidHeight = h;
  }

  setLiquidColor(hex, opacity) {
    this.liqMat.color.setHex(hex);
    if (opacity !== undefined) this.liqMat.opacity = opacity;
  }

  getMouth(out = new THREE.Vector3()) {
    return this.root.localToWorld(out.copy(this.mouthLocal));
  }
}

// ---------------------------------------------------------------- Reagent bottle
function bottleLabelTexture(chem, chemKey) {
  return makeTextTexture(720, 300, (x, w, h) => {
    x.fillStyle = '#eef1f2';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#17324a';
    x.fillRect(0, 0, w, h * 0.08);
    x.fillStyle = '#132232';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `700 ${h * 0.24}px ${FONT}`;
    x.direction = 'ltr';
    x.fillText(chem.formula.replace('(aq)', ''), w / 2, h * 0.3);
    const ct = chemText(chemKey);
    x.direction = getComputedDir();
    x.font = `600 ${h * 0.105}px ${FONT}`;
    fillFit(x, ct.short, w / 2, h * 0.53, w * 0.9);
    x.font = `500 ${h * 0.09}px ${FONT}`;
    x.fillStyle = '#44586b';
    const sub = chemKey === 'h2o' ? ct.detail.split('·')[0].trim() : `${ct.detail.split('·')[0].trim()} · ${t('chem.aqueous')}`;
    fillFit(x, sub, w / 2, h * 0.69, w * 0.9);
    if (chemKey === 'h2o') return; // no hazard pictogram for water
    // GHS-style exclamation diamond (generic pictogram)
    x.save();
    x.translate(w / 2, h * 0.86);
    x.rotate(Math.PI / 4);
    x.fillStyle = '#ffffff';
    x.strokeStyle = '#b3261e';
    x.lineWidth = 6;
    x.fillRect(-h * 0.07, -h * 0.07, h * 0.14, h * 0.14);
    x.strokeRect(-h * 0.07, -h * 0.07, h * 0.14, h * 0.14);
    x.restore();
    x.fillStyle = '#111';
    x.font = `800 ${h * 0.12}px ${FONT}`;
    x.fillText('!', w / 2, h * 0.865);
  });
}

export class Bottle extends Item {
  constructor(id, chemKey) {
    const chem = CHEMICALS[chemKey];
    const root = new THREE.Group();
    root.name = id;
    const R = 0.03;
    // Reagent bottle profile: thick base, straight body, rounded shoulder, threaded neck, lip.
    const pts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(R - 0.004, 0.0),
      new THREE.Vector2(R, 0.004),
      new THREE.Vector2(R, 0.097),
      new THREE.Vector2(R - 0.003, 0.106),
      new THREE.Vector2(R - 0.009, 0.113),
      new THREE.Vector2(0.015, 0.119),
      new THREE.Vector2(0.0118, 0.123),
      new THREE.Vector2(0.0118, 0.136),
      new THREE.Vector2(0.0128, 0.1375),
      new THREE.Vector2(0.0128, 0.139),
      new THREE.Vector2(0.0108, 0.139),
    ];
    const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), glassMaterial());
    glass.renderOrder = 6;
    glass.userData.noShadow = true;
    root.add(glass);
    const thick = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.002, R - 0.002, 0.004, 32), glassMaterial());
    thick.position.y = 0.002;
    thick.material.opacity = 0.3;
    thick.userData.noShadow = true;
    root.add(thick);
    for (const y of [0.126, 0.131]) {
      const thread = new THREE.Mesh(new THREE.TorusGeometry(0.0121, 0.0006, 6, 28), glassMaterial());
      thread.rotation.x = Math.PI / 2;
      thread.position.y = y;
      thread.userData.noHighlight = true;
      root.add(thread);
    }
    // Label wraps the front of the bottle.
    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.0006, R + 0.0006, 0.05, 32, 1, true, -1.0, 2.0),
      new THREE.MeshStandardMaterial({ map: bottleLabelTexture(chem, chemKey), roughness: 0.7 })
    );
    label.position.y = 0.052;
    label.userData.noOutline = true;
    root.add(label);
    // Screw cap with ribs
    const capMat = new THREE.MeshStandardMaterial({ color: chemKey === 'cuso4' ? 0x1e4f86 : 0x3d4a57, roughness: 0.45 });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0138, 0.0138, 0.017, 24), capMat);
    cap.position.y = 0.1465;
    root.add(cap);

    super({
      id,
      kind: 'bottle',
      name: chemKey,
      root,
      grabRadius: 0.06,
      height: 0.14,
      info: () => {
        const c = chemText(chemKey);
        return [c.name, `${iso(chem.formula)} · ${c.detail.split('·')[0].trim()}`, c.hazard];
      },
    });
    this.chem = chemKey;
    this.cap = cap;
    this.opened = false;
    this.mouthLocal = new THREE.Vector3(0, 0.139, 0);
    this.liquidBody = new LiquidBody(root, {
      radius: R - 0.0028,
      height: 0.096,
      baseY: 0.004,
      capacityMl: 222,
      color: COLORS[chemKey],
      opacity: chemKey === 'cuso4' ? 0.9 : chemKey === 'h2o' ? 0.2 : 0.6,
    });
    this.startVolume = 150;
    this.volume = this.startVolume;
    this.liquidBody.update(this.volume, 0);
  }

  /** Volume in mL is the single source of truth; the visual level follows it every frame. */
  setVolume(mL) {
    this.volume = Math.max(0, mL);
  }

  update(dt) {
    this.liquidBody.update(this.volume, dt);
  }

  getMouth(out = new THREE.Vector3()) {
    return this.root.localToWorld(out.copy(this.mouthLocal));
  }

  /** Once opened, the bottle stays open for the rest of the experiment (needed for the dropper). */
  setCapOff(off) {
    if (off) this.opened = true;
    this.cap.visible = !(off || this.opened);
  }

  resetBottle() {
    this.opened = false;
    this.cap.visible = true;
    this.volume = this.startVolume;
  }
}

// ---------------------------------------------------------------- Dropper (transfer pipette)
// Origin at the tip. Squeeze the bulb in liquid and release to draw up to 3 mL; squeeze above the
// test tube to release single drops (0.05 mL each).
export const PIPETTE = { capacityMl: 3, dropMl: 0.05, stemLen: 0.1, stemR: 0.0024 };

export class Pipette extends Item {
  constructor() {
    const root = new THREE.Group();
    root.name = 'pipette';
    const plastic = addFresnel(
      new THREE.MeshStandardMaterial({ color: 0xf1f5f8, roughness: 0.35, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
      0.45,
      0.9
    );
    const pts = [
      new THREE.Vector2(0.0011, 0.0),
      new THREE.Vector2(0.0015, 0.006),
      new THREE.Vector2(0.0028, 0.022),
      new THREE.Vector2(0.0031, 0.105),
      new THREE.Vector2(0.0045, 0.109),
    ];
    const stem = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), plastic);
    stem.renderOrder = 6;
    stem.userData.noShadow = true;
    root.add(stem);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), plastic.clone());
    bulb.scale.set(0.0095, 0.019, 0.0095);
    bulb.position.y = 0.126;
    bulb.renderOrder = 6;
    root.add(bulb);
    // Graduations (0.5 mL steps) printed on the stem
    for (let i = 1; i <= 6; i++) {
      const g = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0032, 0.0032, 0.0005, 12, 1, true, -0.6, 1.2),
        new THREE.MeshBasicMaterial({ color: 0x4d5d6c, side: THREE.DoubleSide })
      );
      g.position.y = 0.022 + (i / 6) * (PIPETTE.stemLen - 0.02);
      g.userData.noHighlight = true;
      root.add(g);
    }
    const liqMat = new THREE.MeshStandardMaterial({ color: COLORS.cuso4, roughness: 0.1, transparent: true, opacity: 0.9, depthWrite: false });
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(PIPETTE.stemR, PIPETTE.stemR * 0.6, 1, 12), liqMat);
    liquid.userData.noHighlight = true;
    liquid.userData.noShadow = true;
    liquid.renderOrder = 5;
    liquid.visible = false;
    root.add(liquid);
    addHitProxy(root, new THREE.CylinderGeometry(0.02, 0.02, 0.15, 8), new THREE.Vector3(0, 0.075, 0));
    super({
      id: 'pipette',
      kind: 'pipette',
      name: 'pipette',
      root,
      grabRadius: 0.06,
      height: 0.145,
      info: () => tx('items.pipette'),
      outline: 0.0015,
    });
    this.bulb = bulb;
    this.liquid = liquid;
    this.liqMat = liqMat;
    this.volume = 0;
    this.squeeze = 0; // 0..1 visual
    this.setVolume(0);
  }

  setVolume(mL) {
    this.volume = THREE.MathUtils.clamp(mL, 0, PIPETTE.capacityMl);
    const h = (this.volume / PIPETTE.capacityMl) * (PIPETTE.stemLen - 0.008);
    this.liquid.visible = h > 0.0005;
    this.liquid.scale.y = Math.max(h, 0.0001);
    this.liquid.position.y = 0.004 + h / 2;
  }

  setSqueeze(v) {
    this.squeeze += (v - this.squeeze) * 0.35;
    const k = 1 - 0.28 * this.squeeze;
    this.bulb.scale.set(0.0095 * k, 0.019 * (1 + 0.06 * this.squeeze), 0.0095 * k);
  }

  getTip(out = new THREE.Vector3()) {
    return this.root.localToWorld(out.set(0, 0.0005, 0));
  }
}

// ---------------------------------------------------------------- Iron nail
export class Nail extends Item {
  constructor() {
    const root = new THREE.Group();
    root.name = 'ironNail';
    const L = 0.065;
    const metal = new THREE.MeshStandardMaterial({ color: COLORS.iron, roughness: 0.38, metalness: 0.9, map: brushedTexture('#a7aeb4') });
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, L - 0.008, 12), metal);
    shank.position.y = 0.008 + (L - 0.008) / 2 - 0.0005;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.0016, 0.008, 12), metal);
    tip.rotation.x = Math.PI;
    tip.position.y = 0.004;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.0012, 18), metal);
    head.position.y = L;
    root.add(shank, tip, head);
    // Copper coating (revealed patchily by lowering alphaTest).
    const coatMat = new THREE.MeshStandardMaterial({
      map: copperDepositTexture(),
      alphaMap: growthNoiseTexture(),
      alphaTest: 0.999,
      roughness: 0.8,
      metalness: 0.2,
      color: 0xffffff,
      emissive: 0x3a1206,
      emissiveIntensity: 0.6,
    });
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0023, 1, 14, 1, false), coatMat);
    coat.userData.noHighlight = true;
    coat.visible = false;
    root.add(coat);
    const coatTip = new THREE.Mesh(new THREE.ConeGeometry(0.0026, 0.0088, 12), coatMat);
    coatTip.rotation.x = Math.PI;
    coatTip.position.y = 0.0042;
    coatTip.userData.noHighlight = true;
    coatTip.visible = false;
    root.add(coatTip);
    addHitProxy(root, new THREE.CylinderGeometry(0.022, 0.022, L + 0.02, 8), new THREE.Vector3(0, L / 2, 0));
    super({
      id: 'nail',
      kind: 'metal',
      name: 'fe',
      root,
      grabRadius: 0.04,
      height: L,
      info: () => [chemText('fe').name, `${iso(CHEMICALS.fe.formula)} · ${t('items.greyMetal')}`, chemText('fe').hazard],
    });
    this.metal = 'fe';
    this.length = L;
    this.coat = coat;
    this.coatTip = coatTip;
    this.coatMat = coatMat;
    this.metalMat = metal;
  }

  /** Show coating up to `submerged` metres from the tip, with coverage 0..1. */
  setCoating(submerged, coverage) {
    const on = coverage > 0.001 && submerged > 0.004;
    this.coat.visible = this.coatTip.visible = on;
    if (!on) return;
    const len = Math.max(0.001, submerged - 0.008);
    this.coat.scale.y = len;
    this.coat.position.y = 0.008 + len / 2;
    // alphaTest must stay > 0 to avoid a shader recompile.
    this.coatMat.alphaTest = THREE.MathUtils.clamp(1 - coverage * 1.05, 0.02, 0.999);
    // The iron underneath darkens slightly as it corrodes.
    this.metalMat.color.setHex(COLORS.iron).lerp(new THREE.Color(0x5c5f62), coverage * 0.4);
  }
}

// ---------------------------------------------------------------- Builders
function petriDish() {
  const g = new THREE.Group();
  const mat = glassMaterial();
  mat.opacity = 0.3;
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 32, 1, true), mat);
  dish.position.y = 0.006;
  const base = new THREE.Mesh(new THREE.CircleGeometry(0.045, 32), mat);
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.0008;
  g.add(dish, base);
  const sh = contactShadow(0.12, 0.12, 0.35);
  sh.position.y = 0.0006;
  g.add(sh);
  return g;
}

function beaker(radius = 0.035, height = 0.095) {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radius - 0.002, 0),
    new THREE.Vector2(radius, 0.003),
    new THREE.Vector2(radius, height),
    new THREE.Vector2(radius + 0.003, height + 0.002),
  ];
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), glassMaterial());
  m.renderOrder = 6;
  g.add(m);
  // Graduation marks
  for (let i = 1; i <= 4; i++) {
    const mark = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 0.0003, radius + 0.0003, 0.0009, 20, 1, true, -0.3, 0.6),
      new THREE.MeshBasicMaterial({ color: 0xdfe6ea, side: THREE.DoubleSide, transparent: true, opacity: 0.7, depthWrite: false })
    );
    mark.position.y = i * 0.018;
    g.add(mark);
  }
  const sh = contactShadow(radius * 3.4, radius * 3.4, 0.45);
  sh.position.y = 0.0006;
  g.add(sh);
  return g;
}

function testTubeRack() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xc8cfd4, roughness: 0.55, metalness: 0.05 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x37414c, roughness: 0.6 });
  const W = 0.3;
  const D = 0.07;
  const base = new THREE.Mesh(new RoundedBoxGeometry(W, 0.012, D, 2, 0.003), mat);
  base.position.y = 0.006;
  g.add(base);
  // Top plate with holes, built from a shape.
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2, -D / 2);
  shape.lineTo(W / 2, -D / 2);
  shape.lineTo(W / 2, D / 2);
  shape.lineTo(-W / 2, D / 2);
  shape.lineTo(-W / 2, -D / 2);
  const slotX = RACK_SLOTS_X;
  for (const x of slotX) {
    const hole = new THREE.Path();
    hole.absarc(x, 0, 0.0105, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const plateGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false, curveSegments: 20 });
  plateGeo.rotateX(-Math.PI / 2);
  const plate = new THREE.Mesh(plateGeo, mat);
  // Low rack: the top plate sits below the 10 mL line so the solution and the nail stay in full view.
  plate.position.y = 0.026;
  g.add(plate);
  for (const x of [-W / 2 + 0.01, W / 2 - 0.01]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, D - 0.01), dark);
    post.position.set(x, 0.019, 0);
    g.add(post);
  }
  // Bottom cups (where tubes rest)
  for (const x of slotX) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.004, 16), dark);
    cup.position.set(x, 0.014, 0);
    g.add(cup);
  }
  const sh = contactShadow(W + 0.06, D + 0.06, 0.5);
  sh.position.y = 0.0006;
  g.add(sh);
  return g;
}
export const RACK_SLOTS_X = [-0.105, -0.035, 0.035, 0.105];

function slotLabel(text) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.03, 0.02),
    new THREE.MeshBasicMaterial({
      map: makeTextTexture(120, 80, (x, w, h) => {
        x.fillStyle = '#1a2633';
        roundRect(x, 2, 2, w - 4, h - 4, 10);
        x.fill();
        x.fillStyle = '#bfe7e3';
        x.font = `700 ${h * 0.7}px ${FONT}`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(text, w / 2, h / 2 + 2);
      }),
    })
  );
  return m;
}

function gogglesModel() {
  // Safety goggles resting on the bench: tinted wraparound visor, dark frame, elastic strap.
  const g = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: 0x2c5e7a, roughness: 0.45 });
  const lens = new THREE.MeshStandardMaterial({ color: 0x9fd0e6, roughness: 0.08, transparent: true, opacity: 0.55 });
  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 28, 1, true, -1.0, 2.0), lens);
  visor.material.side = THREE.DoubleSide;
  visor.position.y = 0.03;
  const rimTop = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.006, 8, 30, 2.0), frame);
  rimTop.rotation.set(Math.PI / 2, 0, Math.PI / 2 - 1.0);
  rimTop.position.y = 0.055;
  const rimBottom = rimTop.clone();
  rimBottom.position.y = 0.005;
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.073, 0.007, 6, 30, Math.PI * 2 - 2.0), new THREE.MeshStandardMaterial({ color: 0x24313d, roughness: 0.8 }));
  strap.rotation.set(Math.PI / 2, 0, Math.PI / 2 + 1.0);
  strap.position.y = 0.03;
  g.add(visor, rimTop, rimBottom, strap);
  addHitProxy(g, new THREE.BoxGeometry(0.18, 0.08, 0.18), new THREE.Vector3(0, 0.035, 0));
  return g;
}

function gloveBox() {
  const g = new THREE.Group();
  const box = new THREE.Mesh(
    new RoundedBoxGeometry(0.24, 0.07, 0.12, 2, 0.006),
    new THREE.MeshStandardMaterial({
      map: makeTextTexture(480, 140, (x, w, h) => {
        x.fillStyle = '#2b5d93';
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#e8f0f8';
        x.font = `700 ${h * 0.32}px ${FONT}`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        fillFit(x, t('items.gloveBox'), w / 2, h * 0.5, w * 0.92);
      }),
      roughness: 0.7,
    })
  );
  box.position.y = 0.035;
  g.add(box);
  const glove = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), new THREE.MeshStandardMaterial({ color: 0x4f86c6, roughness: 0.6 }));
  glove.scale.set(1.6, 0.6, 1);
  glove.position.set(0, 0.073, 0);
  g.add(glove);
  return g;
}

// ---------------------------------------------------------------- Magnifying glass
// Its lens shows a live close-up (rendered by the app from a second camera behind the lens).
export class Magnifier extends Item {
  constructor() {
    const root = new THREE.Group();
    root.name = 'magnifier';
    const dark = new THREE.MeshStandardMaterial({ color: 0x2f3a46, roughness: 0.5 });
    const rim = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.35, metalness: 0.7 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0095, 0.1, 14), dark);
    handle.position.y = 0.05;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.005, 10, 40), rim);
    ring.position.y = 0.145;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 10), rim);
    neck.position.y = 0.104;
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xcfe3ee, transparent: true, opacity: 0.35, toneMapped: false });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.04, 40), lensMat);
    lens.position.y = 0.145;
    lens.userData.noHighlight = true;
    lens.userData.noShadow = true;
    root.add(handle, ring, neck, lens);
    addHitProxy(root, new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), new THREE.Vector3(0, 0.05, 0));
    addHitProxy(root, new THREE.SphereGeometry(0.06, 10, 8), new THREE.Vector3(0, 0.145, 0));
    super({
      id: 'magnifier',
      kind: 'tool',
      name: 'magnifier',
      root,
      grabRadius: 0.07,
      height: 0.19,
      info: () => tx('items.magnifier'),
      outline: 0.002,
    });
    this.lens = lens;
    this.lensMat = lensMat;
    this.lensLocal = new THREE.Vector3(0, 0.145, 0);
  }

  getLensCenter(out = new THREE.Vector3()) {
    return this.root.localToWorld(out.copy(this.lensLocal));
  }
}

// ---------------------------------------------------------------- Metal tiles (reactivity question)
function tileTexture(symbol, nameKey) {
  return makeTextTexture(256, 256, (x, w, h) => {
    x.fillStyle = symbol === 'Fe' ? '#8a96a3' : '#b8643a';
    roundRect(x, 6, 6, w - 12, h - 12, 26);
    x.fill();
    x.fillStyle = '#ffffff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    const d = x.direction;
    x.direction = 'ltr';
    x.font = `800 ${h * 0.42}px ${FONT}`;
    x.fillText(symbol, w / 2, h * 0.42);
    x.direction = d;
    x.font = `600 ${h * 0.13}px ${FONT}`;
    fillFit(x, t(nameKey), w / 2, h * 0.78, w * 0.85);
  });
}

export class Tile extends Item {
  constructor(symbol) {
    const root = new THREE.Group();
    root.name = `tile${symbol}`;
    const box = new THREE.Mesh(
      new RoundedBoxGeometry(0.11, 0.11, 0.025, 2, 0.008),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, map: tileTexture(symbol, symbol === 'Fe' ? 'items.tileFe' : 'items.tileCu') })
    );
    root.add(box);
    super({
      id: `tile${symbol}`,
      kind: 'tile',
      name: symbol,
      root,
      grabbable: false,
      touchable: true,
      grabRadius: 0.09,
      height: 0,
      info: () => [t(symbol === 'Fe' ? 'items.tileFe' : 'items.tileCu'), symbol, ''],
      outline: 0.004,
    });
    this.metal = symbol;
  }
}

/**
 * Builds all equipment on ONE bench, laid out left → right in the order it is used:
 * safety (goggles, gloves) · beaker with test tube · rack · nail · copper sulfate (+ water) · magnifier.
 * Student stands at z = 0; bench front edge is z = -0.32.
 */
export function buildEquipment(scene) {
  const root = new THREE.Group();
  root.name = 'equipment';
  scene.add(root);

  // Rack with one active slot (A)
  const rackModel = testTubeRack();
  rackModel.position.set(0, TOP, -0.64);
  root.add(rackModel);
  const rack = new Item({
    id: 'rack',
    kind: 'rack',
    name: 'rack',
    root: rackModel,
    grabbable: false,
    touchable: false,
    grabRadius: 0.1,
    height: 0.04,
    info: () => tx('items.rack'),
  });
  const slots = [{ name: 'A', x: RACK_SLOTS_X[1], occupant: null }].map((s) => {
    const local = new THREE.Vector3(s.x, 0.012, 0);
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(0.011, 0.016, 28),
      new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(s.x, 0.0355, 0);
    marker.userData.noRaycast = true;
    rackModel.add(marker);
    const lbl = slotLabel(s.name);
    lbl.position.set(s.x - 0.03, 0.02, 0.037); // beside the slot, never over the tube
    rackModel.add(lbl);
    return { ...s, local, marker, rack: rackModel };
  });

  // Beaker holding the clean test tube
  const beakerModel = beaker();
  beakerModel.position.set(-0.34, TOP, -0.58);
  root.add(beakerModel);
  const tube = new Tube('tube1');
  tube.root.position.set(-0.34, TOP + 0.002, -0.58);
  tube.root.rotation.set(0.05, 0, 0.14);
  root.add(tube.root);
  tube.saveHome();
  const tubes = [tube];

  // Solutions: copper(II) sulfate (blue) and distilled water (colourless), to choose from
  const cuso4 = new Bottle('bottleCuSO4', 'cuso4');
  cuso4.root.position.set(0.32, TOP, -0.56);
  root.add(cuso4.root);
  const h2o = new Bottle('bottleH2O', 'h2o');
  h2o.root.position.set(0.45, TOP, -0.66);
  root.add(h2o.root);
  for (const b of [cuso4, h2o]) {
    const sh = contactShadow(0.1, 0.1, 0.45);
    sh.position.set(b.root.position.x, TOP + 0.0006, b.root.position.z);
    root.add(sh);
    b.saveHome();
  }

  // Iron nail in a dish, in front of the rack
  const dishFe = petriDish();
  dishFe.position.set(0.14, TOP, -0.44);
  root.add(dishFe);
  const nail = new Nail();
  nail.root.position.set(0.14 - 0.03, TOP + 0.0042, -0.44);
  nail.root.rotation.set(0, 0.3, -Math.PI / 2);
  root.add(nail.root);
  nail.saveHome();

  // Dropper pipette lying in front of the bottles, tip pointing left (toward the rack)
  const pipette = new Pipette();
  pipette.root.position.set(0.26, TOP + 0.0095, -0.4);
  pipette.root.rotation.set(0, 0.15, Math.PI / 2);
  root.add(pipette.root);
  pipette.saveHome();

  // Magnifying glass lying on the right side of the bench
  const magnifier = new Magnifier();
  magnifier.root.position.set(0.55, TOP + 0.006, -0.44);
  magnifier.root.rotation.set(-Math.PI / 2, 0, 0.5);
  root.add(magnifier.root);
  magnifier.saveHome();

  // Safety equipment on the left side of the bench
  const gogglesM = gogglesModel();
  gogglesM.position.set(-0.6, TOP, -0.46);
  root.add(gogglesM);
  const goggles = new Item({
    id: 'goggles',
    kind: 'ppe',
    name: 'goggles',
    root: gogglesM,
    grabbable: false,
    touchable: true,
    grabRadius: 0.12,
    height: 0.05,
    info: () => tx('items.goggles'),
    outline: 0.003,
  });
  const glovesM = gloveBox();
  glovesM.position.set(-0.56, TOP, -0.66);
  root.add(glovesM);
  const gloves = new Item({
    id: 'gloves',
    kind: 'ppe',
    name: 'gloves',
    root: glovesM,
    grabbable: false,
    touchable: true,
    grabRadius: 0.14,
    height: 0.07,
    info: () => tx('items.gloves'),
    outline: 0.003,
  });

  // Reactivity question: two metal tiles, shown only during that task, within easy reach.
  const tiles = ['Fe', 'Cu'].map((sym, i) => {
    const tile = new Tile(sym);
    tile.root.position.set(i ? 0.14 : -0.14, 1.16, -0.46);
    tile.root.rotation.x = -0.35;
    tile.root.visible = false;
    root.add(tile.root);
    return tile;
  });

  // Decorative measuring cylinder at the back right
  const cyl = beaker(0.012, 0.2);
  cyl.position.set(-0.95, TOP, -0.85);
  root.add(cyl);

  const items = [rack, tube, cuso4, h2o, nail, pipette, magnifier, goggles, gloves, ...tiles];
  return { root, items, rack, slots, tubes, bottles: { cuso4, h2o }, nail, pipette, magnifier, tiles, ppe: { goggles, gloves }, beaker: beakerModel };
}
