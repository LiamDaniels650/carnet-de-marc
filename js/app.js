import { h, icon, iconBtn, segmented, toast, dialog, confirmBox, pickFiles } from './ui.js';
import * as db from './db.js';
import { parseSong } from './chords.js';
import { openReader } from './reader.js';
import { metro, metroPanel } from './metronome.js';
import { TUNINGS, tunerPanel } from './tuner.js';
import { playable } from './player.js';

const VERSION = '1.1';
const OWNER = 'Marc';
const $ = (id) => document.getElementById(id);
const main = $('main');
const wide = matchMedia('(min-width: 1000px)');
const fold = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cmp = new Intl.Collator('fr', { sensitivity: 'base', numeric: true }).compare;

let songs = [];
let lists = [];
let prefs = { id: 'prefs', theme: 'auto', notation: 'en', sort: 'title', message: '', signed: '', seen: false, lastBackup: 0 };
let tab = 'songs';
let filter = 'all';
let query = '';
let reader = null;
let installEvent = null;

const savePrefs = () => db.put('kv', prefs);
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
const songById = (id) => songs.find((x) => x.id === id);

const EXAMPLE = `G                  C         G
Amazing grace, how sweet the sound
G            Em          D
That saved a wretch like me
G                    C       G
I once was lost, but now I'm found
Em             D     G
Was blind, but now I see

G                       C       G
'Twas grace that taught my heart to fear
G         Em           D
And grace my fears relieved
G                    C          G
How precious did that grace appear
Em       D            G
The hour I first believed`;

// --- Panneau de gauche : morceaux et listes ---------------------------------

const KIND = { text: 'paroles et accords', pdf: 'PDF', photo: 'photo' };
const meta = (x) => [x.artist || x.style, KIND[x.type]].filter(Boolean).join(' · ');

function shown() {
  const q = fold(query).split(/\s+/).filter(Boolean);
  const out = songs.filter((x) => {
    if (filter === 'fav' && !x.fav) return false;
    if (filter.startsWith('s:') && x.style !== filter.slice(2)) return false;
    const hay = fold(`${x.title} ${x.artist} ${x.style}`);
    return q.every((w) => hay.includes(w));
  });
  const by = {
    title: (a, b) => cmp(a.title, b.title),
    artist: (a, b) => cmp(a.artist || '~', b.artist || '~') || cmp(a.title, b.title),
    recent: (a, b) => (b.opened || b.added || 0) - (a.opened || a.added || 0),
  };
  return out.sort(by[prefs.sort] || by.title);
}

function drawSide() {
  const box = $('list');
  const keep = box.scrollTop;
  for (const b of document.querySelectorAll('#tabs [data-t]')) b.setAttribute('aria-pressed', String(b.dataset.t === tab));
  $('finder').hidden = tab !== 'songs';
  const cur = /^#\/s\/([^/]+)/.exec(location.hash)?.[1];
  const curList = /^#\/l\/([^/]+)/.exec(location.hash)?.[1];

  if (tab === 'songs') {
    const styles = [...new Set(songs.map((x) => x.style).filter(Boolean))].sort(cmp);
    if (filter.startsWith('s:') && !styles.includes(filter.slice(2))) filter = 'all';
    $('chips').replaceChildren(...[['all', 'Tous'], ['fav', 'Favoris'], ...styles.map((x) => ['s:' + x, x])].map(([v, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(filter === v), onclick: () => { filter = v; drawSide(); } }, t)));
    const rows = shown();
    box.replaceChildren(...rows.map((x) => h('a', { class: 'item', href: `#/s/${x.id}`, 'aria-current': x.id === cur ? 'true' : null },
      h('span', { class: 'it' }, h('b', {}, x.title || 'Sans titre'), h('small', {}, meta(x))), x.fav && icon('star', 18))));
    if (!rows.length) box.append(h('p', { class: 'none' }, songs.length ? 'Aucun morceau ne correspond.' : 'Ton carnet est vide. Ajoute ton premier morceau avec le bouton +.'));
  } else {
    box.replaceChildren(...[...lists].sort((a, b) => cmp(a.name, b.name)).map((l) => h('a', { class: 'item', href: `#/l/${l.id}`, 'aria-current': l.id === curList ? 'true' : null },
      h('span', { class: 'it' }, h('b', {}, l.name), h('small', {}, count(l.songs.filter(songById).length))))));
    if (!lists.length) box.append(h('p', { class: 'none' }, 'Crée une liste pour jouer plusieurs morceaux à la suite, dans l\'ordre que tu veux.'));
  }
  box.scrollTop = keep;
}
const count = (n) => (n === 0 ? 'Aucun morceau' : n === 1 ? '1 morceau' : `${n} morceaux`);

