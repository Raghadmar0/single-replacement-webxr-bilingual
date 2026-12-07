// In-world guidance so students never guess what to do:
//  - the object to use next gets a pulsing gold outline,
//  - a short label with a bobbing arrow floats right above it ("Pick up the iron nail"),
//  - placement targets are shown (ghost tube in the rack, ring at the tube mouth),
//  - during the reaction, callouts point at the copper deposit and the fading blue solution.
import * as THREE from 'three';
import { FONT, roundRect } from './canvasText.js';
import { t, isRTL } from '../i18n/index.js';
import { TUBE, FILL_TARGET_ML } from '../lab/equipment.js';

const _v = new THREE.Vector3();
const _head = new THREE.Vector3();
const GOLD = 0xffc23d;

/** Floating label with optional leader line / arrow. Redraws only when its text changes. */
class Tag {
  constructor(scene, { width = 0.24, arrow = true, tone = 'gold' } = {}) {
    this.W = 640;
    this.H = 150;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.group = new THREE.Group();
    this.plane = new THREE.Mesh(
      new THREE.PlaneGeometry(width, (width * this.H) / this.W),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false })
    );
    this.plane.renderOrder = 40;
    this.group.add(this.plane);
    this.tone = tone;
    if (arrow) {
      this.arrow = new THREE.Mesh(
        new THREE.ConeGeometry(0.012, 0.03, 16),
        new THREE.MeshBasicMaterial({ color: tone === 'gold' ? GOLD : 0x8fe3da, toneMapped: false })
      );
      this.arrow.rotation.x = Math.PI; // points down
      this.group.add(this.arrow);
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: tone === 'gold' ? GOLD : 0x8fe3da, transparent: true, opacity: 0.9 }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    scene.add(this.line);
    this.group.traverse((o) => (o.userData.noRaycast = true));
    this.line.userData.noRaycast = true;
    this.group.visible = false;
    scene.add(this.group);
    this.key = '';
  }

  setText(text) {
    const rtl = isRTL();
    const key = text + rtl;
    if (key === this.key) return;
    this.key = key;
    const x = this.canvas.getContext('2d');
    x.clearRect(0, 0, this.W, this.H);
    x.direction = rtl ? 'rtl' : 'ltr';
    let size = 54;
    x.font = `700 ${size}px ${FONT}`;
    while (x.measureText(text).width > this.W - 70 && size > 26) {
      size -= 2;
      x.font = `700 ${size}px ${FONT}`;
    }
    const tw = Math.min(this.W - 20, x.measureText(text).width + 60);
    const bx = (this.W - tw) / 2;
    x.fillStyle = this.tone === 'gold' ? 'rgba(26,30,38,0.92)' : 'rgba(14,30,34,0.9)';
    roundRect(x, bx, 14, tw, this.H - 28, 30);
    x.fill();
    x.lineWidth = 6;
    x.strokeStyle = this.tone === 'gold' ? '#ffc23d' : '#8fe3da';
    x.stroke();
    x.fillStyle = '#ffffff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, this.W / 2, this.H / 2 + 2);
    this.tex.needsUpdate = true;
  }

  /** Show above a world point (bobbing arrow) or beside it with a leader line. */
  show(text, point, head, time, { offset = new THREE.Vector3(0, 0.11, 0), leader = false } = {}) {
    this.setText(text);
    this.group.visible = true;
    const bob = leader ? 0 : Math.sin(time * 3) * 0.008;
    this.group.position.copy(point).add(offset);
    this.group.position.y += bob;
    // Face the viewer (yaw only keeps text level and comfortable).
    const dx = head.x - this.group.position.x;
    const dz = head.z - this.group.position.z;
    this.group.rotation.set(0, Math.atan2(dx, dz), 0);
    if (this.arrow) {
      this.arrow.visible = !leader;
      this.arrow.position.set(0, -0.045, 0);
    }
    this.line.visible = leader;
    if (leader) {
      const pos = this.line.geometry.attributes.position;
      const from = this.group.position.clone().add(new THREE.Vector3(0, -0.025, 0));
      pos.setXYZ(0, from.x, from.y, from.z);
      pos.setXYZ(1, point.x, point.y, point.z);
      pos.needsUpdate = true;
    }
  }

  hide() {
    this.group.visible = false;
    this.line.visible = false;
  }
}

