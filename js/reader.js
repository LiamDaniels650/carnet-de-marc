// Lecture d'un morceau : texte avec accords, PDF ou photos, défilement et annotations.
import { h, s, icon, iconBtn, stepper, segmented, play, pause, toast, dialog, chordSvg } from './ui.js';
import * as db from './db.js';
import { parseSong, words, chordName, moved, diagram, keyName, useFlats, capoIdeas } from './chords.js';
import { metro, metroPanel } from './metronome.js';
import { TUNINGS, tunerPanel } from './tuner.js';
import { player } from './player.js';

const mod = (n) => ((n % 12) + 12) % 12;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const COLORS = [['#c62828', 'Rouge'], ['#1565c0', 'Bleu'], ['#14706e', 'Vert'], ['#2b140b', 'Brun']];
const HIGH = [['#ffd400', 'Jaune'], ['#ff8a65', 'Corail'], ['#4dd0c5', 'Turquoise'], ['#b39ddb', 'Mauve']];

let pdfLib;
async function loadPdf(buf) {
  if (!pdfLib) {
    pdfLib = await import('../lib/pdf.min.mjs');
    pdfLib.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfLib.getDocument({
    data: new Uint8Array(buf.slice(0)), isEvalSupported: false,
    standardFontDataUrl: new URL('../lib/standard_fonts/', import.meta.url).href,
  }).promise;
}

export async function openReader(root, song, ctx) {
  // ctx : { prefs, list: {name, index, total, next, prev}, back, edit, menu, onsave }
  const isText = song.type === 'text';
  const parsed = isText ? parseSong(song.text) : null;
  const capo0 = song.capo0 || 0;
  // Taille mémorisée à part sur téléphone : le réglage de la tablette n'est pas touché.
  const SZ = Math.min(innerWidth, innerHeight) < 600 ? 'sizeS' : 'size';
  song[SZ] ||= SZ === 'sizeS' ? 21 : 30;
  song.zoom ||= 1;
  song.speed ||= 5;
  song.shift ||= 0;
  song.capo ??= capo0;
  song.fit ||= 'width';
  song.ink ||= [];
  if (song.diagrams === undefined) song.diagrams = true;

  let alive = true;
  let saveTimer;
  let dirty = false;
  const flush = () => { clearTimeout(saveTimer); if (dirty) { dirty = false; return ctx.onsave(song); } };
  const save = () => { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); };

  const content = h('div', { class: isText ? 'song' : 'pages' });
  const scroller = h('div', { class: 'scroller', tabindex: '0', 'aria-label': 'Partition' }, content);
  const subtitle = h('p', { class: 'sub' });
  const ink = new Map(); // élément de page (ou contenu texte) -> calque SVG

  // --- Texte ---------------------------------------------------------------
  const lineEls = [];
  const played = () => song.shift + capo0 - song.capo; // décalage des accords joués
  function label(c) {
    const n = played();
    const k = parsed.key && { r: mod(parsed.key.r + n), m: parsed.key.m };
    return chordName(c, n, useFlats(k), ctx.prefs.notation);
  }
  const chordBtn = (c) => h('button', { type: 'button', class: 'ch', onclick: (e) => { e.stopPropagation(); showChord(c); } }, label(c));

  function showChord(c) {
    const m = moved(c, played());
    const d = diagram(m);
    dialog(label(c), h('div', { class: 'onechord' }, chordSvg(d.f, 230), !d.exact && h('p', { class: 'hint' }, 'Version simplifiée de cet accord.')), { cls: 'small' });
  }

  function renderText() {
    content.style.fontSize = song[SZ] + 'px';
    lineEls.length = 0;
    const kids = [];
    if (song.diagrams && parsed.chords.length) {
      const uniq = [...new Map(parsed.chords.map((c) => [`${c.r}|${c.s}|${c.b ?? ''}`, c])).values()];
      kids.push(h('div', { class: 'strip' }, uniq.map((c) => h('button', { type: 'button', class: 'cdb', 'aria-label': 'Accord ' + label(c), onclick: (e) => { e.stopPropagation(); showChord(c); } }, h('b', {}, label(c)), chordSvg(diagram(moved(c, played())).f, 84)))));
    }
    for (const l of parsed.lines) {
      let el;
      if (l.t === 'g') el = h('div', { class: 'ln gap' });
      else if (l.t === 'h') el = h('div', { class: 'ln head' }, l.text);
      else if (l.t === 'n') el = h('div', { class: 'ln note' }, l.text);
      else if (l.t === 't') el = h('div', { class: 'ln tab' }, l.text || ' ');
      else if (l.t === 'o') el = h('div', { class: 'ln only' }, l.items.map((x) => (x.c ? chordBtn(x.c) : h('span', {}, x.s))));
      else if (!l.ch.length) el = h('div', { class: 'ln' }, l.text);
      else el = h('div', { class: 'ln withch' }, words(l).map((w) => h('span', { class: 'w' }, w.map((g) => h('span', { class: 'g' }, g.c ? chordBtn(g.c) : h('span', { class: 'ch none' }, '\u200b'), h('span', { class: 'ly' }, g.text))))));
      lineEls.push(el);
      kids.push(el);
    }
    if (!parsed.lines.length) kids.push(h('p', { class: 'hint' }, 'Ce morceau est vide. Touche le menu puis « Modifier » pour coller les paroles.'));
    content.replaceChildren(...kids);
    const layer = s('svg', { class: 'ink' });
    content.append(layer);
    ink.clear();
    ink.set(content, layer);
    requestAnimationFrame(drawInk);
    renderSub();
  }

  function renderSub() {
    const bits = [song.artist, song.style].filter(Boolean);
    if (isText && parsed.key) {
      bits.push('Tonalité ' + keyName(parsed.key, song.shift + capo0, ctx.prefs.notation));
      bits.push(song.capo ? `Capo ${song.capo}` : 'Sans capo');
    }
    if (song.guitar) bits.push(song.guitar);
    if (song.tuning && song.tuning !== 'std') bits.push(TUNINGS[song.tuning]?.[0]);
    subtitle.textContent = bits.filter(Boolean).join(' · ');
  }

  // --- PDF et photos ---------------------------------------------------------
  const pages = [];
  let pdf;
  const urls = [];
  const near = new IntersectionObserver((list) => {
    for (const e of list) {
      const p = pages.find((x) => x.el === e.target);
      if (!p) continue;
      p.near = e.isIntersecting;
      if (p.near) paint(p); else if (p.canvas) { p.task?.cancel(); p.canvas.width = p.canvas.height = 0; p.done = 0; }
    }
  }, { root: scroller, rootMargin: '120% 0px' });

  async function paint(p) {
    if (!p.page) return;
    const w = Math.min(2600, Math.round(p.el.clientWidth * Math.min(2, devicePixelRatio || 1)));
    if (!w || p.done === w) return;
    p.done = w;
    p.task?.cancel();
    const scale = w / p.page.getViewport({ scale: 1 }).width;
    const vp = p.page.getViewport({ scale });
    const cv = h('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) });
    p.task = p.page.render({ canvasContext: cv.getContext('2d'), viewport: vp });
    try { await p.task.promise; } catch { return; }
    if (!alive || p.done !== w) return;
    p.canvas ? p.canvas.replaceWith(cv) : p.el.prepend(cv);
    p.canvas = cv;
  }

  function addPage(ratio, inner) {
    const layer = s('svg', { class: 'ink', viewBox: `0 0 1000 ${1000 * ratio}`, preserveAspectRatio: 'none' });
    const el = h('div', { class: 'page', style: `aspect-ratio:${1 / ratio}` }, inner);
    el.append(layer);
    const p = { el, ratio, layer };
    pages.push(p);
    ink.set(el, layer);
    content.append(h('div', { class: 'leaf' }, el));
    return p;
  }

  async function loadPages() {
    const f = await db.get('files', song.id);
    if (!alive) return;
    if (!f?.parts.length) { content.append(h('p', { class: 'hint' }, 'Le fichier de ce morceau est introuvable. Ajoute-le à nouveau.')); return; }
    if (song.type === 'pdf') {
      const wait = h('p', { class: 'hint' }, 'Ouverture du PDF…');
      content.append(wait);
      try {
        pdf = await loadPdf(f.parts[0].buf);
        for (let i = 1; i <= pdf.numPages && alive; i++) {
          const page = await pdf.getPage(i);
          const v = page.getViewport({ scale: 1 });
          if (!alive) return;
          const p = addPage(v.height / v.width);
          p.page = page;
          layout();
          near.observe(p.el);
          if (i === 1) wait.remove();
        }
      } catch (e) {
        console.error(e);
        if (alive) wait.textContent = e?.name === 'PasswordException' ? 'Ce PDF est protégé par un mot de passe : enlève-le avant de l\'ajouter.' : 'Ce PDF ne peut pas être ouvert. Il est peut-être abîmé.';
      }
    } else {
      for (const part of f.parts) {
        const url = URL.createObjectURL(new Blob([part.buf], { type: part.type }));
        urls.push(url);
        const img = h('img', { src: url, alt: '', draggable: 'false' });
        try { await img.decode(); } catch { continue; }
        if (!alive) return;
        addPage(img.naturalHeight / img.naturalWidth, img);
        layout();
      }
    }
    drawInk();
  }

  let repaint;
  function layout() {
    if (isText) return;
    const W = scroller.clientWidth;
    const H = scroller.clientHeight;
    for (const p of pages) {
      const fit = song.fit === 'page' ? Math.min(W, H / p.ratio) : W;
      p.el.style.width = Math.round(fit * song.zoom) + 'px';
      p.el.parentNode.style.minHeight = song.fit === 'page' ? H + 'px' : '';
    }
    clearTimeout(repaint);
    repaint = setTimeout(() => pages.forEach((p) => p.near && paint(p)), 200);
  }

  // Garde la même position de lecture quand la taille change.
  function keepPlace(fn) {
    const max = scroller.scrollHeight - scroller.clientHeight;
    const at = max > 0 ? scroller.scrollTop / max : 0;
    fn();
    scroller.scrollTop = at * (scroller.scrollHeight - scroller.clientHeight);
    pos = scroller.scrollTop;
  }

  // --- Défilement ------------------------------------------------------------
  let rolling = false;
  let pos = 0;
  let lastT = 0;
  let touching = false;
  const rollBtn = h('button', { type: 'button', class: 'roll', onclick: () => setRoll(!rolling) });
  const pill = h('div', { class: 'pill' });
  function setRoll(on) {
    if (on && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 3) {
      if (scroller.scrollHeight <= scroller.clientHeight + 3) { toast('Tout le morceau tient déjà à l\'écran.'); on = false; } else scroller.scrollTop = 0;
    }
    rolling = on;
    pos = scroller.scrollTop;
    lastT = 0;
    drawRoll();
    if (on) requestAnimationFrame(step);
  }
  function drawRoll() {
    rollBtn.replaceChildren(rolling ? pause() : play(), rolling ? 'Pause' : 'Défiler');
    rollBtn.setAttribute('aria-pressed', String(rolling));
    pill.replaceChildren(
      h('button', { type: 'button', class: 'pb', 'aria-label': rolling ? 'Pause' : 'Défiler', onclick: () => setRoll(!rolling) }, rolling ? pause() : play()),
      h('button', { type: 'button', class: 'pb', 'aria-label': 'Afficher les commandes', onclick: () => immerse(false) }, icon('sliders')));
  }
  function step(t) {
    if (!rolling || !alive) return;
    const dt = lastT ? Math.min(100, t - lastT) / 1000 : 0;
    lastT = t;
    if (touching) pos = scroller.scrollTop;
    else {
      if (Math.abs(scroller.scrollTop - pos) > 2) pos = scroller.scrollTop;
      pos += dt * (3 + song.speed * 3.4);
      scroller.scrollTop = pos;
      if (pos >= scroller.scrollHeight - scroller.clientHeight) { setRoll(false); return; }
    }
    requestAnimationFrame(step);
  }

  function turn(dir) {
    const top = scroller.scrollTop;
    const H = scroller.clientHeight;
    const end = scroller.scrollHeight - H;
    if (dir > 0 && top >= end - 3) { if (ctx.list?.next) ctx.list.next(); else toast('Fin du morceau'); return; }
    if (dir < 0 && top <= 3) { if (ctx.list?.prev) ctx.list.prev(); return; }
    let to = top + dir * H * 0.85;
    const tops = pages.map((p) => p.el.parentNode.offsetTop);
    if (dir > 0) { const n = tops.find((y) => y > top + 5); if (n !== undefined && n <= top + H * 1.05) to = n; }
    else { const b = tops.filter((y) => y < top - 5).pop(); if (b !== undefined && b >= top - H * 1.05) to = b; }
    to = clamp(to, 0, end);
    const calm = !isText || matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({ top: to, behavior: calm ? 'auto' : 'smooth' });
    pos = to;
  }

  function immerse(on) {
    document.body.classList.toggle('immersive', on);
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (on && !localStorage.getItem('tip')) { localStorage.setItem('tip', '1'); toast('Touche à droite ou à gauche pour tourner, au centre pour revenir.'); }
  }
  scroller.addEventListener('click', (e) => {
    if (inking || e.target.closest('button')) return;
    if (rolling) { setRoll(false); return; }
    const r = scroller.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x > 0.68) turn(1); else if (x < 0.32) turn(-1); else immerse(!document.body.classList.contains('immersive'));
  });

  // Pincement à deux doigts : taille du texte ou zoom des pages.
  let pinch = null;
  const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  scroller.addEventListener('touchstart', (e) => {
    touching = true;
    if (e.touches.length === 2 && !inking) pinch = { d: gap(e.touches), size: song[SZ], zoom: song.zoom };
  }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const k = gap(e.touches) / pinch.d;
    if (isText) setSize(Math.round(pinch.size * k)); else setZoom(pinch.zoom * k);
  }, { passive: false });
  const lift = (e) => { touching = e.touches.length > 0; if (e.touches.length < 2) pinch = null; };
  scroller.addEventListener('touchend', lift, { passive: true });
  scroller.addEventListener('touchcancel', lift, { passive: true });

  function setSize(v) { v = clamp(v, 16, 72); if (v === song[SZ]) return v; song[SZ] = v; keepPlace(() => { content.style.fontSize = v + 'px'; drawInk(); }); save(); return v; }
  function setZoom(v) { v = clamp(Math.round(v * 100) / 100, 0.5, 4); song.zoom = v; keepPlace(layout); save(); return Math.round(v * 100) + ' %'; }

  // --- Annotations -----------------------------------------------------------
  // PDF/photos : points en millièmes de la page. Texte : points en « em » depuis la ligne, pour suivre la taille.
  let inking = false;
  const pen = { tool: 'pen', color: { pen: COLORS[0][0], high: HIGH[0][0] }, width: 1 };
  const undo = [];
  const WID = { pen: [2.2, 4, 7], high: [16, 24, 36] };

  function toPx(st) {
    if (!isText) return { layer: pages[st.p]?.layer, pts: st.pts, w: st.w };
    const el = lineEls[Math.min(st.l, lineEls.length - 1)];
    if (!el) return {};
    const em = song[SZ];
    const pts = st.pts.map((v, i) => (i % 2 ? el.offsetTop : el.offsetLeft) + v * em);
    return { layer: ink.get(content), pts, w: st.w * em };
  }
  function pathOf(p) {
    if (p.length < 4) return `M${p[0]} ${p[1]}l.1 .1`;
    let d = `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i].toFixed(1)} ${p[i + 1].toFixed(1)} ${((p[i] + p[i + 2]) / 2).toFixed(1)} ${((p[i + 1] + p[i + 3]) / 2).toFixed(1)}`;
    return d + `L${p[p.length - 2].toFixed(1)} ${p[p.length - 1].toFixed(1)}`;
  }
  const strokeEl = (st, pts, w) => s('path', { d: pathOf(pts), stroke: st.c, 'stroke-width': w, class: st.t === 'high' ? 'hl' : 'pn' });
  function drawInk() {
    for (const l of ink.values()) l.replaceChildren();
    for (const st of song.ink) {
      const { layer, pts, w } = toPx(st);
      if (layer) layer.append(strokeEl(st, pts, w));
    }
  }

  let cur = null;
  const fingers = new Map();
  let stylus = false;
  function locate(e) {
    if (isText) {
      const r = content.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    const i = pages.findIndex((p) => { const r = p.el.getBoundingClientRect(); return e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right; });
    if (i < 0 && !cur) return null;
    const p = cur?.p ?? i;
    const r = pages[p].el.getBoundingClientRect();
    const k = 1000 / r.width;
    return { p, x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k };
  }
  function rub(pt) {
    const reach = isText ? 14 : 14 * pt.k;
    const keep = song.ink.filter((st) => {
      if (!isText && st.p !== pt.p) return true;
      const { pts, w } = toPx(st);
      if (!pts) return true;
      for (let i = 0; i < pts.length; i += 2) if (Math.hypot(pts[i] - pt.x, pts[i + 1] - pt.y) < reach + w / 2) return false;
      return true;
    });
    if (keep.length !== song.ink.length) { song.ink = keep; drawInk(); save(); }
  }
  scroller.addEventListener('pointerdown', (e) => {
    if (!inking || (e.pointerType === 'mouse' && e.button)) return;
    e.preventDefault();
    if (e.pointerType === 'pen') stylus = true;
    fingers.set(e.pointerId, e.clientY);
    const pan = fingers.size > 1 || (stylus && e.pointerType === 'touch');
    if (pan) { cur?.el?.remove(); if (cur?.tool === 'rub' || cur) undoDrop(); cur = null; return; }
    const pt = locate(e);
    if (!pt) return;
    scroller.setPointerCapture(e.pointerId);
    undo.push(JSON.stringify(song.ink));
    if (undo.length > 60) undo.shift();
    if (pen.tool === 'rub') { cur = { id: e.pointerId, tool: 'rub', p: pt.p }; rub(pt); return; }
    const w = WID[pen.tool][pen.width];
    cur = { id: e.pointerId, tool: pen.tool, p: pt.p, pts: [pt.x, pt.y], w: isText ? w * 0.8 : w * 0.9, c: pen.color[pen.tool] };
    cur.layer = isText ? ink.get(content) : pages[pt.p].layer;
    cur.el = strokeEl({ c: cur.c, t: pen.tool }, cur.pts, cur.w);
    cur.layer.append(cur.el);
  });
  const undoDrop = () => { const was = undo.pop(); if (was && was !== JSON.stringify(song.ink)) { song.ink = JSON.parse(was); drawInk(); save(); } };
  scroller.addEventListener('pointermove', (e) => {
    if (!inking || !fingers.has(e.pointerId)) return;
    if (!cur) {
      scroller.scrollTop -= (e.clientY - fingers.get(e.pointerId)) / fingers.size;
      fingers.set(e.pointerId, e.clientY);
      return;
    }
    if (cur.id !== e.pointerId) return;
    const evs = e.getCoalescedEvents?.() || [];
    for (const v of evs.length ? evs : [e]) {
      const pt = locate(v);
      if (!pt) continue;
      if (cur.tool === 'rub') { rub(pt); continue; }
      const n = cur.pts.length;
      if (Math.hypot(pt.x - cur.pts[n - 2], pt.y - cur.pts[n - 1]) > 1.5) cur.pts.push(pt.x, pt.y);
    }
    if (cur.el) cur.el.setAttribute('d', pathOf(cur.pts));
  });
  const up = (e) => {
    if (!fingers.delete(e.pointerId) || !cur || cur.id !== e.pointerId) return;
    if (cur.tool !== 'rub') {
      const st = { t: cur.tool, c: cur.c };
      const r3 = (v) => Math.round(v * 1000) / 1000;
      if (isText) {
        let ys = 0;
        for (let i = 1; i < cur.pts.length; i += 2) ys += cur.pts[i];
        const mid = ys / (cur.pts.length / 2);
        let l = 0;
        let best = Infinity;
        lineEls.forEach((el, i) => { const d = Math.abs(el.offsetTop + el.offsetHeight / 2 - mid); if (d < best) { best = d; l = i; } });
        const el = lineEls[l];
        if (el) { st.l = l; st.w = r3(cur.w / song[SZ]); st.pts = cur.pts.map((v, i) => r3((v - (i % 2 ? el.offsetTop : el.offsetLeft)) / song[SZ])); song.ink.push(st); }
      } else { st.p = cur.p; st.w = cur.w; st.pts = cur.pts.map((v) => Math.round(v * 10) / 10); song.ink.push(st); }
      drawInk();
      save();
    }
    cur = null;
  };
  scroller.addEventListener('pointerup', up);
  scroller.addEventListener('pointercancel', up);

  function inkBar() {
    const colors = h('div', { class: 'cols', role: 'group', 'aria-label': 'Couleur' });
    const drawCols = () => colors.replaceChildren(...(pen.tool === 'rub' ? [] : (pen.tool === 'high' ? HIGH : COLORS).map(([c, n]) => h('button', { type: 'button', class: 'col', style: `--c:${c}`, 'aria-label': n, 'aria-pressed': String(pen.color[pen.tool] === c), onclick: () => { pen.color[pen.tool] = c; drawCols(); } }))));
    const tools = h('div', { class: 'tools', role: 'group', 'aria-label': 'Outil' });
    const drawTools = () => tools.replaceChildren(...[['pen', 'pen', 'Stylo'], ['high', 'marker', 'Surligneur'], ['rub', 'eraser', 'Gomme']].map(([t, i, n]) => h('button', { type: 'button', class: 'tool', 'aria-pressed': String(pen.tool === t), onclick: () => { pen.tool = t; drawTools(); drawCols(); } }, icon(i), h('span', {}, n))));
    const thick = h('button', { type: 'button', class: 'tool thick', onclick: () => { pen.width = (pen.width + 1) % 3; drawThick(); } });
    const drawThick = () => {
      const n = ['Fin', 'Moyen', 'Épais'][pen.width];
      thick.replaceChildren(h('i', { style: `height:${[3, 7, 13][pen.width]}px` }), h('span', {}, n));
      thick.setAttribute('aria-label', `Épaisseur : ${n}. Toucher pour changer.`);
    };
    drawTools();
    drawCols();
    drawThick();
    return [tools, colors,
      thick,
      iconBtn('undo', 'Annuler le dernier trait', () => { if (undo.length) { song.ink = JSON.parse(undo.pop()); drawInk(); save(); } else toast('Rien à annuler'); }),
      iconBtn('up', 'Remonter', () => scroller.scrollBy({ top: -scroller.clientHeight * 0.6 })),
      iconBtn('down', 'Descendre', () => scroller.scrollBy({ top: scroller.clientHeight * 0.6 })),
      h('button', { type: 'button', class: 'roll', onclick: () => setInk(false) }, 'Terminer')];
  }

  // --- Barres ----------------------------------------------------------------
  const bar = h('div', { class: 'bar' });
  function setInk(on) {
    inking = on;
    if (on) { setRoll(false); immerse(false); undo.length = 0; }
    fingers.clear();
    cur = null;
    stylus = false;
    root.classList.toggle('inking', on);
    drawBar();
  }
  const setSpeed = (d) => { song.speed = clamp(song.speed + d, 1, 20); save(); return song.speed; };
  const setKey = (d) => { song.shift = ((song.shift + d + 18) % 12) - 6; keepPlace(renderText); save(); return keyName(parsed.key, song.shift + capo0, ctx.prefs.notation); };
  const setCapo = (d) => { song.capo = clamp(song.capo + d, 0, 11); keepPlace(renderText); save(); return song.capo; };
  const keyNow = () => keyName(parsed.key, song.shift + capo0, ctx.prefs.notation);

  function drawBar() {
    if (inking) { bar.replaceChildren(...inkBar()); return; }
    const kids = [rollBtn, stepper('Vitesse', song.speed, setSpeed)];
    if (isText) kids.push(stepper('Tonalité', keyNow(), setKey, { cls: 'wideonly' }), stepper('Capo', song.capo, setCapo, { cls: 'wideonly' }));
    else kids.push(stepper('Zoom', Math.round(song.zoom * 100) + ' %', (d) => setZoom(song.zoom + d * 0.1)));
    kids.push(h('button', { type: 'button', class: 'rd more', 'aria-label': 'Réglages du morceau', title: 'Réglages du morceau', onclick: panel }, icon('sliders')));
    bar.replaceChildren(...kids);
  }

  function panel() {
    const body = [];
    let metroEl;
    body.push(h('div', { class: 'tipbox' }, h('div', { class: 'fiche' }, h('b', {}, 'Fiche guitare'),
      h('p', {}, [song.guitar, 'Accordage : ' + (TUNINGS[song.tuning]?.[0] || 'Standard')].filter(Boolean).join(' · ')), song.gear && h('p', { class: 'gear' }, song.gear)),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { metro.stop(); tune.pause?.(); const t = tunerPanel(song.tuning, ctx.prefs.notation); dialog('Accordeur', t, { cls: 'small', onclose: () => t.done() }); } }, 'Accorder')));
    if (isText) {
      const ideas = h('div', { class: 'ideas' });
      const shown = h('p', { class: 'hint' });
      const k = stepper('Tonalité entendue', keyNow(), (d) => { const v = setKey(d); tell(); return v; });
      const c = stepper('Capo', song.capo, (d) => { const v = setCapo(d); tell(); return v; });
      const tell = () => {
        shown.textContent = parsed.key ? `Tu joues les accords de ${keyName(parsed.key, played(), ctx.prefs.notation)}, on entend ${keyNow()}.` : '';
        const real = parsed.chords.map((x) => moved(x, song.shift + capo0));
        ideas.replaceChildren(...capoIdeas(real).map((i) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(i.capo === song.capo), onclick: () => { setCapo(i.capo - song.capo); c.set(song.capo); tell(); } }, i.capo ? `Capo ${i.capo}` : 'Sans capo', ` : accords de ${keyName(parsed.key, song.shift + capo0 - i.capo, ctx.prefs.notation)}`)));
      };
      tell();
      body.push(h('div', { class: 'grid2' }, stepper('Taille du texte', song[SZ], (d) => setSize(song[SZ] + d * 2)), k, c), shown,
        h('h3', {}, 'Positions de capo les plus faciles'), ideas,
        h('label', { class: 'sw' }, h('input', { type: 'checkbox', checked: song.diagrams, onchange: (e) => { song.diagrams = e.target.checked; renderText(); save(); } }), 'Afficher les schémas en haut du morceau'),
        song.tuning && !['std', 'half', 'full'].includes(song.tuning) && h('p', { class: 'hint' }, 'Les schémas sont prévus pour l\'accordage standard, pas pour celui de ce morceau.'),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { song.shift = 0; song.capo = capo0; renderText(); save(); k.set(keyNow()); c.set(song.capo); tell(); } }, 'Revenir aux accords d\'origine'));
    } else {
      body.push(h('div', { class: 'row' }, h('span', {}, 'Affichage'), segmented('Affichage', [['width', 'Pleine largeur'], ['page', 'Page entière']], song.fit, (v) => { song.fit = v; song.zoom = 1; keepPlace(layout); save(); drawBar(); })));
    }
    metroEl = metroPanel(song, save);
    body.push(h('h3', {}, 'Métronome'), metroEl);
    dialog('Réglages du morceau', body, { onclose: () => { metroEl.done(); drawBar(); } });
  }

  const fav = iconBtn('star', 'Favori', () => { song.fav = !song.fav; fav.setAttribute('aria-pressed', String(song.fav)); save(); flush(); }, 'fav');
  fav.setAttribute('aria-pressed', String(!!song.fav));
  const top = h('header', { class: 'rtop' },
    iconBtn('back', 'Retour à mes morceaux', ctx.back, 'backbtn'),
    h('div', { class: 'ttl' }, h('h1', {}, song.title || 'Sans titre'), subtitle),
    h('div', { class: 'acts' }, fav,
      h('button', { type: 'button', class: 'btn line annot', onclick: () => setInk(!inking) }, icon('pen', 20), h('span', {}, 'Annoter')),
      iconBtn('full', 'Plein écran', () => { immerse(true); document.documentElement.requestFullscreen?.().catch(() => {}); }),
      iconBtn('more', 'Menu du morceau', () => ctx.menu(song))));
  const queue = ctx.list && h('nav', { class: 'queue', 'aria-label': 'Liste' },
    h('button', { type: 'button', class: 'qb', disabled: !ctx.list.prev, onclick: () => ctx.list.prev?.() }, icon('back', 20), 'Précédent'),
    h('span', {}, `${ctx.list.name} · ${ctx.list.index + 1} sur ${ctx.list.total}`),
    h('button', { type: 'button', class: 'qb', disabled: !ctx.list.next, onclick: () => ctx.list.next?.() }, 'Suivant', icon('next', 20)));

  const tune = h('div', { class: 'tune' });
  if (song.audio) db.get('files', 'audio:' + song.id).then((f) => {
    if (!alive || !f) return;
    const pl = player(f.parts[0], song, save);
    tune.append(pl);
    tune.pause = () => { const b = pl.querySelector('[aria-label="Mettre la musique en pause"]'); b?.click(); };
    tune.done = pl.done;
  });
  root.replaceChildren(top, queue || '', scroller, tune, bar, pill);
  root.className = 'card reader';
  renderSub();
  drawRoll();
  drawBar();
  if (isText) renderText(); else loadPages();
  scroller.focus({ preventScroll: true });
  if (document.fonts?.ready) document.fonts.ready.then(() => alive && drawInk());

  // Clavier (et pédales qui se comportent comme un clavier).
  const keys = (e) => {
    if (document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const k = e.key;
    const ped = ctx.prefs.pedal || {};
    if (k === ped.next) { if (!e.repeat) turn(1); }
    else if (k === ped.prev) { if (!e.repeat) turn(-1); }
    else if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(k)) turn(1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(k)) turn(-1);
    else if (k === ' ' && e.target.tagName !== 'BUTTON') setRoll(!rolling);
    else if (k === 'Escape') immerse(false);
    else return;
    e.preventDefault();
  };
  addEventListener('keydown', keys);

  let lastW = 0;
  const ro = new ResizeObserver(() => {
    const w = scroller.clientWidth + 'x' + scroller.clientHeight;
    if (w === lastW) return;
    const first = !lastW;
    lastW = w;
    if (first) { layout(); return; }
    keepPlace(() => { layout(); if (isText) drawInk(); });
  });
  ro.observe(scroller);

  // L'écran reste allumé pendant la lecture.
  let lock;
  const wake = async () => {
    if (!alive || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    try { const l = await navigator.wakeLock.request('screen'); if (alive) lock = l; else l.release(); } catch { /* refusé : économie d'énergie */ }
  };
  const vis = () => { if (document.visibilityState === 'visible') wake(); else flush(); };
  document.addEventListener('visibilitychange', vis);
  wake();

  return {
    refresh() { if (isText) renderText(); renderSub(); drawBar(); },
    async close() {
      alive = false;
      rolling = false;
      metro.stop();
      tune.done?.();
      removeEventListener('keydown', keys);
      document.removeEventListener('visibilitychange', vis);
      ro.disconnect();
      near.disconnect();
      clearTimeout(repaint);
      lock?.release();
      document.body.classList.remove('immersive');
      root.classList.remove('inking');
      urls.forEach((u) => URL.revokeObjectURL(u));
      pdf?.destroy();
      await flush();
    },
  };
}
