// Central translation system. All visible and spoken text goes through t() / tx().
// Switching language never touches experiment state: listeners just re-render.
import en from './en.js';
import ar from './ar.js';

export const LANGS = { en, ar };
const listeners = new Set();
let current = 'en';
let chosen = false;

const STORE_KEY = 'srlab.lang';
try {
  const saved = sessionStorage.getItem(STORE_KEY);
  if (saved && LANGS[saved]) {
    current = saved;
    chosen = true;
  }
} catch {
  /* storage can be unavailable (private mode, sandboxed frames) */
}

export const getLang = () => current;
export const hasChosenLanguage = () => chosen;
export const isRTL = () => LANGS[current].meta.dir === 'rtl';
export const dir = () => LANGS[current].meta.dir;
export const speechLang = () => LANGS[current].meta.speechLang;
export const otherLang = () => (current === 'en' ? 'ar' : 'en');

export function setLang(lang) {
  if (!LANGS[lang]) return;
  const changed = lang !== current;
  current = lang;
  chosen = true;
  try {
    sessionStorage.setItem(STORE_KEY, lang);
  } catch {
    /* ignore */
  }
  applyDocument();
  if (changed) listeners.forEach((fn) => fn(lang));
  return changed;
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function lookup(dict, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dict);
}

/** Raw value (string, array or object) for a path in the current language, falling back to English. */
export function tx(path) {
  const v = lookup(LANGS[current], path);
  if (v !== undefined) return v;
  const fb = lookup(en, path);
  if (fb === undefined) console.warn('Missing translation:', path);
  return fb;
}

/** Translated string with {placeholders}. */
export function t(path, vars) {
  let s = tx(path);
  if (typeof s !== 'string') return s === undefined ? path : s;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : `{${k}}`));
  return s;
}

/** Keep chemistry notation left-to-right inside any paragraph (bidi isolate). */
export const ltr = (s) => `⁦${s}⁩`;

export function applyDocument() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.lang = current;
  root.dir = dir();
  document.title = `${t('ui.menuTitle')} · ${t('ui.brandTitle')}`;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
