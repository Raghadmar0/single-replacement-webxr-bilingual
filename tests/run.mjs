// Logic tests (no rendering): translations are complete and consistent, and the whole experiment
// can be completed in English and Arabic, switching language mid-way without changing any state.
// Run: node --import ./tests/loader.mjs tests/run.mjs   (or: npm test)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from './mock.mjs';

// Minimal DOM so modules that build canvas textures can load.
globalThis.document = {
  createElement: () => ({ getContext: () => mock, width: 0, height: 0 }),
  querySelectorAll: () => [],
  documentElement: {},
  fonts: null,
};
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };

const i18n = await import('../src/i18n/index.js');
const en = (await import('../src/i18n/en.js')).default;
const ar = (await import('../src/i18n/ar.js')).default;
const { STEPS, QUIZ } = await import('../src/chem/content.js');
const { Flow } = await import('../src/experiment/flow.js');
const views = await import('../src/ui/views.js');
const { specToHTML } = await import('../src/ui/hud.js');

let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
  checks++;
  if (!cond) {
    failures++;
    console.error('  ✗', msg);
  }
};

// ---------------------------------------------------------------- 1. dictionary parity
console.log('1. English and Arabic dictionaries have the same shape');
function compare(a, b, path = '') {
  if (Array.isArray(a)) {
    ok(Array.isArray(b), `${path}: array in en, not in ar`);
    if (!Array.isArray(b)) return;
    ok(a.length === b.length, `${path}: ${a.length} items in en, ${b.length} in ar`);
    a.forEach((v, i) => compare(v, b[i], `${path}[${i}]`));
  } else if (a && typeof a === 'object') {
    ok(b && typeof b === 'object', `${path}: object missing in ar`);
    if (!b) return;
    for (const k of Object.keys(a)) compare(a[k], b[k], path ? `${path}.${k}` : k);
    for (const k of Object.keys(b)) ok(k in a, `${path}.${k}: only in ar`);
  } else if (typeof a === 'string') {
    ok(typeof b === 'string' && b.trim().length > 0, `${path}: missing Arabic text`);
    const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    if (typeof b === 'string') ok(ph(a) === ph(b), `${path}: placeholders differ (${ph(a)} vs ${ph(b)})`);
  }
}
compare(en, ar);

console.log('2. Arabic strings are Arabic, formulas are isolated left-to-right');
const LRI = '⁦';
const PDI = '⁩';
function walk(o, fn, path = '') {
  if (typeof o === 'string') return fn(o, path);
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, fn, `${path}.${k}`);
}
walk(ar, (s, path) => {
  ok(s.split(LRI).length === s.split(PDI).length, `${path}: unbalanced bidi isolates`);
  // A Latin formula with subscripts inside Arabic prose must be isolated.
  const hasArabic = /[؀-ۿ]/.test(s);
  const bare = s.replace(new RegExp(`${LRI}[^${PDI}]*${PDI}`, 'g'), '');
  if (hasArabic) ok(!/[A-Z][a-z]?[₀-₉⁺⁻²³]/.test(bare), `${path}: formula not wrapped in an LTR isolate: "${s}"`);
});
for (const k of Object.keys(en.steps)) {
  for (const sentence of ar.steps[k].narration) ok(/[؀-ۿ]/.test(sentence), `steps.${k}.narration: not Arabic`);
  ok(!ar.steps[k].narration.some((x) => /[₀-₉]/.test(x)), `steps.${k}.narration: has a formula (narration must be speakable)`);
}
// Equations are identical in both languages.
en.quiz.forEach((q, i) => {
  q.options.forEach((o, j) => {
    if (/→/.test(o)) ok(ar.quiz[i].options[j].replace(/[⁦⁩]/g, '') === o, `quiz[${i}].options[${j}]: equation differs between languages`);
  });
});

