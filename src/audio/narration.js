// Step narration with subtitles, in the current language.
// Voice: ONE voice for the whole experiment — Gemini TTS (Charon) via the server proxy /api/tts,
// in English and in Arabic. A recorded file listed in audio/manifest.json is used if present.
// The browser's built-in speechSynthesis is NEVER used: if Gemini audio can't be fetched or
// played, the sentence is shown as a timed subtitle instead, so the voice never changes.
import { getLang, t } from '../i18n/index.js';
import { stepText } from '../chem/content.js';

const MAX_CLIENT_CACHE = 80;
const NARRATION_ROLE = 'teacher'; // server maps this role to the Charon voice
const RETRY_DELAY_MS = 700; // one retry for a transient Gemini/network error

export class Narrator {
  constructor({ onSubtitle, onState, role = NARRATION_ROLE } = {}) {
    this.onSubtitle = onSubtitle;
    this.onState = onState;
    this.role = role;
    this.sentences = [];
    this.stepId = null;
    this.stepRole = null;
    this.index = 0;
    this.playing = false;
    this.files = { en: {}, ar: {} };
    this.mode = 'gemini'; // gemini | file | text (subtitles only)
    this.timer = null;
    this.audio = null; // the ONE audio element allowed to exist at a time
    this.pausedAudioKey = null;
    this.geminiUnavailable = false; // only when the server has no TTS proxy / no API key
    this.geminiCache = new Map(); // key -> objectUrl
    this.geminiInflight = new Map(); // key -> Promise<string | null>
    this.token = 0; // bumps on every play/pause/stop/sentence: stale async results are dropped
  }