// --- Ajouter et modifier ------------------------------------------------------

function addMenu() {
  if (tab === 'lists') { newList(); return; }
  const go2 = (fn) => () => { d.close(); fn(); };
  const d = dialog('Ajouter un morceau', h('div', { class: 'choices' },
    h('button', { type: 'button', class: 'choice', onclick: go2(() => editSong(null)) }, h('b', {}, 'Paroles et accords'), h('span', {}, 'Coller le texte d\'une chanson')),
    h('button', { type: 'button', class: 'choice', onclick: go2(() => importFiles('application/pdf,.pdf')) }, h('b', {}, 'PDF'), h('span', {}, 'Un ou plusieurs fichiers à la fois')),
    h('button', { type: 'button', class: 'choice', onclick: go2(() => importFiles('image/*')) }, h('b', {}, 'Photos'), h('span', {}, 'Toutes les photos choisies forment un seul morceau')),
    h('button', { type: 'button', class: 'choice', onclick: go2(() => importFiles()) }, h('b', {}, 'Fichiers texte'), h('span', {}, 'TXT, ChordPro et fichiers de MobileSheets'))));
}

const nameOf = (f) => f.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
    return { type: 'image/jpeg', buf: await b.arrayBuffer() };
  } finally { URL.revokeObjectURL(url); }
}

async function readText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

const fresh = (o) => ({ id: db.uid(), title: '', artist: '', style: '', added: Date.now(), ...o });

async function store(song, parts) {
  try { await db.putSong(song, parts); } catch (e) {
    console.error(e);
    toast(e?.name === 'QuotaExceededError' ? 'Plus assez de place sur l\'appareil pour ce morceau.' : 'Ce morceau n\'a pas pu être enregistré.');
    return false;
  }
  const i = songs.findIndex((x) => x.id === song.id);
  if (i < 0) songs.push(song); else songs[i] = song;
  return true;
}

async function importFiles(accept) {
  const files = await pickFiles({ accept });
  if (!files.length) return;
  toast('Ajout en cours…');
  const made = [];
  const bad = [];
  const pics = files.filter((f) => f.type.startsWith('image/'));
  for (const f of files.filter((x) => !pics.includes(x))) {
    const start = new Uint8Array(await f.slice(0, 1024).arrayBuffer());
    const sig = String.fromCharCode(...start);
    if (sig.includes('%PDF-')) {
      const x = fresh({ type: 'pdf', title: nameOf(f) });
      if (await store(x, [{ type: 'application/pdf', buf: await f.arrayBuffer() }])) made.push(x);
    } else if (sig.startsWith('CARNET1')) { restoreFrom(f); return; }
    else if (start.includes(0) || f.size > 2e6) bad.push(f.name);
    else {
      const text = await readText(f);
      const m = parseSong(text).meta;
      const x = fresh({ type: 'text', text, title: m.title || nameOf(f), artist: m.artist || '', capo0: m.capo || 0, tempo: m.tempo });
      if (await store(x)) made.push(x);
    }
  }
  if (pics.length) {
    const parts = [];
    for (const p of pics) try { parts.push(await shrink(p)); } catch { bad.push(p.name); }
    if (parts.length) { const x = fresh({ type: 'photo', title: '' }); if (await store(x, parts)) { made.push(x); } }
  }
  askPersist();
  drawSide();
  $('toast').hidden = true;
  if (bad.length) toast(`Impossible de lire : ${bad.join(', ')}`);
  if (made.length === 1) editSong(made[0], true);
  else if (made.length) { toast(`${made.length} morceaux ajoutés`); }
}

async function askPersist() { try { await navigator.storage?.persist?.(); } catch { /* sans importance */ } }

