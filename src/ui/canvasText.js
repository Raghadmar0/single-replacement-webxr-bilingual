// Canvas-to-texture helpers for crisp text in 3D (panels, labels, posters), with RTL support.
// Chromium shapes Arabic correctly in canvas fillText when ctx.direction = 'rtl' and an Arabic font is present.
import * as THREE from 'three';
import { isRTL } from '../i18n/index.js';

// Latin glyphs come from the first fonts; Arabic glyphs fall through to Noto Sans Arabic
// (loaded from Google Fonts, with system Arabic fonts as offline fallback).
export const FONT =
  '"Inter","Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans Arabic","Noto Naskh Arabic",Tahoma,"Geeza Pro","Noto Sans",sans-serif';

const registry = new Set();

/** A canvas texture whose `draw(ctx, w, h)` is re-run whenever the language changes. */
export function makeTextTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, w);
  c.height = Math.max(2, h);
  const x = c.getContext('2d');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  const entry = {
    redraw() {
      x.save();
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, c.width, c.height);
      x.direction = isRTL() ? 'rtl' : 'ltr';
      draw(x, c.width, c.height);
      x.restore();
      t.needsUpdate = true;
    },
  };
  entry.redraw();
  registry.add(entry);
  return t;
}

/** Re-render every registered text texture (language switch, web font loaded). */
export function redrawAllTextures() {
  for (const e of registry) e.redraw();
}

/** Wait for the Arabic web font so canvas text is shaped with it (no-op offline). */
export async function loadFonts() {
  if (!document.fonts?.load) return;
  try {
    await Promise.race([
      Promise.all(['400', '500', '600', '700'].map((w) => document.fonts.load(`${w} 32px "Noto Sans Arabic"`, 'عربي'))),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  } catch {
    /* offline: system Arabic fonts are used */
  }
}

/**
 * Wrap text into lines that fit maxWidth (canvas font must be set).
 * Text inside bidi isolates (LRI … PDI, used around formulas) is never split across lines.
 */
export function wrapLines(x, text, maxWidth) {
  const tokens = [];
  let buf = '';
  let depth = 0;
  for (const ch of String(text)) {
    if (ch === '⁦' || ch === '⁧' || ch === '⁨') depth++;
    if (ch === '⁩') depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) {
      if (buf) tokens.push(buf);
      buf = '';
    } else buf += ch;
  }
  if (buf) tokens.push(buf);
  const lines = [];
  let cur = '';
  for (const w of tokens) {
    const test = cur ? `${cur} ${w}` : w;
    if (x.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

export function roundRect(x, px, py, w, h, r) {
  x.beginPath();
  x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r);
  x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r);
  x.arcTo(px, py, px + w, py, r);
  x.closePath();
}

/**
 * Small floating info label (name / formula / detail). Billboarded by the caller.
 * userData.setLines(lines) redraws it in the current reading direction.
 */
export function createInfoLabel(widthM = 0.2) {
  const pxPerM = 2200;
  const W = Math.round(widthM * pxPerM);
  const H = Math.round(W * 0.42);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(widthM, widthM * 0.42),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: true, toneMapped: false })
  );
  mesh.renderOrder = 20;
  mesh.userData.noRaycast = true;
  let last = '';
  mesh.userData.setLines = (lines) => {
    const rtl = isRTL();
    const key = JSON.stringify(lines) + rtl;
    if (key === last) return;
    last = key;
    x.clearRect(0, 0, W, H);
    x.fillStyle = 'rgba(14,22,32,0.92)';
    roundRect(x, 2, 2, W - 4, H - 4, H * 0.12);
    x.fill();
    x.strokeStyle = 'rgba(95,183,180,0.55)';
    x.lineWidth = 3;
    x.stroke();
    x.direction = rtl ? 'rtl' : 'ltr';
    x.textAlign = rtl ? 'right' : 'left';
    x.textBaseline = 'middle';
    const pad = W * 0.06;
    const n = lines.length;
    lines.forEach((l, i) => {
      const y = H * ((i + 0.6) / (n + 0.2));
      x.font = `${i === 0 ? 700 : 500} ${H * (i === 0 ? 0.2 : 0.155)}px ${FONT}`;
      x.fillStyle = i === 0 ? '#e6f2f6' : i === 1 ? '#8fd6cf' : '#a9b9c6';
      let tt = l;
      while (x.measureText(tt).width > W - pad * 2 && tt.length > 4) tt = tt.slice(0, -2);
      if (tt !== l) tt = tt.slice(0, -1) + '…';
      x.fillText(tt, rtl ? W - pad : pad, y);
    });
    tex.needsUpdate = true;
  };
  mesh.userData.invalidate = () => (last = '');
  return mesh;
}

/** fillText that shrinks the current font until the text fits maxWidth (long Arabic/English labels). */
export function fillFit(x, text, px, py, maxWidth) {
  const base = x.font;
  const m = base.match(/(\d+(?:\.\d+)?)px/);
  if (m) {
    let size = parseFloat(m[1]);
    while (x.measureText(text).width > maxWidth && size > 6) {
      size *= 0.92;
      x.font = base.replace(m[0], `${size.toFixed(1)}px`);
    }
  }
  x.fillText(text, px, py);
  x.font = base;
}
