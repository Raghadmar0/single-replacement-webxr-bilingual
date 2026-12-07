// View specs: one description of what the student sees, rendered as VR panels (Panel3D) and as the
// desktop HUD (HTML). Every button maps to a real action in app.dispatch. All text comes from i18n.
// The guide panel shows ONE task at a time: stage, task, one instruction, progress, and the same
// toolbar in the same place on every step (Repeat · Help · Return to bench · Language · Menu).
import { STEPS, STAGES, QUIZ, EQUATION, reactivitySeries, stepText, stageText, quizText, CAPTION_AT } from '../chem/content.js';
import { simulatedMinutes } from '../chem/content.js';
import { t, isRTL } from '../i18n/index.js';

const icon = (name) => (!isRTL() ? name : name === 'next' ? 'back' : name === 'back' ? 'next' : name);

export function languageView() {
  return {
    id: 'language',
    eyebrow: 'Language · اللغة',
    title: 'Choose your language · اختر اللغة',
    body: ['You can switch at any time. · يمكنك التبديل في أي وقت.'],
    choices: [
      { label: 'English', action: 'setLang', arg: 'en', dir: 'ltr' },
      { label: 'العربية', action: 'setLang', arg: 'ar', dir: 'rtl' },
    ],
  };
}

export function mainMenuView(app) {
  const s = app.flow.state;
  return {
    id: 'menu',
    eyebrow: t('ui.menuEyebrow'),
    title: t('ui.menuTitle'),
    body: [t('ui.menuBody')],
    formula: EQUATION.short,
    choices: [
      { label: s.started ? (s.mode === 'done' ? t('ui.review') : t('ui.resumeExp')) : t('ui.start'), action: 'start', primary: true },
      { label: `${t('ui.language')}  ·  ${t('ui.langSwitch')}`, action: 'toggleLang' },
      { label: t('ui.settings'), action: 'info', arg: 'settings' },
      ...(s.started ? [{ label: t('ui.restart'), action: 'confirmRestart' }] : []),
      ...(app.engine.isXR ? [{ label: t('ui.exitVR'), action: 'exitVR' }] : []),
    ],
    closable: s.started,
    closeAction: 'closeMenu',
  };
}

export function infoView(app, key) {
  const s = app.flow.state;
  const back = [{ label: t('ui.back'), icon: icon('back'), action: 'back' }];
  if (key === 'settings') {
    return {
      id: key,
      eyebrow: t('ui.settingsEyebrow'),
      title: t('ui.settingsTitle'),
      choices: [
        { label: `${t('ui.language')}  ·  ${t('ui.langSwitch')}`, action: 'toggleLang' },
        { label: t('ui.dominant', { hand: s.dominant === 'right' ? t('ui.right') : t('ui.left') }), action: 'toggleDominant' },
        { label: t('ui.autoNarrate', { value: s.autoNarrate ? t('ui.on') : t('ui.off') }), action: 'toggleAutoNarrate' },
        { label: t('ui.assist', { value: s.assist ? t('ui.on') : t('ui.off') }), action: 'toggleAssist' },
        { label: t('ui.snapAngle', { deg: app.loco.snapAngleDeg }), action: 'cycleSnap' },
        { label: t('ui.graphics', { value: qualityLabel(app) }), action: 'cycleQuality' },
      ],
      actions: back,
      closable: true,
      closeAction: 'back',
    };
  }
  if (key === 'confirmRestart') {
    return {
      id: key,
      eyebrow: t('ui.restartEyebrow'),
      title: t('ui.restartTitle'),
      body: [t('ui.restartBody')],
      actions: [
        { label: t('ui.cancel'), action: 'back' },
        { label: t('ui.restart'), icon: 'restart', action: 'restart', primary: true },
      ],
    };
  }
  return mainMenuView(app);
}

function formatClock(min) {
  if (min < 60) return t('ui.minutes', { n: Math.round(min) });
  return t('ui.hours', { n: Math.round(min / 60) });
}

function qualityLabel(app) {
  const q = app.engine.quality;
  if (!q) return t('ui.qauto');
  const lvl = t(`ui.q${q.level.id}`);
  return q.mode === 'auto' ? `${t('ui.qauto')} (${lvl})` : lvl;
}

