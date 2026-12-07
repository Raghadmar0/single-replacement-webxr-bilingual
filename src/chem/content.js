// Language-independent experiment structure: stages, steps, answers, formulas, colours, positions.
// All words live in src/i18n/en.js and src/i18n/ar.js and are read through the helpers below,
// so both languages share exactly the same logic and scientific content.
import { tx } from '../i18n/index.js';

export const CHEMICALS = {
  cuso4: { formula: 'CuSO₄(aq)', color: 0x1f6fc0 },
  h2o: { formula: 'H₂O(l)', color: 0xdbe9f2 },
  feso4: { formula: 'FeSO₄(aq)', color: 0xb9d6a6 },
  fe: { formula: 'Fe(s)' },
  cu: { formula: 'Cu(s)' },
};

/** Localized text for a chemical: { name, short?, detail, hazard } */
export const chemText = (key) => tx(`chem.${key}`);

export const COLORS = {
  cuso4: 0x1f74d6, // copper(II) sulfate: clear, saturated blue
  h2o: 0xd6e6f0, // distilled water: colourless (very faint tint so it reads as liquid)
  feso4: 0xbcd7a4,
  cuso4Reacted: 0x4fae9c, // after the time-lapse much of the Cu²⁺ is used up: lighter blue-green (Fe²⁺ is pale green)
  copperDeposit: 0x8a3f1f,
  iron: 0x9aa1a7,
  copper: 0xb8643a,
};

// REVIEW-ISSUE-1 / REVIEW-ISSUE-2: hydrogen (H) and lead (Pb) appear here only as rows of the series.
// Pending scientific review notes about them are tracked in SCIENTIFIC_REVIEW below (not applied).
export const SERIES_SYMBOLS = ['K', 'Na', 'Ca', 'Mg', 'Al', 'Zn', 'Fe', 'Pb', 'H', 'Cu', 'Ag', 'Au'];
const HIGHLIGHT = new Set(['Fe', 'Cu']);
/** Reactivity series with localized element names. */
export const reactivitySeries = () =>
  SERIES_SYMBOLS.map((s) => ({ sym: s === 'H' ? '(H)' : s, name: tx(`elements.${s}`), highlight: HIGHLIGHT.has(s) }));

// Equations are identical in every language (scientific notation, left-to-right).
export const EQUATION = {
  symbol: 'Fe(s) + CuSO₄(aq) → FeSO₄(aq) + Cu(s)',
  short: 'Fe + CuSO₄ → FeSO₄ + Cu',
  ionic: ['Fe(s) → Fe²⁺(aq) + 2e⁻', 'Cu²⁺(aq) + 2e⁻ → Cu(s)'],
  general: 'A + BC → AC + B',
};

// Six stages, matching the experiment: prepare → transfer the solution → add the iron → observe →
// understand → check. Every stage contains real hands-on tasks; one task at a time.
export const STAGES = ['prepare', 'transfer', 'iron', 'observe', 'understand', 'check'];

