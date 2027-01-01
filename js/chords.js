// Lecture des chansons en texte : accords, transposition, tonalité, schémas de guitare.

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FR = { C: 'Do', D: 'Ré', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };
const BASE = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, do: 0, 'ré': 2, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };

const ACC = '[#b♯♭]?';
const QUAL = '(?:maj|min|dim|aug|sus|add|alt|omit|no|m|M|Δ|°|ø|\\+|-|[0-9]+|[#b♯♭](?=[0-9])|\\(|\\)|,|6\\/9)*';
const N_EN = '[A-G]';
const N_FR = '(?:Do|Ré|Re|Mi|Fa|Sol|La|Si|DO|RÉ|RE|MI|FA|SOL|LA|SI)';
const make = (n) => new RegExp(`^(${n})(${ACC})(${QUAL})(?:\\/(${n})(${ACC}))?\\*?$`);
const RE_EN = make(N_EN);
const RE_FR = make(N_FR);

const acc = (a) => (a === '#' || a === '♯' ? 1 : a === 'b' || a === '♭' ? -1 : 0);
const mod = (n) => ((n % 12) + 12) % 12;

export function parseChord(word) {
  const t = word.trim();
  if (!t) return null;
  const m = RE_EN.exec(t) || RE_FR.exec(t);
  if (!m) return null;
  const c = { r: mod(BASE[m[1].toLowerCase()] + acc(m[2])), ra: acc(m[2]), s: m[3] || '' };
  if (m[4]) {
    c.b = mod(BASE[m[4].toLowerCase()] + acc(m[5]));
    c.ba = acc(m[5]);
  }
  return c;
}

function note(n, flat, lang) {
  const en = (flat ? FLAT : SHARP)[mod(n)];
  return lang === 'fr' ? FR[en[0]] + en.slice(1) : en;
}

export const noteName = (midi, lang) => note(midi, [3, 8, 10].includes(mod(midi)), lang);

export function chordName(c, shift, flat, lang) {
  // Sans transposition, on garde l'écriture d'origine (Bb reste Bb, A# reste A#).
  const same = mod(shift) === 0;
  let out = note(c.r + shift, same ? c.ra < 0 : flat, lang) + c.s;
  if (c.b !== undefined) out += '/' + note(c.b + shift, same ? c.ba < 0 : flat, lang);
  return out;
}

export const moved = (c, n) => ({ ...c, r: mod(c.r + n), ...(c.b === undefined ? {} : { b: mod(c.b + n) }) });

// --- Lignes ---------------------------------------------------------------

const FILLER = /^(?:\|+:?|:?\|+|:|%|-+|–|\/|\.+|>|\*|\(|\)|\(?[x×]\s?\d+\)?|\(?\d+\s?[x×]\)?|N\.?C\.?)$/i;

function chordTokens(line) {
  const out = [];
  const re = /[^\s|]+|\|+:?/g;
  let m;
  while ((m = re.exec(line))) {
    let w = m[0];
    let at = m.index;
    const inner = /^\((.+)\)$/.exec(w);
    if (inner && parseChord(inner[1])) { w = inner[1]; at += 1; }
    const c = parseChord(w);
    if (c) out.push({ at, c });
    else if (FILLER.test(w)) out.push({ at, s: w });
    else return null;
  }
  const chords = out.filter((x) => x.c);
  if (!chords.length) return null;
  // « La La La » chanté n'est pas une suite d'accords.
  if (chords.length > 2 && /^\s*(?:La[\s,]*)+$/.test(line)) return null;
  return out;
}

const LABEL = '(?:intro(?:duction)?|couplet|refrain|pont|solo|outro|fin(?:al)?|verse|chorus|bridge|pre-?chorus|pré-?refrain|instrumental|interlude|riff|coda|strophe|break)';
const RE_HEAD = new RegExp(`^\\(?${LABEL}(?:\\s*\\d+)?(?:\\s*\\(?[x×]\\s?\\d\\)?)?\\)?\\s*:?$`, 'i');
const RE_HEAD_CHORDS = new RegExp(`^(${LABEL}(?:\\s*\\d+)?)\\s*:\\s*(.+)$`, 'i');