console.log('3. Every translation key used in the code exists');
function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : [];
  });
}
const src = new URL('../src/', import.meta.url).pathname;
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const lookup = (d, p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);
const used = new Set();
for (const f of files(src)) {
  if (f.includes('/i18n/')) continue;
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/\b(?:t|tx|tr)\(\s*'([a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
  for (const m of text.matchAll(/'((?:ui|msg|items|posters|chem|locations|elements|tags)\.[a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
}
for (const m of html.matchAll(/data-i18n(?:-aria|-title)?="([^"]+)"/g)) used.add(m[1]);
for (const k of used) {
  ok(lookup(en, k) !== undefined, `en missing key ${k}`);
  ok(lookup(ar, k) !== undefined, `ar missing key ${k}`);
}
for (const s of STEPS) ok(en.steps[s.id] && ar.steps[s.id], `step text missing for ${s.id}`);
ok(en.quiz.length === QUIZ.length && ar.quiz.length === QUIZ.length, 'quiz length mismatch');

// ---------------------------------------------------------------- 4. full run-through
console.log('4. Complete all six stages, switching language at every step');
const mk = (id, kind, extra = {}) => ({ id, kind, state: 'idle', ...extra });
const tube = mk('tube1', 'tube', { volume: 0, contents: null, insert: null, slot: null, getCenter: () => mock });
const slots = [{ name: 'A', occupant: null }];
const nail = mk('nail', 'metal', { metal: 'fe' });
const bottles = { cuso4: mk('bottleCuSO4', 'bottle', { chem: 'cuso4' }), h2o: mk('bottleH2O', 'bottle', { chem: 'h2o' }) };
const magnifier = mk('magnifier', 'tool');
const ppe = { goggles: mk('goggles', 'ppe'), gloves: mk('gloves', 'ppe') };
const tiles = [mk('tileFe', 'tile', { metal: 'Fe' }), mk('tileCu', 'tile', { metal: 'Cu' })];
const pipette = mk('pipette', 'pipette', { volume: 0 });
const eq = { slots, tubes: [tube], nail, bottles, magnifier, ppe, tiles, pipette };
const messages = [];
let reactionDone = null;
const flow = new Flow({
  eq,
  notify: (m) => messages.push(m),
  onChange: () => {},
  onStepEnter: () => {},
  onPPE: () => {},
  reaction: { start: (tb, cb) => (reactionDone = cb) },
});
const app = {
  flow,
  engine: { isXR: false, quality: { mode: 'auto', level: { id: 'high' } } },
  narrator: { isPlaying: false },
  reaction: { minutesOf: () => 12, progressOf: () => 0.6 },
  loco: { snapAngleDeg: 30 },
  languageChosen: true,
  equipment: eq,
  helpOpen: false,
};
const stateJSON = () => JSON.stringify(flow.state, (k, v) => (v instanceof Set ? [...v] : v));
function renderBoth(label) {
  for (const lang of ['en', 'ar']) {
    i18n.setLang(lang);
    const before = stateJSON();
    for (const help of [false, true]) {
      app.helpOpen = help;
      for (const spec of [views.currentView(app), views.wristView(app), views.mainMenuView(app), views.infoView(app, 'settings')]) {
        const htmlOut = specToHTML(spec);
        const flat = JSON.stringify(spec);
        ok(!/undefined|\[object Object\]/.test(htmlOut + flat), `${label} [${lang}] ${spec.id}: undefined text`);
        ok(!/"(ui|msg|steps|items|posters|tags)\.[a-z]/i.test(flat), `${label} [${lang}] ${spec.id}: raw key shown`);
        if (lang === 'ar' && spec.title) ok(/[؀-ۿ]/.test(spec.title), `${label} [ar] ${spec.id}: title is not Arabic`);
      }
    }
    app.helpOpen = false;
    ok(before === stateJSON(), `${label}: switching to ${lang} changed experiment state`);
  }
}
const expectStep = (id) => ok(flow.step.id === id, `expected step ${id}, at ${flow.step.id}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

ok(typeof flow.canGrab(bottles.cuso4) === 'string', 'cannot grab before start');
flow.start();
expectStep('welcome');
renderBoth('welcome');
flow.next();
expectStep('meet');
renderBoth('meet');
i18n.setLang('ar');
flow.onInspect(tube);
flow.canGrab(bottles.cuso4); // grabbing during "meet" counts as touching
flow.onTouch(nail);
flow.onTouch(pipette);
await wait(1000);
expectStep('ppe');
renderBoth('ppe');
ok(typeof flow.canGrab(tube) === 'string', 'one task at a time: tube blocked during PPE');
flow.onTouch(ppe.goggles);
flow.onTouch(ppe.gloves);
await wait(1000);
expectStep('takeTube');
renderBoth('takeTube');
ok(flow.canGrab(tube) === true, 'tube can be picked up');
tube.state = 'held';
flow.onGrab(tube);
expectStep('placeTube');
// Mistake recovery: dropping the tube sends it home and goes back one task
tube.state = 'idle';
flow.onPlaced(tube, 'home');
expectStep('takeTube');
tube.state = 'held';
flow.onGrab(tube);
tube.state = 'idle';
tube.slot = slots[0];
slots[0].occupant = tube;
flow.onPlaced(tube, 'slot');
await wait(800);
expectStep('takeBottle');
renderBoth('takeBottle');
i18n.setLang('en');
ok(typeof flow.canGrab(bottles.h2o) === 'string' && flow.state.mistakes === 1, 'water bottle rejected with an explanation');
ok(flow.canGrab(bottles.cuso4) === true, 'copper sulfate can be picked up');
bottles.cuso4.state = 'held';
flow.onGrab(bottles.cuso4);
expectStep('pour');
ok(flow.canPour(bottles.cuso4, tube) === true, 'can pour CuSO4 into the tube in the rack');
ok(flow.canPour(bottles.h2o, tube) !== true, 'cannot pour water');
ok(flow.pourLimit(tube) === 8, 'pouring stops at the 8 mL mark');
Object.assign(tube, { volume: 8, contents: 'cuso4' });
flow.onFilled();
await wait(1100);
expectStep('takePipette');
renderBoth('takePipette');
ok(flow.canGrab(pipette) === true, 'dropper can be picked up');
bottles.cuso4.state = 'idle';
pipette.state = 'held';
flow.onGrab(pipette);
expectStep('fillPipette');
renderBoth('fillPipette');
ok(typeof flow.canFillPipette(pipette, bottles.h2o) === 'string', 'dropper cannot be filled with water');
ok(flow.canFillPipette(pipette, bottles.cuso4) === true, 'dropper fills from copper sulfate');
pipette.volume = 3;
flow.onPipetteFilled(pipette);
await wait(700);
expectStep('addDrops');
renderBoth('addDrops');
ok(flow.canDrop(pipette, tube) === true && flow.dropLimit(tube) === 10, 'drops go into the tube up to 10 mL');
for (let v = 8.05; v < 10; v += 0.05) {
  tube.volume = Math.min(10, v);
  flow.onDropLanded(tube, tube.volume);
}
ok(flow.step.id === 'addDrops', 'not finished before 10 mL');
tube.volume = 10;
flow.onDropLanded(tube, 10);
ok(messages.some((m) => /10/.test(m)), 'exact 10 mL message');
await wait(1100);
expectStep('takeNail');
renderBoth('takeNail');
pipette.state = 'idle';
nail.state = 'held';
flow.onGrab(nail);
expectStep('addNail');
ok(flow.canInsert(nail, tube) === true, 'nail can go into the filled tube');
tube.insert = nail;
flow.onPlaced(nail, 'tube', tube);
await wait(700);
expectStep('watch');
renderBoth('watch');
ok(!flow.isStepComplete(), 'watch not complete while reacting');
reactionDone(true);
ok(flow.isStepComplete(), 'watch complete after reaction');
flow.next();
expectStep('magnify');
renderBoth('magnify');
flow.onMagnified();
flow.next();
expectStep('why');
renderBoth('why');
flow.onTouch(tiles[1]);
ok(!flow.isStepComplete() && flow.state.why.answer === 'Cu', 'wrong metal explained, not accepted');
renderBoth('why-wrong');
flow.onTouch(tiles[0]);
ok(flow.isStepComplete(), 'iron accepted');
flow.next();
expectStep('ions');
renderBoth('ions');
flow.next();
expectStep('equation');
renderBoth('equation');
ok(!flow.isStepComplete(), 'equation not complete before building');
flow.toggleTile('H₂(g)');
flow.toggleTile('Cu(s)');
flow.submitBuilder();
ok(flow.state.builder.result === 'wrong' && !flow.isStepComplete(), 'wrong products explained, not accepted');
renderBoth('equation-wrong');
flow.toggleTile('H₂(g)');
flow.toggleTile('FeSO₄(aq)');
flow.submitBuilder();
ok(flow.isStepComplete(), 'correct balanced equation accepted');
renderBoth('equation-done');
flow.next();
expectStep('quiz');
for (let i = 0; i < QUIZ.length; i++) {
  i18n.setLang(i % 2 ? 'ar' : 'en');
  renderBoth(`quiz ${i + 1}`);
  if (i === 1) {
    flow.answerQuiz((QUIZ[i].answer + 1) % 3); // a wrong answer first: explained, can retry
    renderBoth(`quiz ${i + 1} wrong`);
  }
  flow.answerQuiz(QUIZ[i].answer);
  flow.nextQuiz();
}
expectStep('end');
renderBoth('end');
const score = flow.score();
ok(score.completed && score.quizCorrect === QUIZ.length - 1, `score recorded (quiz ${score.quizCorrect}/${QUIZ.length})`);
ok(flow.report().events.length > 10, 'report has an event log');

console.log('5. Pause, restart and the pending scientific review');
flow.state.mode = 'paused';
ok(typeof flow.canGrab(tube) === 'string', 'nothing can be grabbed while paused');
renderBoth('paused');
flow.state.mode = 'experiment';
flow.restart?.();
const { SCIENTIFIC_REVIEW } = await import('../src/chem/content.js');
ok(SCIENTIFIC_REVIEW.length === 2 && SCIENTIFIC_REVIEW.every((r) => r.status === 'pending'), 'review notes recorded as pending, not applied');
const allText = JSON.stringify([en, ar]);
ok(!/PbSO₄|PbSO4/.test(allText), 'no unapproved lead content was added');

i18n.setLang('ar');
ok(i18n.isRTL() && i18n.dir() === 'rtl', 'Arabic is RTL');
i18n.setLang('en');
ok(!i18n.isRTL(), 'English is LTR');

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
