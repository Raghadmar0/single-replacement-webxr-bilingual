// Comfortable movement: teleport (arc + floor markers + named locations) and snap turning.
// No smooth artificial locomotion in VR (avoids motion sickness).
import * as THREE from 'three';
import { ROOM, BLOCKERS } from '../lab/environment.js';
import { LOCATIONS } from '../chem/content.js';

const _head = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export function isWalkable(x, z) {
  if (x < ROOM.minX + 0.3 || x > ROOM.maxX - 0.3 || z < ROOM.minZ + 0.3 || z > ROOM.maxZ - 0.3) return false;
  for (const b of BLOCKERS) if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return false;
  return true;
}

export class Locomotion {
  constructor(engine) {
    this.engine = engine;
    this.rig = engine.rig;
    this.listeners = [];
    // Fade sphere around the head for comfortable teleport transitions.
    this.fade = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false })
    );
    this.fade.renderOrder = 1000;
    this.fade.visible = false;
    this.fade.userData.noRaycast = true;
    engine.camera.add(this.fade);
    this.fadeState = null;

    // Teleport arc visual
    this.arcPoints = new Float32Array(48 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.arcPoints, 3));
    this.arc = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x5fd0c8, transparent: true, opacity: 0.85 }));
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    engine.scene.add(this.arc);
    this.target = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.17, 0.2, 36),
      new THREE.MeshBasicMaterial({ color: 0x5fd0c8, transparent: true, opacity: 0.9, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.05, 0.12, 3),
      new THREE.MeshBasicMaterial({ color: 0x5fd0c8, transparent: true, opacity: 0.9, depthWrite: false })
    );
    arrow.rotation.x = -Math.PI / 2;
    arrow.position.set(0, 0.01, -0.27);
    this.target.add(ring, arrow);
    this.target.visible = false;
    engine.scene.add(this.target);
    this.targetValid = false;
    this.snapAngle = THREE.MathUtils.degToRad(30);
  }

  onTeleport(fn) {
    this.listeners.push(fn);
  }

  /** Move so the HEAD (not the rig origin) ends at floor position (x,z), optionally facing yaw. */
  teleportTo(x, z, yaw = null, { instant = false, location = null } = {}) {
    const doIt = () => {
      if (yaw !== null) {
        const curYaw = this.engine.getHeadYaw();
        this.rotateAroundHead(yaw - curYaw);
      }
      this.engine.getHead(_head);
      this.rig.position.x += x - _head.x;
      this.rig.position.z += z - _head.z;
      this.listeners.forEach((fn) => fn(location));
    };
    if (instant || !this.engine.isXR) return doIt();
    this.fadeState = { t: 0, mid: doIt, done: false };
    this.fade.visible = true;
  }

  goTo(key) {
    const loc = LOCATIONS[key];
    if (!loc) return;
    this.teleportTo(loc.pos[0], loc.pos[2], loc.yaw, { location: key });
  }

  rotateAroundHead(angle) {
    this.engine.getHead(_head);
    this.rig.position.sub(_head).applyAxisAngle(UP, angle).add(_head);
    this.rig.rotation.y += angle;
  }

  snapTurn(dir) {
    const doIt = () => this.rotateAroundHead(dir * this.snapAngle);
    if (!this.engine.isXR) return doIt();
    this.fadeState = { t: 0.08, mid: doIt, done: false, quick: true };
    this.fade.visible = true;
  }

  /** Compute teleport arc from a ray. Returns landing point or null. */
  updateArc(origin, dir) {
    const v = dir.clone().multiplyScalar(6.5);
    const p = origin.clone();
    const g = -9.8;
    let n = 0;
    let land = null;
    const dt = 0.03;
    for (; n < 48; n++) {
      this.arcPoints[n * 3] = p.x;
      this.arcPoints[n * 3 + 1] = p.y;
      this.arcPoints[n * 3 + 2] = p.z;
      const next = p.clone().addScaledVector(v, dt);
      v.y += g * dt;
      if (next.y <= 0) {
        const f = p.y / (p.y - next.y);
        land = p.clone().lerp(next, f);
        land.y = 0;
        n++;
        this.arcPoints[n * 3] = land.x;
        this.arcPoints[n * 3 + 1] = 0.005;
        this.arcPoints[n * 3 + 2] = land.z;
        n++;
        break;
      }
      p.copy(next);
    }
    this.arc.geometry.setDrawRange(0, n);
    this.arc.geometry.attributes.position.needsUpdate = true;
    this.arc.visible = true;
    this.targetValid = !!land && isWalkable(land.x, land.z);
    this.arc.material.color.setHex(this.targetValid ? 0x5fd0c8 : 0xb05a50);
    this.target.visible = this.targetValid;
    if (land) {
      this.target.position.set(land.x, 0.01, land.z);
      const yaw = this.engine.getHeadYaw();
      this.target.rotation.y = yaw;
      this.landing = land;
    }
    return this.targetValid ? land : null;
  }

  hideArc() {
    this.arc.visible = false;
    this.target.visible = false;
  }

  commitArc() {
    const ok = this.targetValid && this.landing;
    this.hideArc();
    if (ok) this.teleportTo(this.landing.x, this.landing.z);
    this.targetValid = false;
    return ok;
  }

  update(dt) {
    const f = this.fadeState;
    if (!f) return;
    f.t += dt;
    const half = f.quick ? 0.08 : 0.14;
    if (!f.done && f.t >= half) {
      f.mid();
      f.done = true;
    }
    const a = f.t < half ? f.t / half : Math.max(0, 1 - (f.t - half) / half);
    this.fade.material.opacity = a;
    if (f.t >= half * 2) {
      this.fadeState = null;
      this.fade.visible = false;
    }
  }
}
