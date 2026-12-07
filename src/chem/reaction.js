// Scientifically grounded reaction visuals.
// Fe(s) + CuSO₄(aq) → FeSO₄(aq) + Cu(s):
//   - reddish-brown copper deposits grow on the submerged iron (fast at first, then slower)
//   - the blue Cu²⁺ colour fades toward pale blue-green as Cu²⁺ is used up and pale-green Fe²⁺ forms
//   - loose copper particles settle at the bottom later in the reaction
//   - no significant gas is produced
// Cu(s) + FeSO₄(aq): no reaction, nothing changes.
import * as THREE from 'three';
import { COLORS, simulatedMinutes, SIM_TOTAL_MINUTES } from './content.js';
import { TUBE } from '../lab/equipment.js';

export const TIME_LAPSE_SECONDS = 40; // real seconds
export const SIMULATED_MINUTES = SIM_TOTAL_MINUTES;

const easeOut = (p) => 1 - (1 - p) ** 2.2;
const smooth = (p) => p * p * (3 - 2 * p);

export class ReactionSim {
  constructor() {
    this.active = [];
    this.paused = false;
    this._c1 = new THREE.Color();
    this._c2 = new THREE.Color();
  }

  /** Decide what happens when a metal is placed in a solution (reactivity series logic). */
  static predict(metal, solution) {
    // Only the pairs in this lab; extendable with the reactivity series.
    const order = ['K', 'Na', 'Ca', 'Mg', 'Al', 'Zn', 'fe', 'Pb', 'H', 'cu', 'Ag', 'Au'];
    const ionOf = { cuso4: 'cu', feso4: 'fe' };
    const ion = ionOf[solution];
    if (!ion || metal === ion) return false;
    return order.indexOf(metal) < order.indexOf(ion);
  }

  start(tube, onDone) {
    const metal = tube.insert?.metal;
    const reacts = ReactionSim.predict(metal, tube.contents);
    let sediment = tube.root.getObjectByName('sediment');
    if (!sediment) {
      const geo = new THREE.TetrahedronGeometry(0.0011, 0);
      const mat = new THREE.MeshStandardMaterial({ color: COLORS.copperDeposit, roughness: 0.9, metalness: 0.2 });
      sediment = new THREE.InstancedMesh(geo, mat, 26);
      sediment.name = 'sediment';
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * TUBE.rIn * 0.6;
        q.setFromEuler(new THREE.Euler(Math.random() * 3, Math.random() * 3, 0));
        m.compose(new THREE.Vector3(Math.cos(a) * r, 0.0016 + Math.random() * 0.0025, Math.sin(a) * r), q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.6 + Math.random() * 0.8));
        sediment.setMatrixAt(i, m);
      }
      sediment.count = 0;
      sediment.userData.noRaycast = true;
      tube.root.add(sediment);
    }
    const startColor = tube.liqMat.color.getHex();
    const job = { tube, t: 0, reacts, startColor, sediment, onDone, done: false };
    this.active = this.active.filter((j) => j.tube !== tube);
    this.active.push(job);
    return job;
  }

  progressOf(tube) {
    const j = this.active.find((a) => a.tube === tube);
    return j ? Math.min(1, j.t / TIME_LAPSE_SECONDS) : 0;
  }


  /** Jump to the end state (used when restoring or skipping). */
  finish(tube) {
    const j = this.active.find((a) => a.tube === tube);
    if (j) j.t = TIME_LAPSE_SECONDS;
  }

  reset() {
    for (const j of this.active) {
      if (j.sediment) j.sediment.count = 0;
    }
    this.active = [];
  }

  update(dt) {
    if (this.paused) return;
    for (const j of this.active) {
      if (j.done) continue;
      j.t = Math.min(TIME_LAPSE_SECONDS, j.t + dt);
      this.apply(j);
      if (j.t >= TIME_LAPSE_SECONDS) {
        j.done = true;
        j.onDone?.(j.reacts);
      }
    }
  }

  apply(j) {
    const p = j.t / TIME_LAPSE_SECONDS;
    const { tube } = j;
    if (!j.reacts) return; // Cu in FeSO₄: no visible change at all.
    const minutes = simulatedMinutes(p);
    // Copper coating forms quickly on the submerged iron (minutes) and then thickens slowly.
    const coverage = 1 - Math.exp(-minutes / 15);
    const submerged = Math.min(tube.insert.length, (tube.liquidHeight || 0) / Math.cos(tube.insert.root.rotation.z || 0) - 0.001);
    tube.insert.setCoating(submerged, coverage);
    // Cu²⁺ is used up slowly (hours): the blue lightens gradually toward pale blue-green.
    const fade = 1 - Math.exp(-minutes / 500);
    this._c1.setHex(j.startColor);
    this._c2.setHex(COLORS.cuso4Reacted);
    tube.liqMat.color.copy(this._c1.lerp(this._c2, fade));
    tube.liqMat.opacity = 0.85 - 0.1 * fade;
    // Loose copper flakes settle at the bottom only after hours.
    j.sediment.count = Math.floor(THREE.MathUtils.clamp((minutes - 180) / 900, 0, 1) * 26);
  }

  minutesOf(tube) {
    return Math.round(simulatedMinutes(this.progressOf(tube)));
  }
}