/** Same toolbar, same order, on every step. */
const TOOLBAR = (app) => [
  { icon: 'replay', label: t('ui.repeat'), action: 'narrReplay' },
  { icon: 'help', label: t('ui.help'), action: 'help', active: app.helpOpen },
  { icon: 'home', label: t('ui.bench'), action: 'goto', arg: 'bench' },
  { icon: 'pause', label: t('ui.pause'), action: 'pause' },
  { icon: 'globe', label: t('ui.langSwitchShort'), action: 'toggleLang' },
  { icon: 'menu', label: t('ui.menu'), action: 'openMenu' },
];

export function pausedView() {
  return {
    id: 'paused',
    eyebrow: t('ui.pausedEyebrow'),
    title: t('ui.pausedTitle'),
    body: [t('ui.pausedBody')],
    actions: [
      { label: t('ui.restart'), icon: 'restart', action: 'confirmRestart' },
      { label: t('ui.resume'), icon: 'play', action: 'resume', primary: true },
    ],
  };
}

function stagesBar(flow) {
  const cur = flow.step.stage;
  return STAGES.map((_, i) => ({ label: stageText(i), state: i < cur || flow.step.id === 'end' ? 'done' : i === cur ? 'current' : 'todo' }));
}

/** The guide panel during the experiment. */
export function stepView(app) {
  const flow = app.flow;
  const s = flow.state;
  const st = flow.step;
  const tx_ = stepText(st.id);
  const complete = flow.isStepComplete();
  const cont = { label: t('ui.continue'), icon: icon('next'), action: 'next', primary: true };
  const spec = {
    id: 'step',
    headline: `${t('ui.menuTitle')}  ·  ${EQUATION.short}`,
    eyebrow: t('ui.stageOf', { n: st.stage + 1, total: STAGES.length, name: stageText(st.stage) }),
    stages: stagesBar(flow),
    title: tx_.title,
    body: [tx_.instruction],
    toolbar: TOOLBAR(app),
  };

  switch (st.kind) {
    case 'read':
      spec.formula = st.id === 'ions' ? [...EQUATION.ionic, EQUATION.symbol] : [EQUATION.short, EQUATION.general];
      if (st.id === 'ions') spec.status = { text: tx_.detail, tone: 'info' };
      spec.actions = [cont];
      break;
    case 'pour':
    case 'fill':
    case 'drops': {
      const tube = flow.tube;
      const target = st.kind === 'pour' ? 8 : 10;
      spec.meter = { value: tube.volume / 10, label: t('ui.tubeVolume', { v: tube.volume.toFixed(st.kind === 'pour' ? 1 : 2), target }) };
      if (st.kind === 'fill' && app.equipment.pipette.volume > 0) spec.status = { text: t('ui.pipetteHolds', { v: app.equipment.pipette.volume.toFixed(1) }), tone: 'info' };
      break;
    }
    case 'build': {
      const b = s.builder;
      spec.formula = `${st.builder.left}  ${b.selected[0] || '___'}  +  ${b.selected[1] || '___'}`;
      spec.prompt = t('ui.choosePrompt');
      spec.choiceColumns = 2;
      spec.choices = st.builder.tiles.map((tile) => {
        let state = b.selected.includes(tile) ? 'selected' : null;
        if (b.result === 'correct' || b.result === 'revealed') state = st.builder.answer.includes(tile) ? 'correct' : null;
        else if (b.result === 'wrong' && b.selected.includes(tile)) state = st.builder.answer.includes(tile) ? 'correct' : 'wrong';
        return { label: tile, action: 'toggleTile', arg: tile, state, dir: 'ltr' };
      });
      if (b.result === 'correct' || b.result === 'revealed') {
        spec.formula = [EQUATION.symbol];
        spec.status = { text: `${b.result === 'correct' ? t('ui.builderCorrect') : ''} ${tx_.explain}`.trim(), tone: 'ok' };
        spec.actions = [cont];
      } else {
        if (b.result === 'wrong') spec.status = { text: t('ui.builderWrong'), tone: 'warn' };
        spec.actions = [{ label: t('ui.check'), icon: 'check', action: 'submitBuilder', primary: true }];
      }
      break;
    }
    case 'touch': {
      const ts = flow.taskStatus();
      spec.tasks = st.targets.map((k) => ({ label: tx_.tasks[k], done: !!ts[k] }));
      break;
    }
    case 'watch': {
      const p = app.reaction.progressOf(flow.tube);
      const idx = CAPTION_AT.reduce((acc, at, i) => (p >= at ? i : acc), 0);
      spec.meter = { value: p, label: t('ui.reactionClock', { time: formatClock(simulatedMinutes(p)) }) };
      spec.status = { text: tx_.captions[idx], tone: 'info' };
      if (complete) {
        spec.status = { text: `${tx_.captions[3]} ${tx_.done}`, tone: 'ok' };
        spec.actions = [cont];
      }
      break;
    }
    case 'magnify':
      if (complete) {
        spec.status = { text: tx_.seen, tone: 'ok' };
        spec.actions = [cont];
      }
      break;
    case 'choose': {
      spec.series = reactivitySeries();
      const w = s.why;
      if (w.answer === 'Fe') {
        spec.status = { text: tx_.correct, tone: 'ok' };
        spec.formula = [EQUATION.short];
        spec.actions = [cont];
      } else if (w.answer === 'Cu') spec.status = { text: tx_.wrong, tone: 'warn' };
      break;
    }
    case 'quiz': {
      const q = s.quiz;
      const item = quizText(q.index);
      const answer = QUIZ[q.index].answer;
      const solved = q.picked === answer;
      spec.eyebrow = `${spec.eyebrow} · ${t('ui.questionOf', { n: q.index + 1, total: QUIZ.length })}`;
      spec.body = [];
      spec.prompt = item.q;
      spec.choices = item.options.map((o, i) => ({
        label: o.text,
        action: 'quiz',
        arg: i,
        disabled: solved,
        state: solved && i === answer ? 'correct' : q.wrong.includes(i) ? 'wrong' : null,
      }));
      if (q.picked !== null) {
        const why = item.options[q.picked].why;
        spec.status = solved ? { text: why, tone: 'ok' } : { text: `${t('ui.notQuite')} ${why} ${t('ui.tryAgain')}`, tone: 'warn' };
      }
      if (solved) spec.actions = [{ label: q.index < QUIZ.length - 1 ? t('ui.nextQuestion') : t('ui.seeResults'), icon: icon('next'), action: 'nextQuiz', primary: true }];
      break;
    }
    case 'end': {
      const sc = flow.score();
      spec.formula = [EQUATION.symbol];
      spec.status = { text: t('ui.quizScore', { c: sc.quizCorrect, n: sc.quizTotal }), tone: 'ok' };
      spec.actions = [
        { label: app.engine.isXR ? t('ui.saveReport') : t('ui.downloadReport'), icon: 'download', action: 'download' },
        { label: t('ui.restart'), icon: 'restart', action: 'confirmRestart', primary: true },
      ];
      break;
    }
    default:
      break;
  }
  if (app.helpOpen && st.kind !== 'quiz') {
    spec.status = { text: `${tx_.help} ${app.engine.isXR ? t('ui.helpLostXR') : t('ui.helpLostDesktop')}`, tone: 'info' };
  }
  return spec;
}

/** Small wrist menu (VR): the same few actions, always in the same order. */
export function wristView() {
  return {
    id: 'wrist',
    toolbar: [
      { icon: 'menu', label: t('ui.menu'), action: 'openMenu' },
      { icon: 'home', label: t('ui.bench'), action: 'goto', arg: 'bench' },
      { icon: 'turnLeft', label: t('ui.turn'), action: 'turn', arg: 1 },
      { icon: 'turnRight', label: t('ui.turn'), action: 'turn', arg: -1 },
      { icon: 'globe', label: t('ui.langSwitchShort'), action: 'toggleLang' },
    ],
    ordered: true, // physical left/right turn buttons keep their order in RTL
  };
}

/** Current main-panel spec, given app mode. */
export function currentView(app) {
  const s = app.flow.state;
  if (!app.languageChosen) return languageView();
  if (s.info) return infoView(app, s.info);
  if (s.mode === 'menu') return mainMenuView(app);
  if (s.mode === 'paused') return pausedView();
  return stepView(app);
}

export { STEPS };
