// App bootstrap: wires the lab, interaction, VR/desktop input, guidance, UI, narration and flow.
import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { buildEnvironment } from './lab/environment.js';
import { buildEquipment, FILL_TARGET_ML } from './lab/equipment.js';
import { MagnifierView } from './lab/magnifierView.js';
import { Motion } from './interaction/motion.js';
import { InteractionManager } from './interaction/manager.js';
import { PourSystem } from './interaction/pour.js';
import { PipetteSystem } from './interaction/pipette.js';
import { ReactionSim } from './chem/reaction.js';
import { Flow } from './experiment/flow.js';
import { Narrator } from './audio/narration.js';
import { Sfx } from './audio/sfx.js';
import { HUD } from './ui/hud.js';
import { VRUI } from './ui/vrUI.js';
import { Guides } from './ui/guides.js';
import { currentView, wristView } from './ui/views.js';
import { createInfoLabel, makeTextTexture, roundRect, loadFonts, redrawAllTextures } from './ui/canvasText.js';
import { Locomotion } from './xr/locomotion.js';
import { XRInput } from './xr/xrInput.js';
import { DesktopControls } from './desktop/controls.js';
import { LOCATIONS, COLORS } from './chem/content.js';
import { t, setLang, otherLang, onLangChange, hasChosenLanguage, applyDocument } from './i18n/index.js';

const app = (window.labApp = {});

function boot() {
  applyDocument(); // lang + dir on <html>, static HUD labels
  const engine = new Engine(document.getElementById('scene'));
  app.engine = engine;
  app.env = buildEnvironment(engine.scene);
  const equipment = buildEquipment(engine.scene);
  app.equipment = equipment;
  app.motion = new Motion(engine.scene);
  app.reaction = new ReactionSim();
  app.sfx = new Sfx();
  app.hud = new HUD(app);
  app.loco = new Locomotion(engine);
  Object.defineProperty(app.loco, 'snapAngleDeg', { get: () => Math.round(THREE.MathUtils.radToDeg(app.loco.snapAngle)) });

  const infoLabel = createInfoLabel(0.15);
  engine.scene.add(infoLabel);

  app.flow = new Flow({
    eq: equipment,
    reaction: app.reaction,
    sfx: app.sfx,
    notify: (text, tone) => notify(text, tone),
    onChange: () => scheduleRefresh(),
    onStepEnter: (step) => onStepEnter(step),
    onPPE: (id) => onPPE(id),
  });

  const rules = {
    canGrab: (item) => app.flow.canGrab(item),
    canPour: (b, tube) => app.flow.canPour(b, tube),
    canInsert: (m, tube) => app.flow.canInsert(m, tube),
    onTouch: (item) => app.flow.onTouch(item),
    onInspect: (item) => app.flow.onInspect(item),
    onGrab: (item) => {
      if (item.kind === 'bottle') item.setCapOff(true);
      app.sfx.click();
      app.flow.onGrab(item);
    },
    onPlaced: (item, where, target) => {
      if (where === 'slot' || where === 'tube') app.sfx.clink();
      app.flow.onPlaced(item, where, target);
    },
    onFilled: () => app.flow.onFilled(),
    pourLimit: (tube) => app.flow.pourLimit(tube),
    canFillPipette: (p, b) => app.flow.canFillPipette(p, b),
    canDrop: (p, tube) => app.flow.canDrop(p, tube),
    dropLimit: (tube) => app.flow.dropLimit(tube),
    onPipetteFilled: (p) => app.flow.onPipetteFilled(p),
    onDropLanded: (tube, v) => {
      app.sfx.drip();
      app.flow.onDropLanded(tube, v);
    },
    // Hover cards only where they help (learning the materials, choosing the solution), never over the reaction.
    showInfo: (item) => {
      const id = app.flow.step.id;
      return id === 'meet' || ((id === 'takeBottle' || id === 'pour') && item.kind === 'bottle');
    },
    notify: (text, tone) => notify(text, tone),
  };
  app.interaction = new InteractionManager({ scene: engine.scene, motion: app.motion, equipment, rules, infoLabel });
  app.pour = new PourSystem(engine.scene, equipment, rules, app.sfx, app);
  app.pipette = new PipetteSystem(engine.scene, equipment, rules, app.sfx, app);

  // The single floor marker is clickable (pointer/pinch/mouse) to return to the bench.
  for (const m of app.env.markers) {
    app.interaction.addRayTarget({ object: m, onHover: () => (m.userData.hoverT = 0.15), onClick: () => app.dispatch('goto', m.userData.key) });
  }

  app.narrator = new Narrator({
    onSubtitle: (text, i, n, playing) => {
      app.hud.subtitle(text, playing);
      app.vrUI?.subtitle(text, playing);
    },
    onState: () => scheduleRefresh(),
  });
  app.narrator.loadManifest();

  app.xrInput = new XRInput({
    engine,
    manager: app.interaction,
    locomotion: app.loco,
    onButton: (name) => {
      if (name === 'primary') app.dispatch(app.flow.state.mode === 'menu' ? 'closeMenu' : 'openMenu');
      if (name === 'secondary') app.dispatch('goto', 'bench');
    },
  });
  app.vrUI = new VRUI(app);
  app.guides = new Guides(app);
  app.magnifierView = new MagnifierView(app);
  app.desktop = new DesktopControls(app);
  app.loco.onTeleport((loc) => {
    app.desktop.syncFromRig();
    app.vrUI.onTeleport(loc);
  });

  buildGogglesOverlay();
  setupEnvironmentMap();
  setupXRButton();
  engine.quality.onChange(() => scheduleRefresh());

  engine.onUpdate(frame);
  app.loco.teleportTo(LOCATIONS.bench.pos[0], LOCATIONS.bench.pos[2], 0, { instant: true });
  refresh();
  onLangChange(onLanguageChanged);
  loadFonts().then(() => {
    redrawAllTextures();
    app.interaction.infoLabel.userData.invalidate?.();
    app.guides.relocalize();
    refresh();
  });
  document.getElementById('loading')?.classList.add('done');
}