  async loadManifest(url = 'audio/manifest.json') {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) return;
      const data = await res.json();
      const files = data.files || {};
      // Accept { en: {...}, ar: {...} } or a flat English-only map.
      this.files = files.en || files.ar ? { en: files.en || {}, ar: files.ar || {} } : { en: files, ar: {} };
    } catch {
      /* no recorded audio: Gemini TTS / subtitles */
    }
  }

  get isPlaying() {
    return this.playing;
  }

  get statusText() {
    return this.mode === 'text' ? t('msg.voiceUnavailable') : '';
  }

  currentRole() {
    // Every sentence, every step, both languages: the same role, so the same Charon voice.
    return NARRATION_ROLE;
  }

  sentenceKey(lang, role, text) {
    return `${lang}:${role}:${text}`;
  }

  load(step, keepIndex = false) {
    const idx = keepIndex ? this.index : 0;
    this.stop();
    this.stepId = step.id;
    this.stepRole = step.role || null;
    this.sentences = stepText(step.id)?.narration || [];
    this.index = Math.min(idx, Math.max(0, this.sentences.length - 1));
    this.onSubtitle?.(this.sentences[this.index] || '', this.index, this.sentences.length, false);
  }

  /** Language switched: reload this step's sentences and continue where we were. */
  relocalize(step) {
    const was = this.playing;
    this.load(step, true);
    if (was) this.play();
  }

  play() {
    if (!this.sentences.length) return;
    if (this.index >= this.sentences.length) this.index = 0;
    this.playing = true;
    this.onState?.();
    const file = this.files[getLang()]?.[this.stepId];
    if (file) return this.playFile(file);

    const text = this.sentences[this.index];
    const key = text ? this.sentenceKey(getLang(), this.currentRole(), text) : null;
    const a = this.audio;
    if (a && key && this.pausedAudioKey === key && a.paused && !a.ended) {
      // Resume the paused Gemini clip where it stopped. New token, so its end advances again.
      const token = ++this.token;
      const advance = this.makeAdvance(token);
      this.mode = 'gemini';
      this.onSubtitle?.(text, this.index, this.sentences.length, true);
      this.bindGeminiAudio(a, text, token, advance);
      a.play().catch(() => {
        if (this.audio === a && token === this.token && this.playing) this.subtitleOnly(text, token, advance);
      });
      return;
    }

    this.speakCurrent();
  }

  replay() {
    this.stop();
    this.index = 0;
    this.play();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  pause() {
    this.playing = false;
    this.token++; // any request still in flight will not start playing
    clearTimeout(this.timer);
    if (this.audio) this.audio.pause();
    this.onState?.();
  }

  stop() {
    this.pause();
    this.pausedAudioKey = null;
    this.releaseAudio();
  }

  /** Silence and drop the current audio element so two clips can never overlap. */
  releaseAudio() {
    const a = this.audio;
    if (!a) return;
    a.onended = null;
    a.onerror = null;
    try {
      a.pause();
      a.removeAttribute?.('src');
      a.load?.();
    } catch {
      /* ignore */
    }
    this.audio = null;
  }

  makeAdvance(token) {
    let done = false;
    return () => {
      if (done || token !== this.token || !this.playing) return;
      done = true;
      this.index++;
      if (this.index >= this.sentences.length) return this.finish();
      this.timer = setTimeout(() => this.speakCurrent(), 250);
    };
  }

  /** No voice for this sentence: show it as a subtitle for a reading time, then continue. */
  subtitleOnly(text, token, advance, delay = readingTime(text)) {
    if (token !== this.token || !this.playing) return;
    const changed = this.mode !== 'text';
    this.mode = 'text';
    if (changed) this.onState?.();
    clearTimeout(this.timer);
    this.timer = setTimeout(advance, Math.max(300, delay));
  }

  speakCurrent() {
    const text = this.sentences[this.index];
    if (!text) return this.finish();
    this.onSubtitle?.(text, this.index, this.sentences.length, true);
    const token = ++this.token;
    const advance = this.makeAdvance(token);
    if (this.geminiUnavailable) return this.subtitleOnly(text, token, advance);
    this.speakWithGemini(text, getLang(), this.currentRole(), token, advance);
  }

  /** One shared request per sentence (playback and prefetch reuse it). Resolves to an object URL or null. */
  fetchGeminiAudio(text, lang, role) {
    const key = this.sentenceKey(lang, role, text);
    if (this.geminiCache.has(key)) return Promise.resolve(this.geminiCache.get(key));
    if (this.geminiInflight.has(key)) return this.geminiInflight.get(key);

    const task = (async () => {
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
          const result = await this.requestGemini(text, lang, role);
          if (result.url) {
            if (this.geminiCache.size >= MAX_CLIENT_CACHE) {
              const oldestKey = this.geminiCache.keys().next().value;
              const oldestUrl = this.geminiCache.get(oldestKey);
              this.geminiCache.delete(oldestKey);
              if (oldestUrl && oldestUrl !== this.audio?.src) URL.revokeObjectURL?.(oldestUrl);
            }
            this.geminiCache.set(key, result.url);
            return result.url;
          }
          if (result.permanent) {
            this.geminiUnavailable = true;
            return null;
          }
        }
        return null;
      } finally {
        this.geminiInflight.delete(key);
      }
    })();
    this.geminiInflight.set(key, task);
    return task;
  }

  /** A single HTTP attempt. Never touches any other speech engine. */
  async requestGemini(text, lang, role) {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, lang, role }),
      });
      if (!res.ok) {
        // 404: no TTS proxy (plain static hosting). 503 + not_configured: no API key on the server.
        // Anything else (429, 5xx from Gemini) is transient and worth one retry.
        let code = '';
        if (res.status === 503) code = (await res.json().catch(() => ({})))?.code || '';
        return { permanent: res.status === 404 || code === 'not_configured' };
      }
      if (typeof res.blob !== 'function' || typeof URL?.createObjectURL !== 'function') return { permanent: true };
      const blob = await res.blob();
      if (!blob || !blob.size) return {};
      return { url: URL.createObjectURL(blob) };
    } catch {
      return {}; // network hiccup: transient
    }
  }

  prefetchNext(lang, role) {
    if (this.geminiUnavailable) return;
    const nextText = this.sentences[this.index + 1];
    if (!nextText) return;
    this.fetchGeminiAudio(nextText, lang, role).catch(() => {});
  }

  bindGeminiAudio(audio, text, token, advance) {
    audio.onended = () => {
      if (this.audio === audio) this.pausedAudioKey = null;
      advance();
    };
    audio.onerror = () => {
      if (this.audio !== audio) return;
      this.pausedAudioKey = null;
      this.audio = null;
      this.subtitleOnly(text, token, advance);
    };
  }

  async speakWithGemini(text, lang, role, token, advance) {
    const objectUrl = await this.fetchGeminiAudio(text, lang, role);
    // Outdated result (paused, stopped, replayed, step or language changed meanwhile): never play it.
    if (token !== this.token || !this.playing) return;
    if (!objectUrl) return this.subtitleOnly(text, token, advance);

    this.mode = 'gemini';
    this.releaseAudio(); // never two clips at once
    const audio = new Audio(objectUrl);
    this.audio = audio;
    this.pausedAudioKey = this.sentenceKey(lang, role, text);
    this.bindGeminiAudio(audio, text, token, advance);
    this.prefetchNext(lang, role);
    audio.play().catch(() => {
      // Blocked (e.g. autoplay before the first click) or undecodable: subtitles, never a robotic voice.
      if (this.audio === audio && token === this.token && this.playing) this.subtitleOnly(text, token, advance);
    });
  }

  playFile(file) {
    this.mode = 'file';
    const src = `audio/${file}`;
    if (!this.audio || !this.audio.src.endsWith(src)) {
      this.releaseAudio();
      this.audio = new Audio(src);
      this.audio.addEventListener('ended', () => this.finish());
      this.audio.addEventListener('timeupdate', () => this.syncFileSubtitle());
      this.audio.addEventListener('error', () => {
        this.files[getLang()][this.stepId] = null;
        this.audio = null;
        if (this.playing) this.speakCurrent();
      });
    }
    this.audio.play().catch(() => {
      this.audio = null;
      if (this.playing) this.speakCurrent();
    });
  }

  syncFileSubtitle() {
    const a = this.audio;
    if (!a || !a.duration) return;
    // Subtitle timing proportional to sentence length.
    const lens = this.sentences.map((s) => s.length);
    const total = lens.reduce((x, y) => x + y, 0);
    let acc = 0;
    const p = a.currentTime / a.duration;
    for (let i = 0; i < lens.length; i++) {
      acc += lens[i] / total;
      if (p <= acc) {
        if (i !== this.index) {
          this.index = i;
          this.onSubtitle?.(this.sentences[i], i, this.sentences.length, true);
        }
        break;
      }
    }
  }

  finish() {
    this.playing = false;
    this.pausedAudioKey = null;
    this.index = this.sentences.length;
    this.onState?.();
    this.onSubtitle?.(this.sentences[this.sentences.length - 1] || '', this.sentences.length - 1, this.sentences.length, false);
  }
}

function readingTime(text) {
  // ~2.6 words/s for English, a little slower for Arabic subtitles.
  const words = text.split(/\s+/).length;
  return Math.max(1800, words * (getLang() === 'ar' ? 450 : 380) + 700);
}
