/* Kho: lưu tài liệu trong máy (IndexedDB) và gói sao lưu .zip */
const Kho = (() => {
  const mem = { pages: new Map(), docs: new Map() }; let ready = null, useMem = false;
  function open() {
    return ready = ready || new Promise((ok, no) => {
      const r = indexedDB.open('quet-tai-lieu', 2);
      r.onupgradeneeded = e => {
        const db = r.result, t = r.transaction;
        if (e.oldVersion < 1) { db.createObjectStore('pages', { keyPath: 'id' }); db.createObjectStore('meta'); }
        db.createObjectStore('docs', { keyPath: 'id' });
        if (e.oldVersion === 1) { // versions 1.0 - 1.3 kept a single open document
          const pg = t.objectStore('pages'), all = pg.getAll(), meta = t.objectStore('meta').get('doc');
          t.objectStore('meta').get('doc').onsuccess = () => {
            const m = meta.result || {}, by = new Map((all.result || []).filter(p => p && p.out && p.src).map(p => [p.id, p])), first = (m.order || []).map(i => by.get(i)).filter(Boolean), rest = [...by.values()].filter(p => !first.includes(p)), now = Date.now();
            [[first, m.name || 'Tài liệu đang làm'], [rest, 'Tài liệu trước đây']].forEach(([ps, name], i) => {
              if (!ps.length) return; const id = now * 1000 + i; ps.forEach(p => { p.doc = id; pg.put(p); });
              t.objectStore('docs').put({ id, name, created: now, updated: now - i, order: ps.map(p => p.id), n: ps.length, thumb: ps[0].thumb, size: ps.reduce((s, p) => s + p.src.size + p.out.size, 0) });
            });
          };
        }
      };
      r.onblocked = () => dispatchEvent(new Event('kho-blocked'));
      r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => no(r.error);
    }).catch(e => { console.warn('kho', e); useMem = true; });
  }
  async function tx(store, mode, fn) {
    const db = await open(); if (useMem) return null;
    return new Promise((ok, no) => { const t = db.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error || new Error('tx')); });
  }
  const api = {
    async put(store, v) { await open(); if (useMem) { mem[store].set(v.id, v); return; } await tx(store, 'readwrite', s => s.put(v)); },
    async del(store, ids) { await open(); if (useMem) { ids.forEach(i => mem[store].delete(i)); return; } await tx(store, 'readwrite', s => { ids.forEach(i => s.delete(i)); }); },
    async all(store) { await open(); return useMem ? [...mem[store].values()] : tx(store, 'readonly', s => s.getAll()); },
    async keys(store) { await open(); return useMem ? [...mem[store].keys()] : tx(store, 'readonly', s => s.getAllKeys()); },
    async get(store, id) { await open(); return useMem ? mem[store].get(id) : tx(store, 'readonly', s => s.get(id)); },
    async temporary() { await open(); return useMem; }
  };

  // ---- zip, stored without compression (pages are JPEG/PNG already) ----
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = u => { let c = -1; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  function zip() {
    const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
    const d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
    const head = (sig, n, sum, size, extra) => { const c = sig === 0x02014b50, b = new DataView(new ArrayBuffer(c ? 46 : 30)); let p = 0; const w = (v, k) => { k === 2 ? b.setUint16(p, v, true) : b.setUint32(p, v, true); p += k; }; w(sig, 4); if (c) w(20, 2); w(20, 2); w(0x800, 2); w(0, 2); w(time, 2); w(date, 2); w(sum, 4); w(size, 4); w(size, 4); w(n, 2); w(0, 2); if (c) { w(0, 2); w(0, 2); w(0, 2); w(0, 4); w(extra, 4); } return new Uint8Array(b.buffer); };
    return {
      async add(name, blob) { const nm = enc.encode(name), sum = crc(new Uint8Array(await blob.arrayBuffer())); parts.push(head(0x04034b50, nm.length, sum, blob.size), nm, blob); dir.push([nm, sum, blob.size, off]); off += 30 + nm.length + blob.size; },
      end() { const st = off; for (const [nm, sum, size, at] of dir) { parts.push(head(0x02014b50, nm.length, sum, size, at), nm); off += 46 + nm.length; } const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, dir.length, true); e.setUint16(10, dir.length, true); e.setUint32(12, off - st, true); e.setUint32(16, st, true); parts.push(new Uint8Array(e.buffer)); return new Blob(parts, { type: 'application/zip' }); }
    };
  }
  async function unzip(file) { // -> Map name -> Blob slice
    const tail = new DataView(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer()); let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not zip');
    const size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true), d = new DataView(await file.slice(at, at + size).arrayBuffer()), dec = new TextDecoder(), out = new Map();
    for (let p = 0; p + 46 <= d.byteLength && d.getUint32(p, true) === 0x02014b50;) {
      const how = d.getUint16(p + 10, true), len = d.getUint32(p + 20, true), n = d.getUint16(p + 28, true), x = d.getUint16(p + 30, true), c = d.getUint16(p + 32, true), o = d.getUint32(p + 42, true), name = dec.decode(new Uint8Array(d.buffer, p + 46, n));
      const h = new DataView(await file.slice(o, o + 30).arrayBuffer()), s = o + 30 + h.getUint16(26, true) + h.getUint16(28, true); let b = file.slice(s, s + len);
      if (how === 8) b = await new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob(); else if (how) throw new Error('zip method');
      out.set(name, b); p += 46 + n + x + c;
    }
    return out;
  }
  const LISTING = 'kho-quet-tai-lieu.json', ext = b => b.type === 'image/png' ? 'png' : 'jpg', two = n => String(n).padStart(2, '0');
  async function backup(docs, clean, tell) {
    const z = zip(), used = new Set(), list = []; let i = 0;
    for (const d of docs) {
      tell(++i, docs.length); let dir = clean(d.name), k = 2; while (used.has(dir.toLowerCase())) dir = clean(d.name) + ' (' + k++ + ')'; used.add(dir.toLowerCase());
      const e = { id: d.id, name: d.name, created: d.created, updated: d.updated, n: d.n, pages: [] };
      for (const pid of d.order) { const p = await api.get('pages', pid); if (!p) continue; const n = two(e.pages.length + 1), out = `${dir}/Trang ${n}.${ext(p.out)}`, src = `${dir}/Anh goc/Trang ${n}.jpg`; await z.add(out, p.out); await z.add(src, p.src); const { out: _o, src: _s, id: _i, doc: _d, ...rest } = p; e.pages.push({ ...rest, out, src }); }
      list.push(e);
    }
    await z.add(LISTING, new Blob([JSON.stringify({ app: 'quet-tai-lieu', version: 1, docs: list })], { type: 'application/json' }));
    return z.end();
  }
  async function restore(file, newId, tell) {
    const f = await unzip(file), l = f.get(LISTING); if (!l) throw new Error('listing');
    const data = JSON.parse(await l.text()), have = new Map((await api.all('docs')).map(d => [d.id, d])); let added = 0, same = 0, i = 0;
    for (const d of data.docs) {
      tell(++i, data.docs.length); const old = have.get(d.id); if (old && old.updated >= d.updated) { same++; continue; }
      const id = old ? newId() : d.id, order = []; let size = 0, thumb = '';
      for (const p of d.pages) { const o = f.get(p.out), s = f.get(p.src); if (!o || !s) continue; const pid = newId(), out = new Blob([await o.arrayBuffer()], { type: p.out.endsWith('.png') ? 'image/png' : 'image/jpeg' }), src = new Blob([await s.arrayBuffer()], { type: 'image/jpeg' }); await api.put('pages', { ...p, id: pid, doc: id, out, src }); order.push(pid); size += out.size + src.size; thumb = thumb || p.thumb; }
      if (!order.length) continue; await api.put('docs', { id, name: old ? d.name + ' (bản sao lưu)' : d.name, created: d.created, updated: d.updated, order, n: order.length === d.pages.length && d.n || order.length, size, thumb, tv: d.pages[0].tv }); added++;
    }
    return { added, same };
  }
  return Object.assign(api, { backup, restore, unzip });
})();