const isTab = (l) => (/-{3,}/.test(l) || (l.match(/-/g) || []).length > 3 && /^\s*[A-Ga-g]?[#b]?\s*\|/.test(l)) && /^\s*[A-Ga-g]?[#b]?\s*[|:]?[-–\d\s|hpbrstx~/\\()^*.=<>]+$/.test(l) && /[|\d]/.test(l);
const expand = (l) => {
  let out = '';
  for (const ch of l) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch;
  return out.replace(/\s+$/, '');
};

export function parseSong(text) {
  const src = (text || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n').map(expand);
  const meta = {};
  const lines = [];
  let tabMode = false;

  const inline = (l) => {
    if (!l.includes('[')) return null;
    let out = '';
    let last = 0;
    const ch = [];
    const re = /\[([^\]]*)\]/g;
    let m;
    while ((m = re.exec(l))) {
      const c = parseChord(m[1]);
      if (!c) continue;
      out += l.slice(last, m.index);
      ch.push({ at: out.length, c });
      last = m.index + m[0].length;
    }
    if (!ch.length) return null;
    out += l.slice(last);
    return { t: 'l', text: out, ch };
  };

  for (let i = 0; i < src.length; i++) {
    const l = src[i];
    const trimmed = l.trim();

    const d = /^\{\s*([\w-]+)\s*(?::\s*(.*?))?\s*\}$/.exec(trimmed);
    if (d) {
      const k = d[1].toLowerCase();
      const v = d[2] || '';
      if (k === 'title' || k === 't') meta.title = v;
      else if (k === 'artist' || k === 'subtitle' || k === 'st') meta.artist = meta.artist || v;
      else if (k === 'key') meta.key = v;
      else if (k === 'capo') meta.capo = Math.min(11, parseInt(v, 10) || 0);
      else if (k === 'tempo') meta.tempo = parseInt(v, 10) || undefined;
      else if (/^(c|comment|ci|comment_italic|cb|comment_box|highlight)$/.test(k)) lines.push(RE_HEAD.test(v) ? { t: 'h', text: v } : { t: 'n', text: v });
      else if (k === 'soc' || k === 'start_of_chorus') lines.push({ t: 'h', text: v || 'Refrain' });
      else if (k === 'sov' || k === 'start_of_verse') lines.push({ t: 'h', text: v || 'Couplet' });
      else if (k === 'sob' || k === 'start_of_bridge') lines.push({ t: 'h', text: v || 'Pont' });
      else if (k === 'sot' || k === 'start_of_tab') tabMode = true;
      else if (k === 'eot' || k === 'end_of_tab') tabMode = false;
      continue;
    }
    if (tabMode) { lines.push({ t: 't', text: l }); continue; }
    if (!trimmed) { if (lines.length && lines[lines.length - 1].t !== 'g') lines.push({ t: 'g' }); continue; }

    const box = /^\[([^\]]+)\]\s*:?$/.exec(trimmed);
    if (box && !parseChord(box[1])) { lines.push({ t: 'h', text: box[1] }); continue; }
    if (RE_HEAD.test(trimmed)) { lines.push({ t: 'h', text: trimmed.replace(/\s*:$/, '') }); continue; }
    const hc = RE_HEAD_CHORDS.exec(trimmed);
    if (hc) {
      const tk = chordTokens(hc[2].replace(/[[\]]/g, ' '));
      if (tk) { lines.push({ t: 'h', text: hc[1] }, { t: 'o', items: tk }); continue; }
    }
    const capo = /^capo\s*:?\s*(?:case\s*)?(\d{1,2})\s*(?:e|ème|eme)?\s*(?:case)?\.?$/i.exec(trimmed);
    if (capo) { meta.capo = Math.min(11, +capo[1]); continue; }
    if (isTab(l)) { lines.push({ t: 't', text: l }); continue; }

    const inl = inline(l);
    if (inl) {
      if (!inl.text.replace(/[\s|]/g, '')) lines.push({ t: 'o', items: inl.ch.map((x) => ({ at: x.at, c: x.c })) });
      else lines.push(inl);
      continue;
    }

    const tk = chordTokens(l);
    if (tk) {
      const next = src[i + 1];
      const lyric = next && next.trim() && !/^\s*[{[]/.test(next) && !isTab(next) && !chordTokens(next) && !RE_HEAD.test(next.trim()) && !RE_HEAD_CHORDS.test(next.trim());
      if (lyric) {
        const ch = tk.filter((x) => x.c);
        lines.push({ t: 'l', text: next, ch });
        i++;
      } else lines.push({ t: 'o', items: tk });
      continue;
    }
    lines.push({ t: 'l', text: l, ch: [] });
  }
  while (lines.length && lines[lines.length - 1].t === 'g') lines.pop();

  const chords = [];
  for (const l of lines) for (const x of l.ch || l.items || []) if (x.c) chords.push(x.c);
  return { meta, lines, chords, key: findKey(chords, meta.key) };
}

// Découpe une ligne en mots, chaque mot portant ses accords : permet le retour à la ligne propre.
export function words(line) {
  let text = line.text;
  const ch = [...line.ch].sort((a, b) => a.at - b.at);
  if (ch.length) text = text.padEnd(ch[ch.length - 1].at + 1, ' ');
  const cuts = new Set([0, ...ch.map((x) => x.at)]);
  for (let i = 1; i < text.length; i++) if (text[i - 1] === ' ' && text[i] !== ' ') cuts.add(i);
  const pos = [...cuts].sort((a, b) => a - b);
  const out = [];
  pos.forEach((p, i) => {
    const seg = { text: text.slice(p, pos[i + 1] ?? text.length), c: ch.find((x) => x.at === p)?.c || null };
    const glue = p > 0 && text[p - 1] !== ' ' && out.length;
    if (glue) out[out.length - 1].push(seg); else out.push([seg]);
  });
  return out;
}

// --- Tonalité -------------------------------------------------------------

const isMinor = (s) => /^(?:m(?!aj)|min|-)/.test(s);

export function findKey(chords, given) {
  const g = given && parseChord(given);
  if (g) return { r: g.r, m: isMinor(g.s) };
  if (!chords.length) return null;
  const first = chords[0];
  const last = chords[chords.length - 1];
  const MAJ = { 0: 'M', 2: 'm', 4: 'm', 5: 'M', 7: 'M', 9: 'm' };
  const MIN = { 0: 'm', 3: 'M', 5: 'm', 7: 'mM', 8: 'M', 10: 'M' };
  let best = null;
  for (let r = 0; r < 12; r++) for (const m of [false, true]) {
    const set = m ? MIN : MAJ;
    let score = 0;
    for (const c of chords) {
      const k = set[mod(c.r - r)];
      if (k && k.includes(isMinor(c.s) ? 'm' : 'M')) score += 1;
    }
    score /= chords.length;
    const tonic = (c) => c.r === r && isMinor(c.s) === m;
    if (tonic(first)) score += 0.25;
    if (tonic(last)) score += 0.3;
    if (!best || score > best.score + 1e-9) best = { r, m, score };
  }
  return { r: best.r, m: best.m };
}

export function useFlats(key) {
  if (!key) return false;
  return (key.m ? [0, 2, 3, 5, 7, 10] : [1, 3, 5, 8, 10]).includes(key.r);
}

export function keyName(key, shift, lang) {
  if (!key) return '–';
  const k = { r: mod(key.r + shift), m: key.m };
  return note(k.r, useFlats(k), lang) + (k.m ? 'm' : '');
}

// --- Schémas --------------------------------------------------------------

const X = null;
const F = (s) => [...s].map((c) => (c === 'x' ? X : +c));
const OPEN = {
  '0': F('x32010'), '0|7': F('x32310'), '0|maj7': F('x32000'), '0|add9': F('x32030'), '0|sus4': F('x33011'),
  '2': F('xx0232'), '2|m': F('xx0231'), '2|7': F('xx0212'), '2|m7': F('xx0211'), '2|maj7': F('xx0222'), '2|sus2': F('xx0230'), '2|sus4': F('xx0233'),
  '4': F('022100'), '4|m': F('022000'), '4|7': F('020100'), '4|m7': F('020000'), '4|maj7': F('021100'), '4|sus4': F('022200'),
  '5|maj7': F('xx3210'),
  '7': F('320003'), '7|7': F('320001'), '7|maj7': F('320002'), '7|6': F('320000'), '7|sus4': F('330013'),
  '9': F('x02220'), '9|m': F('x02210'), '9|7': F('x02020'), '9|m7': F('x02010'), '9|maj7': F('x02120'), '9|sus2': F('x02200'), '9|sus4': F('x02230'),
  '11|7': F('x21202'),
};
const SLASH = { '0//4': F('032010'), '0//7': F('332010'), '0//11': F('x20010'), '2//6': F('200232'), '7//11': F('x20003'), '9|m/7': F('302210'), '9//1': F('x42220') };
const SHAPE_E = {
  '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0], maj7: [0, 2, 1, 1, 0, 0],
  sus4: [0, 2, 2, 2, 0, 0], 5: [0, 2, 2, X, X, X], 9: [0, 2, 0, 1, 0, 2], m6: [0, 2, 2, 0, 2, 0], 6: [0, 2, 2, 1, 2, 0], '7sus4': [0, 2, 0, 2, 0, 0],
};
const SHAPE_A = {
  '': [X, 0, 2, 2, 2, 0], m: [X, 0, 2, 2, 1, 0], 7: [X, 0, 2, 0, 2, 0], m7: [X, 0, 2, 0, 1, 0], maj7: [X, 0, 2, 1, 2, 0],
  sus2: [X, 0, 2, 2, 0, 0], sus4: [X, 0, 2, 2, 3, 0], 5: [X, 0, 2, 2, X, X], dim: [X, 0, 1, 2, 1, X], m7b5: [X, 0, 1, 0, 1, X],
  6: [X, 0, 2, 2, 2, 2], aug: [X, 0, 3, 2, 2, 1], '7sus4': [X, 0, 2, 0, 3, 0],
};
const SHAPE_D = { dim7: [X, X, 0, 1, 0, 1] };

function family(s) {
  const q = s.replace(/[(),]/g, '').replace(/^min/, 'm').replace(/^-/, 'm').replace(/^(?:M7|Δ7?|7M|7maj)$/, 'maj7').replace(/^M$|^maj$/, '').replace(/^°7$/, 'dim7').replace(/^°$/, 'dim').replace(/^ø7?$/, 'm7b5').replace(/^\+$/, 'aug').replace(/^sus$/, 'sus4');
  const known = [...Object.keys(SHAPE_E), ...Object.keys(SHAPE_A), ...Object.keys(SHAPE_D), 'add9'];
  if (known.includes(q)) return { q, exact: true };
  // Accord plus riche que nos schémas : on propose l'accord de base, signalé comme simplifié.
  if (/^m(?!aj)/.test(q)) return { q: /7|9|11|13/.test(q) ? 'm7' : 'm', exact: false };
  if (/^maj/.test(q)) return { q: 'maj7', exact: false };
  if (/^(7|9|11|13)/.test(q)) return { q: '7', exact: false };
  if (/dim/.test(q)) return { q: 'dim', exact: false };
  return { q: '', exact: false };
}

export function diagram(c) {
  const { q, exact } = family(c.s);
  const id = `${c.r}${q ? '|' + q : ''}`;
  if (c.b !== undefined && exact) {
    const s = SLASH[q ? `${c.r}|${q}/${c.b}` : `${c.r}//${c.b}`];
    if (s) return { f: s, exact: true };
  }
  const ok = exact && (c.b === undefined || c.b === c.r);
  if (OPEN[id]) return { f: OPEN[id], exact: ok };
  const opts = [];
  const add = (shape, root) => {
    if (!shape) return;
    const base = mod(c.r - root);
    opts.push({ f: shape.map((v) => (v === X ? X : v + base)), base });
  };
  add(SHAPE_E[q], 4);
  add(SHAPE_A[q], 9);
  add(SHAPE_D[q], 2);
  if (!opts.length) return diagram({ r: c.r, s: '', b: undefined, simplified: true }) && { f: diagram({ r: c.r, s: '' }).f, exact: false };
  opts.sort((a, b) => a.base - b.base);
  return { f: opts[0].f, exact: ok };
}

const EASY = new Set(['0', '2', '4', '7', '9', '2|m', '4|m', '9|m', '0|7', '2|7', '4|7', '7|7', '9|7', '11|7', '9|m7', '4|m7', '2|m7', '0|maj7', '5|maj7', '0|add9', '2|sus4', '9|sus4', '4|sus4', '2|sus2', '9|sus2']);
// Cases où poser le capo pour jouer un maximum d'accords ouverts.
export function capoIdeas(chords) {
  const uniq = [...new Map(chords.map((c) => [c.r + '|' + c.s, c])).values()];
  if (!uniq.length) return [];
  const all = [];
  for (let n = 0; n <= 7; n++) {
    const set = uniq.map((c) => moved(c, -n));
    const easy = set.filter((c) => { const { q } = family(c.s); return EASY.has(`${c.r}${q ? '|' + q : ''}`); }).length / uniq.length;
    all.push({ capo: n, easy });
  }
  return all.sort((a, b) => b.easy - a.easy || a.capo - b.capo).filter((x) => x.easy > 0.5).slice(0, 3);
}
