// Subtle procedural sound effects (no files): UI tick, glass clink, pouring.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.pourNode = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    return this.ctx;
  }

  unlock() {
    const c = this.ensure();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
  }

  tone(freq, dur, type = 'sine', gain = 0.05) {
    const c = this.ensure();
    if (!c || this.muted) return;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur);
  }

  click() {
    this.tone(880, 0.06, 'triangle', 0.03);
  }

  clink() {
    this.tone(2350, 0.25, 'sine', 0.035);
    setTimeout(() => this.tone(3120, 0.18, 'sine', 0.02), 30);
  }

  success() {
    this.tone(660, 0.12, 'sine', 0.04);
    setTimeout(() => this.tone(990, 0.18, 'sine', 0.04), 110);
  }

  drip() {
    this.tone(1250 + Math.random() * 300, 0.07, 'sine', 0.025);
  }

  warn() {
    this.tone(300, 0.18, 'triangle', 0.04);
  }

  pour(on) {
    const c = this.ensure();
    if (!c) return;
    if (on && !this.pourNode) {
      const len = c.sampleRate;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1100;
      f.Q.value = 0.9;
      const g = c.createGain();
      g.gain.value = 0.0;
      g.gain.linearRampToValueAtTime(0.06, c.currentTime + 0.1);
      src.connect(f).connect(g).connect(c.destination);
      src.start();
      this.pourNode = { src, g };
    } else if (!on && this.pourNode) {
      const { src, g } = this.pourNode;
      g.gain.linearRampToValueAtTime(0, c.currentTime + 0.12);
      src.stop(c.currentTime + 0.15);
      this.pourNode = null;
    }
  }
}
