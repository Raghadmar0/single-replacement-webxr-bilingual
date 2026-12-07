// Desktop / mobile HUD: renders the same view specs as the VR panels, as accessible HTML.
import { iconSVG } from './icons.js';
import { t, isRTL } from '../i18n/index.js';

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const argAttr = (a) => (a === undefined ? '' : ` data-arg='${esc(JSON.stringify(a))}'`);

export function specToHTML(spec) {
  const h = [];
  if (spec.headline) h.push(`<div class="headline">${esc(spec.headline)}</div>`);
  if (spec.eyebrow || spec.closable) {
    h.push(`<div class="p-head">${spec.eyebrow ? `<span class="eyebrow">${esc(spec.eyebrow)}</span>` : '<span></span>'}`);
    if (spec.closable) h.push(`<button class="icon-btn" data-action="${spec.closeAction || 'close'}" aria-label="Close">${iconSVG('close')}</button>`);
    h.push('</div>');
  }
  if (spec.title) h.push(`<h2>${esc(spec.title)}</h2>`);
  if (spec.stages?.length) {
    h.push(`<ol class="stages">${spec.stages.map((st) => `<li class="${st.state}"><i></i><span>${esc(st.label)}</span></li>`).join('')}</ol>`);
  }
  if (spec.meter) {
    h.push(`<div class="meter"><span>${esc(spec.meter.label)}</span><div class="bar"><i style="width:${Math.max(2, spec.meter.value * 100)}%"></i></div></div>`);
  }
  if (spec.progress !== undefined)
    h.push(`<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(spec.progress * 100)}"><i style="width:${Math.max(2, spec.progress * 100)}%"></i></div>`);
  for (const p of spec.body || []) h.push(`<p>${esc(p)}</p>`);
  if (spec.formula) {
    const lines = Array.isArray(spec.formula) ? spec.formula : [spec.formula];
    h.push(`<div class="formula" dir="ltr">${lines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`);
  }
  if (spec.series) {
    h.push(`<div class="series">${spec.series.map((e) => `<span class="${e.highlight ? 'hl' : ''}" title="${esc(e.name)}">${esc(e.sym)}</span>`).join('')}</div>`);
    const more = esc(t('ui.moreReactive'));
    const less = esc(t('ui.lessReactive'));
    h.push(`<div class="series-legend"><span>${isRTL() ? `▶ ${more}` : `◀ ${more}`}</span><span>${isRTL() ? `${less} ◀` : `${less} ▶`}</span></div>`);
  }
  if (spec.tasks?.length) {
    h.push('<ul class="tasks">');
    for (const t of spec.tasks) h.push(`<li class="${t.done ? 'done' : ''}"><span class="box">${t.done ? iconSVG('check', 14) : ''}</span>${esc(t.label)}</li>`);
    h.push('</ul>');
  }
  if (spec.prompt) h.push(`<p class="prompt">${esc(spec.prompt)}</p>`);
  if (spec.choices?.length) {
    h.push(`<div class="choices cols-${spec.choiceColumns || 1}">`);
    for (const c of spec.choices) {
      const multi = spec.choiceMode === 'multi';
      h.push(
        `<button class="choice ${c.state || ''} ${c.primary ? 'primary' : ''}" data-action="${c.action}"${argAttr(c.arg)}${c.dir ? ` dir="${c.dir}"` : ''}${c.disabled ? ' disabled' : ''}${
          multi ? ` role="checkbox" aria-checked="${!!c.state}"` : ''
        }>${multi ? `<span class="box">${c.state ? iconSVG('check', 14) : ''}</span>` : ''}<span>${esc(c.label)}</span></button>`
      );
    }
    h.push('</div>');
  }
  if (spec.status) h.push(`<div class="status ${spec.status.tone}" role="status">${esc(spec.status.text)}</div>`);
  if (spec.actions?.length) {
    h.push('<div class="actions">');
    for (const a of spec.actions)
      h.push(
        `<button class="btn ${a.primary ? 'primary' : ''}" data-action="${a.action}"${argAttr(a.arg)}${a.disabled ? ' disabled' : ''}>${a.icon ? iconSVG(a.icon) : ''}<span>${esc(a.label)}</span></button>`
      );
    h.push('</div>');
  }
  if (spec.toolbar?.length) {
    h.push(`<div class="toolbar" style="grid-template-columns:repeat(${spec.toolbar.length},1fr)">`);
    for (const t of spec.toolbar)
      h.push(`<button class="tool ${t.active ? 'active' : ''}" data-action="${t.action}"${argAttr(t.arg)} title="${esc(t.label)}">${iconSVG(t.icon, 20)}<span>${esc(t.label)}</span></button>`);
    h.push('</div>');
  }
  return h.join('');
}

export class HUD {
  constructor(app) {
    this.app = app;
    this.panel = document.getElementById('panel');
    this.subs = document.getElementById('subtitles');
    this.toastEl = document.getElementById('toast');
    this.toastTimer = null;
    this.lastHTML = '';
    document.body.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      e.preventDefault();
      const arg = btn.dataset.arg !== undefined ? JSON.parse(btn.dataset.arg) : undefined;
      this.app.dispatch(btn.dataset.action, arg);
    });
  }

  render(spec) {
    const html = specToHTML(spec);
    const modal = spec.id !== 'step';
    document.body.classList.toggle('modal-open', modal);
    this.panel.classList.toggle('modal', modal);
    if (html !== this.lastHTML) {
      // Keep keyboard focus position when re-rendering the same view.
      const focusedAction = document.activeElement?.dataset?.action;
      const focusedArg = document.activeElement?.dataset?.arg;
      this.panel.innerHTML = html;
      this.lastHTML = html;
      if (focusedAction) {
        const sel = `[data-action="${focusedAction}"]${focusedArg !== undefined ? `[data-arg='${focusedArg}']` : ''}`;
        this.panel.querySelector(sel)?.focus();
      }
    }
  }

  subtitle(text, visible) {
    this.subs.textContent = text;
    this.subs.classList.toggle('show', !!visible && !!text);
  }

  toast(text, tone = 'info') {
    this.toastEl.textContent = text;
    this.toastEl.className = `show ${tone}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toastEl.className = ''), 3200);
  }
}
