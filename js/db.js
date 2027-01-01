// Stockage local (IndexedDB) et fichier de sauvegarde. Rien ne quitte l'appareil.

let dbp;
function open() {
  return (dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open('carnet', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('songs', { keyPath: 'id' });
      d.createObjectStore('files', { keyPath: 'id' }); // { id: morceau, parts: [{ type, buf }] }
      d.createObjectStore('lists', { keyPath: 'id' });
      d.createObjectStore('kv', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
}

async function run(stores, mode, fn) {
  const d = await open();
  return new Promise((ok, no) => {
    const tx = d.transaction(stores, mode);
    const out = fn(tx);
    tx.oncomplete = () => ok(out && 'result' in out ? out.result : undefined);
    tx.onerror = () => no(tx.error);
    tx.onabort = () => no(tx.error || new Error('Enregistrement interrompu'));
  });
}

export const all = (s) => run([s], 'readonly', (t) => t.objectStore(s).getAll());
export const get = (s, id) => run([s], 'readonly', (t) => t.objectStore(s).get(id));
export const put = (s, v) => run([s], 'readwrite', (t) => t.objectStore(s).put(v));
export const del = (s, id) => run([s], 'readwrite', (t) => t.objectStore(s).delete(id));
export const putSong = (song, parts) => run(['songs', 'files'], 'readwrite', (t) => {
  t.objectStore('songs').put(song);
  if (parts) t.objectStore('files').put({ id: song.id, parts });
});
export const delSong = (id) => run(['songs', 'files'], 'readwrite', (t) => {
  t.objectStore('songs').delete(id);
  t.objectStore('files').delete(id);
  t.objectStore('files').delete('audio:' + id);
});

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// --- Sauvegarde : en-tête + taille du JSON + JSON + fichiers à la suite ------

const MAGIC = 'CARNET1\n';

export async function makeBackup(settings) {
  const songs = await all('songs');
  const lists = await all('lists');
  const files = [];
  const parts = [];
  let at = 0;
  for (const s of songs) {
    for (const id of [s.id, 'audio:' + s.id]) {
      const f = await get('files', id);
      if (!f) continue;
      const list = [];
      for (const p of f.parts) {
        list.push({ type: p.type, at, len: p.buf.byteLength });
        parts.push(new Blob([p.buf]));
        at += p.buf.byteLength;
      }
      files.push({ id, parts: list });
    }
  }
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, date: new Date().toISOString(), settings, songs, lists, files }));
  const len = new DataView(new ArrayBuffer(4));
  len.setUint32(0, json.length);
  return { blob: new Blob([MAGIC, len.buffer, json, ...parts], { type: 'application/octet-stream' }), count: songs.length };
}

export async function readBackup(file) {
  const bad = () => new Error("Ce fichier n'est pas une sauvegarde du carnet.");
  const head = await file.slice(0, MAGIC.length + 4).arrayBuffer();
  if (head.byteLength < MAGIC.length + 4 || new TextDecoder().decode(head.slice(0, MAGIC.length)) !== MAGIC) throw bad();
  const len = new DataView(head).getUint32(MAGIC.length);
  const start = MAGIC.length + 4 + len;
  let data;
  try { data = JSON.parse(await file.slice(MAGIC.length + 4, start).text()); } catch { throw bad(); }
  if (!Array.isArray(data.songs) || !Array.isArray(data.files) || !Array.isArray(data.lists)) throw bad();
  const end = data.files.flatMap((f) => f.parts).reduce((m, p) => Math.max(m, p.at + p.len), 0);
  if (file.size < start + end) throw new Error('La sauvegarde est incomplète : le fichier a été coupé. Essaie avec une autre copie.');
  return { data, start, file };
}

export async function applyBackup({ data, start, file }) {
  const byId = new Map(data.files.map((f) => [f.id, f]));
  for (const s of data.songs) {
    const read = async (id) => {
      const f = byId.get(id);
      if (!f) return undefined;
      const parts = [];
      for (const p of f.parts) parts.push({ type: p.type, buf: await file.slice(start + p.at, start + p.at + p.len).arrayBuffer() });
      return parts;
    };
    const audio = await read('audio:' + s.id);
    if (audio) await put('files', { id: 'audio:' + s.id, parts: audio });
    await putSong(s, await read(s.id));
  }
  for (const l of data.lists) await put('lists', l);
}