async function editSong(song, isNew = false) {
  const x = song || fresh({ type: 'text', text: '' });
  const creating = !song;
  const field = (id, label, value, extra = {}) => h('label', { class: 'f', for: id }, h('span', {}, label), h('input', { id, type: 'text', value: value || '', autocomplete: 'off', ...extra }));
  const styles = [...new Set(['Rock', 'Blues', 'Folk', 'Chanson', 'Pop', 'Country', ...songs.map((a) => a.style).filter(Boolean)])];
  const title = field('f-title', 'Titre', x.title, { placeholder: 'Titre du morceau' });
  const artist = field('f-artist', 'Artiste', x.artist);
  const style = field('f-style', 'Style', x.style, { list: 'styles' });
  const text = x.type === 'text' && h('textarea', { id: 'f-text', spellcheck: 'false', autocapitalize: 'off', rows: 14, placeholder: 'Colle ici les paroles avec les accords au-dessus, ou entre crochets :\n\nG              C      G\nAmazing grace, how sweet the sound\n\n[G]Amazing grace, how [C]sweet the [G]sound' });
  if (text) text.value = x.text || '';
  const capo = x.type === 'text' && h('select', { id: 'f-capo' }, Array.from({ length: 12 }, (_, i) => h('option', { value: i }, i ? `Case ${i}` : 'Sans capo')));
  if (capo) capo.value = x.capo0 || 0;
  let capoTouched = !creating;
  capo && capo.addEventListener('change', () => { capoTouched = true; });
  text && text.addEventListener('input', () => {
    const m = parseSong(text.value).meta;
    const t = title.querySelector('input');
    const a = artist.querySelector('input');
    if (m.title && !t.value) t.value = m.title;
    if (m.artist && !a.value) a.value = m.artist;
    if (!capoTouched && m.capo !== undefined) capo.value = m.capo;
  });

  const guitar = h('select', { id: 'f-guitar' }, ['', 'Acoustique', 'Électrique'].map((v) => h('option', { value: v }, v || 'Au choix')));
  guitar.value = x.guitar || '';
  const tuning = h('select', { id: 'f-tuning' }, Object.entries(TUNINGS).map(([k, [n]]) => h('option', { value: k }, n)));
  tuning.value = TUNINGS[x.tuning] ? x.tuning : 'std';
  const gear = h('textarea', { id: 'f-gear', rows: 3, placeholder: 'Son clair, un peu de réverbe, micro grave…' });
  gear.value = x.gear || '';
  const sheet = h('details', { class: 'gift' }, h('summary', {}, 'Fiche guitare'),
    h('div', { class: 'grid2' }, h('label', { class: 'f', for: 'f-guitar' }, h('span', {}, 'Guitare'), guitar), h('label', { class: 'f', for: 'f-tuning' }, h('span', {}, 'Accordage'), tuning)),
    h('label', { class: 'f', for: 'f-gear' }, h('span', {}, 'Réglages et notes'), gear));
  sheet.open = !!(x.guitar || x.gear || (x.tuning && x.tuning !== 'std'));

  let parts = null;
  const thumbs = h('div', { class: 'thumbs' });
  if (x.type === 'photo') {
    parts = [...((await db.get('files', x.id))?.parts || [])];
    const draw = () => thumbs.replaceChildren(...parts.map((p, i) => {
      const url = URL.createObjectURL(new Blob([p.buf], { type: p.type }));
      return h('figure', {}, h('img', { src: url, alt: `Page ${i + 1}`, onload: () => URL.revokeObjectURL(url) }), h('figcaption', {}, `Page ${i + 1}`),
        h('div', { class: 'row' }, iconBtn('back', `Avancer la page ${i + 1}`, () => { if (i) { [parts[i - 1], parts[i]] = [parts[i], parts[i - 1]]; draw(); } }),
          iconBtn('trash', `Enlever la page ${i + 1}`, () => { if (parts.length > 1) { parts.splice(i, 1); draw(); } else toast('Il faut garder au moins une page.'); })));
    }), h('button', { type: 'button', class: 'btn ghost', onclick: async () => { for (const f of await pickFiles({ accept: 'image/*' })) try { parts.push(await shrink(f)); } catch { toast(`Impossible de lire ${f.name}`); } draw(); } }, 'Ajouter des photos'));
    draw();
  }
  const before = x.type === 'photo' ? parts.slice() : null;

  const submit = async (e) => {
    e.preventDefault();
    const t = title.querySelector('input').value.trim();
    if (!t) { title.querySelector('input').focus(); toast('Donne un titre au morceau.'); return; }
    if (text && !text.value.trim()) { text.focus(); toast('Colle les paroles et les accords.'); return; }
    const was = { ...x };
    x.title = t;
    x.artist = artist.querySelector('input').value.trim();
    x.style = style.querySelector('input').value.trim();
    x.guitar = guitar.value;
    x.tuning = tuning.value;
    x.gear = gear.value.trim();
    if (text) {
      const c = +capo.value;
      if (x.capo === undefined || x.capo === (x.capo0 || 0)) x.capo = c;
      x.capo0 = c;
      x.text = text.value;
    }
    const pagesMoved = before && (before.length !== parts.length || before.some((p, i) => p !== parts[i]));
    // Les annotations suivent leur page quand l'ordre des photos change.
    if (pagesMoved && x.ink) x.ink = x.ink.map((st) => ({ ...st, p: parts.indexOf(before[st.p]) })).filter((st) => st.p >= 0);
    if (!(await store(x, pagesMoved ? parts : undefined))) { Object.assign(x, was); return; }
    d.dataset.ok = '1';
    d.close();
    askPersist();
    drawSide();
    go(`#/s/${x.id}`);
  };
  const form = h('form', { class: 'form', onsubmit: submit, novalidate: true },
    title, h('div', { class: 'grid2' }, artist, style), h('datalist', { id: 'styles' }, styles.map((v) => h('option', { value: v }))),
    text && h('label', { class: 'f', for: 'f-text' }, h('span', {}, 'Paroles et accords'), text),
    capo && h('label', { class: 'f', for: 'f-capo' }, h('span', {}, 'Capo prévu par cette version'), capo),
    x.type === 'photo' && thumbs, sheet,
    h('div', { class: 'row end' }, h('button', { type: 'submit', class: 'btn' }, 'Enregistrer')));
  const d = dialog(creating ? 'Nouvelle chanson' : isNew ? 'Morceau ajouté' : 'Modifier le morceau', form, { cls: 'large', onclose: async () => {
    if (isNew && !d.dataset.ok && !x.title) { x.title = 'Sans titre'; await store(x); drawSide(); }
  } });
  d.dataset.sure = '1';
  if (creating || !x.title) title.querySelector('input').focus();
}