// kind:
//   read     – short explanation, Continue          touch  – touch each listed object
//   grab     – pick up the target object             place  – put the tube in rack slot A (snaps)
//   pour     – pour CuSO₄ from the bottle to 8 mL    fill   – draw solution into the dropper
//   drops    – add drops until exactly 10 mL         insert – lower the nail into the solution
//   watch    – reaction develops with live notes    magnify – inspect it through the magnifier
//   choose   – touch the more reactive metal         build  – build the balanced equation
//   quiz     – questions with explained feedback     end    – results
export const STEPS = [
  { id: 'welcome', stage: 0, kind: 'read' },
  { id: 'meet', stage: 0, kind: 'touch', targets: ['tube', 'cuso4', 'fe', 'pipette'] },
  { id: 'ppe', stage: 0, kind: 'touch', targets: ['goggles', 'gloves'] },
  { id: 'takeTube', stage: 0, kind: 'grab', target: 'tube' },
  { id: 'placeTube', stage: 0, kind: 'place', target: 'slot' },
  { id: 'takeBottle', stage: 1, kind: 'grab', target: 'cuso4' },
  { id: 'pour', stage: 1, kind: 'pour', target: 'tube' },
  { id: 'takePipette', stage: 1, kind: 'grab', target: 'pipette' },
  { id: 'fillPipette', stage: 1, kind: 'fill', target: 'cuso4' },
  { id: 'addDrops', stage: 1, kind: 'drops', target: 'tube' },
  { id: 'takeNail', stage: 2, kind: 'grab', target: 'fe' },
  { id: 'addNail', stage: 2, kind: 'insert', target: 'tube' },
  { id: 'watch', stage: 3, kind: 'watch', target: 'tube' },
  { id: 'magnify', stage: 3, kind: 'magnify', target: 'magnifier' },
  { id: 'why', stage: 4, kind: 'choose', answer: 'Fe' },
  { id: 'ions', stage: 4, kind: 'read' },
  {
    id: 'equation',
    stage: 4,
    kind: 'build',
    builder: {
      left: 'Fe(s) + CuSO₄(aq) →',
      tiles: ['FeSO₄(aq)', 'Cu(s)', 'Fe₂(SO₄)₃(aq)', 'CuFe(s)', 'H₂(g)', 'SO₂(g)'],
      answer: ['FeSO₄(aq)', 'Cu(s)'],
    },
  },
  { id: 'quiz', stage: 5, kind: 'quiz' },
  { id: 'end', stage: 5, kind: 'end' },
];

export const stepText = (id) => tx(`steps.${id}`);
export const stageText = (i) => tx('stages')[i];

// Quiz: index of the correct option. Questions, options and per-option explanations are localized.
export const QUIZ = [{ answer: 0 }, { answer: 1 }, { answer: 0 }, { answer: 2 }, { answer: 0 }];
export const quizText = (i) => tx('quiz')[i];

// Time-lapse: 40 real seconds show about one day. The clock runs non-linearly so the first minutes
// (copper coating appears) and the following hours (blue slowly lightens) are both visible.
// This matches classroom observations: copper coats the nail within minutes; the solution lightens over
// hours and turns pale blue-green after about a day. Nothing is exaggerated.
export const SIM_TOTAL_MINUTES = 24 * 60;
export const simulatedMinutes = (p) => SIM_TOTAL_MINUTES * Math.pow(Math.min(1, Math.max(0, p)), 2.5);
// Captions appear at these fractions of the time-lapse (≈ 0 min, 7 min, 3 h, 16 h).
export const CAPTION_AT = [0, 0.12, 0.45, 0.85];

// One main experiment station. Teleport elsewhere is optional; "Return to bench" always works.
export const LOCATIONS = {
  bench: { pos: [0, 0, 0.05], yaw: 0 },
};

// ---------------------------------------------------------------------------------------------
// Scientific review notes awaiting official approval (Ms. Majidah Al-Thaqafi, أ. ماجدة الثقفي).
// NOT APPLIED. The approved content stays as it is until status becomes 'approved'.
// Full details and the implementation checklist: docs/SCIENTIFIC_REVIEW_PENDING.md
export const SCIENTIFIC_REVIEW = [
  {
    id: 'REVIEW-ISSUE-1',
    scenes: ['1.3'],
    topic: 'Hydrogen replacement: remove the restrictive phrase "from acids only" (Chemistry 1, p. 127: Li displaces H from water)',
    status: 'pending',
    reviewDate: '2026-11-14',
    affectsThisBuild: false, // no such statement in this Fe + CuSO4 lab; H is only a reactivity-series row
  },
  {
    id: 'REVIEW-ISSUE-2',
    scenes: ['2.2', '4.1'],
    topic: 'Pb + CuSO4: insoluble PbSO4(s), slow reaction, blue barely fades over 10 min; equation Pb(s) + CuSO4(aq) -> PbSO4(s) + Cu(s)',
    status: 'pending',
    reviewDate: '2026-11-14',
    affectsThisBuild: false, // no lead reaction scene in this build; Pb is only a series row / ions poster entry
  },
];
