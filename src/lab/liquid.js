// Liquids that behave like liquids.
//  - LiquidBody: liquid inside an upright cylindrical container. Its surface stays LEVEL in world space when
//    the container tilts (a world-space clipping plane cuts the liquid volume; an elliptical surface disc caps
//    it). The surface sloshes slightly when the container moves. Volume (mL) is the single source of truth.
//  - LiquidStream: a smooth, continuous, gently rippling stream (not a rigid line, not separate drops) that
//    follows a curved path from the source mouth into the target.
//  - Ripple: a small expanding ring where liquid lands.
// Cheap enough for Meta Quest 3: a few hundred vertices, no extra render passes.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const _axis = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _horiz = new THREE.Vector3();
const _side = new THREE.Vector3();

/** Fresnel-style edge opacity: thin glass and liquid look solid at grazing angles, clear face-on. */
export function addFresnel(material, strength = 0.55, max = 0.92) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      float fresnelEdge = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
      diffuseColor.a = clamp(diffuseColor.a + fresnelEdge * ${strength.toFixed(3)}, 0.0, ${max.toFixed(3)});`
    );
  };
  material.customProgramCacheKey = () => `fresnel-${strength}-${max}`;
  return material;
}

export class LiquidBody {
  /**
   * @param {THREE.Object3D} container  container root (liquid is added as a child)
   * @param {object} o  radius, height (of the cylindrical part), baseY (inner bottom), capacityMl, color, opacity
   */
  constructor(container, { radius, height, baseY = 0.002, capacityMl, color, opacity = 0.85 }) {
    this.container = container;
    this.radius = radius;
    this.height = height;
    this.baseY = baseY;
    this.capacityMl = capacityMl;
    this.plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    this.material = addFresnel(
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.12,
        metalness: 0,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        clippingPlanes: [this.plane],
        envMapIntensity: 1.1,
      }),
      0.25,
      0.97
    );
    this.body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 28, 1, false), this.material);
    this.body.position.y = baseY + height / 2;
    this.surfaceMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      opacity: Math.min(1, opacity + 0.08),
      depthWrite: false,
      envMapIntensity: 1.5,
    });
    this.surface = new THREE.Mesh(new THREE.CircleGeometry(1, 36), this.surfaceMat);
    for (const m of [this.body, this.surface]) {
      m.userData.noHighlight = true;
      m.userData.noShadow = true;
      m.userData.noRaycast = true;
      m.renderOrder = 5;
      container.add(m);
    }
    this.volume = 0;
    // Slosh spring (surface tilt from container acceleration).
    this.slosh = new THREE.Vector2();
    this.sloshVel = new THREE.Vector2();
    this.prevPos = new THREE.Vector3();
    this.prevVel = new THREE.Vector3();
    this.levelPoint = new THREE.Vector3();
  }

  setColor(hex, opacity) {
    this.material.color.setHex(hex);
    this.surfaceMat.color.setHex(hex).offsetHSL(0, 0, 0.05);
    if (opacity !== undefined) {
      this.material.opacity = opacity;
      this.surfaceMat.opacity = Math.min(1, opacity + 0.08);
    }
  }

  get fraction() {
    return THREE.MathUtils.clamp(this.volume / this.capacityMl, 0, 1);
  }

  /** Tilt of the container from vertical, in degrees. */
  tiltDeg() {
    this.container.getWorldQuaternion(_q);
    _axis.copy(UP).applyQuaternion(_q);
    return THREE.MathUtils.radToDeg(_axis.angleTo(UP));
  }

  /**
   * Tilt (degrees) at which the liquid first reaches the mouth. A full container pours early,
   * a nearly empty one must be tipped much further (as in real life).
   */
  pourThresholdDeg() {
    return THREE.MathUtils.lerp(100, 42, Math.min(1, this.fraction / 0.8));
  }

  update(volumeMl, dt) {
    this.volume = Math.max(0, volumeMl);
    const f = this.fraction;
    const show = f > 0.001;
    this.body.visible = this.surface.visible = show;
    if (!show) return;
    this.container.updateWorldMatrix(true, false);
    this.container.matrixWorld.decompose(_p, _q, _s);
    _axis.copy(UP).applyQuaternion(_q);
    // Point on the container axis at the liquid fraction: a good approximation of the level for
    // a cylinder, exact when upright.
    const bottom = this.container.localToWorld(new THREE.Vector3(0, this.baseY, 0));
    this.levelPoint.copy(bottom).addScaledVector(_axis, f * this.height);

    // Slosh: a damped spring driven by the container's horizontal acceleration.
    if (dt > 0) {
      const vel = _p.clone().sub(this.prevPos).divideScalar(dt);
      const acc = vel.clone().sub(this.prevVel).divideScalar(dt);
      this.prevVel.copy(vel);
      const k = 60;
      const c = 7;
      this.sloshVel.x += (-k * this.slosh.x - c * this.sloshVel.x - acc.x * 0.6) * dt;
      this.sloshVel.y += (-k * this.slosh.y - c * this.sloshVel.y - acc.z * 0.6) * dt;
      this.slosh.addScaledVector(this.sloshVel, dt);
      this.slosh.clampLength(0, 0.25);
    }
    this.prevPos.copy(_p);

    // Clipping plane: keep everything below the (slightly sloshing) level.
    const n = new THREE.Vector3(this.slosh.x, 1, this.slosh.y).normalize();
    this.plane.normal.copy(n).negate();
    this.plane.constant = n.dot(this.levelPoint);

    // Surface disc: a horizontal slice of a tilted cylinder is an ellipse (R by R / cos θ).
    const cos = Math.max(0.3, Math.abs(_axis.dot(UP)));
    _horiz.set(_axis.x, 0, _axis.z);
    const hl = _horiz.length();
    if (hl > 1e-4) _horiz.divideScalar(hl);
    else _horiz.set(1, 0, 0);
    _side.crossVectors(UP, _horiz).normalize();
    // Build world rotation: disc normal (local +Z) → n, local X → horizontal tilt direction.
    const xAxis = _horiz.clone().sub(n.clone().multiplyScalar(_horiz.dot(n))).normalize();
    const yAxis = new THREE.Vector3().crossVectors(n, xAxis);
    _m.makeBasis(xAxis, yAxis, n);
    _q2.setFromRotationMatrix(_m);
    // Convert world transform → container-local
    const parentInv = _q.clone().invert();
    this.surface.quaternion.copy(parentInv.multiply(_q2));
    this.surface.position.copy(this.container.worldToLocal(this.levelPoint.clone()));
    const sx = (this.radius * 0.985) / cos;
    this.surface.scale.set(Math.min(sx, this.radius * 3), this.radius * 0.985, 1);
    // Container scale is 1 in this project; disc scale is in metres.
  }

  /** World position of the liquid surface centre (where poured liquid lands). */
  getSurface(out = new THREE.Vector3()) {
    return out.copy(this.levelPoint);
  }
}

// ------------------------------------------------------------------ stream
function streamTexture() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 128;
  const x = c.getContext('2d');
  for (let y = 0; y < 128; y++) {
    const v = 200 + 55 * Math.sin((y / 128) * Math.PI * 6) * Math.sin((y / 128) * Math.PI * 2 + 1);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(0, y, 32, 1);
  }
  // soft highlight band
  const g = x.createLinearGradient(0, 0, 32, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.5, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class LiquidStream {
  constructor(scene, { segments = 24, radial = 8 } = {}) {
    this.N = segments;
    this.R = radial;
    const verts = (this.N + 1) * (this.R + 1);
    this.pos = new Float32Array(verts * 3);
    this.nrm = new Float32Array(verts * 3);
    const uv = new Float32Array(verts * 2);
    const idx = [];
    for (let i = 0; i <= this.N; i++) {
      for (let j = 0; j <= this.R; j++) {
        uv[(i * (this.R + 1) + j) * 2] = j / this.R;
        uv[(i * (this.R + 1) + j) * 2 + 1] = i / this.N;
        if (i < this.N && j < this.R) {
          const a = i * (this.R + 1) + j;
          const b = a + this.R + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.tex = streamTexture();
    this.tex.repeat.set(1, 3);
    this.material = new THREE.MeshStandardMaterial({
      color: 0x1f74d6,
      map: this.tex,
      roughness: 0.08,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.4,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
    this.mesh.userData.noRaycast = true;
    scene.add(this.mesh);
    this.amount = 0; // smoothed 0..1 flow (stream thins in/out instead of popping)
    this.ripple = new Ripple(scene);
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._c = new THREE.Vector3();
  }

  /**
   * @param start  world mouth position
   * @param end    world landing point (target liquid surface)
   * @param outDir horizontal direction the container is tipped toward
   * @param flow   0..1 (0 = stop)
   */
  update(dt, time, { start, end, outDir, flow, color, opacity = 0.88, baseRadius = 0.0019 }) {
    this.amount += ((flow > 0 ? flow : 0) - this.amount) * (1 - Math.exp(-dt * 10));
    if (this.amount < 0.02 || !start || !end) {
      this.mesh.visible = false;
      this.ripple.update(dt, null);
      return;
    }
    this.mesh.visible = true;
    if (color !== undefined) this.material.color.setHex(color);
    this.material.opacity = opacity;
    this.tex.offset.y -= dt * 2.6; // flowing texture
    // Quadratic Bézier: leaves the mouth along the tip direction, falls into the target.
    const d = start.distanceTo(end);
    const ctrl = this._c.copy(start).addScaledVector(outDir, Math.min(0.04, d * 0.35));
    ctrl.y = Math.max(start.y, end.y) + 0.004;
    const r0 = baseRadius * (0.55 + 0.45 * this.amount);
    let k = 0;
    const frame = new THREE.Vector3();
    const tang = new THREE.Vector3();
    const nrmA = new THREE.Vector3();
    const nrmB = new THREE.Vector3();
    for (let i = 0; i <= this.N; i++) {
      const tt = i / this.N;
      const it = 1 - tt;
      // point
      this._a.set(0, 0, 0).addScaledVector(start, it * it).addScaledVector(ctrl, 2 * it * tt).addScaledVector(end, tt * tt);
      // tangent
      tang.set(0, 0, 0).addScaledVector(ctrl.clone().sub(start), 2 * it).addScaledVector(end.clone().sub(ctrl), 2 * tt).normalize();
      frame.copy(Math.abs(tang.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP);
      nrmA.crossVectors(tang, frame).normalize();
      nrmB.crossVectors(tang, nrmA).normalize();
      // falling liquid accelerates and thins; small travelling ripples keep it alive
      const ripple = 1 + 0.09 * Math.sin(tt * 40 - time * 28) * this.amount;
      const r = r0 * (1 - 0.38 * tt) * ripple;
      for (let j = 0; j <= this.R; j++) {
        const a = (j / this.R) * Math.PI * 2;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
        const nx = nrmA.x * cx + nrmB.x * cy;
        const ny = nrmA.y * cx + nrmB.y * cy;
        const nz = nrmA.z * cx + nrmB.z * cy;
        this.pos[k * 3] = this._a.x + nx * r;
        this.pos[k * 3 + 1] = this._a.y + ny * r;
        this.pos[k * 3 + 2] = this._a.z + nz * r;
        this.nrm[k * 3] = nx;
        this.nrm[k * 3 + 1] = ny;
        this.nrm[k * 3 + 2] = nz;
        k++;
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
    g.computeBoundingSphere();
    this.ripple.update(dt, end, color, this.amount);
  }

  hide() {
    this.amount = 0;
    this.mesh.visible = false;
    this.ripple.update(0, null);
  }
}

/** Expanding ring where liquid lands on the target surface. */
export class Ripple {
  constructor(scene) {
    this.mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 1, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false })
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.visible = false;
    this.mesh.renderOrder = 9;
    this.mesh.userData.noRaycast = true;
    scene.add(this.mesh);
    this.t = 0;
  }

  update(dt, at, color, amount = 1) {
    if (!at) {
      this.mesh.visible = false;
      return;
    }
    this.t = (this.t + dt * 2.2) % 1;
    this.mesh.visible = true;
    this.mesh.position.copy(at).y += 0.0008;
    const s = 0.0025 + this.t * 0.005;
    this.mesh.scale.set(s, s, s);
    this.mesh.material.opacity = (1 - this.t) * 0.45 * amount;
    if (color !== undefined) this.mesh.material.color.setHex(color).lerp(new THREE.Color(0xffffff), 0.6);
  }
}

/** A single falling drop (pooled by the pipette system). */
export class Drop {
  constructor(scene) {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.0021, 12, 10),
      addFresnel(new THREE.MeshStandardMaterial({ color: 0x1f74d6, roughness: 0.05, transparent: true, opacity: 0.85, depthWrite: false }), 0.3)
    );
    this.mesh.scale.set(1, 1.35, 1);
    this.mesh.visible = false;
    this.mesh.renderOrder = 8;
    this.mesh.userData.noRaycast = true;
    scene.add(this.mesh);
    this.active = false;
    this.vel = new THREE.Vector3();
  }
}
