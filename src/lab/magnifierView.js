// Live close-up in the magnifying glass: a second, narrow-angle camera behind the lens renders
// into a small texture shown on the lens. Only runs while the magnifier is held (cheap otherwise).
import * as THREE from 'three';

const _lens = new THREE.Vector3();
const _head = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _toTube = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class MagnifierView {
  constructor(app) {
    this.app = app;
    this.mag = app.equipment.magnifier;
    this.rt = new THREE.WebGLRenderTarget(384, 384, { samples: 0 });
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.cam = new THREE.PerspectiveCamera(13, 1, 0.01, 6); // narrow FOV ≈ 4× magnification
    this.lookTime = 0;
    this.active = false;
  }

  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    const m = this.mag.lensMat;
    m.map = on ? this.rt.texture : null;
    m.color.setHex(on ? 0xffffff : 0xcfe3ee);
    m.opacity = on ? 1 : 0.35;
    m.transparent = !on;
    m.needsUpdate = true;
  }

  update(dt) {
    const { engine, flow } = this.app;
    const held = this.mag.state === 'held';
    this.setActive(held);
    if (!held) {
      this.lookTime = 0;
      return;
    }
    this.mag.getLensCenter(_lens);
    engine.getHead(_head);
    _dir.subVectors(_lens, _head).normalize();
    this.cam.position.copy(_lens).addScaledVector(_dir, 0.01);
    _up.set(0, 1, 0).applyQuaternion(this.mag.root.getWorldQuaternion(_q));
    // Keep the image upright relative to the lens handle direction, but never upside down.
    if (_up.y < 0.2) _up.set(0, 1, 0);
    this.cam.up.copy(_up);
    this.cam.lookAt(_lens.clone().add(_dir));
    this.cam.updateMatrixWorld();

    const r = engine.renderer;
    const xr = r.xr.enabled;
    const prevTarget = r.getRenderTarget();
    this.mag.root.visible = false;
    r.xr.enabled = false; // render-to-texture must not use the headset cameras
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(engine.scene, this.cam);
    r.setRenderTarget(prevTarget);
    r.xr.enabled = xr;
    this.mag.root.visible = true;

    // Task check: lens close to the test tube and roughly between the eyes and the tube.
    const tube = flow.tube;
    if (flow.step.id === 'magnify' && tube.insert) {
      tube.getCenter(_toTube).sub(_lens);
      const dist = _toTube.length();
      const aligned = _toTube.normalize().dot(_dir) > 0.8;
      if (dist < 0.3 && aligned) {
        this.lookTime += dt;
        if (this.lookTime > 0.6) flow.onMagnified();
      } else this.lookTime = Math.max(0, this.lookTime - dt);
    }
  }
}
