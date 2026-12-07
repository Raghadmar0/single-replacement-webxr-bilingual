// WebXR input: hand tracking (pinch/poke/system ray) and controllers (grip/trigger/thumbstick).
// Produces one "interactor" per hand for the InteractionManager and drives locomotion.
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TrackedHandView, ControllerHand } from './handModels.js';

const HAND_PROFILE_PATH = 'https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets@1.0/dist/profiles/generic-hand/';

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

function makeRay() {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xbfd4de, transparent: true, opacity: 0.55, depthWrite: false }));
  line.userData.noRaycast = true;
  line.frustumCulled = false;
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.006, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xe6f6f4, transparent: true, opacity: 0.9, depthWrite: false })
  );
  dot.userData.noRaycast = true;
  dot.visible = false;
  return { line, dot };
}

export class XRInput {
  constructor({ engine, manager, locomotion, onButton }) {
    this.engine = engine;
    this.manager = manager;
    this.loco = locomotion;
    this.onButton = onButton; // (name, slot) for menu shortcuts
    this.style = { gloves: false, coat: false };
    const renderer = engine.renderer;
    const rig = engine.rig;
    this.controllerModels = new XRControllerModelFactory();
    this.handFactory = new XRHandModelFactory();
    this.handFactory.setPath(HAND_PROFILE_PATH);
    this.slots = [];
    this.useMeshHands = null; // decided at first session (mesh available?)

    for (let i = 0; i < 2; i++) {
      const controller = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      const hand = renderer.xr.getHand(i);
      rig.add(controller, grip, hand);
      const ray = makeRay();
      controller.add(ray.line);
      engine.scene.add(ray.dot);
      const slot = {
        i,
        controller,
        grip,
        hand,
        ray,
        source: null,
        type: null,
        handedness: null,
        ctrlHand: null,
        ctrlModel: null,
        trackedView: null,
        stick: { armedTurn: true, teleporting: false },
        prevButtons: [],
        interactor: {
          id: `xr${i}`,
          type: 'controller',
          active: false,
          grabPoint: new THREE.Vector3(),
          grabQuat: new THREE.Quaternion(),
          ray: { origin: new THREE.Vector3(), dir: new THREE.Vector3() },
          pokeTip: null,
          pressStart: false,
          pressEnd: false,
          pressing: false,
          gripStart: false,
          gripEnd: false,
          gripping: false,
          held: null,
        },
      };
      const it = slot.interactor;
      controller.addEventListener('connected', (e) => this.connect(slot, e.data));
      controller.addEventListener('disconnected', () => this.disconnect(slot));
      controller.addEventListener('selectstart', () => {
        it.pressStart = true;
        it.pressing = true;
      });
      controller.addEventListener('selectend', () => {
        it.pressEnd = true;
        it.pressing = false;
      });
      controller.addEventListener('squeezestart', () => {
        it.gripStart = true;
        it.gripping = true;
      });
      controller.addEventListener('squeezeend', () => {
        it.gripEnd = true;
        it.gripping = false;
      });
      manager.addInteractor(it);
      this.slots.push(slot);
    }
  }

  /** Check once whether the skinned hand mesh can be downloaded; otherwise use capsule hands. */
  async prepareHands() {
    if (this.useMeshHands !== null) return;
    try {
      await new GLTFLoader().loadAsync(HAND_PROFILE_PATH + 'right.glb');
      this.useMeshHands = true;
    } catch {
      console.warn('Hand mesh unavailable; using articulated capsule hands.');
      this.useMeshHands = false;
    }
  }

