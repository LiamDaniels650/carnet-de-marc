// Musique d'accompagnement : lecture ralentie sans changer la hauteur, et passage en boucle.
import { h, play, pause } from './ui.js';

const mmss = (t) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '–:–');
const SPEEDS = [1, 0.9, 0.8, 0.7, 0.6, 0.5];

export function player(part, song, save) {
  const url = URL.createObjectURL(new Blob([part.buf], { type: part.type }));
  const a = new Audio(url);
  a.preservesPitch = true;
  a.playbackRate = song.rate || 1;
  let loop = null; // { a, b }
  const go = h('button', { type: 'button', class: 'pb', onclick: () => (a.paused ? a.play().catch(() => { time.textContent = 'Illisible'; }) : a.pause()) });
  const range = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Position dans la musique', oninput: () => { if (a.duration) a.currentTime = (range.value / 1000) * a.duration; } });
  const time = h('span', { class: 'tm' }, '0:00');
  const speed = h('button', { type: 'button', class: 'chip', onclick: () => {
    song.rate = SPEEDS[(SPEEDS.indexOf(a.playbackRate) + 1) % SPEEDS.length];
    a.playbackRate = song.rate;
    save();
    names();
  } });
  const ab = h('button', { type: 'button', class: 'chip', onclick: () => {
    if (!loop) loop = { a: a.currentTime };
    else if (loop.b === undefined && a.currentTime > loop.a + 0.5) { loop.b = a.currentTime; a.currentTime = loop.a; } else loop = null;
    names();
  } });
  function names() {
    speed.textContent = `${Math.round(a.playbackRate * 100)} %`;
    speed.setAttribute('aria-label', `Vitesse de la musique : ${speed.textContent}`);
    ab.textContent = !loop ? 'Boucle' : loop.b === undefined ? 'Fin ici' : 'Arrêter la boucle';
    ab.setAttribute('aria-pressed', String(!!loop));
  }
  function state() {
    go.replaceChildren(a.paused ? play() : pause());
    go.setAttribute('aria-label', a.paused ? 'Lire la musique' : 'Mettre la musique en pause');
  }
  a.addEventListener('play', state);
  a.addEventListener('pause', state);
  a.addEventListener('timeupdate', () => {
    if (loop?.b !== undefined && a.currentTime >= loop.b) a.currentTime = loop.a;
    if (a.duration) range.value = (a.currentTime / a.duration) * 1000;
    time.textContent = `${mmss(a.currentTime)} / ${mmss(a.duration)}`;
  });
  a.addEventListener('loadedmetadata', () => { time.textContent = `0:00 / ${mmss(a.duration)}`; });
  state();
  names();
  const el = h('div', { class: 'player', role: 'group', 'aria-label': 'Musique d\'accompagnement' }, go, range, time, speed, ab);
  el.done = () => { a.pause(); a.removeAttribute('src'); a.load(); URL.revokeObjectURL(url); };
  return el;
}

// Vérifie que l'appareil sait lire ce fichier avant de l'enregistrer.
export function playable(file) {
  return new Promise((ok) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const end = (v) => { clearTimeout(t); URL.revokeObjectURL(url); ok(v); };
    const t = setTimeout(() => end(false), 15000);
    a.onloadedmetadata = () => end(true);
    a.onerror = () => end(false);
    a.preload = 'metadata';
    a.src = url;
  });
}
