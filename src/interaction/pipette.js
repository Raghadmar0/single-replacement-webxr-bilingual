// Dropper (transfer pipette) interaction.
//  Fill:     tip in the solution → squeeze the bulb, then release → liquid is drawn up (up to 3 mL).
//  Dispense: tip above the test tube (generous zone) → squeeze → single drops (0.05 mL each) fall.
//            A drop adds its volume to the tube only when it lands: the level and the state always match.
//            Drops stop automatically at the 10 mL line, so the student measures exactly.
//  Input:    hands = pinch tighter on the bulb · controllers = trigger (or grip) · desktop = hold F / button.
//  Assist:   keeping the tip still in the liquid, or above the tube, for a moment does the squeezing for you.
import * as THREE from 'three';
import { PIPETTE, FILL_TARGET_ML } from '../lab/equipment.js';
import { Drop } from '../lab/liquid.js';
import { COLORS } from '../chem/content.js';
import { t } from '../i18n/index.js';

const _tip = new THREE.Vector3();
const _tm = new THREE.Vector3();
const _b = new THREE.Vector3();
const GRAVITY = -9.8;
const DROP_INTERVAL = 0.14; // ~7 drops per second while squeezing

export class PipetteSystem {
  constructor(scene, equipment, rules, sfx, app) {
    this.eq = equipment;
    this.p = equipment.pipette;
    this.rules = rules;
    this.sfx = sfx;
    this.app = app;
    this.drops = Array.from({ length: 12 }, () => new Drop(scene));
    this.inFlight = 0; // mL falling right now (counted before landing so we never overshoot)
    this.cooldown = 0;
    this.wasSqueezing = false;
    this.squeezedInLiquid = false;
    this.filling = 0; // mL still being drawn up (smooth animation)
    this.fillSource = null;
    this.dwellLiquid = 0;
    this.dwellTarget = 0;
    this.warnCooldown = 0;
    this.overTarget = null;
    this.inLiquid = null;
  }

  /** Is the tip below the liquid surface inside a source bottle? */
  findSource(tip) {
    for (const b of Object.values(this.eq.bottles)) {
      if (b.state === 'held' || b.volume <= 0) continue;
      const base = b.root.localToWorld(_b.set(0, 0, 0));
      const dh = Math.hypot(tip.x - base.x, tip.z - base.z);
      const level = b.liquidBody.levelPoint.y;
      if (dh < 0.024 && tip.y < level - 0.002 && tip.y > base.y) return b;
    }
    return null;
  }

  /** Is the tip above (or just inside the mouth of) the tube in the rack? */
  findTarget(tip) {
    for (const tube of this.eq.tubes) {
      if (!tube.slot) continue;
      tube.getMouth(_tm);
      const dh = Math.hypot(tip.x - _tm.x, tip.z - _tm.z);
      const dy = tip.y - _tm.y;
      if (dh < 0.06 && dy > -0.03 && dy < 0.13) return tube;
    }
    return null;
  }