  connect(slot, source) {
    slot.source = source;
    slot.handedness = source.handedness;
    slot.type = source.hand ? 'hand' : 'controller';
    const it = slot.interactor;
    it.type = slot.type;
    it.handedness = source.handedness;
    it.active = true;
    if (slot.type === 'hand') {
      if (!slot.trackedView) {
        slot.trackedView = new TrackedHandView(slot.hand, this.engine.rig, this.handFactory, this.useMeshHands !== false);
      }
      slot.trackedView.connected = true;
      slot.trackedView.setStyle(this.style);
      if (slot.ctrlHand) slot.ctrlHand.visible = false;
      if (slot.ctrlModel) slot.ctrlModel.visible = false;
    } else {
      if (!slot.ctrlHand || slot.ctrlHand.userData.handedness !== source.handedness) {
        if (slot.ctrlHand) slot.grip.remove(slot.ctrlHand);
        slot.ctrlHand = new ControllerHand(source.handedness);
        slot.ctrlHand.userData.handedness = source.handedness;
        slot.grip.add(slot.ctrlHand);
      }
      if (!slot.ctrlModel) {
        slot.ctrlModel = this.controllerModels.createControllerModel(slot.grip);
        slot.grip.add(slot.ctrlModel);
      }
      slot.ctrlHand.visible = true;
      slot.ctrlModel.visible = true;
      slot.ctrlHand.setStyle(this.style);
      if (slot.trackedView) slot.trackedView.connected = false;
    }
  }

  disconnect(slot) {
    slot.source = null;
    slot.interactor.active = false;
    if (slot.trackedView) slot.trackedView.connected = false;
    if (slot.ctrlHand) slot.ctrlHand.visible = false;
    if (slot.ctrlModel) slot.ctrlModel.visible = false;
    slot.ray.line.visible = false;
    slot.ray.dot.visible = false;
  }

  setStyle(style) {
    Object.assign(this.style, style);
    for (const s of this.slots) {
      s.trackedView?.setStyle(this.style);
      s.ctrlHand?.setStyle(this.style);
    }
  }

  /** The hand on which the wrist menu sits (the non-dominant hand). */
  slotFor(handedness) {
    return this.slots.find((s) => s.source && s.handedness === handedness) || null;
  }

  update(dt) {
    if (!this.engine.isXR) return;
    for (const slot of this.slots) {
      const it = slot.interactor;
      slot.trackedView?.update(dt);
      if (!slot.source) continue;
      // Target ray (Quest gives a stable system ray for both hands and controllers).
      slot.controller.getWorldPosition(it.ray.origin);
      slot.controller.getWorldQuaternion(_q);
      it.ray.dir.set(0, 0, -1).applyQuaternion(_q);

      if (slot.type === 'hand') {
        const J = slot.hand.joints;
        const thumb = J?.['thumb-tip'];
        const index = J?.['index-finger-tip'];
        const wrist = J?.wrist;
        const middle = J?.['middle-finger-tip'];
        const ring = J?.['ring-finger-tip'];
        if (thumb && index && wrist && thumb.visible !== false) {
          thumb.getWorldPosition(_a);
          index.getWorldPosition(_b);
          const rawPoint = _a.clone().add(_b).multiplyScalar(0.5);
          wrist.getWorldQuaternion(_q);
          // Jitter filter: strong smoothing when the hand is still, almost none when it moves fast.
          slot.smooth = slot.smooth || { p: rawPoint.clone(), q: _q.clone() };
          const speed = rawPoint.distanceTo(slot.smooth.p) / Math.max(dt, 1e-3);
          const alpha = THREE.MathUtils.clamp(0.25 + speed * 4, 0.25, 1);
          slot.smooth.p.lerp(rawPoint, alpha);
          slot.smooth.q.slerp(_q, alpha);
          it.grabPoint.copy(slot.smooth.p);
          it.grabQuat.copy(slot.smooth.q);
          it.pokeTip = it.pokeTip || new THREE.Vector3();
          it.pokeTip.copy(_b);
          // Pinch distance → "squeeze" (dropper bulb), with hysteresis against tracking noise.
          const pinch = _a.distanceTo(_b);
          if (!it.squeezing && pinch < 0.011) it.squeezing = true;
          else if (it.squeezing && pinch > 0.017) it.squeezing = false;
          // Whole-hand grab (fist) for bigger objects such as bottles, with hysteresis.
          if (middle && ring) {
            const wp = wrist.getWorldPosition(new THREE.Vector3());
            const curl = (middle.getWorldPosition(new THREE.Vector3()).distanceTo(wp) + ring.getWorldPosition(new THREE.Vector3()).distanceTo(wp)) / 2;
            if (!it.gripping && curl < 0.095) {
              it.gripping = true;
              it.gripStart = true;
            } else if (it.gripping && curl > 0.125) {
              it.gripping = false;
              it.gripEnd = true;
            }
          }
        }
        it.rayEnabled = !it.held;
      } else {
        slot.grip.getWorldPosition(it.grabPoint);
        slot.grip.getWorldQuaternion(it.grabQuat);
        const gp = slot.source.gamepad;
        slot.ctrlHand?.update(gp, dt);
        it.pokeTip = it.pokeTip || new THREE.Vector3();
        if (slot.ctrlHand) slot.ctrlHand.getIndexTip(it.pokeTip);
        it.rayEnabled = !it.held;
        // Squeeze (dropper): the button you are NOT holding the object with.
        it.squeezing = it.held ? (it.heldVia === 'grip' ? !!it.pressing : !!it.gripping) : false;
        this.handleSticks(slot, gp);
        this.handleButtons(slot, gp);
      }
    }
  }

