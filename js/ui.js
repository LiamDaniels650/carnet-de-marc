// Petites briques d'interface. Le contenu passe toujours en texte, jamais en HTML.

const NS = 'http://www.w3.org/2000/svg';

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  fill(el, attrs, kids);
  return el;
}
export function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
function fill(el, attrs, kids) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x != null && x !== false));
}

const ICONS = {
  search: 'M15.5 15.5L21 21M17 10a7 7 0 1 1-14 0a7 7 0 0 1 14 0',
  plus: 'M12 4v16M4 12h16', minus: 'M4 12h16', back: 'M15 4l-8 8l8 8', next: 'M9 4l8 8l-8 8',
  close: 'M5 5l14 14M19 5L5 19', up: 'M5 15l7-7l7 7', down: 'M5 9l7 7l7-7',
  pen: 'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4', marker: 'M6 14l8-10l6 5l-8 10H8zM4 21h16',
  eraser: 'M8 20l-5-5L14 4l7 7l-9 9zM8 9.5l7 7M12 20h9', undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-4',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', more: 'M5 12h.01M12 12h.01M19 12h.01',
  gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 7m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M8 17m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  metro: 'M8 3h8l4 18H4zM12 16l6-10M6 16h12', list: 'M4 6h16M4 12h16M4 18h10', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  star: 'M12 3l2.8 5.9l6.4.8l-4.7 4.4l1.2 6.4L12 17.4l-5.7 3.1l1.2-6.4L2.8 9.7l6.4-.8z',
  sliders: 'M6 4v16M12 4v16M18 4v16M3.5 9h5M9.5 15h5M15.5 8h5',
};
export const icon = (name, size = 24) => s('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'ic ic-' + name, 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));
export const play = () => s('svg', { viewBox: '0 0 24 24', width: 20, height: 20, class: 'solid', 'aria-hidden': 'true' }, s('path', { d: 'M5 2l16 10L5 22z' }));
export const pause = () => s('svg', { viewBox: '0 0 24 24', width: 20, height: 20, class: 'solid', 'aria-hidden': 'true' }, s('path', { d: 'M5 3h5v18H5zM14 3h5v18h-5z' }));

export const iconBtn = (name, label, onclick, cls = '') => h('button', { type: 'button', class: 'ib ' + cls, 'aria-label': label, title: label, onclick }, icon(name));

export function stepper(label, value, change, opt = {}) {
  const out = h('output', {}, String(value));
  const mk = (d, n) => h('button', { type: 'button', class: 'rd', 'aria-label': `${label} : ${d < 0 ? 'moins' : 'plus'}`, onclick: () => { out.textContent = String(change(d)); } }, icon(n, 20));
  const el = h('div', { class: 'step ' + (opt.cls || '') }, mk(-1, 'minus'), h('div', { class: 'sv' }, h('span', {}, label), out), mk(1, 'plus'));
  el.set = (v) => { out.textContent = String(v); };
  return el;
}

export function segmented(label, options, value, onpick) {
  const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [v, t] of options) {
    wrap.append(h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: (e) => {
      for (const b of wrap.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      onpick(v);
    } }, t));
  }
  return wrap;
}

let toastTimer;
export function toast(msg, action) {
  const box = document.getElementById('toast');
  box.replaceChildren(h('span', {}, msg));
  if (action) box.append(h('button', { type: 'button', onclick: () => { box.hidden = true; action.run(); } }, action.label));
  box.hidden = false;
  clearTimeout(toastTimer);
  if (!action?.stay) toastTimer = setTimeout(() => { box.hidden = true; }, action ? 7000 : 3200);
}

export function dialog(title, body, { cls = '', onclose } = {}) {
  const d = h('dialog', { class: cls, 'aria-label': title });
  d.append(h('div', { class: 'dh' }, h('h2', {}, title), iconBtn('close', 'Fermer', () => d.close())), h('div', { class: 'db' }, body));
  d.addEventListener('click', (e) => { if (e.target === d && !d.dataset.sure) d.close(); });
  d.addEventListener('close', () => { d.remove(); onclose?.(); });
  document.body.append(d);
  d.showModal();
  return d;
}

export function confirmBox(title, text, yes, danger = true) {
  return new Promise((ok) => {
    let answer = false;
    const d = dialog(title, [h('p', {}, text), h('div', { class: 'row end' },
      h('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Annuler'),
      h('button', { type: 'button', class: 'btn ' + (danger ? 'danger' : ''), onclick: () => { answer = true; d.close(); } }, yes))],
    { cls: 'small', onclose: () => ok(answer) });
  });
}

export function pickFiles({ accept, multiple = true } = {}) {
  return new Promise((ok) => {
    const i = h('input', { type: 'file', accept, multiple, style: 'display:none' });
    i.addEventListener('change', () => { ok([...i.files]); i.remove(); });
    i.addEventListener('cancel', () => { ok([]); i.remove(); });
    document.body.append(i);
    i.click();
  });
}

export function chordSvg(f, size = 92) {
  const used = f.filter((v) => v);
  const max = Math.max(0, ...used);
  const base = max > 4 ? Math.min(...used) : 1;
  const X0 = 22;
  const g = s('svg', { viewBox: '0 0 92 92', width: size, height: size, class: 'cd', 'aria-hidden': 'true' });
  let grid = '';
  for (let i = 0; i < 6; i++) grid += `M${X0 + i * 12} 16V80`;
  for (let i = 0; i < 5; i++) grid += `M${X0} ${16 + i * 16}H${X0 + 60}`;
  g.append(s('path', { d: grid, class: 'grid' }));
  if (base === 1) g.append(s('path', { d: `M${X0 - 1} 16H${X0 + 61}`, class: 'nut' }));
  else { const t = s('text', { x: X0 - 8, y: 29, 'text-anchor': 'end' }); t.textContent = base; g.append(t); }
  f.forEach((v, i) => {
    const x = X0 + i * 12;
    if (v === null) g.append(s('path', { d: `M${x - 3} 5l6 6m0-6l-6 6`, class: 'mark' }));
    else if (v === 0) g.append(s('circle', { cx: x, cy: 8, r: 3, class: 'mark' }));
    else g.append(s('circle', { cx: x, cy: 24 + (v - base) * 16, r: 5.2, class: 'dot' }));
  });
  // Barré : au moins deux cordes sur la case la plus basse, sans corde à vide.
  const low = f.map((v, i) => (v === base ? i : -1)).filter((i) => i >= 0);
  if (low.length > 1 && !f.includes(0) && max - base >= 1) g.append(s('path', { d: `M${X0 + low[0] * 12} 24H${X0 + low[low.length - 1] * 12}`, class: 'barre' }));
  return g;
}
