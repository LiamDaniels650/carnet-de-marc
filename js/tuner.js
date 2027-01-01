// Accordeur : le son du micro est analysé sur l'appareil, rien n'est enregistré.
import { h } from './ui.js';
import { noteName } from './chords.js';

export const TUNINGS = {
  std: ['Standard', [40, 45, 50, 55, 59, 64]],
  half: ['Un demi-ton plus bas', [39, 44, 49, 54, 58, 63]],
  full: ['Un ton plus bas', [38, 43, 48, 53, 57, 62]],
  dropd: ['Drop D', [38, 45, 50, 55, 59, 64]],
  openg: ['Open G', [38, 43, 50, 55, 59, 62]],
  opend: ['Open D', [38, 45, 50, 54, 57, 62]],
  opene: ['Open E', [40, 47, 52, 56, 59, 64]],
  dadgad: ['DADGAD', [38, 45, 50, 55, 57, 62]],
};
const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Hauteur d'une note par autocorrélation normalisée. Renvoie null si le son est trop faible ou confus.
export function pitch(buf, rate) {
  let sum = 0;
  for (const v of buf) sum += v * v;
  if (Math.sqrt(sum / buf.length) < 0.004) return null;
  const max = Math.min(buf.length >> 1, Math.ceil(rate / 55));
  const min = Math.floor(rate / 700);
  const win = buf.length - max;
  const n = new Float32Array(max + 1);
  for (let t = 0; t <= max; t++) {
    let ac = 0;
    let en = 0;
    for (let i = 0; i < win; i++) { const a = buf[i]; const b = buf[i + t]; ac += a * b; en += a * a + b * b; }
    n[t] = en ? (2 * ac) / en : 0;
  }
  let t = 1;
  while (t < max && n[t] > 0) t++;
  let top = 0;
  for (let i = Math.max(t, min); i < max; i++) top = Math.max(top, n[i]);
  if (top < 0.8) return null;
  for (let i = Math.max(t, min); i < max; i++) {
    if (n[i] >= top * 0.93 && n[i] >= n[i - 1] && n[i] >= n[i + 1]) {
      const d = n[i - 1] - 2 * n[i] + n[i + 1];
      return rate / (i + (d ? (n[i - 1] - n[i + 1]) / (2 * d) : 0));
    }
  }
  return null;
}

export function tunerPanel(start, lang) {
  let key = TUNINGS[start] ? start : 'std';
  let locked = null;
  let ctx;
  let stream;
  let timer;
  let dead = false;
  let recent = [];
  let quiet = 0;
  let mute = 0;

  const big = h('div', { class: 'tn' }, '–');
  const needle = h('i');
  const gauge = h('div', { class: 'gauge', 'aria-hidden': 'true' }, needle);
  const word = h('p', { class: 'tw', role: 'status' }, 'Touche « Écouter », puis joue une corde.');
  const strings = h('div', { class: 'strs', role: 'group', 'aria-label': 'Cordes, de la plus grave à la plus aiguë' });
  const btn = h('button', { type: 'button', class: 'btn wide', onclick: () => (stream ? stop() : listen()) }, 'Écouter');
  const sel = h('select', { id: 'f-tune', onchange: (e) => { key = e.target.value; locked = null; draw(); } }, Object.entries(TUNINGS).map(([k, [n]]) => h('option', { value: k }, n)));
  sel.value = key;

  const audio = () => { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); return ctx; };
  function tone(midi) {
    const c = audio();
    const t = c.currentTime;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2);
    g.connect(c.destination);
    for (const [k, v] of [[1, 0.6], [2, 0.3], [3, 0.15]]) {
      const o = c.createOscillator();
      const a = c.createGain();
      o.type = 'triangle';
      o.frequency.value = freq(midi) * k;
      a.gain.value = v;
      o.connect(a).connect(g);
      o.start(t);
      o.stop(t + 2.05);
    }
    mute = performance.now() + 2100; // ne pas analyser notre propre son
  }
  function draw(active = locked, good = false) {
    strings.replaceChildren(...TUNINGS[key][1].map((m, i) => h('button', { type: 'button', class: good && i === active ? 'good' : '', 'aria-pressed': String(i === active), 'aria-label': `Corde ${6 - i}, ${noteName(m, lang)}`, onclick: () => { locked = locked === i ? null : i; recent = []; draw(); if (locked !== null) tone(m); } }, noteName(m, lang))));
  }

  async function listen() {
    if (!navigator.mediaDevices?.getUserMedia) { word.textContent = 'Le micro n\'est pas disponible dans ce navigateur.'; return; }
    const c = audio();
    btn.disabled = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
    } catch (e) {
      word.textContent = e.name === 'NotAllowedError' ? 'Le micro est bloqué. Autorise-le dans les réglages du navigateur pour ce site.' : 'Aucun micro trouvé.';
      return;
    } finally { btn.disabled = false; }
    const an = c.createAnalyser();
    an.fftSize = 4096;
    c.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    btn.textContent = 'Arrêter';
    word.textContent = 'Joue une corde.';
    timer = setInterval(() => {
      if (performance.now() < mute) return;
      an.getFloatTimeDomainData(buf);
      const f = pitch(buf, c.sampleRate);
      if (!f) { if (++quiet > 20) { recent = []; gauge.className = 'gauge'; } return; }
      quiet = 0;
      recent = [...recent.slice(-4), f];
      show([...recent].sort((a, b) => a - b)[recent.length >> 1]);
    }, 80);
  }
  function show(f) {
    const set = TUNINGS[key][1];
    const cents = (m) => 1200 * Math.log2(f / freq(m));
    const i = locked ?? set.reduce((b, m, j) => (Math.abs(cents(m)) < Math.abs(cents(set[b])) ? j : b), 0);
    const c = cents(set[i]);
    const good = Math.abs(c) <= 5;
    big.textContent = noteName(set[i], lang);
    gauge.className = 'gauge on' + (good ? ' good' : '');
    needle.style.left = 50 + Math.max(-48, Math.min(48, c)) + '%';
    word.textContent = good ? 'C\'est juste !' : c < 0 ? 'Trop bas : tends la corde.' : 'Trop haut : détends la corde.';
    draw(i, good);
  }
  function stop() {
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    recent = [];
    gauge.className = 'gauge';
    btn.textContent = 'Écouter';
    word.textContent = 'Touche « Écouter », puis joue une corde.';
  }
  draw();
  const el = h('div', { class: 'tuner' }, big, gauge, word, strings, btn,
    h('label', { class: 'f', for: 'f-tune' }, h('span', {}, 'Accordage'), sel),
    h('p', { class: 'hint' }, 'Touche une corde pour entendre la note et n\'accorder que celle-ci.'));
  el.done = () => { dead = true; stop(); ctx?.close(); };
  return el;
}
