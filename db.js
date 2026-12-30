/* Level Scout - saves everything on this phone (IndexedDB). Nothing is sent anywhere. */
(function () {
  'use strict';
  let db;
  const p = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const done = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error || new Error('save failed')); });
  const DB = window.DB = {
    async open() {
      const r = indexedDB.open('level-scout', 1);
      r.onupgradeneeded = () => {
        const d = r.result, by = s => s.createIndex('rec', 'rec');
        d.createObjectStore('recs', { keyPath: 'id' });
        by(d.createObjectStore('points', { autoIncrement: true }));
        by(d.createObjectStore('stills', { keyPath: 'id' }));
        by(d.createObjectStore('pics', { keyPath: 'id' }));               // full-size still pictures
        by(d.createObjectStore('segs', { keyPath: 'id' }));               // video pieces
        const c = d.createObjectStore('chunks', { autoIncrement: true }); by(c); c.createIndex('seg', 'seg');
        d.createObjectStore('spots', { keyPath: 'id' });                  // private spots, never exported
        d.createObjectStore('kv');
        d.createObjectStore('areas', { keyPath: 'id' });                  // VERSION 2: color map of areas
      };
      db = await p(r);
      db.onversionchange = () => db.close();
    },
    get: (s, k) => p(db.transaction(s).objectStore(s).get(k)),
    all: s => p(db.transaction(s).objectStore(s).getAll()),
    by: (s, ix, v) => p(db.transaction(s).objectStore(s).index(ix).getAll(v)),
    // items: [[store, value, key?], ...] all saved together or not at all
    put(...items) {
      const t = db.transaction([...new Set(items.map(i => i[0]))], 'readwrite');
      for (const [s, v, k] of items) k === undefined ? t.objectStore(s).put(v) : t.objectStore(s).put(v, k);
      return done(t);
    },
    del(...items) {
      const t = db.transaction([...new Set(items.map(i => i[0]))], 'readwrite');
      for (const [s, k] of items) t.objectStore(s).delete(k);
      return done(t);
    },
    // delete rows in a store by index, optionally only those that match
    wipe(s, ix, v, test) {
      const t = db.transaction(s, 'readwrite'); let n = 0;
      const r = t.objectStore(s).index(ix).openCursor(IDBKeyRange.only(v));
      r.onsuccess = () => { const c = r.result; if (!c) return; if (!test || test(c.value)) { c.delete(); n++; } c.continue(); };
      return done(t).then(() => n);
    },
    async deleteRec(id) {
      for (const s of ['chunks', 'segs', 'pics', 'stills', 'points']) await DB.wipe(s, 'rec', id);
      await DB.del(['recs', id]);
    }
  };
})();
