// Visible virtual hands.
// 1) Tracked hands (Meta Quest hand tracking): the WebXR generic-hand skinned mesh, articulated by
//    the real finger joints, restyled to match the lab (skin or nitrile gloves, lab-coat sleeve).
//    If the mesh cannot load (offline), an articulated capsule hand built from the 25 joints is used.
// 2) Controllers: a procedural hand wrapped around the grip whose fingers curl with trigger/grip.
import * as THREE from 'three';

export const HAND_STYLE = {
  skin: new THREE.MeshStandardMaterial({ color: 0xc69276, roughness: 0.62, metalness: 0.0 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x5a8fd2, roughness: 0.42, metalness: 0.0 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0xe3e8ec, roughness: 0.88 }),
  cuff: new THREE.MeshStandardMaterial({ color: 0xc9d2da, roughness: 0.8 }),
};

export function handMaterial(gloves) {
  return gloves ? HAND_STYLE.glove : HAND_STYLE.skin;
}

function makeSleeve() {
  const g = new THREE.Group();
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.05, 0.24, 16, 1, true), HAND_STYLE.sleeve);
  sleeve.material.side = THREE.DoubleSide;
  sleeve.rotation.x = Math.PI / 2;
  sleeve.position.z = 0.165;
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.006, 6, 18), HAND_STYLE.cuff);
  cuff.position.z = 0.048;
  g.add(sleeve, cuff);
  g.traverse((o) => (o.castShadow = false));
  g.visible = false;
  return g;
}

// ------------------------------------------------------------------ tracked hand
const JOINTS = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip',
];
const BONES = [];
for (const f of ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']) {
  const chain = JOINTS.filter((j) => j.startsWith(f));
  BONES.push(['wrist', chain[0]]);
  for (let i = 0; i < chain.length - 1; i++) BONES.push([chain[i], chain[i + 1]]);
}
// Palm webbing between knuckles so the capsule hand reads as a solid hand.
BONES.push(
  ['index-finger-phalanx-proximal', 'middle-finger-phalanx-proximal'],
  ['middle-finger-phalanx-proximal', 'ring-finger-phalanx-proximal'],
  ['ring-finger-phalanx-proximal', 'pinky-finger-phalanx-proximal'],
  ['thumb-metacarpal', 'index-finger-phalanx-proximal'],
  ['index-finger-metacarpal', 'pinky-finger-metacarpal']
);

/** Articulated capsule hand driven directly by WebXR joints (fallback, works offline). */
class CapsuleHand extends THREE.Group {
  constructor(hand) {
    super();
    this.hand = hand;
    this.material = HAND_STYLE.skin;
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    const sph = new THREE.SphereGeometry(1, 10, 8);
    this.bones = BONES.map(([a, b]) => {
      const m = new THREE.Mesh(cyl, this.material);
      m.userData.a = a;
      m.userData.b = b;
      m.castShadow = true;
      m.frustumCulled = false;
      this.add(m);
      return m;
    });
    this.knuckles = JOINTS.map((name) => {
      const m = new THREE.Mesh(sph, this.material);
      m.userData.name = name;
      m.castShadow = true;
      m.frustumCulled = false;
      this.add(m);
      return m;
    });
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this.palmBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.material);
    this.palmBox.frustumCulled = false;
    this.add(this.palmBox);
  }
  setMaterial(m) {
    this.material = m;
    for (const b of [...this.bones, ...this.knuckles, this.palmBox]) b.material = m;
  }
  update() {
    const J = this.hand.joints;
    if (!J || !J.wrist) return;
    for (const k of this.knuckles) {
      const j = J[k.userData.name];
      if (!j) continue;
      const r = Math.max(0.005, (j.jointRadius || 0.008) * 0.95);
      k.position.copy(j.position);
      k.scale.setScalar(r);
    }
    for (const m of this.bones) {
      const ja = J[m.userData.a];
      const jb = J[m.userData.b];
      if (!ja || !jb) continue;
      this._a.copy(ja.position);
      this._b.copy(jb.position);
      const r = Math.max(0.005, ((ja.jointRadius || 0.008) + (jb.jointRadius || 0.008)) * 0.5 * 0.95);
      this._d.subVectors(this._b, this._a);
      const len = Math.max(0.0001, this._d.length());
      m.position.copy(this._a).addScaledVector(this._d, 0.5);
      m.scale.set(r, len, r);
      m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this._d.multiplyScalar(1 / len));
    }
    // Palm block between wrist and knuckles
    const w = J.wrist;
    const ip = J['index-finger-phalanx-proximal'];
    const pp = J['pinky-finger-phalanx-proximal'];
    if (w && ip && pp) {
      const mid = this._a.copy(ip.position).add(pp.position).multiplyScalar(0.5);
      this.palmBox.position.copy(mid).add(w.position).multiplyScalar(0.5);
      this.palmBox.quaternion.copy(w.quaternion);
      this.palmBox.scale.set(ip.position.distanceTo(pp.position) * 1.1, 0.022, mid.distanceTo(w.position) * 0.95);
    }
  }
}