function songMenu(song) {
  const act = (fn) => () => { d.close(); fn(); };
  const d = dialog(song.title, h('div', { class: 'choices' },
    h('button', { type: 'button', class: 'choice', onclick: act(async () => { await closeReader(); editSong(songById(song.id)); }) }, h('b', {}, 'Modifier'), h('span', {}, song.type === 'text' ? 'Titre, style, paroles et accords' : 'Titre, artiste et style')),
    h('button', { type: 'button', class: 'choice', onclick: act(() => addToList(song)) }, h('b', {}, 'Ajouter à une liste'), h('span', {}, 'Pour jouer plusieurs morceaux à la suite')),
    h('button', { type: 'button', class: 'choice', onclick: act(() => (song.audio ? dropAudio(song) : addAudio(song))) }, h('b', {}, song.audio ? 'Retirer la musique' : 'Ajouter une musique'), h('span', {}, song.audio || 'Un fichier audio pour jouer par-dessus')),
    h('button', { type: 'button', class: 'choice bad', onclick: act(() => removeSong(song)) }, h('b', {}, 'Supprimer'), h('span', {}, 'Avec ses annotations'))), { cls: 'small' });
}

async function addAudio(song) {
  const [f] = await pickFiles({ accept: 'audio/*,.mp3,.m4a,.wav,.ogg,.flac', multiple: false });
  if (!f) return;
  toast('Ajout de la musique…');
  if (!(await playable(f))) { toast('Cet appareil ne sait pas lire ce fichier audio.'); return; }
  try { await db.put('files', { id: 'audio:' + song.id, parts: [{ type: f.type || 'audio/mpeg', buf: await f.arrayBuffer() }] }); } catch (e) { console.error(e); toast('Plus assez de place sur l\'appareil pour cette musique.'); return; }
  song.audio = f.name;
  await store(song);
  askPersist();
  toast('Musique ajoutée');
  route();
}
async function dropAudio(song) {
  if (!(await confirmBox('Retirer la musique ?', `« ${song.audio} » sera effacé du carnet. Le morceau et ses annotations restent.`, 'Retirer'))) return;
  await closeReader();
  await db.del('files', 'audio:' + song.id);
  delete song.audio;
  await store(song);
  route();
}

async function removeSong(song) {
  if (!(await confirmBox('Supprimer ce morceau ?', `« ${song.title} » et ses annotations seront effacés de cet appareil.`, 'Supprimer'))) return;
  await closeReader();
  await db.delSong(song.id);
  songs = songs.filter((x) => x.id !== song.id);
  for (const l of lists) if (l.songs.includes(song.id)) { l.songs = l.songs.filter((i) => i !== song.id); await db.put('lists', l); }
  toast('Morceau supprimé');
  go('#/');
}

// --- Listes -------------------------------------------------------------------

