// Guided experiment: five stages, one hands-on task at a time.
// Physical tasks advance automatically when done; mistakes are recovered gently
// (the object returns to where it was and the step goes back one task).
import { STEPS, QUIZ } from '../chem/content.js';
import { FILL_TARGET_ML, POUR_TO_ML } from '../lab/equipment.js';
import { t, getLang } from '../i18n/index.js';

export function createState() {
  return {
    mode: 'menu', // menu | experiment | paused | done
    info: null, // settings | confirmRestart
    started: false,
    stepIndex: 0,
    ppe: { goggles: false, gloves: false },
    touched: new Set(),
    reaction: null, // null | running | done
    magnified: false,
    why: { answer: null, attempts: 0 },
    builder: { selected: [], attempts: 0, result: null },
    assist: true, // assisted pouring / dropper help (Settings)
    quiz: { index: 0, picked: null, wrong: [], firstTry: [] },
    mistakes: 0,
    dominant: 'right',
    autoNarrate: true,
    log: [],
    t0: Date.now(),
  };
}

const ITEM_KEY = { tube1: 'tube', bottleCuSO4: 'cuso4', bottleH2O: 'h2o', nail: 'fe', pipette: 'pipette', goggles: 'goggles', gloves: 'gloves', rack: 'rack', magnifier: 'magnifier' };

export class Flow {
  constructor({ eq, notify, onChange, onStepEnter, onPPE, reaction, sfx }) {
    this.eq = eq;
    this.notify = notify;
    this.onChange = onChange;
    this.onStepEnter = onStepEnter;
    this.onPPE = onPPE;
    this.reaction = reaction;
    this.sfx = sfx;
    this.state = createState();
  }

  get step() {
    return STEPS[this.state.stepIndex];
  }

  get tube() {
    return this.eq.tubes[0];
  }

  record(event, data = {}) {
    this.state.log.push({ event, t: Math.round((Date.now() - this.state.t0) / 100) / 10, step: this.step?.id, ...data });
  }

  changed() {
    this.onChange?.();
  }

  // ------------------------------------------------------------------ navigation
  start() {
    const s = this.state;
    s.info = null;
    if (!s.started) {
      s.started = true;
      s.mode = 'experiment';
      s.stepIndex = 0;
      this.record('experiment_start');
      this.enterStep();
    } else s.mode = this.step.id === 'end' ? 'done' : 'experiment';
    this.changed();
  }

  goTo(id) {
    const i = STEPS.findIndex((x) => x.id === id);
    if (i < 0 || i === this.state.stepIndex) return;
    this.state.stepIndex = i;
    if (id === 'end') {
      this.state.mode = 'done';
      this.record('experiment_complete', this.score());
    }
    this.enterStep();
  }

  enterStep() {
    this.record('step_enter');
    this.onStepEnter?.(this.step);
    this.changed();
  }

  /** Continue button (only offered when the current task is done or is a reading task). */
  next() {
    if (!this.isStepComplete()) return;
    const n = STEPS[this.state.stepIndex + 1];
    if (n) this.goTo(n.id);
  }

  /** Advance automatically after a physical task, with a short pause so the student sees the result. */
  autoNext(fromId, delay = 700) {
    this.sfx?.success();
    this.notify(t('msg.wellDone'), 'ok');
    setTimeout(() => {
      if (this.step.id === fromId && this.isStepComplete()) this.next();
    }, delay);
  }

  // ------------------------------------------------------------------ status
  taskStatus() {
    const s = this.state;
    if (this.step.id === 'meet') return Object.fromEntries(this.step.targets.map((k) => [k, s.touched.has(k)]));
    if (this.step.id === 'ppe') return { goggles: s.ppe.goggles, gloves: s.ppe.gloves };
    return {};
  }

