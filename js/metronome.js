// Métronome : les battements sont programmés à l'avance sur l'horloge audio, donc réguliers.
import { h, stepper, segmented, play, pause } from './ui.js';

const clamp = (n) => Math.max(30, Math.min(260, Math.round(n)));

export const metro = {
  bpm: 80, beats: 4, on: false, beat: 0, listeners: new Set(),
  start() {
    if (this.on) return;
    this.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    this.ctx.resume();
    this.on = true;
    this.beat = 0;
    this.at = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.plan(), 25);
    this.emit(-1);
  },
  stop() {
    if (!this.on) return;
    this.on = false;
    clearInterval(this.timer);
    this.emit(-1);
  },
  plan() {
    if (this.at < this.ctx.currentTime - 0.5) this.at = this.ctx.currentTime + 0.05;
    while (this.at < this.ctx.currentTime + 0.12) {
      const b = this.beat % this.beats;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = b === 0 ? 1500 : 1000;
      g.gain.setValueAtTime(0.0001, this.at);
      g.gain.exponentialRampToValueAtTime(b === 0 ? 0.9 : 0.55, this.at + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, this.at + 0.06);
      o.connect(g).connect(this.ctx.destination);
      o.start(this.at);
      o.stop(this.at + 0.07);
      setTimeout(() => this.on && this.emit(b), Math.max(0, (this.at - this.ctx.currentTime) * 1000));
      this.at += 60 / this.bpm;
      this.beat++;
    }
  },
  emit(b) { for (const f of this.listeners) f(b); },
};

export function metroPanel(song, save) {
  if (song) { metro.bpm = song.tempo || metro.bpm; metro.beats = song.beats || metro.beats; }
  const lights = h('div', { class: 'lights', 'aria-hidden': 'true' });
  const draw = () => lights.replaceChildren(...Array.from({ length: metro.beats }, () => h('i')));
  const store = () => { if (song) { song.tempo = metro.bpm; song.beats = metro.beats; save(); } };
  const setBpm = (v) => { metro.bpm = clamp(v); num.set(metro.bpm); range.value = metro.bpm; store(); return metro.bpm; };
  const num = stepper('Tempo', metro.bpm, (d) => setBpm(metro.bpm + d), { cls: 'big' });
  const range = h('input', { type: 'range', min: 30, max: 260, value: metro.bpm, 'aria-label': 'Tempo', oninput: (e) => setBpm(+e.target.value) });
  const btn = h('button', { type: 'button', class: 'btn wide', onclick: () => (metro.on ? metro.stop() : metro.start()) });
  let taps = [];
  const tap = h('button', { type: 'button', class: 'btn ghost', onclick: () => {
    const t = performance.now();
    if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
    taps = [...taps.slice(-5), t];
    if (taps.length > 1) setBpm(60000 / ((t - taps[0]) / (taps.length - 1)));
  } }, 'Taper le tempo');
  const tick = (b) => {
    btn.replaceChildren(metro.on ? pause() : play(), metro.on ? 'Arrêter' : 'Démarrer');
    [...lights.children].forEach((l, i) => l.classList.toggle('on', i === b));
  };
  metro.listeners.add(tick);
  draw();
  tick(-1);
  const el = h('div', { class: 'metro' }, lights, num, range,
    h('div', { class: 'row' }, h('span', {}, 'Temps par mesure'), segmented('Temps par mesure', [[2, '2'], [3, '3'], [4, '4'], [6, '6']], metro.beats, (v) => { metro.beats = v; metro.beat = 0; draw(); store(); })),
    h('div', { class: 'row' }, btn, tap),
    song && h('p', { class: 'hint' }, 'Le tempo est mémorisé pour ce morceau.'));
  el.done = () => metro.listeners.delete(tick);
  return el;
}