function askName(title, value = '') {
  return new Promise((ok) => {
    let out = null;
    const i = h('input', { id: 'f-list', type: 'text', value, autocomplete: 'off', placeholder: 'Répétition du samedi' });
    const d = dialog(title, h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); out = i.value.trim(); if (out) d.close(); } },
      h('label', { class: 'f', for: 'f-list' }, h('span', {}, 'Nom de la liste'), i), h('div', { class: 'row end' }, h('button', { type: 'submit', class: 'btn' }, 'Enregistrer'))), { cls: 'small', onclose: () => ok(out) });
    i.focus();
  });
}
async function newList(first) {
  const name = await askName('Nouvelle liste');
  if (!name) return null;
  const l = { id: db.uid(), name, songs: first ? [first] : [] };
  lists.push(l);
  await db.put('lists', l);
  drawSide();
  if (!first) go(`#/l/${l.id}`);
  return l;
}
function addToList(song) {
  const add = async (l) => { d.close(); l.songs.push(song.id); await db.put('lists', l); drawSide(); toast(`Ajouté à « ${l.name} »`); };
  const d = dialog('Ajouter à une liste', h('div', { class: 'choices' },
    lists.map((l) => h('button', { type: 'button', class: 'choice', onclick: () => add(l) }, h('b', {}, l.name), h('span', {}, l.songs.includes(song.id) ? 'Déjà dans cette liste : sera joué deux fois' : count(l.songs.length)))),
    h('button', { type: 'button', class: 'choice', onclick: async () => { d.close(); const l = await newList(song.id); if (l) toast(`Ajouté à « ${l.name} »`); } }, h('b', {}, 'Nouvelle liste'), h('span', {}, 'Commencer avec ce morceau'))), { cls: 'small' });
}

function viewList(l) {
  const keepScroll = main.querySelector('.body')?.scrollTop || 0;
  const items = l.songs.map(songById);
  const save = async () => { await db.put('lists', l); viewList(l); drawSide(); };
  const swap = (i, j) => { [l.songs[i], l.songs[j]] = [l.songs[j], l.songs[i]]; save(); };
  const body = h('div', { class: 'body' });
  page(l.name, count(items.filter(Boolean).length), body, [
    h('button', { type: 'button', class: 'btn', disabled: !items.some(Boolean), onclick: () => go(`#/s/${l.songs[0]}/${l.id}/0`) }, 'Jouer la liste'),
    iconBtn('more', 'Menu de la liste', () => {
      const d = dialog(l.name, h('div', { class: 'choices' },
        h('button', { type: 'button', class: 'choice', onclick: async () => { d.close(); const n = await askName('Renommer la liste', l.name); if (n) { l.name = n; save(); } } }, h('b', {}, 'Renommer')),
        h('button', { type: 'button', class: 'choice bad', onclick: async () => { d.close(); if (await confirmBox('Supprimer cette liste ?', 'Les morceaux restent dans ton carnet.', 'Supprimer')) { lists = lists.filter((x) => x !== l); await db.del('lists', l.id); go('#/'); } } }, h('b', {}, 'Supprimer la liste'), h('span', {}, 'Les morceaux sont conservés'))), { cls: 'small' });
    })]);
  body.append(h('ol', { class: 'setlist' }, items.map((x, i) => x && h('li', {},
    h('a', { href: `#/s/${x.id}/${l.id}/${i}` }, h('i', {}, i + 1), h('span', { class: 'it' }, h('b', {}, x.title), h('small', {}, meta(x)))),
    iconBtn('up', `Monter ${x.title}`, () => i && swap(i, i - 1)), iconBtn('down', `Descendre ${x.title}`, () => i < items.length - 1 && swap(i, i + 1)),
    iconBtn('close', `Enlever ${x.title} de la liste`, () => { l.songs.splice(i, 1); save(); })))),
  h('button', { type: 'button', class: 'btn ghost', onclick: () => pickSongs(l, save) }, 'Ajouter des morceaux'));
  body.scrollTop = keepScroll;
}