export class Guides {
  constructor(app) {
    this.app = app;
    const scene = app.engine.scene;
    this.main = new Tag(scene);
    this.calloutA = new Tag(scene, { width: 0.22, arrow: false, tone: 'teal' });
    this.calloutB = new Tag(scene, { width: 0.22, arrow: false, tone: 'teal' });
    // Ghost tube showing exactly where the tube goes in the rack.
    const ghostMat = new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false });
    this.ghost = new THREE.Mesh(new THREE.CylinderGeometry(TUBE.r * 1.25, TUBE.r * 1.25, TUBE.h, 16, 1, true), ghostMat);
    this.ghost.visible = false;
    this.ghost.userData.noRaycast = true;
    scene.add(this.ghost);
    // Ring at the tube mouth (pour / nail target).
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.02, 0.0025, 8, 32),
      new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.9, toneMapped: false })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.userData.noRaycast = true;
    scene.add(this.ring);
  }

  /** Which items are "use next" targets right now, and where the label goes. */
  plan() {
    const { flow, equipment: eq } = this.app;
    const s = flow.state;
    if (s.mode !== 'experiment' || s.info) return { targets: [] };
    const tube = flow.tube;
    const step = flow.step;
    const held = (item) => item.state === 'held';
    switch (step.id) {
      case 'meet': {
        const map = { tube, cuso4: eq.bottles.cuso4, fe: eq.nail };
        const left = step.targets.filter((k) => !s.touched.has(k)).map((k) => map[k]);
        return { targets: left, label: left[0] ? t('tags.touch') : null, at: left[0] };
      }
      case 'ppe': {
        const left = ['goggles', 'gloves'].filter((k) => !s.ppe[k]).map((k) => eq.ppe[k]);
        return { targets: left, label: left[0] ? t('tags.wear') : null, at: left[0] };
      }
      case 'takeTube':
        return { targets: [tube], label: t('tags.takeTube'), at: tube };
      case 'placeTube':
        return { targets: [], ghost: true, label: t('tags.placeHere'), atPoint: this.slotPoint(0.17) };
      case 'takeBottle':
        return { targets: [eq.bottles.cuso4], label: t('tags.takeBottle'), at: eq.bottles.cuso4 };
      case 'pour':
        if (!held(eq.bottles.cuso4)) return { targets: [eq.bottles.cuso4], label: t('tags.takeBottle'), at: eq.bottles.cuso4 };
        return { targets: this.app.pour.readyRing.visible ? [] : [tube], ring: !this.app.pour.readyRing.visible, label: t('tags.pourHere'), atPoint: this.mouthPoint(0.09) };
      case 'takePipette':
        if (held(eq.bottles.cuso4)) return { targets: [], label: t('tags.putBottleDown'), at: eq.bottles.cuso4 };
        return { targets: [eq.pipette], label: t('tags.takePipette'), at: eq.pipette };
      case 'fillPipette':
        if (!held(eq.pipette)) return { targets: [eq.pipette], label: t('tags.takePipette'), at: eq.pipette };
        return { targets: [eq.bottles.cuso4], label: t('tags.dipPipette'), at: eq.bottles.cuso4 };
      case 'addDrops':
        if (!held(eq.pipette)) return { targets: [eq.pipette], label: t('tags.takePipette'), at: eq.pipette };
        if (eq.pipette.volume < 0.05) return { targets: [eq.bottles.cuso4], label: t('tags.dipPipette'), at: eq.bottles.cuso4 };
        return { targets: this.app.pour.readyRing.visible ? [] : [tube], ring: !this.app.pour.readyRing.visible, label: t('tags.squeezeHere'), atPoint: this.mouthPoint(0.09) };
      case 'takeNail':
        if (held(eq.pipette)) return { targets: [], label: t('tags.putPipetteDown'), at: eq.pipette };
        return { targets: [eq.nail], label: t('tags.takeNail'), at: eq.nail };
      case 'addNail':
        if (!held(eq.nail)) return { targets: [eq.nail], label: t('tags.takeNail'), at: eq.nail };
        return { targets: [tube], ring: true, label: t('tags.nailHere'), atPoint: this.mouthPoint(0.07) };
      case 'watch':
        return { targets: [], callouts: true };
      case 'magnify':
        if (!held(eq.magnifier) && !s.magnified) return { targets: [eq.magnifier], label: t('tags.takeMagnifier'), at: eq.magnifier, callouts: true };
        return { targets: s.magnified ? [] : [tube], label: s.magnified ? null : t('tags.lookHere'), atPoint: s.magnified ? null : this.mouthPoint(0.06), callouts: true };
      case 'why':
        return { targets: s.why.answer === 'Fe' ? [] : eq.tiles, label: s.why.answer === 'Fe' ? null : t('tags.moreReactive'), atPoint: s.why.answer === 'Fe' ? null : new THREE.Vector3(0, 1.3, -0.46) };
      default:
        return { targets: [] };
    }
  }

  slotPoint(up = 0) {
    const slot = this.app.equipment.slots[0];
    return slot.rack.localToWorld(slot.local.clone()).add(new THREE.Vector3(0, up, 0));
  }

  mouthPoint(up = 0) {
    return this.app.flow.tube.getMouth(new THREE.Vector3()).add(new THREE.Vector3(0, up, 0));
  }

  update(time) {
    const app = this.app;
    const eq = app.equipment;
    const plan = this.plan();
    const targets = new Set(plan.targets || []);
    for (const item of eq.items) {
      item.setTarget(targets.has(item));
      item.pulse(time);
    }
    app.engine.getHead(_head);

    // Main instruction label next to the target
    if (plan.label && (plan.at || plan.atPoint)) {
      let p = plan.atPoint;
      if (!p) {
        const it = plan.at;
        p = it.getCenter(_v).clone();
        p.y = Math.max(p.y, it.root.getWorldPosition(new THREE.Vector3()).y) + Math.max(0.05, it.height * 0.5);
        if (it.kind === 'ppe') p.y += 0.04;
      }
      this.main.show(plan.label, p, _head, time);
    } else this.main.hide();

    // Ghost tube + slot marker
    const slot = eq.slots[0];
    this.ghost.visible = !!plan.ghost;
    slot.marker.material.opacity = plan.ghost ? 0.6 + 0.35 * Math.sin(time * 4) : 0;
    if (plan.ghost) {
      this.ghost.position.copy(this.slotPoint(TUBE.h / 2));
      this.ghost.material.opacity = 0.25 + 0.15 * Math.sin(time * 4);
    }
    // Ring at the tube mouth
    this.ring.visible = !!plan.ring;
    if (plan.ring) {
      this.ring.position.copy(this.mouthPoint(0.004));
      this.ring.scale.setScalar(1 + 0.12 * Math.sin(time * 5));
    }
    // Reaction callouts (copper deposit on the nail, fading blue solution)
    const tube = app.flow.tube;
    const p = app.reaction.progressOf(tube);
    if (plan.callouts && tube.insert && p > 0.15) {
      const nailPoint = tube.root.localToWorld(new THREE.Vector3(TUBE.rIn * 0.6, 0.03, 0));
      const liquidPoint = tube.root.localToWorld(new THREE.Vector3(-TUBE.rIn * 0.5, Math.min(0.05, tubeLiquid(tube) * 0.75), 0));
      const side = isRTL() ? -1 : 1;
      this.calloutA.show(t('tags.copper'), nailPoint, _head, time, { offset: new THREE.Vector3(0.16 * side, 0.06, 0.02), leader: true });
      if (p > 0.4) this.calloutB.show(t('tags.solution'), liquidPoint, _head, time, { offset: new THREE.Vector3(-0.16 * side, 0.1, 0.02), leader: true });
      else this.calloutB.hide();
    } else {
      this.calloutA.hide();
      this.calloutB.hide();
    }
  }

  /** Language changed: force label redraw. */
  relocalize() {
    this.main.key = this.calloutA.key = this.calloutB.key = '';
  }
}

function tubeLiquid(tube) {
  return tube.liquidHeight || (tube.volume >= FILL_TARGET_ML ? 0.064 : 0.03);
}