  isStepComplete() {
    const s = this.state;
    const tube = this.tube;
    switch (this.step.id) {
      case 'welcome':
        return true;
      case 'meet':
      case 'ppe':
        return Object.values(this.taskStatus()).every(Boolean);
      case 'takeTube':
        return tube.state === 'held' || !!tube.slot;
      case 'placeTube':
        return !!tube.slot;
      case 'takeBottle':
        return this.eq.bottles.cuso4.state === 'held' || tube.volume >= POUR_TO_ML - 0.01;
      case 'pour':
        return tube.volume >= POUR_TO_ML - 0.01;
      case 'takePipette':
        return this.eq.pipette.state === 'held';
      case 'fillPipette':
        return this.eq.pipette.volume > 0.5 || tube.volume >= FILL_TARGET_ML - 0.001;
      case 'addDrops':
        return tube.volume >= FILL_TARGET_ML - 0.001;
      case 'takeNail':
        return this.eq.nail.state === 'held' || !!tube.insert;
      case 'addNail':
        return !!tube.insert;
      case 'watch':
        return s.reaction === 'done';
      case 'magnify':
        return s.magnified;
      case 'why':
        return s.why.answer === 'Fe';
      case 'ions':
        return true;
      case 'equation':
        return s.builder.result === 'correct' || s.builder.result === 'revealed';
      case 'quiz':
        return s.quiz.firstTry.length >= QUIZ.length && s.quiz.index >= QUIZ.length - 1 && s.quiz.picked === QUIZ[QUIZ.length - 1].answer;
      default:
        return true;
    }
  }

  // ------------------------------------------------------------------ rules used by interaction
  ppeComplete() {
    return this.state.ppe.goggles && this.state.ppe.gloves;
  }

  canInteract() {
    const s = this.state;
    if (!s.started) return t('msg.startFirst');
    if (s.mode === 'menu' || s.mode === 'paused') return t('msg.paused');
    return true;
  }

  currentTask() {
    return t(`steps.${this.step.id}.title`);
  }

  /** Which object may be picked up right now. Everything else answers with the current task. */
  canGrab(item) {
    const ok = this.canInteract();
    if (ok !== true) return ok;
    const id = this.step.id;
    const key = ITEM_KEY[item.id];
    if (id === 'meet') {
      this.onTouch(item);
      return false;
    }
    if (key === 'h2o' && ['takeBottle', 'pour', 'fillPipette', 'addDrops'].includes(id)) {
      this.state.mistakes++;
      this.record('wrong_bottle');
      this.sfx?.warn();
      return t('msg.water');
    }
    const allowed = {
      takeTube: ['tube'],
      placeTube: ['tube'],
      takeBottle: ['cuso4'],
      pour: ['cuso4'],
      takePipette: ['pipette', 'cuso4'],
      fillPipette: ['pipette', 'cuso4'],
      addDrops: ['pipette', 'cuso4'],
      takeNail: ['fe', 'cuso4', 'pipette'],
      addNail: ['fe'],
      magnify: ['magnifier'],
    }[id];
    if (key === 'tube' && this.tube.slot && this.tube.volume > 0) return t('msg.leaveTube');
    if (allowed?.includes(key)) return true;
    return t('msg.notNow', { task: this.currentTask() });
  }

  canPour(bottle, tube) {
    if (this.step.id !== 'pour' || bottle.chem !== 'cuso4' || tube !== this.tube || !tube.slot) return false;
    return true;
  }

  /** Pouring stops by itself at the lower mark; the dropper finishes the job. */
  pourLimit() {
    return POUR_TO_ML;
  }

  canFillPipette(pipette, bottle) {
    if (bottle.chem !== 'cuso4') return t('msg.water');
    if (!['fillPipette', 'addDrops'].includes(this.step.id)) return t('msg.notNow', { task: this.currentTask() });
    return true;
  }

  canDrop(pipette, tube) {
    if (tube === this.tube && tube.volume >= FILL_TARGET_ML - 0.001) return false; // full: just stop, no nagging
    if (this.step.id !== 'addDrops' && this.step.id !== 'fillPipette') return t('msg.notNow', { task: this.currentTask() });
    if (tube !== this.tube) return false;
    return true;
  }

  dropLimit() {
    return FILL_TARGET_ML;
  }

