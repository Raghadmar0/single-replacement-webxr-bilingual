// Small procedural textures (no external image downloads, fast on Quest).
import * as THREE from 'three';

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function toTexture(c, { repeat = [1, 1], srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  return t;
}

/** Dark epoxy-resin bench top with faint speckle. */
export function benchTopTexture() {
  const c = canvas(512);
  const x = c.getContext('2d');
  x.fillStyle = '#4a545f';
  x.fillRect(0, 0, 512, 512);
  const r = seeded(7);
  for (let i = 0; i < 2600; i++) {
    const v = 70 + r() * 30;
    x.fillStyle = `rgba(${v},${v + 6},${v + 12},${0.25 + r() * 0.35})`;
    x.fillRect(r() * 512, r() * 512, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  return toTexture(c, { repeat: [3, 1] });
}

/** Dark vinyl floor tiles with subtle seams. */
export function floorTexture() {
  const c = canvas(512);
  const x = c.getContext('2d');
  const r = seeded(11);
  const n = 4;
  const s = 512 / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 112 + r() * 10;
      x.fillStyle = `rgb(${v - 6},${v},${v + 8})`;
      x.fillRect(i * s, j * s, s, s);
    }
  }
  for (let i = 0; i < 1800; i++) {
    const v = 130 + r() * 30;
    x.fillStyle = `rgba(${v},${v},${v + 10},0.12)`;
    x.fillRect(r() * 512, r() * 512, 2, 2);
  }
  x.strokeStyle = 'rgba(70,78,88,0.9)';
  x.lineWidth = 2;
  for (let i = 0; i <= n; i++) {
    x.beginPath();
    x.moveTo(i * s, 0);
    x.lineTo(i * s, 512);
    x.moveTo(0, i * s);
    x.lineTo(512, i * s);
    x.stroke();
  }
  return toTexture(c, { repeat: [4, 4] });
}

/** Wall panels: charcoal blue-gray with panel joints. */
export function wallTexture() {
  const c = canvas(512);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#7d8b99');
  g.addColorStop(1, '#6f7d8b');
  x.fillStyle = g;
  x.fillRect(0, 0, 512, 512);
  x.strokeStyle = 'rgba(80,90,102,0.6)';
  x.lineWidth = 3;
  x.strokeRect(1, 1, 510, 510);
  return toTexture(c, { repeat: [6, 1] });
}

/** Soft radial blob used as a cheap contact shadow (fake ambient occlusion). */
let shadowTex = null;
export function contactShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = canvas(128);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(20,26,34,0.5)');
  g.addColorStop(0.5, 'rgba(20,26,34,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

export function contactShadow(w, d, opacity = 0.6) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 1;
  m.userData.noRaycast = true;
  return m;
}

/** Noise texture used to grow the copper coating patchily (alphaTest reveal). */
export function growthNoiseTexture() {
  const c = canvas(256);
  const x = c.getContext('2d');
  const img = x.createImageData(256, 256);
  const r = seeded(23);
  // Value noise from a few octaves of random blobs.
  const field = new Float32Array(256 * 256);
  for (let o = 0; o < 4; o++) {
    const cells = 4 << o;
    const grid = [];
    for (let i = 0; i <= cells; i++) {
      grid.push([]);
      for (let j = 0; j <= cells; j++) grid[i].push(r());
    }
    // make it tile horizontally
    for (let j = 0; j <= cells; j++) grid[cells][j] = grid[0][j];
    for (let y = 0; y < 256; y++) {
      for (let xx = 0; xx < 256; xx++) {
        const gx = (xx / 256) * cells;
        const gy = (y / 256) * cells;
        const i0 = Math.floor(gx);
        const j0 = Math.floor(gy);
        const fx = gx - i0;
        const fy = gy - j0;
        const sx = fx * fx * (3 - 2 * fx);
        const sy = fy * fy * (3 - 2 * fy);
        const a = grid[i0][j0] * (1 - sx) + grid[i0 + 1][j0] * sx;
        const b = grid[i0][j0 + 1] * (1 - sx) + grid[i0 + 1][j0 + 1] * sx;
        field[y * 256 + xx] += (a * (1 - sy) + b * sy) / (1 << o);
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    // Bias so coating starts near the bottom (v small) — deposit grows from the solution.
    const v = Math.min(255, Math.max(0, (field[i] / 1.875) * 255));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Rough copper deposit colour texture. */
export function copperDepositTexture() {
  const c = canvas(128);
  const x = c.getContext('2d');
  x.fillStyle = '#a24a22';
  x.fillRect(0, 0, 128, 128);
  const r = seeded(31);
  for (let i = 0; i < 900; i++) {
    const t = r();
    x.fillStyle = t > 0.6 ? '#c8693a' : t > 0.3 ? '#7d3518' : '#b25a2c';
    x.beginPath();
    x.arc(r() * 128, r() * 128, 0.6 + r() * 1.8, 0, Math.PI * 2);
    x.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Brushed-metal-ish texture for the nail and stainless parts. */
export function brushedTexture(base = '#9aa1a7') {
  const c = canvas(128);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, 128, 128);
  const r = seeded(5);
  for (let i = 0; i < 260; i++) {
    const v = r() > 0.5 ? 255 : 0;
    x.fillStyle = `rgba(${v},${v},${v},0.05)`;
    x.fillRect(0, r() * 128, 128, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