function pickSongs(l, save) {
  const picked = [];
  const rows = [...songs].sort((a, b) => cmp(a.title, b.title)).map((x) => h('label', { class: 'pick' }, h('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) picked.push(x.id); else picked.splice(picked.indexOf(x.id), 1); } }), h('span', { class: 'it' }, h('b', {}, x.title), h('small', {}, meta(x)))));
  const find = h('input', { type: 'search', id: 'f-pick', placeholder: 'Chercher', 'aria-label': 'Chercher', oninput: (e) => { const q = fold(e.target.value); rows.forEach((r) => { r.hidden = !fold(r.textContent).includes(q); }); } });
  const d = dialog('Choisir des morceaux', [find, h('div', { class: 'picks' }, rows), h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn', onclick: () => { d.close(); if (picked.length) { l.songs.push(...picked); save(); } } }, 'Ajouter à la liste'))]);
}

// --- Pages simples ---------------------------------------------------------------

function page(title, sub, body, acts = []) {
  main.className = 'card';
  main.replaceChildren(h('header', { class: 'rtop' }, iconBtn('back', 'Retour', () => go('#/'), 'backbtn'), h('div', { class: 'ttl' }, h('h1', {}, title), sub && h('p', { class: 'sub' }, sub)), h('div', { class: 'acts' }, acts)), body);
}

function home() {
  const recent = [...songs].filter((x) => x.opened).sort((a, b) => b.opened - a.opened).slice(0, 4);
  const body = h('div', { class: 'body' });
  page('On joue quoi ?', count(songs.length) + ' dans ton carnet', body);
  if (recent.length) body.append(h('h2', {}, 'Joués récemment'), h('div', { class: 'tiles' }, recent.map((x) => h('a', { class: 'tile', href: `#/s/${x.id}` }, h('b', {}, x.title), h('small', {}, meta(x))))));
  body.append(h('h2', {}, songs.length ? 'Ajouter' : 'Commencer'), h('div', { class: 'row' },
    h('button', { type: 'button', class: 'btn', onclick: () => { tab = 'songs'; addMenu(); } }, 'Ajouter un morceau'),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => { tab = 'lists'; drawSide(); newList(); } }, 'Créer une liste')));
  if (songs.length > 4 && Date.now() - prefs.lastBackup > 45 * 864e5) body.append(h('div', { class: 'tipbox' }, h('p', {}, prefs.lastBackup ? 'Ta dernière sauvegarde date un peu.' : 'Ton carnet n\'a pas encore de sauvegarde.', ' Elle te protège si la tablette tombe en panne.'), h('button', { type: 'button', class: 'btn', onclick: backup }, 'Sauvegarder maintenant')));
}

async function backup() {
  toast('Préparation de la sauvegarde…');
  try {
    const { theme, notation, sort, message, signed } = prefs;
    const { blob, count: n } = await db.makeBackup({ theme, notation, sort, message, signed });
    const t = new Date();
    const day = [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((v) => String(v).padStart(2, '0')).join('-');
    const a = h('a', { href: URL.createObjectURL(blob), download: `carnet-${day}.carnet` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    prefs.lastBackup = Date.now();
    await savePrefs();
    toast(`Sauvegarde créée : ${count(n).toLowerCase()}. Garde le fichier en lieu sûr.`);
    if (location.hash === '#/reglages') settings();
  } catch (e) { console.error(e); toast('La sauvegarde a échoué. Il manque peut-être de la place.'); }
}

async function restore() {
  const [f] = await pickFiles({ multiple: false });
  if (f) await restoreFrom(f);
}
async function restoreFrom(f) {
  let b;
  try { b = await db.readBackup(f); } catch (e) { toast(e.message || 'Ce fichier ne peut pas être lu.'); return false; }
  const n = b.data.songs.length;
  const same = b.data.songs.filter((x) => x.id !== 'exemple' && songById(x.id)).length;
  const ok = !same || await confirmBox('Importer ce fichier ?', `${same === 1 ? '1 morceau est déjà' : `${same} morceaux sont déjà`} dans ton carnet et ${same === 1 ? 'sera remplacé' : 'seront remplacés'} par la version du fichier, annotations comprises. Tes autres morceaux ne changent pas.`, 'Importer', false);
  if (!ok) return false;
  try { await db.applyBackup(b); } catch (e) { console.error(e); toast('L\'import s\'est arrêté en route. Il manque peut-être de la place.'); await load(); drawSide(); return false; }
  const st = b.data.settings || {};
  const gift = !!st.message && st.message !== prefs.message;
  for (const k of ['theme', 'notation', 'sort', 'message', 'signed']) if (typeof st[k] === 'string') prefs[k] = st[k];
  if (gift) prefs.received = true;
  await savePrefs();
  await load();
  applyTheme();
  drawSide();
  askPersist();
  if (gift) { prefs.seen = true; await savePrefs(); welcome(); } else toast(`${count(n)} : import terminé`);
  go('#/');
  return true;
}

async function settings() {
  const body = h('div', { class: 'body' });
  page('Réglages', null, body);
  const row = (t, el, hint) => h('div', { class: 'set' }, h('div', {}, h('b', {}, t), hint && h('p', { class: 'hint' }, hint)), el);
  const last = prefs.lastBackup ? 'Dernière sauvegarde : ' + new Date(prefs.lastBackup).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Aucune sauvegarde pour l\'instant';
  const msg = h('textarea', { id: 'f-msg', rows: 5, placeholder: 'Écris ici ton message…' });
  msg.value = prefs.message;
  const sig = h('input', { id: 'f-sig', type: 'text', value: prefs.signed, autocomplete: 'off' });
  body.append(
    row('Couleurs', segmented('Couleurs', [['auto', 'Auto'], ['light', 'Jour'], ['dark', 'Soir']], prefs.theme, (v) => { prefs.theme = v; savePrefs(); applyTheme(); })),
    row('Nom des accords', segmented('Nom des accords', [['en', 'C, D, E'], ['fr', 'Do, Ré, Mi']], prefs.notation, (v) => { prefs.notation = v; savePrefs(); })),
    row('Sauvegarde', h('button', { type: 'button', class: 'btn', onclick: backup }, 'Sauvegarder'), `${last}. Un seul fichier contient les morceaux, les listes et les annotations.`),
    row('Importer une sauvegarde', h('button', { type: 'button', class: 'btn ghost', onclick: restore }, 'Choisir le fichier'), 'Tes morceaux actuels sont conservés.'));
  body.append(row('Pédale Bluetooth', h('button', { type: 'button', class: 'btn ghost', onclick: pedal }, prefs.pedal ? 'Régler à nouveau' : 'Régler'), 'La plupart des pédales tourne-page marchent sans réglage.'));
  if (installEvent) body.append(row('Installer sur l\'appareil', h('button', { type: 'button', class: 'btn', onclick: async () => { const e = installEvent; installEvent = null; e.prompt(); await e.userChoice; settings(); } }, 'Installer'), 'Pour l\'ouvrir comme une app, même sans Internet.'));
  if (prefs.message) body.append(row('Le petit mot', h('button', { type: 'button', class: 'btn ghost', onclick: () => welcome() }, 'Le relire')));
  if (!prefs.received) body.append(h('details', { class: 'gift' }, h('summary', {}, 'Préparer le cadeau'),
    h('p', { class: 'hint' }, 'Écris le mot qui s\'affichera à la première ouverture, puis touche « Sauvegarder » plus haut. Le fichier à importer sur sa tablette contiendra le mot et les morceaux.'),
    h('label', { class: 'f', for: 'f-msg' }, h('span', {}, 'Le mot'), msg), h('label', { class: 'f', for: 'f-sig' }, h('span', {}, 'Signature'), sig),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: async () => { prefs.message = msg.value.trim(); prefs.signed = sig.value.trim(); await savePrefs(); toast('Le mot est enregistré'); } }, 'Enregistrer le mot'), h('button', { type: 'button', class: 'btn ghost', onclick: () => welcome(msg.value.trim(), sig.value.trim()) }, 'Aperçu'))));
  body.append(h('p', { class: 'hint foot' }, `Version ${VERSION}. Tout reste sur cet appareil : rien n'est envoyé sur Internet.`));
}

function metronome() {
  const el = metroPanel();
  const d = dialog('Métronome', el, { cls: 'small', onclose: () => { el.done(); metro.stop(); } });
  return d;
}

function tuner() {
  const el = tunerPanel('std', prefs.notation);
  dialog('Accordeur', el, { cls: 'small', onclose: () => el.done() });
}

const KEYS = { ArrowRight: 'flèche droite', ArrowLeft: 'flèche gauche', ArrowUp: 'flèche haut', ArrowDown: 'flèche bas', PageDown: 'page suivante', PageUp: 'page précédente', ' ': 'espace', Enter: 'entrée' };
function pedal() {
  const got = {};
  const say = h('p', { class: 'msg', role: 'status' }, 'Appuie sur la pédale qui doit avancer.');
  const box = h('div', { class: 'form', tabindex: '-1' }, h('p', { class: 'hint' }, 'Relie d\'abord la pédale dans les réglages Bluetooth de l\'appareil.'), say);
  const hear = async (e) => {
    if (e.key === 'Escape' || e.key === 'Tab' || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    if (!got.next) { got.next = e.key; say.textContent = `Reçu (${KEYS[e.key] || e.key}). Appuie maintenant sur celle qui doit reculer.`; return; }
    if (e.key === got.next) { say.textContent = 'C\'est la même touche. Appuie sur l\'autre pédale.'; return; }
    got.prev = e.key;
    prefs.pedal = got;
    await savePrefs();
    d.close();
    toast('Pédale réglée');
    settings();
  };
  addEventListener('keydown', hear, true);
  const d = dialog('Pédale Bluetooth', box, { cls: 'small', onclose: () => removeEventListener('keydown', hear, true) });
  box.focus();
}

// --- Accueil du cadeau --------------------------------------------------------------

function welcome(message = prefs.message, signed = prefs.signed) {
  const first = !prefs.seen;
  const w = $('welcome');
  const close = async () => { w.hidden = true; if (first) { prefs.seen = true; await savePrefs(); askPersist(); } };
  $('wtext').replaceChildren(...[h('h1', {}, `Bonjour ${OWNER}`), message && h('p', { class: 'msg' }, message), message && signed && h('p', { class: 'sig' }, signed),
    !message && h('p', { class: 'msg' }, 'Voici ton carnet de chansons.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: close }, 'Ouvrir mon carnet'),
      first && !message && h('button', { type: 'button', class: 'btn ghost', onclick: async () => { if (!prefs.seen) { const [f] = await pickFiles({ multiple: false }); if (f && await restoreFrom(f) && w.hidden === false && !prefs.message) close(); } } }, 'Importer un fichier'))].filter(Boolean));
  w.hidden = false;
  w.querySelector('.btn').focus();
}

// --- Navigation ---------------------------------------------------------------------

async function closeReader() { if (reader) { const r = reader; reader = null; await r.close(); } }

let routing = 0;
async function route() {
  const me = ++routing;
  await closeReader();
  if (me !== routing) return;
  const p = location.hash.replace(/^#\/?/, '').split('/');
  document.body.classList.toggle('inner', !!p[0]);
  if (p[0] === 's' && songById(p[1])) {
    const song = songById(p[1]);
    const l = p[2] && lists.find((x) => x.id === p[2]);
    let list = null;
    if (l) {
      const i = +p[3] || 0;
      const at = (n) => (l.songs[n] && songById(l.songs[n]) ? () => location.replace(`#/s/${l.songs[n]}/${l.id}/${n}`) : null);
      list = { name: l.name, index: i, total: l.songs.length, next: at(i + 1), prev: at(i - 1) };
    }
    song.opened = Date.now();
    db.put('songs', song);
    const r = await openReader(main, song, { prefs, list, back: () => go(l ? `#/l/${l.id}` : '#/'), menu: songMenu, onsave: async (x) => { try { await db.put('songs', x); } catch { toast('Ce changement n\'a pas pu être enregistré.'); } drawSide(); } });
    if (me !== routing) { r.close(); return; }
    reader = r;
  } else if (p[0] === 'l' && lists.find((x) => x.id === p[1])) { tab = 'lists'; viewList(lists.find((x) => x.id === p[1])); }
  else if (p[0] === 'reglages') settings();
  else { document.body.classList.remove('inner'); home(); }
  drawSide();
}

function applyTheme() {
  const r = document.documentElement;
  if (prefs.theme === 'auto') r.removeAttribute('data-theme'); else r.dataset.theme = prefs.theme;
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#1b0f09' : '#e7ae58';
}

async function load() {
  songs = (await db.all('songs')) || [];
  lists = (await db.all('lists')) || [];
}

async function start() {
  try {
    prefs = { ...prefs, ...(await db.get('kv', 'prefs')) };
    await load();
  } catch (e) {
    console.error(e);
    main.replaceChildren(h('div', { class: 'body' }, h('h1', {}, 'Le carnet ne peut pas s\'ouvrir'), h('p', {}, 'Ce navigateur bloque l\'enregistrement sur l\'appareil. Ouvre la page dans Chrome, hors navigation privée.')));
    return;
  }
  if (!prefs.started) {
    prefs.started = true;
    if (!songs.length) await store(fresh({ id: 'exemple', type: 'text', title: 'Amazing Grace', artist: 'Traditionnel', style: 'Folk', text: EXAMPLE, capo0: 0 }));
    await savePrefs();
  }
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  for (const b of document.querySelectorAll('#tabs [data-t]')) b.addEventListener('click', () => { tab = b.dataset.t; drawSide(); });
  $('q').addEventListener('input', (e) => { query = e.target.value; drawSide(); });
  $('sort').value = prefs.sort;
  $('sort').addEventListener('change', (e) => { prefs.sort = e.target.value; savePrefs(); drawSide(); });
  $('add').addEventListener('click', addMenu);
  $('b-metro').addEventListener('click', metronome);
  $('b-tune').addEventListener('click', tuner);
  addEventListener('hashchange', route);
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; if (location.hash === '#/reglages') settings(); });
  await route();
  if (!prefs.seen) welcome();
  document.body.dataset.ready = '1';

  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      const offer = (w) => w && toast('Une nouvelle version est prête.', { label: 'Mettre à jour', stay: true, run: () => w.postMessage('go') });
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
      const had = !!navigator.serviceWorker.controller;
      let done = false;
      navigator.serviceWorker.addEventListener('controllerchange', async () => { if (had && !done) { done = true; await closeReader(); location.reload(); } });
    } catch (e) { console.warn('Mode hors connexion indisponible', e); }
  }
}
start();