// ------------------------------------------------------------------ refresh / notifications
let refreshQueued = false;
function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    refresh();
  });
}

function refresh() {
  app.hud.render(currentView(app));
  app.vrUI.refresh();
  const s = app.flow.state;
  const ppe = document.getElementById('ppe-chip');
  if (ppe) {
    ppe.innerHTML = ['goggles', 'gloves']
      .map((k) => `<span class="${s.ppe[k] ? 'on' : ''}">${t(k === 'goggles' ? 'ui.ppeGoggles' : 'ui.ppeGloves')}</span>`)
      .join('');
  }
}

app.currentSpec = () => currentView(app);
app.wristSpec = () => wristView(app);
Object.defineProperty(app, 'languageChosen', { get: () => hasChosenLanguage() });
Object.defineProperty(app, 'panelSummoned', { get: () => !!app.vrUI?.summoned });

let lastToast = '';
let lastToastT = 0;
function notify(text, tone = 'info') {
  if (!text) return;
  const now = performance.now();
  if (text === lastToast && now - lastToastT < 1500) return;
  lastToast = text;
  lastToastT = now;
  app.hud.toast(text, tone);
  app.vrUI?.toast(text, tone);
  if (tone === 'warn') app.sfx.warn();
}
app.notify = notify;

function onStepEnter(step) {
  app.helpOpen = false;
  app.narrator.load(step);
  if (app.flow.state.autoNarrate) app.narrator.play();
  scheduleRefresh();
}

function onPPE(id) {
  const eq = app.equipment;
  app.sfx.success();
  if (id === 'goggles') {
    eq.ppe.goggles.root.visible = false;
    app.gogglesOverlay.visible = true;
    document.body.classList.add('goggles-on');
  }
  if (id === 'gloves') app.xrInput.setStyle({ gloves: true });
}

// ------------------------------------------------------------------ language switching
// Switching never touches experiment state: we only re-render text, posters, labels and narration.
function onLanguageChanged(lang) {
  redrawAllTextures();
  app.interaction.infoLabel.userData.invalidate?.();
  app.guides.relocalize();
  if (app.xrStatus) document.getElementById('xr-status').textContent = t(app.xrStatus.key);
  if (app.flow.state.started) app.narrator.relocalize(app.flow.step);
  app.flow.record('language_changed', { lang });
  app.vrUI.relocalize();
  refresh();
  notify(t('msg.languageChanged'), 'ok');
}