/**
 * Wraps a tracked XRHand: keeps the hand visible for a short grace period if tracking drops,
 * restyles materials, and adds a lab-coat sleeve on the wrist.
 */
export class TrackedHandView {
  constructor(hand, rig, factory, useMesh) {
    this.hand = hand;
    this.holder = new THREE.Group();
    this.holder.name = 'trackedHandHolder';
    rig.add(this.holder);
    this.useMesh = useMesh;
    if (useMesh) {
      this.model = factory.createHandModel(hand, 'mesh');
    } else {
      this.model = new CapsuleHand(hand);
    }
    this.holder.add(this.model);
    this.sleeve = makeSleeve();
    this.holder.add(this.sleeve);
    this.material = HAND_STYLE.skin;
    this.styled = false;
    this.lostTime = 0;
    this.connected = false;
  }

  setStyle({ gloves, coat }) {
    this.material = handMaterial(gloves);
    this.coat = coat;
    this.styled = false;
    if (this.model instanceof CapsuleHand) this.model.setMaterial(this.material);
  }

  update(dt) {
    const J = this.hand.joints;
    const tracked = this.connected && this.hand.visible && J && J.wrist && J.wrist.visible !== false;
    if (tracked) this.lostTime = 0;
    else this.lostTime += dt;
    // Grace period: hold the last pose for 0.35 s so brief tracking drops do not flicker the hands.
    this.holder.visible = this.connected && this.lostTime < 0.35;
    if (!this.holder.visible) return;
    if (this.model instanceof CapsuleHand) this.model.update();
    else if (!this.styled) {
      let found = false;
      this.model.traverse((o) => {
        if (o.isMesh || o.isSkinnedMesh) {
          o.material = this.material;
          o.castShadow = true;
          o.frustumCulled = false; // skinned hands near the face must never be culled away
          found = true;
        }
      });
      this.styled = found;
    }
    if (J && J.wrist) {
      this.sleeve.visible = !!this.coat;
      this.sleeve.position.copy(J.wrist.position);
      this.sleeve.quaternion.copy(J.wrist.quaternion);
    }
  }

  joint(name) {
    return this.hand.joints?.[name];
  }
}

// ------------------------------------------------------------------ controller hand
// Built in WebXR grip space (right hand): origin at the centre of the fist around the handle,
// -Z along the handle toward the thumb, +X is the back of the right hand, +Y toward the arm.
const FINGERS = [
  { z: -0.024, len: [0.042, 0.025, 0.02], r: 0.0088 }, // index
  { z: -0.006, len: [0.046, 0.028, 0.021], r: 0.0092 }, // middle
  { z: 0.012, len: [0.043, 0.026, 0.02], r: 0.0086 }, // ring
  { z: 0.028, len: [0.035, 0.02, 0.018], r: 0.0076 }, // pinky
];