  handleSticks(slot, gp) {
    if (!gp) return;
    const ax = gp.axes || [];
    const x = ax.length >= 4 ? ax[2] : ax[0] || 0;
    const y = ax.length >= 4 ? ax[3] : ax[1] || 0;
    const st = slot.stick;
    // Snap turn (30°) on a flick, re-armed when the stick returns to centre.
    if (Math.abs(x) > 0.7 && Math.abs(y) < 0.6 && st.armedTurn && !st.teleporting) {
      this.loco.snapTurn(x > 0 ? -1 : 1);
      st.armedTurn = false;
    }
    if (Math.abs(x) < 0.3) st.armedTurn = true;
    // Teleport: push forward to aim, release to jump.
    if (y < -0.6 && !slot.interactor.held) {
      st.teleporting = true;
      this.loco.updateArc(slot.interactor.ray.origin, slot.interactor.ray.dir);
    } else if (st.teleporting && y > -0.3) {
      st.teleporting = false;
      this.loco.commitArc();
    }
  }

  handleButtons(slot, gp) {
    if (!gp) return;
    const b = gp.buttons || [];
    const pressed = (i) => !!b[i]?.pressed;
    const prev = slot.prevButtons;
    // Button 4 = A/X, 5 = B/Y on Touch controllers.
    if (pressed(4) && !prev[4]) this.onButton?.('primary', slot);
    if (pressed(5) && !prev[5]) this.onButton?.('secondary', slot);
    slot.prevButtons = b.map((x) => !!x?.pressed);
  }

  /** Update ray visuals after interaction resolved what each ray hits. */
  updateRays(uiNear) {
    for (const slot of this.slots) {
      const it = slot.interactor;
      const show =
        this.engine.isXR && !!slot.source && it.rayEnabled !== false && !it.held && !it.nearItem && !slot.stick.teleporting && !uiNear?.(it);
      slot.ray.line.visible = show;
      slot.ray.dot.visible = false;
      if (!show) continue;
      const hit = it.rayHit?.hit;
      const len = hit ? hit.distance : slot.type === 'hand' ? 0.6 : 1.4;
      slot.ray.line.scale.z = len;
      slot.ray.line.material.color.setHex(hit ? 0x7fe0d6 : 0xbfd4de);
      slot.ray.line.material.opacity = slot.type === 'hand' ? (hit ? 0.7 : 0.25) : hit ? 0.9 : 0.5;
      if (hit) {
        slot.ray.dot.visible = true;
        slot.ray.dot.position.copy(hit.point);
      }
    }
  }

  endFrame() {
    for (const s of this.slots) {
      const it = s.interactor;
      it.pressStart = it.pressEnd = it.gripStart = it.gripEnd = false;
    }
  }
}
