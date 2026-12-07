// Smoke test: boot the whole app in Node with mocked DOM/WebGL, press every button in both
// languages and run frames. Catches wiring errors (undefined variables, missing keys, bad calls).
// It does not render anything: visual checks still need a real browser / headset.
import { mock } from './mock.mjs';

const errors = [];
const origError = console.error;
console.error = (...a) => {
  errors.push(a.map(String).join(' '));
};
console.warn = () => {};

globalThis.window = new Proxy(
  { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, isSecureContext: true, addEventListener() {}, speechSynthesis: undefined },
  { get: (t, p) => (p in t ? t[p] : mock) }
);
globalThis.document = new Proxy(
  {
    createElement: () => ({ getContext: () => mock, width: 0, height: 0, click() {}, remove() {}, style: {} }),
    querySelectorAll: () => [],
    getElementById: () => mock,
    documentElement: {},
    body: mock,
    fonts: null,
    activeElement: null,
  },
  { get: (t, p) => (p in t ? t[p] : mock) }
);
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
globalThis.Path2D = function () {};
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
globalThis.fetch = async () => ({ ok: false });
globalThis.Audio = function () {
  return mock;
};

await import('../src/main.js');
const app = globalThis.window.labApp || globalThis.labApp;
if (!app || !app.dispatch || !app.engine || !app.engine.updaters.length) {
  origError('App did not boot', errors);
  process.exit(1);
}
const frame = app.engine.updaters[0];
const run = (n = 3) => {
  for (let i = 0; i < n; i++) frame(1 / 72, i / 72);
};
const actions = [
  ['setLang', 'ar'], ['start'], ['next'], ['help'], ['help'], ['narrReplay'], ['narrToggle'], ['toggleLang'],
  ['openMenu'], ['info', 'settings'], ['toggleDominant'], ['toggleAutoNarrate'], ['cycleSnap'], ['cycleQuality'], ['back'],
  ['closeMenu'], ['goto', 'bench'], ['turn', 1], ['quiz', 0], ['nextQuiz'], ['download'], ['confirmRestart'], ['restart'],
  ['toggleLang'], ['toggleLang'],
];
for (const [a, arg] of actions) {
  try {
    app.dispatch(a, arg);
    run();
  } catch (e) {
    errors.push(`${a}: ${e.stack || e}`);
  }
}
// Walk the steps in both languages, rendering each.
for (let i = 0; i < 20; i++) {
  app.flow.state.stepIndex = Math.min(i, 13);
  app.dispatch(i % 2 ? 'toggleLang' : 'narrReplay');
  run(2);
}
await new Promise((r) => setTimeout(r, 50));
console.error = origError;
const real = errors.filter((e) => !/Unknown action/.test(e));
if (real.length) {
  origError(`Smoke test: ${real.length} error(s)`);
  for (const e of [...new Set(real)].slice(0, 15)) origError(' -', e.slice(0, 400));
  process.exit(1);
}
console.log(`Smoke test passed: booted, ${actions.length} actions + 20 step renders in both languages, no errors.`);
process.exit(0);
