// Dark, minimal floating panels for VR, rendered from the same view specs as the desktop HUD.
// Pressable by controller ray, hand ray (pinch) or by poking with the index fingertip.
import * as THREE from 'three';
import { FONT, roundRect, wrapLines } from './canvasText.js';
import { drawIcon } from './icons.js';
import { isRTL, t as tr } from '../i18n/index.js';

const C = {
  bg: 'rgba(13,20,30,0.95)',
  border: '#2a3a4a',
  text: '#dce6ee',
  muted: '#8ea2b3',
  teal: '#5cc6bd',
  btn: '#172230',
  btnBorder: '#2c3c4d',
  btnHover: '#1e2e3d',
  primary: '#2b7e79',
  primaryHover: '#33928c',
  selected: '#173634',
  correct: '#173a2b',
  correctBorder: '#4fbf86',
  wrong: '#3a2020',
  wrongBorder: '#c56b5f',
  formulaBg: '#101d29',
  warn: '#e0b25c',
  ok: '#6fd39f',
};

export class Panel3D {
  constructor({ widthM = 0.6, pxPerM = 1600, name = 'panel', compact = false } = {}) {
    this.widthM = widthM;
    this.pxPerM = pxPerM;
    this.compact = compact;
    this.group = new THREE.Group();
    this.group.name = name;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.texture = null;
    this.material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.FrontSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.material);
    this.mesh.renderOrder = 30;
    this.mesh.userData.panel = this;
    this.group.add(this.mesh);
    this.rects = [];
    this.hoverId = null;
    this.spec = null;
    this.onAction = null;
    this.pokeState = new Map();
    this.cooldown = 0;
  }

  // ------------------------------------------------------------------ layout + draw
  render(spec) {
    this.spec = spec;
    const W = Math.round(this.widthM * this.pxPerM);
    const s = this.compact ? 0.82 : 1;
    // Pass 1: measure height with a scratch context
    const H = this.layout(spec, W, s, true);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
      this.texture?.dispose();
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.texture.anisotropy = 4;
      this.material.map = this.texture;
      this.material.needsUpdate = true;
    }
    this.layout(spec, W, s, false);
    this.texture.needsUpdate = true;
    const hM = H / this.pxPerM;
    this.mesh.scale.set(this.widthM, hM, 1);
    this.mesh.position.y = -hM / 2; // anchor = top centre
    this.heightM = hM;
  }

  layout(spec, W, s, dry) {
    const x = this.ctx;
    const pad = Math.round(36 * s);
    const inner = W - pad * 2;
    const rtl = isRTL();
    this.rtl = rtl;
    x.direction = rtl ? 'rtl' : 'ltr';
    // Start edge of the reading direction (left for English, right for Arabic).
    const startX = rtl ? W - pad : pad;
    const startAlign = rtl ? 'right' : 'left';
    let y = pad;
    const rects = [];
    if (!dry) {
      x.clearRect(0, 0, W, this.canvas.height);
      x.fillStyle = C.bg;
      roundRect(x, 2, 2, W - 4, this.canvas.height - 4, 28 * s);
      x.fill();
      x.strokeStyle = C.border;
      x.lineWidth = 3;
      x.stroke();
    }
    const text = (str, size, color, weight = 500, lh = 1.32, align = 'left') => {
      x.font = `${weight} ${size}px ${FONT}`;
      const lines = wrapLines(x, str, inner);
      if (!dry) {
        x.fillStyle = color;
        x.textBaseline = 'top';
        x.textAlign = align === 'center' ? 'center' : startAlign;
        lines.forEach((l, i) => x.fillText(l, align === 'center' ? W / 2 : startX, y + i * size * lh));
      }
      y += lines.length * size * lh;
    };

    if (spec.headline) {
      // Experiment title + equation, small and quiet, always at the top of the guide panel.
      const size = Math.round(18 * s);
      if (!dry) {
        x.font = `600 ${size}px ${FONT}`;
        x.fillStyle = '#9fb3c4';
        x.textBaseline = 'top';
        x.textAlign = startAlign;
        let txt = spec.headline;
        while (x.measureText(txt).width > inner && txt.length > 8) txt = txt.slice(0, -2);
        x.fillText(txt, startX, y);
        x.fillStyle = '#223142';
        x.fillRect(pad, y + size + 9 * s, inner, 2);
      }
      y += size + 20 * s;
    }
    // Header row: eyebrow + close button
    if (spec.eyebrow || spec.closable) {
      const size = Math.round(21 * s);
      if (spec.eyebrow) {
        x.font = `600 ${size}px ${FONT}`;
        if (!dry) {
          x.fillStyle = C.teal;
          x.textBaseline = 'top';
          x.textAlign = startAlign;
          x.fillText(rtl ? spec.eyebrow : spec.eyebrow.toUpperCase(), startX, y + 4);
        }
      }
      if (spec.closable) {
        const r = { id: spec.closeAction || 'close', x: rtl ? pad : W - pad - 52 * s, y: y - 10 * s, w: 52 * s, h: 52 * s, kind: 'icon', icon: 'close' };
        rects.push(r);
        if (!dry) this.drawButton(r, s);
      }
      y += size + 14 * s;
    }
    if (spec.title) {
      text(spec.title, Math.round(36 * s), C.text, 700, 1.22);
      y += 10 * s;
    }
    if (spec.stages?.length) {
      // Five-stage progress: done (teal), current (gold), upcoming (grey). Mirrored in Arabic.
      const n = spec.stages.length;
      const gap = 8 * s;
      const cw = (inner - gap * (n - 1)) / n;
      const barH = 9 * s;
      const fs = Math.round(17 * s);
      spec.stages.forEach((st, k) => {
        const i = rtl ? n - 1 - k : k;
        const bx = pad + i * (cw + gap);
        if (!dry) {
          x.fillStyle = st.state === 'done' ? C.teal : st.state === 'current' ? '#ffc23d' : '#2a3a4b';
          roundRect(x, bx, y, cw, barH, barH / 2);
          x.fill();
          x.font = `${st.state === 'current' ? 700 : 500} ${fs}px ${FONT}`;
          x.fillStyle = st.state === 'current' ? '#ffe2a0' : st.state === 'done' ? '#a6dcd6' : C.muted;
          x.textAlign = 'center';
          x.textBaseline = 'top';
          let label = st.label;
          while (x.measureText(label).width > cw && label.length > 3) label = label.slice(0, -1);
          x.fillText(label, bx + cw / 2, y + barH + 6 * s);
        }
      });
      y += barH + fs + 22 * s;
    }
    if (spec.meter) {
      const h = 14 * s;
      const fs = Math.round(19 * s);
      if (!dry) {
        x.font = `600 ${fs}px ${FONT}`;
        x.fillStyle = '#ffe2a0';
        x.textAlign = startAlign;
        x.textBaseline = 'top';
        x.fillText(spec.meter.label, startX, y);
      }
      y += fs + 8 * s;
      if (!dry) {
        x.fillStyle = '#1c2a38';
        roundRect(x, pad, y, inner, h, h / 2);
        x.fill();
        const pw = Math.max(h, inner * spec.meter.value);
        const grad = x.createLinearGradient(pad, 0, pad + inner, 0);
        grad.addColorStop(rtl ? 1 : 0, '#2f7fd6');
        grad.addColorStop(rtl ? 0 : 1, '#9fcdb8');
        x.fillStyle = grad;
        roundRect(x, rtl ? W - pad - pw : pad, y, pw, h, h / 2);
        x.fill();
      }
      y += h + 16 * s;
    }
    if (spec.progress !== undefined) {
      const h = 8 * s;
      if (!dry) {
        x.fillStyle = '#1c2a38';
        roundRect(x, pad, y, inner, h, h / 2);
        x.fill();
        x.fillStyle = C.teal;
        const pw = Math.max(h, inner * spec.progress);
        roundRect(x, rtl ? W - pad - pw : pad, y, pw, h, h / 2);
        x.fill();
      }
      y += h + 18 * s;
    }
    for (const p of spec.body || []) {
      text(p, Math.round(26 * s), C.text, 400, 1.38);
      y += 10 * s;
    }
    if (spec.formula) {
      const lines = Array.isArray(spec.formula) ? spec.formula : [spec.formula];
      const size = Math.round(27 * s);
      const h = lines.length * size * 1.4 + 26 * s;
      if (!dry) {
        x.fillStyle = C.formulaBg;
        roundRect(x, pad, y, inner, h, 14 * s);
        x.fill();
        x.strokeStyle = '#25445a';
        x.lineWidth = 2;
        x.stroke();
        x.font = `600 ${size}px ${FONT}`;
        x.fillStyle = '#cfeae6';
        x.direction = 'ltr'; // equations keep scientific left-to-right notation
        x.textAlign = 'center';
        x.textBaseline = 'top';
        lines.forEach((l, i) => x.fillText(l, W / 2, y + 13 * s + i * size * 1.4));
        x.direction = rtl ? 'rtl' : 'ltr';
      }
      y += h + 14 * s;
    }
    if (spec.series) {
      // Compact reactivity series strip with highlighted metals.
      const n = spec.series.length;
      const cw = inner / n;
      const h = 54 * s;
      if (!dry) {
        spec.series.forEach((e, k) => {
          const i = rtl ? n - 1 - k : k; // most reactive first in reading order
          x.fillStyle = e.highlight ? 'rgba(92,198,189,0.28)' : '#152130';
          roundRect(x, pad + i * cw + 2, y, cw - 4, h, 8);
          x.fill();
          x.fillStyle = e.highlight ? '#d9fbf6' : C.muted;
          x.font = `${e.highlight ? 700 : 500} ${Math.round(20 * s)}px ${FONT}`;
          x.textAlign = 'center';
          x.textBaseline = 'middle';
          x.fillText(e.sym, pad + i * cw + cw / 2, y + h / 2);
        });
        x.font = `500 ${Math.round(17 * s)}px ${FONT}`;
        x.fillStyle = C.muted;
        x.textBaseline = 'top';
        const more = tr('ui.moreReactive');
        const less = tr('ui.lessReactive');
        x.textAlign = startAlign;
        x.fillText(rtl ? `▶ ${more}` : `◀ ${more}`, startX, y + h + 6 * s);
        x.textAlign = rtl ? 'left' : 'right';
        x.fillText(rtl ? `${less} ◀` : `${less} ▶`, rtl ? pad : W - pad, y + h + 6 * s);
      }
      y += h + 34 * s;
    }
    if (spec.tasks?.length) {
      const size = Math.round(24 * s);
      for (const t of spec.tasks) {
        if (!dry) {
          const b = size + 4;
          const bx = rtl ? W - pad - b : pad;
          const by = y + 2;
          x.strokeStyle = t.done ? C.ok : C.btnBorder;
          x.lineWidth = 3;
          roundRect(x, bx, by, b, b, 6);
          x.stroke();
          if (t.done) {
            x.fillStyle = 'rgba(111,211,159,0.18)';
            x.fill();
            drawIcon(x, 'check', bx + b / 2, by + b / 2, b * 0.85, C.ok);
          }
          x.font = `500 ${size}px ${FONT}`;
          x.fillStyle = t.done ? C.muted : C.text;
          x.textAlign = startAlign;
          x.textBaseline = 'middle';
          x.fillText(t.label, rtl ? bx - 16 * s : bx + b + 16 * s, by + b / 2);
        }
        y += size + 18 * s;
      }
      y += 6 * s;
    }
    if (spec.prompt) {
      text(spec.prompt, Math.round(26 * s), C.text, 600, 1.32);
      y += 12 * s;
    }
    if (spec.choices?.length) {
      const cols = spec.choiceColumns || 1;
      const gap = 12 * s;
      const cw = (inner - gap * (cols - 1)) / cols;
      const size = Math.round((cols > 1 ? 24 : 25) * s);
      let rowH = 0;
      spec.choices.forEach((c, i) => {
        x.font = `500 ${size}px ${FONT}`;
        const lines = wrapLines(x, c.label, cw - 40 * s - (spec.choiceMode === 'multi' ? 40 * s : 0));
        const h = Math.max(62 * s, lines.length * size * 1.3 + 30 * s);
        const col = rtl ? cols - 1 - (i % cols) : i % cols;
        const r = { primary: c.primary, dir: c.dir, id: c.action, arg: c.arg, x: pad + col * (cw + gap), y, w: cw, h, kind: 'choice', label: c.label, lines, state: c.state, multi: spec.choiceMode === 'multi', disabled: c.disabled, size };
        rects.push(r);
        if (!dry) this.drawButton(r, s);
        rowH = Math.max(rowH, h);
        if (i % cols === cols - 1 || i === spec.choices.length - 1) {
          y += rowH + gap;
          rowH = 0;
        }
      });
      y += 4 * s;
    }
    if (spec.status) {
      const tone = spec.status.tone === 'ok' ? C.ok : spec.status.tone === 'warn' ? C.warn : C.teal;
      const size = Math.round(23 * s);
      x.font = `500 ${size}px ${FONT}`;
      const lines = wrapLines(x, spec.status.text, inner - 30 * s);
      const h = lines.length * size * 1.35 + 22 * s;
      if (!dry) {
        x.fillStyle = 'rgba(255,255,255,0.03)';
        roundRect(x, pad, y, inner, h, 10 * s);
        x.fill();
        x.fillStyle = tone;
        x.fillRect(rtl ? W - pad - 5 * s : pad, y + 6, 5 * s, h - 12);
        x.fillStyle = C.text;
        x.textAlign = startAlign;
        x.textBaseline = 'top';
        lines.forEach((l, i) => x.fillText(l, rtl ? W - pad - 22 * s : pad + 22 * s, y + 11 * s + i * size * 1.35));
      }
      y += h + 14 * s;
    }
    if (spec.actions?.length) {
      const gap = 12 * s;
      const n = spec.actions.length;
      const bw = (inner - gap * (n - 1)) / n;
      const h = 66 * s;
      spec.actions.forEach((a, k) => {
        const i = rtl ? n - 1 - k : k;
        const r = { id: a.action, arg: a.arg, x: pad + i * (bw + gap), y, w: bw, h, kind: a.primary ? 'primary' : 'button', label: a.label, icon: a.icon, disabled: a.disabled, size: Math.round(24 * s) };
        rects.push(r);
        if (!dry) this.drawButton(r, s);
      });
      y += h + 14 * s;
    }
    if (spec.toolbar?.length) {
      y += 4 * s;
      if (!dry) {
        x.fillStyle = '#223142';
        x.fillRect(pad, y, inner, 2);
      }
      y += 12 * s;
      const n = spec.toolbar.length;
      const bw = inner / n;
      const h = 78 * s;
      spec.toolbar.forEach((t, k) => {
        const i = rtl && !spec.ordered ? n - 1 - k : k;
        const r = { id: t.action, arg: t.arg, x: pad + i * bw + 3, y, w: bw - 6, h, kind: 'tool', label: t.label, icon: t.icon, active: t.active, disabled: t.disabled };
        rects.push(r);
        if (!dry) this.drawButton(r, s);
      });
      y += h;
    }
    y += pad * 0.8;
    if (!dry) this.rects = rects;
    return Math.ceil(y);
  }

  drawButton(r, s) {
    const x = this.ctx;
    const hover = this.hoverId && r.id === this.hoverId.id && r.arg === this.hoverId.arg && !r.disabled;
    x.save();
    if (r.disabled) x.globalAlpha = 0.4;
    if (r.kind === 'icon') {
      x.fillStyle = hover ? C.btnHover : 'rgba(0,0,0,0)';
      roundRect(x, r.x, r.y, r.w, r.h, r.h / 2);
      x.fill();
      drawIcon(x, r.icon, r.x + r.w / 2, r.y + r.h / 2, r.h * 0.6, C.muted);
      x.restore();
      return;
    }
    if (r.kind === 'tool') {
      x.fillStyle = hover ? C.btnHover : r.active ? '#193230' : 'rgba(0,0,0,0)';
      roundRect(x, r.x, r.y, r.w, r.h, 14 * s);
      x.fill();
      const col = r.active ? C.teal : hover ? C.text : C.muted;
      drawIcon(x, r.icon, r.x + r.w / 2, r.y + r.h * 0.36, 30 * s, col);
      x.font = `500 ${Math.round(17 * s)}px ${FONT}`;
      x.fillStyle = col;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(r.label, r.x + r.w / 2, r.y + r.h * 0.8);
      x.restore();
      return;
    }
    let bg = C.btn;
    let border = C.btnBorder;
    if (r.kind === 'primary' || (r.kind === 'choice' && r.primary)) {
      bg = hover ? C.primaryHover : C.primary;
      border = bg;
    } else if (r.state === 'correct') {
      bg = C.correct;
      border = C.correctBorder;
    } else if (r.state === 'wrong') {
      bg = C.wrong;
      border = C.wrongBorder;
    } else if (r.state === 'selected') {
      bg = C.selected;
      border = C.teal;
    } else if (hover) {
      bg = C.btnHover;
      border = C.teal;
    }
    x.fillStyle = bg;
    roundRect(x, r.x, r.y, r.w, r.h, 14 * s);
    x.fill();
    x.strokeStyle = border;
    x.lineWidth = r.state || hover ? 3 : 2;
    x.stroke();
    x.fillStyle = r.kind === 'primary' ? '#effaf9' : C.text;
    x.textBaseline = 'middle';
    const rtl = this.rtl;
    if (r.kind === 'choice') {
      // Checkbox and text start at the reading-direction edge (right in Arabic).
      const b = 26 * s;
      let tx = rtl ? r.x + r.w - 20 * s : r.x + 20 * s;
      if (r.multi) {
        const bx = rtl ? tx - b : tx;
        x.strokeStyle = r.state ? border : C.muted;
        x.lineWidth = 3;
        roundRect(x, bx, r.y + r.h / 2 - b / 2, b, b, 5);
        x.stroke();
        if (r.state) drawIcon(x, 'check', bx + b / 2, r.y + r.h / 2, b * 0.9, border);
        tx += rtl ? -(b + 16 * s) : b + 16 * s;
      }
      x.font = `500 ${r.size}px ${FONT}`;
      x.direction = r.dir || (rtl ? 'rtl' : 'ltr');
      x.textAlign = rtl ? 'right' : 'left';
      const lh = r.size * 1.3;
      const y0 = r.y + r.h / 2 - ((r.lines.length - 1) * lh) / 2;
      r.lines.forEach((l, i) => x.fillText(l, tx, y0 + i * lh));
      x.direction = rtl ? 'rtl' : 'ltr';
    } else {
      x.font = `600 ${r.size}px ${FONT}`;
      x.textAlign = 'center';
      const label = r.label || '';
      if (r.icon) {
        const tw = x.measureText(label).width;
        const iw = r.size * 1.1;
        const gap = label ? 10 * s : 0;
        const total = tw + iw + gap;
        const left = r.x + r.w / 2 - total / 2;
        // Icon leads in the reading direction: left of the label in English, right of it in Arabic.
        const ix = rtl ? left + tw + gap + iw / 2 : left + iw / 2;
        drawIcon(x, r.icon, ix, r.y + r.h / 2, iw, x.fillStyle);
        if (label) {
          x.textAlign = 'center';
          x.fillText(label, rtl ? left + tw / 2 : left + iw + gap + tw / 2, r.y + r.h / 2 + 1);
        }
      } else x.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
    }
    x.restore();
  }

  // ------------------------------------------------------------------ hit testing
  rectAtUV(uv) {
    const px = uv.x * this.canvas.width;
    const py = (1 - uv.y) * this.canvas.height;
    return this.rects.find((r) => !r.disabled && px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) || null;
  }

  setHover(rect) {
    const key = rect ? { id: rect.id, arg: rect.arg } : null;
    const same = (a, b) => (!a && !b) || (a && b && a.id === b.id && a.arg === b.arg);
    if (same(key, this.hoverId)) return;
    this.hoverId = key;
    if (this.spec) this.render(this.spec);
  }

  click(rect) {
    if (!rect || this.cooldown > 0) return;
    this.cooldown = 0.25;
    this.onAction?.(rect.id, rect.arg);
  }

  /** Index-finger poke. Returns true if the fingertip is close to this panel (to hide rays). */
  poke(id, tipWorld, dt) {
    if (!this.group.visible || !this.mesh.visible) return false;
    const local = this.mesh.worldToLocal(tipWorld.clone());
    const zM = local.z; // plane scale z = 1 → metres
    const inside = Math.abs(local.x) <= 0.5 && Math.abs(local.y) <= 0.5;
    const st = this.pokeState.get(id) || { prevZ: 1, pressed: false };
    let near = false;
    if (inside && zM > -0.03 && zM < 0.08) {
      near = true;
      const rect = this.rectAtUV({ x: local.x + 0.5, y: local.y + 0.5 });
      if (zM < 0.05) this.setHover(rect);
      if (!st.pressed && st.prevZ > 0.008 && zM <= 0.008 && rect) {
        st.pressed = true;
        this.click(rect);
      }
    }
    if (zM > 0.02 || !inside) st.pressed = false;
    st.prevZ = inside ? zM : 1;
    this.pokeState.set(id, st);
    return near;
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
  }
}
