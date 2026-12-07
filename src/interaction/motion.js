// Smooth, interruptible object motion in world space (snap, return-home, insert, settle).
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

export class Motion {
  constructor(scene) {
    this.scene = scene;
    this.jobs = new Set();
  }

  /**
   * Move `object` to a local pose under `parent` (pos/quat in parent space).
   * Animates in world space with an optional arc, then reparents.
   */
  moveTo(object, parent, localPos, localQuat, { duration = 0.35, arc = 0, onDone } = {}) {
    this.cancel(object);
    this.scene.attach(object); // keep world transform
    const from = { p: object.position.clone(), q: object.quaternion.clone() };
    const job = { object, parent, localPos: localPos.clone(), localQuat: localQuat.clone(), from, t: 0, duration, arc, onDone };
    this.jobs.add(job);
    return job;
  }

  cancel(object) {
    for (const j of this.jobs) if (j.object === object) this.jobs.delete(j);
  }

  isMoving(object) {
    for (const j of this.jobs) if (j.object === object) return true;
    return false;
  }

  update(dt) {
    for (const j of [...this.jobs]) {
      j.t += dt;
      const p = Math.min(1, j.t / j.duration);
      const e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2; // easeInOutCubic
      // Target world pose (parent may move, e.g. rack is static but tubes are not).
      j.parent.updateWorldMatrix(true, false);
      _m.compose(j.localPos, j.localQuat, _s.set(1, 1, 1)).premultiply(j.parent.matrixWorld);
      _m.decompose(_p, _q, _s);
      j.object.position.lerpVectors(j.from.p, _p, e);
      j.object.position.y += Math.sin(Math.PI * p) * j.arc;
      j.object.quaternion.slerpQuaternions(j.from.q, _q, e);
      if (p >= 1) {
        this.jobs.delete(j);
        j.parent.attach(j.object);
        j.object.position.copy(j.localPos);
        j.object.quaternion.copy(j.localQuat);
        j.onDone?.();
      }
    }
  }
}
