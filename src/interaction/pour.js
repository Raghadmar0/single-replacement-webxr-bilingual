// Pouring, rebuilt for reliability:
//  - The target is found by proximity (generous zone around the tube mouth), never by precise aiming.
//  - A teal "ready" ring and a live volume gauge appear as soon as the bottle is in the zone.
//  - Liquid flows only when the bottle is tipped past the angle where liquid reaches the mouth (this angle
//    depends on how full the bottle is), only into an allowed target, and stops when the bottle is upright.
//  - Flow rate grows with the tilt; transfer stops exactly at the step's target volume (no overfilling).
//  - Every millilitre leaves the bottle and enters the tube: visuals always match the experiment state.
//  - Optional assisted pouring: hold the bottle in the zone for a moment (or press the trigger) and it
//    tips itself smoothly in the hand; the student still carries and aims the bottle.
import * as THREE from 'three';
import { FILL_TARGET_ML, TUBE } from '../lab/equipment.js';
import { LiquidStream } from '../lab/liquid.js';
import { COLORS } from '../chem/content.js';
import { t, isRTL } from '../i18n/index.js';
import { FONT, roundRect } from '../ui/canvasText.js';

const UP = new THREE.Vector3(0, 1, 0);
const _mouth = new THREE.Vector3();
const _tm = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();

export const POUR_RATE_ML_S = 4.5; // at full flow
const ZONE_RADIUS = 0.12; // horizontal metres around the tube mouth
const READY = 0x3ee0c8;

/** Floating "8.0 / 10 mL" gauge beside the target tube. */
export class VolumeGauge {
  constructor(scene) {
    this.W = 420;
    this.H = 150;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.11, (0.11 * this.H) / this.W),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false })
    );
    this.mesh.renderOrder = 41;
    this.mesh.visible = false;
    this.mesh.userData.noRaycast = true;
    scene.add(this.mesh);
    this.key = '';
  }

  draw(volume, target, marks) {
    const rtl = isRTL();
    const key = `${volume.toFixed(2)}|${target}|${rtl}`;
    if (key === this.key) return;
    this.key = key;
    const x = this.canvas.getContext('2d');
    const { W, H } = this;
    x.clearRect(0, 0, W, H);
    x.fillStyle = 'rgba(14,22,32,0.9)';
    roundRect(x, 4, 4, W - 8, H - 8, 22);
    x.fill();
    x.direction = 'ltr';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = volume >= target - 0.01 ? '#7ee8a6' : '#ffffff';
    x.font = `700 ${H * 0.34}px ${FONT}`;
    const unit = t('ui.ml');
    const num = `${volume.toFixed(volume < 9.95 && target > POUR_DECIMALS ? 2 : 1)} / ${target}`;
    x.fillText(rtl ? `${unit} ${num}` : `${num} ${unit}`, W / 2, H * 0.36);
    // bar with marks
    const bx = 30;
    const bw = W - 60;
    const by = H * 0.68;
    const bh = H * 0.13;
    x.fillStyle = '#263546';
    roundRect(x, bx, by, bw, bh, bh / 2);
    x.fill();
    const max = FILL_TARGET_ML;
    x.fillStyle = '#2f7fd6';
    roundRect(x, bx, by, Math.max(bh, (bw * Math.min(volume, max)) / max), bh, bh / 2);
    x.fill();
    for (const m of marks) {
      const mx = bx + (bw * m) / max;
      x.fillStyle = m === target ? '#ffc23d' : '#d6e2ea';
      x.fillRect(mx - 2, by - 8, 4, bh + 16);
    }
    this.tex.needsUpdate = true;
  }

  show(tube, head, volume, target) {
    this.draw(volume, target, [8, 10]);
    const m = tube.getMouth(_tm);
    this.mesh.visible = true;
    const side = isRTL() ? 1 : -1;
    this.mesh.position.set(m.x + side * 0.085, m.y - 0.035, m.z + 0.02);
    this.mesh.rotation.set(0, Math.atan2(head.x - this.mesh.position.x, head.z - this.mesh.position.z), 0);
  }

  hide() {
    this.mesh.visible = false;
  }
}
const POUR_DECIMALS = 8; // show 2 decimals only while finishing with drops

