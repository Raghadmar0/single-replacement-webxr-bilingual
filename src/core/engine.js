// Renderer, scene, camera rig and frame loop.
import * as THREE from 'three';
import { QualityManager } from './quality.js';

export class Engine {
  constructor(container) {
    this.container = container;
    this.updaters = [];
    this.clock = new THREE.Clock();

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true; // liquids stay level when containers tilt
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local-floor');
    // Quest 3: fixed foveation saves fill-rate on the periphery.
    renderer.xr.setFoveation(0.6);
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x6a7886);
    scene.fog = new THREE.Fog(0x6a7886, 14, 34);
    this.scene = scene;

    // Player rig: moving the rig = teleporting. XR camera, controllers and hands live inside it.
    this.rig = new THREE.Group();
    this.rig.name = 'playerRig';
    scene.add(this.rig);

    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.02, 60);
    this.camera.position.set(0, 1.6, 0);
    this.rig.add(this.camera);

    window.addEventListener('resize', () => this.resize());
    this.quality = new QualityManager(this);
    this._last = performance.now();
    renderer.setAnimationLoop((t, frame) => this.tick(t, frame));
  }

  get isXR() {
    return this.renderer.xr.isPresenting;
  }

  /** World-space head position and yaw (works for desktop and XR). */
  getHead(outPos = new THREE.Vector3()) {
    const cam = this.isXR ? this.renderer.xr.getCamera() : this.camera;
    cam.getWorldPosition(outPos);
    return outPos;
  }

  getHeadQuaternion(out = new THREE.Quaternion()) {
    const cam = this.isXR ? this.renderer.xr.getCamera() : this.camera;
    cam.getWorldQuaternion(out);
    return out;
  }

  getHeadYaw() {
    const q = this.getHeadQuaternion();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    return Math.atan2(-dir.x, -dir.z);
  }

  onUpdate(fn) {
    this.updaters.push(fn);
  }

  resize() {
    if (this.isXR) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality?.level.pixelRatio ?? 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  tick(time, frame) {
    const now = performance.now();
    this.quality.update((now - this._last) / 1000);
    this._last = now;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    for (const fn of this.updaters) {
      try {
        fn(dt, time / 1000, frame);
      } catch (err) {
        // One faulty system must not freeze the headset: log once per system.
        if (!fn.__failed) {
          console.error('Update error:', err);
          fn.__failed = true;
        }
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
