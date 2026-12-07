// VR user interface: floating step/menu panel, wrist menu, subtitles and toasts.
// Panels sit at a comfortable distance (~1 m), face the student, and never block the bench.
import * as THREE from 'three';
import { Panel3D } from './panel3d.js';
import { LOCATIONS } from '../chem/content.js';
import { FONT, roundRect, wrapLines } from './canvasText.js';
import { isRTL } from '../i18n/index.js';

const _head = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _n = new THREE.Vector3();

// Panel anchors per teleport location: beside the work area, slightly to the left, at eye level.
const ANCHORS = {
  // Guide panel: upper-left of the workspace, ~1 m away, angled toward the student. It never covers
  // the rack, the tube or the board on the right.
  bench: { pos: [-0.72, 1.6, -0.92] },
};

class TextStrip {
  constructor(widthM, heightM) {
    this.W = Math.round(widthM * 1500);
    this.H = Math.round(heightM * 1500);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(widthM, heightM),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false })
    );
    this.mesh.renderOrder = 60;
    this.mesh.userData.noRaycast = true;
    this.last = '';
  }
  draw(text, tone = 'info') {
    const rtl = isRTL();
    const key = text + tone + rtl;
    if (key === this.last) return;
    this.last = key;
    const x = this.canvas.getContext('2d');
    x.clearRect(0, 0, this.W, this.H);
    if (!text) {
      this.tex.needsUpdate = true;
      return;
    }
    const size = Math.round(this.H * 0.3);
    x.direction = rtl ? 'rtl' : 'ltr';
    x.font = `500 ${size}px ${FONT}`;
    const lines = wrapLines(x, text, this.W * 0.9).slice(0, 2);
    const h = lines.length * size * 1.3 + size * 0.8;
    const y0 = (this.H - h) / 2;
    x.fillStyle = 'rgba(10,16,24,0.88)';
    roundRect(x, 4, y0, this.W - 8, h, 18);
    x.fill();
    const col = { ok: '#6fd39f', warn: '#e0b25c', info: '#5cc6bd', sub: '#3c5266' }[tone] || '#5cc6bd';
    x.fillStyle = col;
    x.fillRect(rtl ? this.W - 10 : 4, y0 + 8, 6, h - 16);
    x.fillStyle = '#e3ecf2';
    x.textAlign = 'center';
    x.textBaseline = 'top';
    lines.forEach((l, i) => x.fillText(l, this.W / 2, y0 + size * 0.4 + i * size * 1.3));
    this.tex.needsUpdate = true;
  }
}

export class VRUI {
  constructor(app) {
    this.app = app;
    const scene = app.engine.scene;
    this.main = new Panel3D({ widthM: 0.5, pxPerM: 1500, name: 'mainPanel' });
    this.main.onAction = (a, arg) => app.dispatch(a, arg);
    scene.add(this.main.group);
    this.main.group.visible = false;

    this.wrist = new Panel3D({ widthM: 0.2, pxPerM: 2600, name: 'wristMenu', compact: true });
    this.wrist.onAction = (a, arg) => app.dispatch(a, arg);
    scene.add(this.wrist.group);
    this.wrist.group.visible = false;

    this.subs = new TextStrip(0.62, 0.09);
    this.toastStrip = new TextStrip(0.5, 0.075);
    this.follow = new THREE.Group(); // lazily follows the head (subtitles + toasts)
    this.follow.add(this.subs.mesh, this.toastStrip.mesh);
    this.subs.mesh.position.set(0, -0.3, -1.0);
    this.subs.mesh.rotation.x = -0.25;
    this.toastStrip.mesh.position.set(0, -0.1, -0.95);
    scene.add(this.follow);
    this.follow.visible = false;
    this.toastTime = 0;
    this.subVisible = false;

    for (const p of [this.main, this.wrist]) {
      app.interaction.addRayTarget({
        object: p.mesh,
        enabled: () => this.app.engine.isXR && p.group.visible,
        onHover: (hit) => p.setHover(p.rectAtUV(hit.uv)),
        onClick: (hit) => p.click(p.rectAtUV(hit.uv)),
      });
    }
    this.anchorKey = 'bench';
    this.summoned = false;
    this.hoverReset = new Set();
  }

  start() {
    this.main.group.visible = true;
    this.follow.visible = true;
    this.placeInFront(1.0);
    this.refresh();
  }

  /** Language changed: redraw everything with the new reading direction. */
  relocalize() {
    this.subs.last = this.toastStrip.last = '';
    this.refresh();
  }

  stop() {
    this.main.group.visible = false;
    this.wrist.group.visible = false;
    this.follow.visible = false;
  }

  refresh() {
    if (!this.app.engine.isXR) return;
    this.main.render(this.app.currentSpec());
    this.wrist.render(this.app.wristSpec());
  }

  /** Put the main panel in front of the student (menus, summoned panel). */
  placeInFront(dist = 0.62, drop = 0.18) {
    const e = this.app.engine;
    e.getHead(_head);
    const yaw = e.getHeadYaw();
    const fwd = _v.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const top = this.main.heightM ? Math.min(0.32, this.main.heightM * 0.5) : 0.25;
    this.main.group.position.set(_head.x + fwd.x * dist, _head.y - drop + top, _head.z + fwd.z * dist);
    this.faceHead(this.main.group, 0.12);
  }

  placeAtAnchor(key) {
    const a = ANCHORS[key] || ANCHORS.bench;
    this.anchorKey = key in ANCHORS ? key : 'bench';
    this.main.group.position.set(...a.pos);
    this.faceHead(this.main.group, 0.1);
  }