  onPipetteFilled() {
    this.record('pipette_filled', { mL: +this.eq.pipette.volume.toFixed(2) });
    if (this.step.id === 'fillPipette') this.autoNext('fillPipette', 500);
    this.changed();
  }

  onDropLanded(tube) {
    if (tube.volume >= FILL_TARGET_ML - 0.001 && !this.state.exactDone) {
      this.state.exactDone = true;
      this.record('tube_exact_10ml');
      this.notify(t('msg.exact10'), 'ok');
      if (this.step.id === 'addDrops' || this.step.id === 'fillPipette') {
        if (this.step.id === 'fillPipette') this.goTo('addDrops');
        this.autoNext('addDrops', 900);
      }
    }
    this.changed();
  }

  canInsert(metal, tube) {
    if (this.step.id !== 'addNail') return t('msg.notNow', { task: this.currentTask() });
    if (tube !== this.tube || tube.volume < FILL_TARGET_ML - 0.01) return t('msg.nailMiss');
    return true;
  }

  onGrab(item) {
    const key = ITEM_KEY[item.id];
    const id = this.step.id;
    this.record('grab', { item: key });
    if (id === 'takeTube' && key === 'tube') this.goTo('placeTube');
    else if (id === 'takeBottle' && key === 'cuso4') this.goTo('pour');
    else if (id === 'takeNail' && key === 'fe') this.goTo('addNail');
    else if (id === 'takePipette' && key === 'pipette') this.goTo('fillPipette');
    this.changed();
  }

  onTouch(item) {
    const key = ITEM_KEY[item.id];
    if (item.kind === 'ppe') return this.wearPPE(item.id);
    if (item.kind === 'tile') return this.chooseMetal(item.metal);
    this.onInspect(item);
  }

  onInspect(item) {
    const key = ITEM_KEY[item.id];
    if (this.step.id !== 'meet' || !key || !this.step.targets.includes(key) || this.state.touched.has(key)) return;
    this.state.touched.add(key);
    this.record('touch', { item: key });
    this.sfx?.click();
    if (this.isStepComplete()) this.autoNext('meet', 900);
    this.changed();
  }

  wearPPE(id) {
    const s = this.state;
    if (this.step.id !== 'ppe' || s.ppe[id]) return;
    s.ppe[id] = true;
    this.record('ppe_on', { item: id });
    this.onPPE?.(id);
    this.notify(t(id === 'goggles' ? 'msg.gogglesOn' : 'msg.glovesOn'), 'ok');
    if (this.ppeComplete()) this.autoNext('ppe', 900);
    this.changed();
  }

  onPlaced(item, where, target) {
    const key = ITEM_KEY[item.id];
    const id = this.step.id;
    this.record('placed', { item: key, where });
    if (where === 'slot' && id === 'placeTube') this.autoNext('placeTube');
    if (where === 'home') {
      // Gentle recovery: go back one task when an object is dropped before finishing.
      if (key === 'tube' && id === 'placeTube') {
        this.notify(t('msg.tubeBack'), 'info');
        this.goTo('takeTube');
      }
      if (key === 'cuso4' && id === 'pour') {
        this.notify(t('msg.bottleBack'), 'info');
        this.goTo('takeBottle');
      }
      if (key === 'pipette' && (id === 'fillPipette' || id === 'addDrops') && this.eq.pipette.volume < 0.05) {
        this.notify(t('msg.pipetteBack'), 'info');
        this.goTo('takePipette');
      }
      if (key === 'fe' && id === 'addNail') {
        this.notify(t('msg.nailBack'), 'info');
        this.goTo('takeNail');
      }
    }
    if (where === 'tube' && key === 'fe') {
      this.state.reaction = 'running';
      this.reaction.start(target, () => {
        this.state.reaction = 'done';
        this.record('reaction_done');
        this.sfx?.success();
        this.changed();
      });
      this.sfx?.success();
      setTimeout(() => this.step.id === 'addNail' && this.goTo('watch'), 600);
    }
    this.changed();
  }