export class ControllerHand extends THREE.Group {
  constructor(handedness = 'right') {
    super();
    this.name = `controllerHand-${handedness}`;
    this.material = HAND_STYLE.skin;
    const capsule = new THREE.CapsuleGeometry(1, 1, 3, 8);
    const self = this;
    function seg(len, r) {
      const pivot = new THREE.Group();
      const m = new THREE.Mesh(capsule, self.material);
      m.scale.set(r, len / 3, r); // unit capsule is 3 units tall (length 1 + two caps)
      m.position.y = -len / 2; // segment extends along -Y from its pivot (open = pointing away from arm)
      m.castShadow = true;
      pivot.add(m);
      pivot.userData.mesh = m;
      pivot.userData.len = len;
      return pivot;
    }
    this.meshes = [];
    // Palm (back of hand toward +X)
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.088, 0.074), this.material);
    palm.position.set(0.032, 0.03, 0.0);
    palm.castShadow = true;
    this.add(palm);
    this.meshes.push(palm);
    const heel = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.04, 3, 8), this.material);
    heel.rotation.x = Math.PI / 2;
    heel.position.set(0.03, 0.072, 0.004);
    this.add(heel);
    this.meshes.push(heel);
    // Fingers
    this.fingers = FINGERS.map((f) => {
      const root = new THREE.Group();
      root.position.set(0.022, -0.016, f.z); // knuckle on a 27 mm circle around the handle
      this.add(root);
      const s1 = seg(f.len[0], f.r);
      const s2 = seg(f.len[1], f.r * 0.92);
      const s3 = seg(f.len[2], f.r * 0.84);
      root.add(s1);
      s1.add(s2);
      s2.position.y = -f.len[0];
      s2.add(s3);
      s3.position.y = -f.len[1];
      this.meshes.push(s1.userData.mesh, s2.userData.mesh, s3.userData.mesh);
      return { root, joints: [s1, s2, s3], tip: s3 };
    });
    // Thumb: rests on top of the controller (toward -Z), bends toward the palm side.
    const tRoot = new THREE.Group();
    tRoot.position.set(0.012, 0.03, -0.036);
    tRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-0.3, -0.35, -0.89).normalize());
    this.add(tRoot);
    const t1 = seg(0.034, 0.011);
    const t2 = seg(0.03, 0.0095);
    const t3 = seg(0.024, 0.0088);
    tRoot.add(t1);
    t1.add(t2);
    t2.position.y = -0.034;
    t2.add(t3);
    t3.position.y = -0.03;
    this.thumb = [t1, t2, t3];
    this.meshes.push(t1.userData.mesh, t2.userData.mesh, t3.userData.mesh);
    this.sleeve = makeSleeve();
    // Sleeve extends toward the arm (+Y in grip space).
    this.sleeve.rotation.x = -Math.PI / 2;
    this.sleeve.position.set(0.03, 0.05, 0.004);
    this.add(this.sleeve);
    if (handedness === 'left') this.scale.x = -1; // mirror (three.js fixes face winding)
    this.curl = { index: 0.3, grip: 0.3, thumb: 0.2 };
    this.tipWorld = new THREE.Vector3();
    this.setCurl(0.25, 0.3, 0);
  }

  setStyle({ gloves, coat }) {
    this.material = handMaterial(gloves);
    this.meshes.forEach((m) => (m.material = this.material));
    this.sleeve.visible = !!coat;
  }

  /** Curl 0 = open, 1 = closed fist. Fingers bend around the handle (toward -X, the palm side). */
  setCurl(index, grip, thumb) {
    const bend = (f, c) => {
      // Fist angles wrap the finger around the handle (chord angles on a 27 mm radius).
      const a = [0.15 + c * 1.37, 0.15 + c * 1.22, 0.1 + c * 0.76];
      // Rotation about +Z bends the -Y-pointing finger toward -X (palm side) for the right hand.
      f.joints.forEach((j, i) => (j.rotation.z = -a[i]));
    };
    bend(this.fingers[0], index);
    for (let i = 1; i < 4; i++) bend(this.fingers[i], grip);
    this.thumb[0].rotation.z = -0.1 - thumb * 0.3;
    this.thumb[1].rotation.z = -0.15 - thumb * 0.45;
    this.thumb[2].rotation.z = -0.1 - thumb * 0.35;
  }

  update(gamepad, dt) {
    const trig = gamepad?.buttons?.[0]?.value ?? 0;
    const squeeze = gamepad?.buttons?.[1]?.value ?? 0;
    const thumbTouch = gamepad?.buttons?.slice(3).some((b) => b?.touched) ? 1 : 0;
    const k = 1 - Math.exp(-dt * 18);
    this.curl.index += (trig - this.curl.index) * k;
    this.curl.grip += (Math.max(0.35, squeeze) - this.curl.grip) * k;
    this.curl.thumb += (thumbTouch - this.curl.thumb) * k;
    this.setCurl(this.curl.index, this.curl.grip, this.curl.thumb);
  }

  /** World position of the index fingertip (for poking UI with controllers). */
  getIndexTip(out = this.tipWorld) {
    const tip = this.fingers[0].tip;
    return tip.localToWorld(out.set(0, -tip.userData.len, 0));
  }
}