// ------------------------------------------------------------------ goggles overlay (VR periphery)
function buildGogglesOverlay() {
  const tex = makeTextTexture(512, 384, (x, w, h) => {
    x.fillStyle = 'rgba(40,52,64,0.45)';
    x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = 'destination-out';
    roundRect(x, w * 0.07, h * 0.08, w * 0.86, h * 0.84, h * 0.22);
    x.fill();
    x.globalCompositeOperation = 'source-over';
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.255),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })
  );
  m.position.z = -0.12;
  m.renderOrder = 900;
  m.visible = false;
  m.userData.noRaycast = true;
  app.engine.camera.add(m);
  app.gogglesOverlay = m;
}

// ------------------------------------------------------------------ reflections from the lab itself
function setupEnvironmentMap() {
  const { renderer, scene } = app.engine;
  const pm = new THREE.PMREMGenerator(renderer);
  const glassItems = app.equipment.items.filter((i) => i.kind === 'tube' || i.kind === 'bottle');
  glassItems.forEach((i) => (i.root.visible = false));
  scene.position.set(0, -1.15, 0.6); // capture from bench height
  scene.updateMatrixWorld(true);
  const rt = pm.fromScene(scene, 0.02);
  scene.position.set(0, 0, 0);
  scene.updateMatrixWorld(true);
  glassItems.forEach((i) => (i.root.visible = true));
  scene.environment = rt.texture;
  scene.environmentIntensity = 0.7;
  pm.dispose();
}

// ------------------------------------------------------------------ WebXR session
function setupXRButton() {
  const btn = document.getElementById('btn-vr');
  const status = document.getElementById('xr-status');
  const set = (key, ok) => {
    app.xrStatus = { key, ok };
    status.textContent = t(key);
    status.classList.toggle('ok', !!ok);
  };
  btn.hidden = true;
  if (!window.isSecureContext) return set('ui.xrNeedsHttps');
  if (!navigator.xr) return set('ui.xrNoApi');
  Promise.race([navigator.xr.isSessionSupported('immersive-vr'), new Promise((r) => setTimeout(() => r(false), 5000))])
    .then((ok) => {
      if (!ok) return set('ui.xrNoHeadset');
      set('ui.xrReady', true);
      btn.hidden = false;
    })
    .catch(() => set('ui.xrCheckFailed'));

  btn.addEventListener('click', async () => {
    const r = app.engine.renderer;
    if (r.xr.isPresenting) return r.xr.getSession()?.end();
    btn.disabled = true;
    try {
      app.sfx.unlock();
      await app.xrInput.prepareHands();
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
      await r.xr.setSession(session);
    } catch (err) {
      console.warn('XR session failed', err);
      notify(t('msg.vrFailed', { error: err?.message || err }), 'warn');
    } finally {
      btn.disabled = false;
    }
  });

  const r = app.engine.renderer;
  r.xr.addEventListener('sessionstart', () => {
    document.body.classList.add('in-xr');
    btn.querySelector('span').dataset.i18n = 'ui.exitVR';
    btn.querySelector('span').textContent = t('ui.exitVR');
    app.flow.record('vr_session_start');
    app.needsXRPlacement = 2; // wait a couple of frames for a valid head pose
  });
  r.xr.addEventListener('sessionend', () => {
    document.body.classList.remove('in-xr');
    btn.querySelector('span').dataset.i18n = 'ui.enterVR';
    btn.querySelector('span').textContent = t('ui.enterVR');
    app.vrUI.stop();
    for (const it of app.interaction.interactors) if (it.held && it.type !== 'mouse') app.interaction.release(it);
    app.engine.rig.position.y = 0;
    app.desktop.syncFromRig();
    app.engine.resize();
    app.flow.record('vr_session_end');
    if (app.pendingDownload) {
      app.pendingDownload = false;
      downloadReport();
    }
    refresh();
  });
}

