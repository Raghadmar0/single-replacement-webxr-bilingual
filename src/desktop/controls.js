// Desktop + mobile controls: drag to look, WASD/arrows to walk, click/tap to pick up and place,
// hold F (or the Pour button) to pour, wheel to raise/lower a held object, number keys to teleport.
import * as THREE from 'three';
import { isWalkable } from '../xr/locomotion.js';
import { BENCH } from '../lab/environment.js';
import { t } from '../i18n/index.js';

const _v = new THREE.Vector3();
const _tm = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export class DesktopControls {
  constructor(app) {
    this.app = app;
    const e = app.engine;
    this.engine = e;
    this.dom = e.renderer.domElement;
    this.yaw = 0;
    this.pitch = -0.56; // frame the whole bench workspace on screen
    this.keys = new Set();
    this.eyeHeight = 1.58;
    this.lift = 0.17;
    this.tilt = 0;
    this.pourHeld = false;
    this.pointer = new THREE.Vector2(0, 0);
    this.pointerInside = false;
    this.raycaster = new THREE.Raycaster();
    this.it = {
      id: 'mouse',
      type: 'mouse',
      active: true,
      grabPoint: new THREE.Vector3(),
      grabQuat: new THREE.Quaternion(),
      ray: { origin: new THREE.Vector3(), dir: new THREE.Vector3() },
      pokeTip: null,
      pressStart: false,
      pressEnd: false,
      gripStart: false,
      gripEnd: false,
      held: null,
      overridePose: null,
    };
    app.interaction.addInteractor(this.it);
    this.bind();
    this.applyCamera();
  }

  bind() {
    const d = this.dom;
    let down = null;
    d.addEventListener('contextmenu', (e) => e.preventDefault());
    d.addEventListener('pointerdown', (e) => {
      if (this.engine.isXR) return;
      this.app.sfx.unlock();
      d.setPointerCapture?.(e.pointerId);
      down = { x: e.clientX, y: e.clientY, button: e.button, dragging: false, id: e.pointerId };
      this.setPointer(e);
    });
    d.addEventListener('pointermove', (e) => {
      if (this.engine.isXR) return;
      this.setPointer(e);
      if (!down || down.id !== e.pointerId) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (!down.dragging && Math.hypot(dx, dy) > 6) down.dragging = true;
      if (down.dragging) {
        const k = e.pointerType === 'touch' ? 0.0045 : 0.0032;
        this.yaw -= (e.movementX || 0) * k;
        this.pitch = THREE.MathUtils.clamp(this.pitch - (e.movementY || 0) * k, -1.25, 1.0);
        // Touch devices do not always give movementX: use deltas.
        if (e.movementX === undefined) {
          this.yaw -= dx * k;
          down.x = e.clientX;
        }
        this.applyCamera();
      }
    });
    d.addEventListener('pointerup', (e) => {
      if (this.engine.isXR || !down || down.id !== e.pointerId) return;
      if (!down.dragging && down.button === 0) {
        this.setPointer(e);
        this.it.pressStart = true; // processed by InteractionManager this frame
      }
      down = null;
    });
    d.addEventListener('pointerleave', () => (this.pointerInside = false));
    d.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (this.it.held) {
          this.lift = THREE.MathUtils.clamp(this.lift - e.deltaY * 0.0006, 0.06, 0.45);
          return;
        }
        // Nothing held: the wheel zooms the view for a closer look (desktop only).
        const cam = this.engine.camera;
        cam.fov = THREE.MathUtils.clamp(cam.fov + e.deltaY * 0.03, 26, 64);
        cam.updateProjectionMatrix();
      },
      { passive: false }
    );
    window.addEventListener('keydown', (e) => {
      if (this.engine.isXR || e.target.closest?.('input,textarea')) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === 'f') this.pourHeld = true;
      if (['1', '2', '3', '4'].includes(k)) this.app.dispatch('goto', ['bench', 'safety', 'cabinet', 'wall'][+k - 1]);
      if (k === 'b') this.app.dispatch('goto', 'bench');
      if (k === 'g' || k === 'escape') this.drop();
      if (k === 'h') document.body.classList.toggle('panel-hidden');
      if (k === 'm') this.app.dispatch('openMenu');
      if (k === 'p') this.app.dispatch(this.app.flow.state.mode === 'paused' ? 'resume' : 'pause');
      if (k === 'n') this.app.dispatch('narrToggle');
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k) && e.target === document.body) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === 'f') this.pourHeld = false;
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.pourHeld = false;
    });
    // On-screen buttons (mobile + mouse users)
    const pour = document.getElementById('btn-pour');
    if (pour) {
      const on = (e) => {
        e.preventDefault();
        this.pourHeld = true;
      };
      const off = () => (this.pourHeld = false);
      pour.addEventListener('pointerdown', on);
      pour.addEventListener('pointerup', off);
      pour.addEventListener('pointerleave', off);
      pour.addEventListener('pointercancel', off);
    }
    document.getElementById('btn-drop')?.addEventListener('click', () => this.drop());
  }

  setPointer(e) {
    const r = this.dom.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.pointerInside = true;
  }

  drop() {
    if (this.it.held) this.app.interaction.release(this.it);
  }

  applyCamera() {
    const rig = this.engine.rig;
    rig.rotation.set(0, this.yaw, 0);
    // On a flat screen, stand a little back from the bench so every object is visible at once.
    this.engine.camera.position.set(0, this.eyeHeight, this.engine.isXR ? 0 : 0.32);
    this.engine.camera.rotation.set(this.pitch, 0, 0, 'YXZ');
  }

  /** Called after a teleport: adopt the rig's new yaw. */
  syncFromRig() {
    this.yaw = this.engine.rig.rotation.y;
    this.applyCamera();
  }

  update(dt) {
    if (this.engine.isXR) {
      this.it.active = false;
      return;
    }
    this.it.active = true;
    const rig = this.engine.rig;
    // Walking (desktop only, collision with furniture and walls)
    const f = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0);
    const s = (this.keys.has('d') ? 1 : 0) - (this.keys.has('a') ? 1 : 0);
    const turn = (this.keys.has('arrowleft') || this.keys.has('q') ? 1 : 0) - (this.keys.has('arrowright') || this.keys.has('e') ? 1 : 0);
    if (turn) {
      this.yaw += turn * dt * 1.6;
      this.applyCamera();
    }
    if (f || s) {
      const speed = 1.5 * dt;
      const dx = (-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s) * speed;
      const dz = (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * s) * speed;
      if (isWalkable(rig.position.x + dx, rig.position.z)) rig.position.x += dx;
      if (isWalkable(rig.position.x, rig.position.z + dz)) rig.position.z += dz;
    }
    // Mouse ray
    this.raycaster.setFromCamera(this.pointer, this.engine.camera);
    this.it.ray.origin.copy(this.raycaster.ray.origin);
    this.it.ray.dir.copy(this.raycaster.ray.direction);
    this.it.rayEnabled = !this.it.held && this.pointerInside;

    // Held object pose
    const held = this.it.held;
    const pourBtn = document.getElementById('btn-pour');
    const dropBtn = document.getElementById('btn-drop');
    if (pourBtn) {
      pourBtn.hidden = !(held && (held.kind === 'bottle' || held.kind === 'pipette'));
      const key = held?.kind === 'pipette' ? 'ui.squeezeButton' : 'ui.pourButton';
      if (pourBtn.dataset.i18n !== key) {
        pourBtn.dataset.i18n = key;
        pourBtn.textContent = t(key);
      }
    }
    if (!held || held.kind !== 'pipette') this.it.squeezing = false;
    if (dropBtn) dropBtn.hidden = !held;
    if (!held) {
      this.it.overridePose = null;
      this.tilt = 0;
      return;
    }
    const ray = this.raycaster.ray;
    const planeY = BENCH.top + this.lift;
    let point = null;
    if (ray.direction.y < -0.05) {
      const t = (planeY - ray.origin.y) / ray.direction.y;
      if (t > 0.2 && t < 1.6) point = ray.origin.clone().addScaledVector(ray.direction, t);
    }
    if (!point) point = ray.origin.clone().addScaledVector(ray.direction, 0.75);
    const pose = this.it.overridePose || { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    this.it.overridePose = pose;
    // Smooth tilt for pouring
    const targetTilt = held.kind === 'bottle' && this.pourHeld ? THREE.MathUtils.degToRad(112) : 0;
    this.tilt += (targetTilt - this.tilt) * (1 - Math.exp(-dt * 4));

    if (held.kind === 'bottle') {
      // Magnetic assist: if the cursor is near a tube in the rack, hover the mouth over it.
      const tube = this.nearestRackTube(point, 0.08);
      const q = new THREE.Quaternion().setFromAxisAngle(Z, this.tilt);
      if (tube) {
        tube.getMouth(_tm);
        // Upright: hover beside/above the tubes; tilting swings the mouth over the target tube.
        const tf = THREE.MathUtils.clamp(this.tilt / THREE.MathUtils.degToRad(80), 0, 1);
        const mouthTarget = _tm.clone().add(new THREE.Vector3(0.05 * (1 - tf), 0.022 + 0.15 * (1 - tf), 0));
        const mouthOffset = held.mouthLocal.clone().applyQuaternion(q);
        pose.position.copy(mouthTarget).sub(mouthOffset);
      } else {
        pose.position.copy(point).sub(new THREE.Vector3(0, held.height * 0.5, 0));
      }
      pose.quaternion.copy(q);
    } else if (held.kind === 'pipette') {
      // Dropper: tip down. Near a bottle the tip dips into the liquid; near the tube it hovers above the mouth.
      pose.quaternion.identity();
      const bottle = this.nearestBottle(point, 0.08);
      const tube = this.nearestRackTube(point, 0.08);
      if (bottle) {
        const base = bottle.root.getWorldPosition(new THREE.Vector3());
        const level = bottle.liquidBody.levelPoint.y;
        pose.position.set(base.x, Math.max(base.y + 0.01, level - 0.025), base.z);
      } else if (tube) {
        tube.getMouth(_tm);
        pose.position.set(_tm.x, _tm.y + 0.02, _tm.z);
      } else pose.position.copy(point).sub(_v.set(0, held.height * 0.5, 0));
      this.it.squeezing = this.pourHeld;
    } else if (held.kind === 'tool') {
      // Magnifier: lens floats in front of what the cursor points at, facing the viewer.
      const hits = this.raycaster.intersectObjects(this.app.equipment.root.children, true).filter((h) => !h.object.userData.isOutline && !held.root.getObjectById(h.object.id));
      const dist = hits.length ? Math.max(0.25, hits[0].distance - 0.14) : 0.55;
      const lens = ray.origin.clone().addScaledVector(ray.direction, Math.min(dist, 0.9));
      const m = new THREE.Matrix4().lookAt(ray.origin, lens, UP); // +Z of the lens faces the viewer
      pose.quaternion.setFromRotationMatrix(m);
      pose.position.copy(lens).sub(held.lensLocal.clone().applyQuaternion(pose.quaternion));
    } else {
      // Tubes and metals hang upright under the cursor (tip down), easy to drop into place.
      pose.quaternion.identity();
      pose.position.copy(point).sub(_v.set(0, held.height * 0.5, 0));
    }
    this.it.grabPoint.copy(point);
  }

  nearestBottle(point, radius) {
    let best = null;
    let bd = radius;
    for (const b of Object.values(this.app.equipment.bottles)) {
      if (b.state === 'held') continue;
      const p = b.root.getWorldPosition(new THREE.Vector3());
      const d = Math.hypot(point.x - p.x, point.z - p.z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  nearestRackTube(point, radius) {
    let best = null;
    let bd = radius;
    for (const t of this.app.equipment.tubes) {
      if (!t.slot) continue;
      t.getMouth(_tm);
      const d = Math.hypot(point.x - _tm.x, point.z - _tm.z);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  endFrame() {
    this.it.pressStart = this.it.pressEnd = false;
  }
}