  onFilled() {
    this.record('tube_poured', { mL: POUR_TO_ML });
    this.notify(t('msg.poured8'), 'ok');
    if (this.step.id === 'pour') this.autoNext('pour', 900);
    this.changed();
  }

  onMagnified() {
    if (this.step.id !== 'magnify' || this.state.magnified) return;
    this.state.magnified = true;
    this.record('magnified');
    this.sfx?.success();
    this.changed();
  }

  chooseMetal(metal) {
    if (this.step.id !== 'why') return;
    const w = this.state.why;
    if (w.answer === 'Fe') return;
    w.attempts++;
    w.answer = metal;
    this.record('why_answer', { metal, correct: metal === 'Fe' });
    if (metal === 'Fe') this.sfx?.success();
    else {
      this.state.mistakes++;
      this.sfx?.warn();
    }
    this.changed();
  }

  // ------------------------------------------------------------------ equation builder
  toggleTile(tile) {
    if (this.step.id !== 'equation') return;
    const b = this.state.builder;
    if (b.result === 'correct' || b.result === 'revealed') return;
    b.result = null;
    const i = b.selected.indexOf(tile);
    if (i >= 0) b.selected.splice(i, 1);
    else if (b.selected.length < 2) b.selected.push(tile);
    else this.notify(t('msg.twoProducts'), 'info');
    this.changed();
  }

  submitBuilder() {
    if (this.step.id !== 'equation') return;
    const b = this.state.builder;
    const ans = this.step.builder.answer;
    if (b.selected.length < 2) return this.notify(t('msg.chooseTwo'), 'info');
    b.attempts++;
    const ok = ans.every((x) => b.selected.includes(x));
    b.result = ok ? 'correct' : b.attempts >= 2 ? 'revealed' : 'wrong';
    if (b.result === 'revealed') b.selected = [...ans];
    if (!ok) this.state.mistakes++;
    this.record('equation_check', { correct: ok, attempt: b.attempts });
    if (ok) this.sfx?.success();
    else this.sfx?.warn();
    this.changed();
  }

  // ------------------------------------------------------------------ quiz
  answerQuiz(choice) {
    if (this.step.id !== 'quiz') return;
    const q = this.state.quiz;
    const answer = QUIZ[q.index].answer;
    if (q.picked === answer) return; // already solved
    if (q.firstTry[q.index] === undefined) q.firstTry[q.index] = choice === answer;
    q.picked = choice;
    if (choice !== answer && !q.wrong.includes(choice)) q.wrong.push(choice);
    this.record('quiz_answer', { q: q.index + 1, choice, correct: choice === answer });
    if (choice === answer) this.sfx?.success();
    else this.sfx?.warn();
    this.changed();
  }

  nextQuiz() {
    if (this.step.id !== 'quiz') return;
    const q = this.state.quiz;
    if (q.picked !== QUIZ[q.index].answer) return;
    if (q.index < QUIZ.length - 1) {
      q.index++;
      q.picked = null;
      q.wrong = [];
      this.changed();
    } else this.goTo('end');
  }

  // ------------------------------------------------------------------ scoring
  score() {
    const s = this.state;
    const quizCorrect = s.quiz.firstTry.filter(Boolean).length;
    const tasksDone = STEPS.filter((x, i) => i < s.stepIndex).length;
    return {
      quizCorrect,
      quizTotal: QUIZ.length,
      quiz: Math.round((quizCorrect / QUIZ.length) * 100),
      whyFirstTry: s.why.attempts === 1,
      mistakes: s.mistakes,
      tasksDone,
      completed: this.step.id === 'end',
    };
  }

  report() {
    return {
      experiment: 'Single replacement reaction: Fe + CuSO4 -> FeSO4 + Cu',
      generatedAt: new Date().toISOString(),
      language: getLang(),
      durationSeconds: Math.round((Date.now() - this.state.t0) / 1000),
      score: this.score(),
      events: this.state.log,
    };
  }

  reset() {
    const { dominant, autoNarrate, assist } = this.state;
    this.state = createState();
    Object.assign(this.state, { dominant, autoNarrate, assist });
    this.record('restart');
  }
}