  update(dt) {
    const p = this.p;
    this.cooldown -= dt;
    this.warnCooldown -= dt;
    this.overTarget = null;
    this.inLiquid = null;
    this.updateDrops(dt);

    // Smoothly finish drawing up liquid.
    if (this.filling > 0 && this.fillSource) {
      const step = Math.min(this.filling, dt * 4.5);
      this.filling -= step;
      p.setVolume(p.volume + step);
      this.fillSource.setVolume(this.fillSource.volume - step);
      if (this.filling <= 1e-6) {
        this.filling = 0;
        this.rules.onPipetteFilled?.(p);
      }
    }

    const it = p.heldBy;
    if (!it || p.state !== 'held') {
      p.setSqueeze(0);
      this.wasSqueezing = false;
      this.dwellLiquid = this.dwellTarget = 0;
      return;
    }
    const assist = this.app?.flow?.state.assist !== false;
    p.getTip(_tip);
    const source = this.findSource(_tip);
    const target = this.findTarget(_tip);
    this.inLiquid = source;
    this.overTarget = target;
    let squeezing = !!it.squeezing;

    // ---- assisted squeezing (dwell) ----
    this.dwellLiquid = source && p.volume < PIPETTE.capacityMl - 0.05 ? this.dwellLiquid + dt : 0;
    this.dwellTarget = target && p.volume > 0 ? this.dwellTarget + dt : 0;
    let autoFill = false;
    if (assist && it.type !== 'mouse') {
      if (this.dwellLiquid > 0.8) autoFill = true;
      if (this.dwellTarget > 0.6) squeezing = true;
    }

    // ---- filling: squeeze, then release, with the tip in the liquid ----
    if (source) {
      const ok = this.rules.canFillPipette?.(p, source);
      if (ok !== true) {
        if (squeezing && typeof ok === 'string') this.hint(ok, 'warn');
      } else {
        if (squeezing && !this.wasSqueezing) this.squeezedInLiquid = true;
        const released = !squeezing && this.wasSqueezing && this.squeezedInLiquid;
        if ((released || autoFill) && this.filling === 0 && p.volume < PIPETTE.capacityMl - 0.01) {
          const want = Math.min(PIPETTE.capacityMl - p.volume, source.volume);
          this.filling = want;
          this.fillSource = source;
          p.liqMat.color.setHex(COLORS[source.chem]);
          p.contents = source.chem;
          this.squeezedInLiquid = false;
          this.dwellLiquid = -10; // one assisted fill per dip
          this.sfx?.click();
        }
      }
    } else if (!squeezing) this.squeezedInLiquid = false;

    // ---- dispensing drops above the tube ----
    if (squeezing && !source) {
      if (!target) {
        if (p.volume > 0) this.hint(t('msg.dropperOverTube'));
      } else if (p.volume > 0) {
        const ok = this.rules.canDrop?.(p, target);
        if (ok !== true) {
          if (typeof ok === 'string') this.hint(ok, 'warn');
        } else if (this.cooldown <= 0) {
          const limit = this.rules.dropLimit?.(target) ?? FILL_TARGET_ML;
          const room = limit - (target.volume + this.inFlight);
          if (room > 1e-4) {
            const vol = Math.min(PIPETTE.dropMl, room, p.volume);
            this.emitDrop(target, vol, p.contents || 'cuso4');
            p.setVolume(p.volume - vol);
            this.cooldown = DROP_INTERVAL;
          }
        }
      }
    }
    p.setSqueeze(squeezing ? 1 : 0);
    this.wasSqueezing = squeezing;
  }

  emitDrop(tube, vol, chem) {
    const d = this.drops.find((x) => !x.active);
    if (!d) return;
    d.active = true;
    d.vol = vol;
    d.tube = tube;
    d.chem = chem;
    d.mesh.visible = true;
    d.mesh.material.color.setHex(COLORS[chem]);
    d.mesh.position.copy(_tip).y -= 0.002;
    d.vel.set(0, -0.15, 0);
    this.inFlight += vol;
  }

  updateDrops(dt) {
    for (const d of this.drops) {
      if (!d.active) continue;
      d.vel.y += GRAVITY * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      const tube = d.tube;
      // Keep the drop inside the tube once it passes the mouth (no splashing out).
      tube.getMouth(_tm);
      if (d.mesh.position.y < _tm.y) {
        d.mesh.position.x += (_tm.x - d.mesh.position.x) * Math.min(1, dt * 20);
        d.mesh.position.z += (_tm.z - d.mesh.position.z) * Math.min(1, dt * 20);
      }
      const surfaceY = tube.root.localToWorld(_b.set(0, Math.max(0.003, tube.liquidHeight || 0), 0)).y;
      if (d.mesh.position.y <= surfaceY) {
        // Landed: only now does the tube volume change.
        d.active = false;
        d.mesh.visible = false;
        this.inFlight = Math.max(0, this.inFlight - d.vol);
        if (!tube.contents) {
          tube.contents = d.chem;
          tube.setLiquidColor(COLORS[d.chem], 0.84);
        }
        tube.setVolume(Math.min(FILL_TARGET_ML, tube.volume + d.vol));
        this.rules.onDropLanded?.(tube, d.vol);
      }
    }
  }

  hint(text, tone = 'info') {
    if (this.warnCooldown > 0) return;
    this.rules.notify(text, tone);
    this.warnCooldown = 3;
  }

  reset() {
    for (const d of this.drops) {
      d.active = false;
      d.mesh.visible = false;
    }
    this.inFlight = 0;
    this.filling = 0;
    this.fillSource = null;
    this.p.setVolume(0);
    this.p.setSqueeze(0);
    this.p.contents = null;
  }
}
