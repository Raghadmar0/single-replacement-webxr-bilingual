// Adaptive graphics quality so the lab never feels frozen on weak GPUs or software rendering.
// Desktop/mobile: watches the real frame rate and steps quality down (resolution, then shadows)
// until it is smooth. If the browser is using a software renderer (no GPU), starts at the lowest level.
// In VR the headset compositor handles resolution; we keep shadows only on capable levels.
import * as THREE from 'three';

export const LEVELS = [
  { id: 'high', pixelRatio: 1.5, shadows: true },
  { id: 'medium', pixelRatio: 1.0, shadows: true },
  { id: 'low', pixelRatio: 0.75, shadows: false },
  { id: 'minimal', pixelRatio: 0.5, shadows: false },
];

export function detectSoftwareRenderer(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return { software: /swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(String(name)), name: String(name) };
  } catch {
    return { software: false, name: 'unknown' };
  }
}

export class QualityManager {
  constructor(engine) {
    this.engine = engine;
    this.mode = 'auto'; // auto | high | medium | low | minimal
    const info = detectSoftwareRenderer(engine.renderer);
    this.gpuName = info.name;
    this.software = info.software;
    this.index = info.software ? 3 : 0;
    this.frames = 0;
    this.time = 0;
    this.settle = 1.5; // ignore the first frames (shader compiles, texture uploads)
    this.listeners = [];
    this.apply();
  }

  get level() {
    return LEVELS[this.index];
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  setMode(mode) {
    this.mode = mode;
    if (mode !== 'auto') this.index = LEVELS.findIndex((l) => l.id === mode);
    else this.index = this.software ? 3 : Math.min(this.index, 1);
    this.settle = 1.5;
    this.apply();
  }

  cycleMode() {
    const order = ['auto', 'high', 'medium', 'low', 'minimal'];
    this.setMode(order[(order.indexOf(this.mode) + 1) % order.length]);
  }

  apply() {
    const { renderer, scene } = this.engine;
    const lvl = this.level;
    if (!this.engine.isXR) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lvl.pixelRatio));
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
    if (renderer.shadowMap.enabled !== lvl.shadows) {
      renderer.shadowMap.enabled = lvl.shadows;
      // Materials must recompile when shadows are switched.
      scene.traverse((o) => {
        if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true;
      });
    }
    this.listeners.forEach((fn) => fn(lvl));
  }

  /** Called every frame with the real elapsed time (not clamped). */
  update(realDt) {
    if (this.mode !== 'auto' || this.engine.isXR || document.hidden) return;
    if (this.settle > 0) {
      this.settle -= realDt;
      return;
    }
    this.frames++;
    this.time += realDt;
    if (this.time < 2) return;
    const fps = this.frames / this.time;
    this.frames = 0;
    this.time = 0;
    if (fps < 28 && this.index < LEVELS.length - 1) {
      this.index++;
      this.settle = 1.0;
      this.apply();
    }
    this.lastFps = Math.round(fps);
  }
}