  faceHead(obj, tilt = 0) {
    this.app.engine.getHead(_head);
    const dx = _head.x - obj.position.x;
    const dz = _head.z - obj.position.z;
    obj.rotation.set(0, 0, 0);
    obj.rotation.order = 'YXZ';
    obj.rotation.y = Math.atan2(dx, dz);
    obj.rotation.x = -tilt;
  }

  onTeleport(location) {
    if (this.summoned) return;
    const s = this.app.flow.state;
    if (location && s.mode === 'experiment' && !s.info) this.placeAtAnchor(location);
    else if (s.mode !== 'experiment' || s.info) this.placeInFront(0.9);
    else this.placeAtAnchor(this.nearestAnchor());
  }

  nearestAnchor() {
    this.app.engine.getHead(_head);
    let best = 'bench';
    let bd = Infinity;
    for (const [k, l] of Object.entries(LOCATIONS)) {
      const d = Math.hypot(l.pos[0] - _head.x, l.pos[2] - _head.z);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  }

  /** Called whenever the app switches between menu / info / step views. */
  onModeChange() {
    const s = this.app.flow.state;
    if (s.mode !== 'experiment' || s.info) this.placeInFront(0.85, 0.15);
    else if (this.summoned) this.placeInFront(0.55, 0.22);
    else this.placeAtAnchor(this.nearestAnchor());
  }

  toggleSummon() {
    this.summoned = !this.summoned;
    if (this.summoned) this.placeInFront(0.5, 0.22); // within poke reach
    else this.placeAtAnchor(this.nearestAnchor());
    this.refresh();
  }

  subtitle(text, visible) {
    this.subVisible = visible && !!text;
    this.subs.draw(this.subVisible ? text : '', 'sub');
  }

  toast(text, tone) {
    this.toastStrip.draw(text, tone);
    this.toastTime = 3.2;
  }

  /** Is this interactor's fingertip close to a panel? (used to hide its ray) */
  nearPanel(it) {
    return !!it._nearPanel;
  }

  update(dt) {
    if (!this.app.engine.isXR) return;
    const e = this.app.engine;
    this.main.update(dt);
    this.wrist.update(dt);

    // Lazy-follow strip (subtitles/toasts): only re-centre when the head turns away > 25°.
    e.getHead(_head);
    const yaw = e.getHeadYaw();
    this.follow.position.lerp(_head, 1 - Math.exp(-dt * 6));
    let dy = yaw - this.follow.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    if (Math.abs(dy) > 0.43 || this.followTurning) {
      this.followTurning = Math.abs(dy) > 0.03;
      this.follow.rotation.y += dy * (1 - Math.exp(-dt * 5));
    }
    this.subs.mesh.visible = this.subVisible;
    if (this.toastTime > 0) {
      this.toastTime -= dt;
      this.toastStrip.mesh.visible = true;
      if (this.toastTime <= 0) this.toastStrip.mesh.visible = false;
    } else this.toastStrip.mesh.visible = false;

    this.updateWrist();

    // Index-finger poking on panels (both hands, and controller virtual fingertips).
    for (const it of this.app.interaction.interactors) {
      if (!it.active || !it.pokeTip || it.type === 'mouse' || it.held) {
        it._nearPanel = false;
        continue;
      }
      // Do not poke the wrist menu with the hand that wears it.
      const nearMain = this.main.group.visible && this.main.poke(it.id + 'm', it.pokeTip, dt);
      const wristOwner = this.wristSlot?.interactor === it;
      const nearWrist = !wristOwner && this.wrist.group.visible && this.wrist.poke(it.id + 'w', it.pokeTip, dt);
      it._nearPanel = nearMain || nearWrist;
    }
    // Clear hover highlight when nothing points at a panel.
    for (const p of [this.main, this.wrist]) {
      const pointed = [...this.app.interaction.interactors].some((it) => it._nearPanel || it.rayHit?.hit?.object === p.mesh);
      if (!pointed && p.hoverId) p.setHover(null);
    }
  }

  updateWrist() {
    const app = this.app;
    const nonDominant = app.flow.state.dominant === 'right' ? 'left' : 'right';
    const slot = app.xrInput.slotFor(nonDominant);
    this.wristSlot = slot;
    if (!slot) {
      this.wrist.group.visible = false;
      return;
    }
    const e = app.engine;
    e.getHead(_head);
    let show = false;
    if (slot.type === 'hand') {
      const wrist = slot.hand.joints?.wrist;
      const mid = slot.hand.joints?.['middle-finger-metacarpal'];
      if (wrist && wrist.visible !== false && mid) {
        wrist.getWorldPosition(_v);
        wrist.getWorldQuaternion(_q);
        _n.set(0, -1, 0).applyQuaternion(_q); // palm normal
        const toHead = _head.clone().sub(_v).normalize();
        show = _n.dot(toHead) > 0.55;
        if (show) {
          const fingers = mid.getWorldPosition(new THREE.Vector3()).sub(_v);
          this.wrist.group.position.copy(_v).addScaledVector(_n, 0.07).addScaledVector(fingers, 0.6);
          this.wrist.group.position.y += 0.1;
        }
      }
    } else if (slot.source) {
      slot.grip.getWorldPosition(_v);
      slot.grip.getWorldQuaternion(_q);
      // Palm normal for a controller hand: opposite of the back of the hand (+X right, -X left).
      _n.set(slot.handedness === 'left' ? 1 : -1, 0, 0).applyQuaternion(_q);
      const toHead = _head.clone().sub(_v).normalize();
      show = _n.dot(toHead) > 0.35;
      if (show) {
        this.wrist.group.position.copy(_v).addScaledVector(_n, 0.06);
        this.wrist.group.position.y += 0.16;
      }
    }
    // Hysteresis-free but smooth: fade in place, always facing the head.
    this.wrist.group.visible = show;
    if (show) this.faceHead(this.wrist.group, 0.2);
  }
}