function downloadReport() {
  const blob = new Blob([JSON.stringify(app.flow.report(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `single-replacement-report-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
  app.flow.record('report_downloaded');
}

// ------------------------------------------------------------------ actions (every button lands here)
function setPaused(on) {
  app.reaction.paused = on;
  app.interaction.enabled = !on;
  if (on) {
    app.narrator.pause();
    for (const it of app.interaction.interactors) if (it.held) app.interaction.release(it, { silent: true });
  }
}

app.dispatch = (action, arg) => {
  const flow = app.flow;
  const s = flow.state;
  app.sfx.unlock();
  app.sfx.click();
  const modeChange = () => {
    app.vrUI.onModeChange();
    refresh();
  };
  switch (action) {
    case 'setLang':
      setLang(arg);
      flow.record('language_selected', { lang: arg });
      return modeChange();
    case 'toggleLang':
      setLang(otherLang());
      return modeChange();
    case 'start':
      setPaused(false);
      flow.start();
      return modeChange();
    case 'openMenu':
      s.info = null;
      if (s.started) setPaused(true);
      s.prevMode = s.mode === 'menu' ? s.prevMode : s.mode;
      s.mode = 'menu';
      return modeChange();
    case 'closeMenu':
      if (!s.started) return;
      s.info = null;
      s.mode = s.prevMode && s.prevMode !== 'menu' ? s.prevMode : 'experiment';
      setPaused(false);
      return modeChange();
    case 'info':
      s.info = arg;
      return modeChange();
    case 'confirmRestart':
      s.info = 'confirmRestart';
      return modeChange();
    case 'back':
    case 'close':
      s.info = null;
      return modeChange();
    case 'restart':
      return restart();
    case 'exitVR':
      return app.engine.renderer.xr.getSession()?.end();
    case 'next':
      flow.next();
      return refresh();
    case 'quiz':
      return flow.answerQuiz(arg);
    case 'nextQuiz':
      return flow.nextQuiz();
    case 'pause':
      if (!s.started || s.mode === 'menu') return;
      s.prevMode = s.mode;
      s.mode = 'paused';
      setPaused(true);
      flow.record('pause');
      return modeChange();
    case 'resume':
      s.mode = s.prevMode && s.prevMode !== 'paused' && s.prevMode !== 'menu' ? s.prevMode : 'experiment';
      setPaused(false);
      flow.record('resume');
      return modeChange();
    case 'toggleAssist':
      s.assist = !s.assist;
      return refresh();
    case 'toggleTile':
      return flow.toggleTile(arg);
    case 'submitBuilder':
      return flow.submitBuilder();
    case 'help':
      app.helpOpen = !app.helpOpen;
      return refresh();
    case 'narrToggle':
      app.narrator.toggle();
      if (app.narrator.mode === 'text' && app.narrator.isPlaying) notify(app.narrator.statusText, 'info');
      return refresh();
    case 'narrReplay':
      app.narrator.replay();
      if (app.narrator.mode === 'text') notify(app.narrator.statusText, 'info');
      return refresh();
    case 'goto':
      app.loco.goTo(arg || 'bench');
      notify(t('msg.backAtBench'), 'ok');
      return;
    case 'turn':
      return app.loco.snapTurn(arg);
    case 'summonPanel':
      return app.vrUI.toggleSummon();
    case 'toggleDominant':
      s.dominant = s.dominant === 'right' ? 'left' : 'right';
      return refresh();
    case 'toggleAutoNarrate':
      s.autoNarrate = !s.autoNarrate;
      if (!s.autoNarrate) app.narrator.pause();
      return refresh();
    case 'cycleQuality':
      app.engine.quality.cycleMode();
      return refresh();
    case 'cycleSnap': {
      const opts = [30, 45, 22.5];
      const cur = app.loco.snapAngleDeg;
      app.loco.snapAngle = THREE.MathUtils.degToRad(opts[(opts.findIndex((o) => Math.round(o) === cur) + 1) % opts.length]);
      return refresh();
    }
    case 'download':
      if (app.engine.isXR) {
        app.pendingDownload = true;
        notify(t('msg.reportLater'), 'ok');
      } else downloadReport();
      return;
    default:
      console.warn('Unknown action', action);
  }
};

function restart() {
  const eq = app.equipment;
  app.narrator.stop();
  app.reaction.reset();
  app.interaction.resetAll();
  for (const s of eq.slots) s.occupant = null;
  for (const tube of eq.tubes) {
    tube.slot = null;
    tube.insert = null;
    tube.contents = null;
    tube.setVolume(0);
    tube.setLiquidColor(COLORS.cuso4, 0.82);
  }
  const nail = eq.nail;
  nail.inTube = null;
  nail.grabbable = true;
  nail.setCoating(0, 0);
  nail.metalMat.color.setHex(COLORS.iron);
  for (const b of Object.values(eq.bottles)) b.resetBottle();
  app.pour.reset();
  app.pipette.reset();
  for (const p of Object.values(eq.ppe)) p.root.visible = true;
  app.xrInput.setStyle({ coat: false, gloves: false });
  app.gogglesOverlay.visible = false;
  document.body.classList.remove('goggles-on');
  setPaused(false);
  app.flow.reset();
  app.flow.start();
  app.loco.goTo('bench');
  app.vrUI.summoned = false;
  app.vrUI.onModeChange();
  notify(t('msg.restarted'), 'ok');
  refresh();
}

// ------------------------------------------------------------------ frame loop
let refreshTimer = 0;
const _head = new THREE.Vector3();
function frame(dt, time) {
  const e = app.engine;
  if (e.isXR && app.needsXRPlacement) {
    app.needsXRPlacement--;
    if (app.needsXRPlacement === 0) {
      e.rig.position.set(0, 0, 0);
      e.rig.rotation.set(0, 0, 0);
      app.loco.teleportTo(LOCATIONS.bench.pos[0], LOCATIONS.bench.pos[2], 0, { instant: true });
      app.vrUI.start();
    }
  }
  // The reactivity tiles exist only during their task.
  const showTiles = app.flow.state.mode === 'experiment' && app.flow.step.id === 'why';
  for (const tile of app.equipment.tiles) tile.root.visible = showTiles;

  app.xrInput.update(dt);
  app.desktop.update(dt);
  app.interaction.update(dt);
  app.motion.update(dt);
  const frozen = app.flow.state.mode === 'paused';
  app.pour.update(frozen ? 0 : dt, time, frozen ? [] : app.interaction.heldItems());
  app.pipette.update(frozen ? 0 : dt);
  {
    // Ready ring (target can receive liquid right now) + live volume gauge during the transfer stage.
    const id = app.flow.step.id;
    const dropReady = app.pipette.overTarget && app.equipment.pipette.volume > 0 && (id === 'addDrops' || id === 'fillPipette') ? app.pipette.overTarget : null;
    const transfer = app.flow.state.mode === 'experiment' && ['pour', 'takePipette', 'fillPipette', 'addDrops'].includes(id);
    e.getHead(_head);
    app.pour.updateIndicators(time, _head, app.pour.ready || dropReady, transfer ? app.flow.tube : null, id === 'pour' ? 8 : 10);
  }
  app.reaction.update(dt);
  app.loco.update(dt);
  app.magnifierView.update(dt);
  app.guides.update(time);
  app.vrUI.update(dt);
  app.xrInput.updateRays((it) => it._nearPanel);
  // Floor marker hover feedback
  for (const m of app.env.markers) {
    m.userData.hoverT = Math.max(0, (m.userData.hoverT || 0) - dt);
    m.userData.ring.material.opacity = m.userData.hoverT > 0 ? 0.95 : 0.5;
  }
  const lbl = app.interaction.infoLabel;
  if (lbl.visible) {
    e.getHead(_head);
    lbl.lookAt(_head);
  }
  // Live progress while the reaction runs
  refreshTimer += dt;
  if (refreshTimer > 0.4 && app.flow.state.reaction === 'running' && !app.reaction.paused) {
    refreshTimer = 0;
    refresh();
  }
  app.xrInput.endFrame();
  app.desktop.endFrame();
}

try {
  boot();
} catch (err) {
  console.error(err);
  const l = document.getElementById('loading');
  if (l) l.textContent = `Sorry, the lab could not start · تعذّر تشغيل المختبر: ${err.message}`;
}

export { FILL_TARGET_ML };
