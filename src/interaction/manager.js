// Unified interaction system for tracked hands, controllers and mouse/touch.
// One object per hand, one hand per object. Objects follow the hand rigidly while held,
// never fly away, and are snapped / inserted / set down / returned home on release.
import * as THREE from 'three';
import { SURFACES, ROOM } from '../lab/environment.js';
import { TUBE } from '../lab/equipment.js';
import { t } from '../i18n/index.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _box = new THREE.Box3();
const UP = new THREE.Vector3(0, 1, 0);
const _bb = new THREE.Box3();

/** Bounding box of the visible geometry only (ignores invisible hit proxies and outlines). */
function visualBox(root, out) {
  out.makeEmpty();
  root.traverseVisible((o) => {
    if (!o.isMesh || o.userData.isProxy || o.userData.isOutline || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    out.union(_bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
  });
  return out;
}

export class InteractionManager {
  constructor({ scene, motion, equipment, rules, infoLabel }) {
    this.scene = scene;
    this.motion = motion;
    this.eq = equipment;
    this.items = equipment.items;
    this.rules = rules;
    this.interactors = new Set();
    this.rayTargets = []; // { object, onClick(hit, it), onHover(hit, it), enabled() }
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 6;
    this.infoLabel = infoLabel;
    this.hoverTimes = new Map();
    this.enabled = true;
    this.events = new EventTarget();
  }

  addInteractor(it) {
    this.interactors.add(it);
  }

  addRayTarget(t) {
    this.rayTargets.push(t);
  }

  heldItems() {
    const out = [];
    for (const it of this.interactors) if (it.held) out.push(it.held);
    return out;
  }

  // ------------------------------------------------------------------ nearest-item search
  /** Distance from point to an item's main axis segment (bottom → top). */
  distanceToItem(item, point) {
    if (item.kind === 'ppe' || item.kind === 'rack' || item.kind === 'tile') return item.getCenter(_v).distanceTo(point);
    const a = item.root.localToWorld(_v.set(0, 0, 0));
    const ab = item.root.localToWorld(_v2.set(0, item.height, 0)).sub(a);
    const t = THREE.MathUtils.clamp(_v3.copy(point).sub(a).dot(ab) / Math.max(1e-8, ab.lengthSq()), 0, 1);
    return a.addScaledVector(ab, t).distanceTo(point);
  }

  nearestItem(point, filter) {
    let best = null;
    let bestD = Infinity;
    for (const item of this.items) {
      if (!item.root.visible || item.state === 'held' || this.motion.isMoving(item.root)) continue;
      if (filter && !filter(item)) continue;
      const d = this.distanceToItem(item, point);
      if (d < item.grabRadius && d < bestD) {
        best = item;
        bestD = d;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ raycasting
  raycast(origin, dir) {
    this.raycaster.set(origin, dir);
    let best = null;
    for (const t of this.rayTargets) {
      if (t.enabled && !t.enabled()) continue;
      const hits = this.raycaster.intersectObject(t.object, true);
      const hit = hits.find((h) => h.object.visible !== false && !h.object.userData.noRaycast);
      if (hit && (!best || hit.distance < best.hit.distance)) best = { target: t, hit };
    }
    // Items (grabbable + touchable). Glass is thin: use a generous proxy by testing item meshes.
    for (const item of this.items) {
      if (!item.root.visible || item.state === 'held') continue;
      const hits = this.raycaster.intersectObject(item.root, true);
      const hit = hits.find((h) => !h.object.userData.noRaycast);
      if (hit && (!best || hit.distance < best.hit.distance)) best = { item, hit };
    }
    return best;
  }

  // ------------------------------------------------------------------ grab / release
  grab(it, item, { align = true, via = 'press' } = {}) {
    if (!item || !item.grabbable) return false;
    const allowed = this.rules.canGrab(item, it);
    if (allowed !== true) {
      if (typeof allowed === 'string') this.rules.notify(allowed, 'warn');
      return false;
    }
    // Take it from another hand if needed (hand-to-hand transfer).
    for (const other of this.interactors) if (other !== it && other.held === item) this.release(other, { silent: true, keep: true });
    this.motion.cancel(item.root);
    if (item.slot) {
      item.slot.occupant = null;
      item.slot = null;
    }
    this.scene.attach(item.root);
    item.state = 'held';
    item.heldBy = it;
    it.held = item;
    it.heldVia = via;
    // Offset = inverse(hand) * object. Optionally align the item's centre to the grab point
    // so it looks like it is really between the fingers.
    _m.compose(it.grabPoint, it.grabQuat, _v.set(1, 1, 1));
    const inv = _m.clone().invert();
    item.root.updateMatrixWorld();
    it.offset = inv.multiply(item.root.matrixWorld);
    if (align && it.type !== 'mouse' && item.kind !== 'bottle' && item.kind !== 'pipette') {
      const centerLocal = new THREE.Vector3(0, item.height * 0.5, 0);
      // centre in hand space currently
      const cHand = centerLocal.clone().applyMatrix4(it.offset);
      it.alignFrom = cHand;
      it.alignT = 0;
    } else it.alignFrom = null;
    item.setHighlight(2);
    this.rules.onGrab?.(item, it);
    this.rules.onInspect?.(item);
    this.events.dispatchEvent(new CustomEvent('grab', { detail: { item, it } }));
    return true;
  }

  release(it, { silent = false, keep = false } = {}) {
    const item = it.held;
    if (!item) return;
    it.assistAngle = it.assistTarget = 0;
    it.held = null;
    item.heldBy = null;
    item.state = 'idle';
    item.setHighlight(0);
    this.rules.onRelease?.(item, it);
    if (keep) return; // transferred to another hand
    this.place(item, silent);
  }

  // ------------------------------------------------------------------ placement on release
  place(item, silent = false) {
    item.root.updateMatrixWorld();
    const pos = item.root.getWorldPosition(new THREE.Vector3());
    // 1) Tubes snap into a free rack slot nearby.
    if (item.kind === 'tube') {
      const slot = this.findSlot(item);
      if (slot) return this.snapTubeToSlot(item, slot);
      return this.returnHome(item);
    }
    // 2) Metals slide into a tube when released above its mouth.
    if (item.kind === 'metal') {
      const tube = this.findTubeForInsert(item);
      if (tube) {
        const ok = this.rules.canInsert(item, tube);
        if (ok === true) return this.insertIntoTube(item, tube);
        if (typeof ok === 'string') this.rules.notify(ok, 'warn');
      }
      return this.returnHome(item);
    }
    // 3) Tools (magnifier, dropper) go back to their place on the bench.
    if (item.kind === 'tool' || item.kind === 'pipette') return this.returnHome(item);
    // 4) Bottles are set down upright on a surface if there is room, otherwise go home.
    if (item.kind === 'bottle') {
      item.setCapOff?.(false);
      const surf = SURFACES.find((s) => pos.x > s.minX + 0.04 && pos.x < s.maxX - 0.04 && pos.z > s.minZ + 0.04 && pos.z < s.maxZ - 0.04);
      if (surf && this.isClear(item, pos)) {
        const target = new THREE.Vector3(pos.x, surf.y, pos.z);
        const yaw = new THREE.Euler().setFromQuaternion(item.root.quaternion, 'YXZ').y;
        return this.motion.moveTo(item.root, this.eq.root, this.eq.root.worldToLocal(target), new THREE.Quaternion().setFromAxisAngle(UP, yaw), {
          duration: 0.28,
          onDone: () => this.rules.onPlaced?.(item, 'surface'),
        });
      }
      return this.returnHome(item);
    }
    return this.returnHome(item);
  }

  isClear(item, pos) {
    const others = [this.eq.rack, ...this.eq.tubes, ...Object.values(this.eq.bottles), this.eq.nail, this.eq.magnifier].filter((o) => o && o !== item);
    for (const o of others) {
      const p = o.root.getWorldPosition(_v);
      const minD = o.kind === 'rack' ? 0.18 : 0.07;
      if (Math.hypot(p.x - pos.x, p.z - pos.z) < minD) return false;
    }
    const b = this.eq.beaker.getWorldPosition(_v);
    if (Math.hypot(b.x - pos.x, b.z - pos.z) < 0.08) return false;
    return true;
  }

  findSlot(tube) {
    const p = tube.root.getWorldPosition(new THREE.Vector3());
    let best = null;
    let bestD = 0.11; // generous: students never need precise movements
    for (const s of this.eq.slots) {
      if (s.occupant) continue;
      const sp = s.rack.localToWorld(s.local.clone());
      const dh = Math.hypot(p.x - sp.x, p.z - sp.z);
      const dy = p.y - sp.y;
      if (dh < bestD && dy > -0.05 && dy < 0.28) {
        best = s;
        bestD = dh;
      }
    }
    return best;
  }

  snapTubeToSlot(tube, slot) {
    slot.occupant = tube;
    tube.slot = slot;
    tube.state = 'snapped';
    this.motion.moveTo(tube.root, slot.rack, slot.local, new THREE.Quaternion(), {
      duration: 0.25,
      onDone: () => {
        tube.state = 'idle';
        this.rules.onPlaced?.(tube, 'slot', slot);
      },
    });
  }

  findTubeForInsert(metal) {
    const tip = metal.root.localToWorld(new THREE.Vector3(0, 0, 0));
    const centre = metal.getCenter(new THREE.Vector3());
    let best = null;
    let bestD = 0.09;
    for (const t of this.eq.tubes) {
      if (t.insert || t.state === 'held') continue;
      const m = t.getMouth(_v);
      const dh = Math.min(Math.hypot(tip.x - m.x, tip.z - m.z), Math.hypot(centre.x - m.x, centre.z - m.z));
      const lowest = Math.min(tip.y, centre.y);
      if (dh < bestD && lowest > m.y - 0.08 && lowest < m.y + 0.2) {
        best = t;
        bestD = dh;
      }
    }
    return best;
  }

  insertIntoTube(metal, tube) {
    tube.insert = metal;
    metal.inTube = tube;
    metal.state = 'locked';
    metal.grabbable = false;
    // Lean slightly against the tube wall, tip resting on the round bottom.
    const lean = metal.metal === 'fe' ? 0.12 : 0.1;
    const local = new THREE.Vector3(TUBE.rIn * 0.35, 0.0012, 0);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, lean));
    // First move above the mouth, then slide down inside.
    const above = new THREE.Vector3(0, TUBE.h + 0.01, 0);
    this.motion.moveTo(metal.root, tube.root, above, q, {
      duration: 0.22,
      onDone: () =>
        this.motion.moveTo(metal.root, tube.root, local, q, {
          duration: 0.55,
          onDone: () => this.rules.onPlaced?.(metal, 'tube', tube),
        }),
    });
  }

  returnHome(item) {
    const h = item.home;
    if (!h) return;
    item.state = 'returning';
    item.setCapOff?.(false);
    this.motion.moveTo(item.root, h.parent, h.position, h.quaternion, {
      duration: 0.6,
      arc: 0.08,
      onDone: () => {
        item.state = 'idle';
        this.rules.onPlaced?.(item, 'home');
      },
    });
  }

  /** Reset all items to their initial state (used by Restart). */
  resetAll() {
    for (const it of this.interactors) it.held = null;
    for (const item of this.items) {
      this.motion.cancel(item.root);
      item.state = 'idle';
      item.heldBy = null;
      item.setHighlight(0);
      if (item.home) {
        item.home.parent.attach(item.root);
        item.root.position.copy(item.home.position);
        item.root.quaternion.copy(item.home.quaternion);
      }
    }
  }

  // ------------------------------------------------------------------ per-frame update
  update(dt) {
    if (this.infoLabel) this.infoLabel.visible = false;
    let labelItem = null;
    const hovered = new Set();

    for (const it of this.interactors) {
      if (!it.active) {
        if (it.held) this.release(it);
        continue;
      }
      if (it.held) {
        this.followHand(it, dt);
        const end = it.heldVia === 'grip' ? it.gripEnd : it.heldVia === 'toggle' ? it.pressStart : it.pressEnd;
        if (end) {
          it.pressStart = false;
          this.release(it);
        }
        if (it.held) hovered.add(it.held);
        continue;
      }
      if (!this.enabled) continue;

      // Near interaction (hands + controllers).
      let near = null;
      if (it.grabPoint && it.type !== 'mouse') {
        near = this.nearestItem(it.grabPoint);
        if (it.pokeTip) {
          const pokeNear = this.nearestItem(it.pokeTip, (i) => i.touchable);
          if (pokeNear) {
            if (it.touching !== pokeNear) this.rules.onTouch?.(pokeNear, it);
            it.touching = pokeNear;
          } else it.touching = null;
        }
      }
      if (near) {
        hovered.add(near);
        labelItem = near;
        this.trackInspect(near, dt);
        if (it.gripStart || it.pressStart) {
          if (near.grabbable) this.grab(it, near, { via: it.gripStart ? 'grip' : 'press' });
          else if (near.touchable) this.rules.onTouch?.(near, it);
          else this.rules.onInspect?.(near);
          it.pressStart = it.gripStart = false; // consumed
        }
        it.rayHit = null;
        it.nearItem = near;
        continue;
      }
      it.nearItem = null;

      // Ray interaction.
      it.rayHit = null;
      if (it.ray && it.rayEnabled !== false) {
        const res = this.raycast(it.ray.origin, it.ray.dir);
        it.rayHit = res;
        if (res) {
          if (res.item) {
            hovered.add(res.item);
            labelItem = res.item;
            this.trackInspect(res.item, dt);
          } else res.target.onHover?.(res.hit, it);
          if (it.pressStart) {
            if (res.item) {
              if (res.item.grabbable && it.type === 'mouse') this.grab(it, res.item, { align: false, via: 'toggle' });
              else if (res.item.grabbable) this.grab(it, res.item, { align: true, via: 'press' }) && this.pullToHand(it);
              else if (res.item.touchable) this.rules.onTouch?.(res.item, it);
              else this.rules.onInspect?.(res.item);
            } else res.target.onClick?.(res.hit, it);
            it.pressStart = false;
          }
        }
      }
    }

    for (const item of this.items) {
      if (item.state === 'held') continue;
      item.setHighlight(hovered.has(item) ? 1 : 0);
    }
    for (const [item] of this.hoverTimes) if (!hovered.has(item)) this.hoverTimes.delete(item);
    if (this.infoLabel && labelItem && labelItem.info.length && (this.rules.showInfo?.(labelItem) ?? true)) this.showLabel(labelItem);
  }

  trackInspect(item, dt) {
    const t = (this.hoverTimes.get(item) || 0) + dt;
    this.hoverTimes.set(item, t);
    if (t > 0.6 && t - dt <= 0.6) this.rules.onInspect?.(item);
  }

  pullToHand(it) {
    // Far grab: object glides into the hand, centre on the grab point.
    it.alignFrom = new THREE.Vector3(0, it.held.height * 0.5, 0).applyMatrix4(it.offset);
    it.alignT = 0;
    it.alignDuration = 0.25;
  }

  followHand(it, dt) {
    const item = it.held;
    _m.compose(it.grabPoint, it.grabQuat, _v.set(1, 1, 1));
    // Ease the item centre to the grab point (hand-held look).
    if (it.alignFrom) {
      it.alignT = Math.min(1, it.alignT + dt / (it.alignDuration || 0.12));
      const e = 1 - (1 - it.alignT) ** 3;
      const centreLocal = _v2.set(0, item.height * 0.5, 0);
      const target = new THREE.Vector3(0, 0, 0);
      const cur = it.alignFrom.clone().lerp(target, e);
      // Translate offset so the item centre maps to `cur` in hand space.
      const now = centreLocal.clone().applyMatrix4(it.offset);
      it.offset.premultiply(_m2.makeTranslation(cur.x - now.x, cur.y - now.y, cur.z - now.z));
      if (it.alignT >= 1) it.alignFrom = null;
    }
    if (it.overridePose) {
      item.root.position.copy(it.overridePose.position);
      item.root.quaternion.copy(it.overridePose.quaternion);
    } else {
      _m2.multiplyMatrices(_m, it.offset);
      _m2.decompose(item.root.position, item.root.quaternion, _v);
      // Assisted pouring: the container tips itself smoothly around the hand (VR only).
      const want = it.assistTarget || 0;
      it.assistAngle = (it.assistAngle || 0) + (want - (it.assistAngle || 0)) * (1 - Math.exp(-dt * 3));
      if (it.assistAngle > 0.002 && it.assistAxis) {
        const q = new THREE.Quaternion().setFromAxisAngle(it.assistAxis, it.assistAngle);
        item.root.position.sub(it.grabPoint).applyQuaternion(q).add(it.grabPoint);
        item.root.quaternion.premultiply(q);
      }
    }
    // Keep inside the room and above surfaces (simple collision).
    item.root.updateMatrixWorld(true);
    visualBox(item.root, _box);
    const c = item.root.position;
    let lift = 0;
    for (const s of SURFACES) {
      const overlap = _box.max.x > s.minX && _box.min.x < s.maxX && _box.max.z > s.minZ && _box.min.z < s.maxZ;
      if (overlap && _box.min.y < s.y && _box.max.y > s.y - 0.06) lift = Math.max(lift, s.y - _box.min.y);
    }
    if (_box.min.y < 0.002) lift = Math.max(lift, 0.002 - _box.min.y);
    c.y += lift;
    c.x = THREE.MathUtils.clamp(c.x, ROOM.minX + 0.05, ROOM.maxX - 0.05);
    c.z = THREE.MathUtils.clamp(c.z, ROOM.minZ + 0.05, ROOM.maxZ - 0.05);
  }

  showLabel(item) {
    const lbl = this.infoLabel;
    lbl.userData.setLines(item.info);
    const c = item.getCenter(_v);
    const top = item.kind === 'ppe' ? 0.12 : Math.max(0.06, item.height * 0.5 + 0.05);
    lbl.position.set(c.x, c.y + top, c.z);
    lbl.visible = true;
    lbl.userData.billboard = true;
  }
}