export class PourSystem {
  constructor(scene, equipment, rules, sfx, app) {
    this.eq = equipment;
    this.rules = rules;
    this.sfx = sfx;
    this.app = app;
    this.stream = new LiquidStream(scene);
    this.gauge = new VolumeGauge(scene);
    this.readyRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.019, 0.0028, 10, 36),
      new THREE.MeshBasicMaterial({ color: READY, transparent: true, opacity: 0.95, toneMapped: false })
    );
    this.readyRing.rotation.x = -Math.PI / 2;
    this.readyRing.visible = false;
    this.readyRing.userData.noRaycast = true;
    scene.add(this.readyRing);
    this.readyGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(TUBE.r * 1.6, TUBE.r * 1.6, TUBE.h, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: READY, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    );
    this.readyGlow.visible = false;
    this.readyGlow.userData.noRaycast = true;
    scene.add(this.readyGlow);
    this.warnCooldown = 0;
    this.pouring = false;
    this.ready = null; // tube currently ready to receive (bottle or pipette in zone)
    this.dwell = new Map();
  }

  /** Tube in the rack whose mouth is near the bottle (generous zone; bottle mouth or body counts). */
  findTarget(bottle) {
    bottle.getMouth(_mouth);
    bottle.getCenter(_c);
    let best = null;
    let bestD = ZONE_RADIUS;
    for (const tube of this.eq.tubes) {
      if (!tube.slot || tube.state === 'held') continue;
      tube.getMouth(_tm);
      const dh = Math.min(Math.hypot(_mouth.x - _tm.x, _mouth.z - _tm.z), Math.hypot(_c.x - _tm.x, _c.z - _tm.z));
      const dy = _mouth.y - _tm.y;
      if (dh < bestD && dy > -0.04 && dy < 0.3) {
        best = tube;
        bestD = dh;
      }
    }
    return best;
  }

  /** Where liquid lands: the liquid surface (or the bottom of an empty tube). */
  landingPoint(tube, out = new THREE.Vector3()) {
    return tube.root.localToWorld(out.set(0, Math.max(0.003, tube.liquidHeight || 0), 0));
  }

  update(dt, time, heldItems) {
    this.warnCooldown -= dt;
    for (const b of Object.values(this.eq.bottles)) b.update(dt);
    this.ready = null;
    let streamArgs = null;
    const assist = this.app?.flow?.state.assist !== false;

    for (const bottle of heldItems) {
      if (bottle.kind !== 'bottle') continue;
      const it = bottle.heldBy;
      const tube = this.findTarget(bottle);
      const allowed = tube ? this.rules.canPour(bottle, tube) : false;
      const limit = tube ? this.rules.pourLimit?.(tube) ?? FILL_TARGET_ML : FILL_TARGET_ML;
      const canReceive = tube && allowed === true && tube.volume < limit - 1e-3 && bottle.volume > 0;
      if (canReceive) this.ready = tube;

      // ---- assisted pouring (VR): dwell in the zone or press the trigger; the bottle tips itself.
      if (it && it.type !== 'mouse') {
        const d = canReceive ? (this.dwell.get(it) || 0) + dt : 0;
        this.dwell.set(it, d);
        const wantAssist = assist && canReceive && (d > 0.8 || (it.heldVia === 'grip' && it.pressing));
        if (wantAssist) {
          tube.getMouth(_tm);
          bottle.getCenter(_c);
          const toTarget = new THREE.Vector3(_tm.x - _c.x, 0, _tm.z - _c.z);
          if (toTarget.lengthSq() < 1e-6) toTarget.set(-1, 0, 0);
          toTarget.normalize();
          it.assistAxis = new THREE.Vector3().crossVectors(UP, toTarget).normalize();
          const need = THREE.MathUtils.degToRad(Math.max(0, bottle.liquidBody.pourThresholdDeg() + 28 - bottle.liquidBody.tiltDeg() + (it.assistAngle ? THREE.MathUtils.radToDeg(it.assistAngle) : 0)));
          it.assistTarget = Math.min(need, THREE.MathUtils.degToRad(120));
        } else it.assistTarget = 0;
      }

      // ---- flow
      const tilt = bottle.liquidBody.tiltDeg();
      const over = tilt - bottle.liquidBody.pourThresholdDeg();
      if (over <= 0 || bottle.volume <= 0) continue;
      if (!tube) {
        this.hint(t('msg.holdOverTube'));
        continue; // never spill: no target, no flow
      }
      if (allowed !== true) {
        if (typeof allowed === 'string') this.hint(allowed, 'warn');
        continue;
      }
      if (tube.volume >= limit - 1e-3) continue;
      const flow = THREE.MathUtils.clamp(over / 35, 0.18, 1);
      const add = Math.min(POUR_RATE_ML_S * flow * dt, limit - tube.volume, bottle.volume);
      if (!tube.contents) {
        tube.contents = bottle.chem;
        tube.setLiquidColor(COLORS[bottle.chem], 0.84);
      }
      tube.setVolume(tube.volume + add);
      bottle.setVolume(bottle.volume - add);
      // Stream from mouth to the liquid surface, leaving the mouth in the tip direction.
      bottle.root.getWorldQuaternion(_q);
      const axis = UP.clone().applyQuaternion(_q);
      const outDir = new THREE.Vector3(axis.x, 0, axis.z);
      if (outDir.lengthSq() > 1e-6) outDir.normalize();
      streamArgs = {
        start: bottle.getMouth(new THREE.Vector3()),
        end: this.landingPoint(tube),
        outDir,
        flow,
        color: COLORS[bottle.chem],
        opacity: bottle.chem === 'cuso4' ? 0.9 : 0.4,
      };
      if (tube.volume >= limit - 1e-3) {
        tube.setVolume(limit);
        this.rules.onFilled?.(tube, bottle, limit);
      }
    }
    this.stream.update(dt, time, streamArgs || { flow: 0 });
    const active = !!streamArgs;
    if (active !== this.pouring) {
      this.pouring = active;
      this.sfx?.pour(active);
    }
  }

  /** Ready ring, glow and gauge (also used by the pipette system). */
  updateIndicators(time, head, readyTube, gaugeTube, gaugeTarget) {
    const r = readyTube;
    this.readyRing.visible = this.readyGlow.visible = !!r;
    if (r) {
      r.getMouth(_tm);
      this.readyRing.position.copy(_tm).y += 0.003;
      this.readyRing.scale.setScalar(1 + 0.08 * Math.sin(time * 6));
      this.readyGlow.position.copy(r.root.getWorldPosition(new THREE.Vector3())).y += TUBE.h / 2;
    }
    if (gaugeTube) this.gauge.show(gaugeTube, head, gaugeTube.volume, gaugeTarget);
    else this.gauge.hide();
  }

  hint(text, tone = 'info') {
    if (this.warnCooldown > 0) return;
    this.rules.notify(text, tone);
    this.warnCooldown = 3;
  }

  reset() {
    this.stream.hide();
    this.dwell.clear();
    this.ready = null;
  }
}
