/* Quét tài liệu: giao diện. Phần xử lý ảnh nằm ở core.js, chạy trong worker.js. */
{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const DET = 420, SMALL = 1100, MAXSRC = 3200, CAP = 2600;
const FULL = () => [[0, 0], [1, 0], [1, 1], [0, 1]];
const NAMES = { color: 'tự động', light: 'làm sáng', gray: 'xám', bw: 'đen trắng', orig: 'ảnh gốc' }, MODES = Object.keys(NAMES);
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), droid = /Android/.test(navigator.userAgent);
const EMBED = !!window.claude; // running inside Claude: no camera, saving goes through Claude
const ed = $('#ed'), res = $('#res'), loupe = $('#loupe'), poly = $('#poly'), shade = $('#shade'), strip = $('#strip');
const handles = $$('.h'), sides = $$('.s');
const store = { get(k, d) { try { return localStorage.getItem('scan.' + k) || d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('scan.' + k, v); } catch (e) {} } };
const pick = (k, list) => { const v = store.get(k, list[0]); return list.includes(v) ? v : list[0]; };
const opt = { fmt: pick('fmt', ['pdf', 'jpg', 'png']), size: pick('psize', ['a4', 'fit']), q: pick('q', ['hi', 'lo']), card: pick('card', ['real', 'big']), range: 'all' };
let filterDef = pick('filter', MODES), inkDef = 0, cardDef = pick('cfilter', MODES);
let pages = [], cur = -1, doc = null, screen_ = 'home'; // doc: record of the open document, pages: its pages
let lastId = 0; const newId = () => lastId = Math.max(lastId + 1, Date.now() * 1000);

// ---------- small helpers ----------
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const drop = c => { if (c) { if (c.close) c.close(); else c.width = c.height = 0; } }; // phones run out of canvas memory quickly
function fit(src, max) {
  const W = src.width || src.videoWidth, H = src.height || src.videoHeight, s = Math.min(1, max / Math.max(W, H));
  const c = mk(Math.max(1, Math.round(W * s)), Math.max(1, Math.round(H * s))), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
const px = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('blob')), type, q));
const canvasOf = r => { const c = mk(r.w, r.h); c.getContext('2d').putImageData(new ImageData(r.d, r.w, r.h), 0, 0); return c; };
async function decode(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch (e) {
    const u = URL.createObjectURL(blob);
    try { const i = new Image(); i.src = u; await i.decode(); return fit(i, 6000); } finally { URL.revokeObjectURL(u); }
  }
}
let heicP = null;
function heicLib() {
  return heicP = heicP || new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'heic-to.js';
    s.onload = () => window.HeicTo ? ok(window.HeicTo) : no(new Error('heic')); s.onerror = () => { heicP = null; no(new Error('heic')); };
    document.head.appendChild(s);
  });
}
async function open(file) {
  try { return await decode(file); }
  catch (e) {
    const head = new TextDecoder('latin1').decode(await file.slice(4, 12).arrayBuffer());
    if (!/^ftyp(hei|hev|mif|msf)/.test(head)) throw e;
    toast('Đang mở ảnh HEIC…', 0); // browsers other than Safari cannot open these on their own
    const lib = await heicLib();
    return decode(await lib({ blob: file, type: 'image/jpeg', quality: 0.93 }));
  }
}

// ---------- worker ----------
let wk = null, wn = 0; const waiting = new Map();
try {
  wk = new Worker('worker.js');
  wk.onmessage = e => { const p = waiting.get(e.data.n); if (!p) return; waiting.delete(e.data.n); e.data.err ? p.no(new Error(e.data.err)) : p.ok(e.data.r); };
  wk.onerror = () => { wk = null; loaded = 0; for (const [n, p] of waiting) { waiting.delete(n); run(p.op, p.m).then(p.ok, p.no); } };
} catch (e) { wk = null; }
function run(op, m) {
  if (!wk) return new Promise((ok, no) => setTimeout(() => { try { ok(Core.jobs[op](m)); } catch (e) { no(e); } }, 0));
  return new Promise((ok, no) => { const n = ++wn; waiting.set(n, { ok, no, op, m }); wk.postMessage({ n, op, m }); });
}
let chain = Promise.resolve(), loaded = 0;
const queue = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
async function load(id, src) { // src: canvas or bitmap, longest side <= MAXSRC
  const a = fit(src, MAXSRC), b = fit(a, SMALL), A = px(a), B = px(b);
  loaded = 0;
  await run('load', { id, d: A.data, w: A.width, h: A.height, sd: B.data, sw: B.width, sh: B.height });
  loaded = id; drop(a); return b;
}
async function need(p) { if (loaded === p.id) return; const im = await decode(p.src); drop(await load(p.id, im)); drop(im); }
const thumbOf = c => { const t = fit(c, 420), u = t.toDataURL('image/jpeg', 0.72); drop(t); return u; };
async function finish(p, r) { // store the picture. The frame itself is the user's: it is only written by makePage and "find edges"
  const c = canvasOf(r);
  p.ow = r.w; p.oh = r.h;
  p.out = p.filter === 'bw' ? await toBlob(c, 'image/png') : await toBlob(c, 'image/jpeg', 0.88);
  p.thumb = thumbOf(c); p.tv = 1; drop(c);
}
const detIn = c => { const t = fit(c, DET), d = px(t); drop(t); return { d: d.data, w: d.width, h: d.height }; };
async function makePage(img, sample, hint, card) { // hint: corners seen in the live view, in case the still is harder to read
  const id = newId(), src = fit(img, MAXSRC); drop(img);
  const p = { id, filter: card ? cardDef : filterDef, ink: card ? 0 : inkDef, card: !!card, sample: !!sample, src: await toBlob(src, 'image/jpeg', 0.92), sw: src.width, sh: src.height };
  const small = await load(id, src); drop(src);
  const det = detIn(small); drop(small);
  const r = await run('process', { id, card: !!card, quad: null, det, hint: hint && Math.abs(hint.ratio / (p.sw / p.sh) - 1) < 0.04 ? hint.quad : null, filter: p.filter, ink: p.ink, rot: null, cap: CAP });
  p.found = r.found; p.quad = r.quad; p.rot = r.rot; p.crop = 'auto'; await finish(p, r);
  return p;
}
// Each change to a page gets a number. A result is only used if nothing newer has been asked for in the meantime,
// so a slow phone can never put an old frame back over the one just set by hand.
const rev = new WeakMap(), bump = p => { const n = (rev.get(p) || 0) + 1; rev.set(p, n); return n; };
async function rework(p, o, n) { // o.det: look for the edges again
  const stale = () => rev.get(p) !== n; if (stale()) return;
  await need(p);
  let det = null;
  if (o.det) { const im = await decode(p.src), s = fit(im, SMALL); drop(im); det = detIn(s); drop(s); }
  if (stale()) return;
  const r = await run('process', { id: p.id, card: !!p.card, whole: !o.det && p.crop === 'full', quad: p.quad.map(q => q.slice()), det, exact: !o.det && p.crop !== 'auto' && !!p.crop, filter: p.filter, ink: p.ink || 0, rot: p.rot, cap: CAP });
  if (stale()) return;
  if (o.det) { if (r.found) { p.quad = r.quad; p.crop = 'auto'; p.found = true; } else if ((p.crop || 'auto') === 'auto') p.found = false; }
  await finish(p, r); await keep(p); return r.found;
}

// ---------- documents ----------
// Every change is written to the phone at once; there is no save button to forget.
const quiet = p => p.catch(e => {
  console.warn('kho', e);
  if (e && /Quota/.test(e.name)) toast('Máy hết chỗ lưu, trang vừa rồi chưa được lưu. Anh/chị xóa bớt tài liệu cũ rồi thử lại nhé.', 0, 'Đã hiểu', () => {});
});
// The two sides of a card are two pages with the same `pair`; next to each other they share one A4 sheet
function sheetsOf(ps) { const out = []; for (const p of ps) { const l = out[out.length - 1]; if (p.card && l && l.length === 1 && l[0].card && l[0].pair === p.pair) l.push(p); else out.push([p]); } return out; }
const halfCard = ps => { const l = sheetsOf(ps).pop(); return !!(l && l[0].card && l.length === 1); }, isCards = ps => ps.length > 0 && ps[ps.length - 1].card;
const label = (ps, p) => { const S = sheetsOf(ps), k = S.findIndex(l => l.includes(p)), i = S[k].indexOf(p); return { k, n: S.length, side: p.card ? (i ? 'Mặt sau' : 'Mặt trước') : '' }; };
const keep = p => p.sample ? null : quiet(Kho.put('pages', p));
const busy = new Map(); // documents with work under way: id -> {d, ps, n}. Reopening one gets the same pages back
const hold = t => { const b = busy.get(t.d.id) || { d: t.d, ps: t.ps, n: 0 }; b.n++; busy.set(t.d.id, b); }, free = t => { const b = busy.get(t.d.id); if (b && !--b.n) busy.delete(t.d.id); };
const bootId = Date.now() * 1000;
const newDoc = () => ({ id: newId(), name: autoName(), created: Date.now(), updated: Date.now(), order: [], n: 0, thumb: '', size: 0 });
function saveDoc(d = doc, ps = pages, touch = true) {
  if (!d) return null; const real = ps.filter(p => !p.sample);
  Object.assign(d, { order: real.map(p => p.id), n: sheetsOf(real).length, thumb: real[0] ? real[0].thumb : '', tv: real[0] ? real[0].tv : 0, size: real.reduce((a, p) => a + p.src.size + p.out.size, 0) }); if (touch) d.updated = Date.now();
  if (real.length && navigator.storage && navigator.storage.persist && !saveDoc.asked) { saveDoc.asked = true; navigator.storage.persist().catch(() => {}); } // ask the browser not to clear it
  return quiet(real.length ? Kho.put('docs', d) : Kho.del('docs', [d.id]));
}
async function loadDoc(id) {
  if (doc && doc.id === id) return true;
  const b = busy.get(id); if (b) { doc = b.d; pages = b.ps; cur = 0; return true; }
  const d = await Kho.get('docs', id); if (!d) return false;
  const ps = (await Promise.all(d.order.map(i => Kho.get('pages', i)))).filter(p => p && p.out && p.src);
  doc = d; pages = ps; cur = 0; edFor = 0; lookFor = ''; return ps.length > 0;
}
function unload() { doc = null; pages = []; cur = -1; edFor = 0; lookFor = ''; home(); }
// the document new pages go to: the open one, or a fresh one
function target() { if (!doc) { doc = newDoc(); pages = []; cur = -1; } return { d: doc, ps: pages }; }
async function sweep() { // pages whose document was deleted
  const used = new Set((await Kho.all('docs')).flatMap(d => d.order)), lost = (await Kho.keys('pages')).filter(k => k < bootId && !used.has(k)); if (lost.length) await Kho.del('pages', lost);
}

// ---------- layers and the phone's back button ----------
const stack = []; let depth = 0, skip = false, sT = 0;
function sync() {
  if (skip) return; const n = stack.length - depth;
  try { if (n > 0) for (let i = 0; i < n; i++) history.pushState({ scan: ++depth }, ''); else if (n < 0) { skip = true; depth = stack.length; history.go(n); setTimeout(() => { if (skip) { skip = false; sync(); } }, 600); } } catch (e) { depth = stack.length; }
}
const later = () => { clearTimeout(sT); sT = setTimeout(sync, 0); };
const has = n => stack.some(l => l.name === n);
function enter(name, close) { if (!has(name)) { stack.push({ name, close }); later(); } }
function leave(name) { const i = stack.findIndex(l => l.name === name); if (i < 0) return; stack.splice(i).reverse().forEach(l => l.close()); later(); }
addEventListener('popstate', () => { if (skip) { skip = false; sync(); return; } if (!stack.length) return; depth = Math.max(0, depth - 1); stack.pop().close(); later(); });
function sheet(id, close) { hush(); $('#' + id).hidden = false; enter(id, () => { $('#' + id).hidden = true; if (close) close(); }); }

// ---------- toast ----------
let tT = 0;
function toast(msg, ms = 3500, label, fn) {
  clearTimeout(tT); $('#toastT').textContent = msg;
  const b = $('#toastB'); b.hidden = !label;
  if (label) { b.textContent = label; b.onclick = () => { hush(); fn(); }; }
  $('#toast').hidden = false; if (ms) tT = setTimeout(hush, ms);
}
function hush() { clearTimeout(tT); $('#toast').hidden = true; }

// ---------- adding pages ----------
async function addImage(t, get, hint, o = {}) { // t: {d, ps}, fixed when the photo was taken, even if the user has moved on since
  hold(t);
  try {
    const old = o.swap, card = old ? old.card : o.card, p = await makePage(await get(), false, hint, card), at = old ? t.ps.indexOf(old) : -1; p.doc = t.d.id;
    if (card && !t.ps.length) t.d.name = t.d.name.replace(/^Tài liệu (?=\d\d-)/, 'Thẻ ID ');
    if (card) p.pair = old ? old.pair : halfCard(t.ps) ? t.ps[t.ps.length - 1].pair : p.id;
    if (at >= 0) { t.ps[at] = p; if (pages === t.ps) cur = at; } else { t.ps.push(p); if (pages === t.ps) cur = pages.length - 1; }
    await keep(p); await saveDoc(t.d, t.ps); return p;
  } finally { free(t); }
}
async function addFiles(list, o = {}) {
  let files = [...list].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|hei[cf]|bmp|gif|avif)$/i.test(f.name));
  if (!files.length) return toast('Không có tệp ảnh nào trong số đã chọn.'); if (o.swap) files = files.slice(0, 1);
  const t = target(); let ok = 0, blur = 0, bad = 0; const here = () => pages === t.ps; hold(t);
  for (let i = 0; i < files.length; i++) {
    toast(files.length > 1 ? `Đang xử lý ảnh ${i + 1}/${files.length}…` : 'Đang xử lý ảnh…', 0);
    try { const p = await queue(() => addImage(t, () => open(files[i]), null, o)); ok++; if (!p.found) blur++; if (here() && !(o.card && !o.swap)) { if (i === 0 || i === files.length - 1 || screen_ !== 'work') work(); else strips(); } }
    catch (e) { console.error(e); bad++; }
  }
  hush(); free(t);
  if (ok && here()) landing(); else if (!ok && here() && !pages.length) doc = null;
  if (!here()) { home(); if (ok) toast(`Đã thêm ${ok} trang vào “${t.d.name}”.`); }
  if (bad) toast(`Có ${bad} ảnh không mở được. Hãy thử lưu lại ảnh đó dạng JPG.`, 6000);
  else if (blur && ok > 1) toast(`${blur} trang chưa thấy rõ mép giấy (đánh dấu “!”), anh/chị chỉnh khung giúp nhé.`, 6000);
}

// where to go after new pages: a finished card shows its A4 sheet, everything else opens for checking
function landing() {
  const l = sheetsOf(pages).pop(); tab(pages[cur].found ? 'res' : 'ed');
  if (screen_ !== 'work' && l && l.length === 2 && l.every(p => p.found)) { if (has('view')) drawView(); else showView(); } else work();
}

// ---------- drawing ----------
let edFor = 0, drawn = 0;
// The crop frame is edited on the photo turned the way the page reads. view(): quad as seen there, unview(): back to photo.
const toV = ([x, y], r) => r === 1 ? [1 - y, x] : r === 2 ? [1 - x, 1 - y] : r === 3 ? [y, 1 - x] : [x, y];
const view = p => [0, 1, 2, 3].map(j => toV(p.quad[(j - p.rot + 4) % 4], p.rot));
const unview = (p, V) => { V.forEach((v, j) => { p.quad[(j - p.rot + 4) % 4] = toV(v, (4 - p.rot) % 4); }); };
function turn(c, r) {
  if (!r) return c;
  const o = r % 2 ? mk(c.height, c.width) : mk(c.width, c.height), x = o.getContext('2d');
  x.translate(o.width / 2, o.height / 2); x.rotate(r * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2); drop(c); return o;
}
function tab(t) { $('#panes').dataset.tab = t; $$('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t)); if (t === 'res' && pages[cur]) looks(); }
function paint() {
  const w = screen_ === 'work', t = !w && has('set'), c = document.body.classList; c.toggle('has', w); c.toggle('inset', t); c.toggle('docs', !w && !t && docs.length > 0); c.toggle('pick', !w && !!sel);
  $('#work').hidden = $('#bar').hidden = !w; $('#home').hidden = w || t; $('#set').hidden = !t; $('#hbar').hidden = w || !!sel; $('#sbar').hidden = w || !sel;
  $('#h1').textContent = t ? 'Cài đặt' : 'Quét tài liệu'; for (const [b, on] of [['#nHome', !t], ['#hSet', t]]) on ? $(b).setAttribute('aria-current', 'page') : $(b).removeAttribute('aria-current');
  if (w) $('#docT span').textContent = doc ? doc.name : 'Ảnh mẫu';
}
let homing = false;
function goHome() { // from anywhere, closing whatever is open. Everything is already saved
  const nm = doc && pages.length && screen_ === 'work' ? doc.name : ''; homing = true; if (stack.length) leave(stack[0].name); homing = false;
  if (screen_ === 'home') unload(); scrollTo(0, 0); if (nm) toast(`Đã lưu “${nm}”.`);
}
$$('.goh').forEach(b => { b.onclick = goHome; });
function work() { // open the editor on the loaded document
  if (screen_ !== 'work') { screen_ = 'work'; edFor = 0; lookFor = ''; scrollTo(0, 0); $('#view').hidden = true; enter('work', () => { screen_ = 'home'; if (has('view') && pages.length) { paint(); $('#view').hidden = false; drawView(); } else unload(); }); }
  show();
}
function show() {
  paint(); if (screen_ !== 'work' || !pages.length) return;
  cur = Math.max(0, Math.min(cur, pages.length - 1));
  strips(); info(); place(); drawEd(); drawRes(); looks();
}
function info() {
  const p = pages[cur], h = $('#hint');
  const mode = p.crop || 'auto'; [['#bAuto', 'auto'], ['#bMan', 'hand'], ['#bFull', 'full']].forEach(([b, k]) => $(b).setAttribute('aria-pressed', mode === k && (k !== 'auto' || p.found)));
  const it = p.card ? 'thẻ' : 'giấy'; h.textContent = mode === 'hand' ? 'Đang chỉnh tay: app giữ đúng khung anh/chị đặt, không tự sửa thêm.' : mode === 'full' ? 'Đang lấy toàn bộ ảnh. Kéo thanh hoặc chấm tròn để cắt bớt.' : p.found ? `App đã tự tìm mép ${it}. Kéo thanh ở giữa cạnh để dời cả cạnh, kéo chấm tròn để chỉnh từng góc.` : `Chưa thấy rõ mép ${it}. Anh/chị kéo các thanh ở giữa cạnh và chấm tròn ở góc cho khớp mép ${it}.`;
  h.classList.toggle('warn', !p.found);
  $$('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.m === p.filter));
  $('#ink').value = p.ink || 0; $('#inkW').hidden = p.filter === 'orig';
  $('#bAll').hidden = !pages.some(o => o.filter !== p.filter || (o.ink || 0) !== (p.ink || 0));
  $('#dims').textContent = (L => `${L.side ? L.side + ' của thẻ, trang' : 'Trang'} ${L.k + 1}/${L.n}, ${NAMES[p.filter]}`)(label(pages, p)) + (p.sample ? '. Đây là ảnh mẫu, sẽ tự mất khi thêm ảnh thật.' : '');
}
async function drawEd() {
  const p = pages[cur], key = p.id + ':' + p.rot; if (edFor === key) return;
  edFor = key; ed.style.visibility = 'hidden';
  const im = await decode(p.src); if (edFor !== key) return drop(im);
  const c = turn(fit(im, SMALL), p.rot); drop(im); ed.width = c.width; ed.height = c.height; ed.getContext('2d').drawImage(c, 0, 0); drop(c); ed.style.visibility = '';
}
async function drawRes() {
  const p = pages[cur], b = p.out, t = ++drawn, im = await decode(b); if (t !== drawn) return drop(im);
  put(im); drop(im);
}
function put(im) { const s = Math.min(1, 1800 / Math.max(im.width, im.height)); res.width = Math.round(im.width * s); res.height = Math.round(im.height * s); const x = res.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, res.width, res.height); }
// little previews on the colour buttons
let lookFor = '';
async function looks() {
  const p = pages[cur], key = [p.id, p.rot, p.ink || 0, p.crop === 'full', p.quad.join()].join('|'); if (lookFor === key || (!$('#res').offsetParent && innerWidth <= 800)) return; lookFor = key;
  try {
    await queue(async () => {
      if (lookFor !== key) return; await need(p);
      const r = await run('looks', { id: p.id, card: !!p.card, whole: p.crop === 'full', quad: p.quad, rot: p.rot, ink: p.ink || 0, cap: 460, modes: MODES });
      if (lookFor === key) $$('.chip').forEach((b, i) => { const c = canvasOf(r.list[i]), t = b.querySelector('canvas'); t.width = c.width; t.height = c.height; t.getContext('2d').drawImage(c, 0, 0); drop(c); });
    });
  } catch (e) { lookFor = ''; }
}
function place() {
  const p = pages[cur], q = view(p), W = p.rot % 2 ? p.sh || 3 : p.sw || 4, H = p.rot % 2 ? p.sw || 4 : p.sh || 3;
  handles.forEach((h, i) => { h.style.left = q[i][0] * 100 + '%'; h.style.top = q[i][1] * 100 + '%'; });
  sides.forEach((h, i) => { const a = q[i], b = q[(i + 1) % 4]; h.style.left = (a[0] + b[0]) * 50 + '%'; h.style.top = (a[1] + b[1]) * 50 + '%'; h.style.transform = `rotate(${Math.atan2((b[1] - a[1]) * H, (b[0] - a[0]) * W)}rad)`; });
  const pts = q.map(p => p[0].toFixed(4) + ',' + p[1].toFixed(4));
  poly.setAttribute('points', pts.join(' ')); shade.setAttribute('d', 'M0,0H1V1H0Z M' + pts.join('L') + 'Z');
}
function strips() {
  const n = pages.length, S = sheetsOf(pages), at = new Map(); S.forEach((l, k) => l.forEach((p, i) => at.set(p, p.card ? (i ? 'Sau' : 'Trước') : k + 1)));
  $('#count').textContent = S.length + ' trang' + (pages.some(p => p.card) ? ' A4' : '');
  strip.innerHTML = pages.map((p, i) => `<div class="pg${i === cur ? ' on' : ''}"><button class="th" data-i="${i}" aria-label="${p.card ? label(pages, p).side : 'Trang ' + at.get(p)}"${i === cur ? ' aria-current="true"' : ''}><img src="${p.thumb}" alt=""><span class="n">${at.get(p)}</span>${p.found ? '' : '<span class="bad" title="Cần chỉnh khung">!</span>'}</button>${i === cur && n > 1 ? `<div class="mv"><button data-mv="-1" aria-label="Đưa lên trước"${i ? '' : ' disabled'}>‹</button><button data-mv="1" aria-label="Đưa ra sau"${i < n - 1 ? '' : ' disabled'}>›</button></div>` : ''}</div>`).join('');
  const on = strip.querySelector('.on'); if (on) strip.scrollLeft = on.offsetLeft - strip.offsetLeft - (strip.clientWidth - on.clientWidth) / 2;
}

// ---------- corner dragging ----------
let drag = -1, off = [0, 0], pv = false, pvAgain = false;
const at = e => { const r = ed.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
const lim = v => Math.min(1, Math.max(0, v));
// hand-set frames: kept exactly, and remembered so that "Thủ công" can bring them back
const setHand = p => { p.found = true; p.crop = 'hand'; p.hand = p.quad.map(q => q.slice()); };
function byHand() { const p = pages[cur]; bump(p); if (p.crop !== 'hand') { p.crop = 'hand'; p.found = true; info(); } }
function corner(i, x, y) { const p = pages[cur], V = view(p); V[i] = [lim(x), lim(y)]; unview(p, V); place(); preview(); }
// Slide side i of frame V by (dx, dy) screen pixels: its two corners glide along the neighbouring sides
function slide(V, i, dx, dy) {
  const r = ed.getBoundingClientRect(), P = V.map(v => [v[0] * r.width, v[1] * r.height]), a = P[i], b = P[(i + 1) % 4], p = P[(i + 3) % 4], n = P[(i + 2) % 4];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; let d = dx * nx + dy * ny;
  const far = Math.min((p[0] - a[0]) * nx + (p[1] - a[1]) * ny, (n[0] - b[0]) * nx + (n[1] - b[1]) * ny); // normal points inwards
  d = Math.min(d, far - Math.min(r.width, r.height) * 0.08);
  const go = (c, o) => { const k = (o[0] - c[0]) * nx + (o[1] - c[1]) * ny || 1, t = d / k; return [lim((c[0] + (o[0] - c[0]) * t) / r.width), lim((c[1] + (o[1] - c[1]) * t) / r.height)]; };
  const out = V.slice(); out[i] = go(a, p); out[(i + 1) % 4] = go(b, n); return out;
}
async function preview() {
  if (!res.offsetParent) return;
  if (pv) { pvAgain = true; return; }
  pv = true;
  const p = pages[cur];
  try { await queue(async () => { await need(p); const r = await run('preview', { id: p.id, card: !!p.card, whole: p.crop === 'full', quad: p.quad, filter: p.filter, ink: p.ink || 0, rot: p.rot, cap: 800 }); if (pages[cur] === p && drag >= 0) { drawn++; const c = canvasOf(r); put(c); drop(c); } }); } catch (e) {}
  pv = false; if (pvAgain) { pvAgain = false; preview(); }
}
function zoom(x, y) {
  const c = loupe.getContext('2d'), S = loupe.width, z = 3 * ed.getBoundingClientRect().width / ed.width * (S / 120), r = S / 2 / z;
  c.fillStyle = '#000'; c.fillRect(0, 0, S, S); c.drawImage(ed, x * ed.width - r, y * ed.height - r, 2 * r, 2 * r, 0, 0, S, S);
  c.strokeStyle = '#ff6f59'; c.lineWidth = 3; c.beginPath(); c.moveTo(S / 2, S / 2 - 26); c.lineTo(S / 2, S / 2 + 26); c.moveTo(S / 2 - 26, S / 2); c.lineTo(S / 2 + 26, S / 2); c.stroke();
  loupe.hidden = false; loupe.classList.toggle('right', x < 0.5 && y < 0.5);
}
handles.forEach((h, i) => {
  h.onpointerdown = e => { e.preventDefault(); byHand(); drag = i; h.setPointerCapture(e.pointerId); h.classList.add('act'); const [x, y] = at(e), q = view(pages[cur])[i]; off = [q[0] - x, q[1] - y]; zoom(q[0], q[1]); };
  h.onpointermove = e => { if (drag !== i) return; const [x, y] = at(e); corner(i, x + off[0], y + off[1]); zoom(...view(pages[cur])[i]); };
  h.onpointerup = h.onpointercancel = () => { if (drag !== i) return; drag = -1; h.classList.remove('act'); loupe.hidden = true; act({}, setHand); };
  let kT = 0;
  h.onkeydown = e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
    e.preventDefault(); byHand(); const s = e.shiftKey ? 0.02 : 0.004, q = view(pages[cur])[i]; corner(i, q[0] + d[0] * s, q[1] + d[1] * s);
    clearTimeout(kT); kT = setTimeout(() => act({}, setHand), 400);
  };
});

sides.forEach((h, i) => {
  let from = null, V0 = null, kT = 0;
  const move = V => { const p = pages[cur]; unview(p, V); place(); preview(); };
  const mid = () => { const V = view(pages[cur]), b = V[(i + 1) % 4]; zoom((V[i][0] + b[0]) / 2, (V[i][1] + b[1]) / 2); };
  h.onpointerdown = e => { e.preventDefault(); byHand(); drag = 4 + i; from = [e.clientX, e.clientY]; V0 = view(pages[cur]); h.setPointerCapture(e.pointerId); h.classList.add('act'); mid(); };
  h.onpointermove = e => { if (drag !== 4 + i) return; move(slide(V0, i, e.clientX - from[0], e.clientY - from[1])); mid(); };
  h.onpointerup = h.onpointercancel = () => { if (drag !== 4 + i) return; drag = -1; h.classList.remove('act'); loupe.hidden = true; act({}, setHand); };
  h.onkeydown = e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
    e.preventDefault(); byHand(); const s = e.shiftKey ? 10 : 2; move(slide(view(pages[cur]), i, d[0] * s, d[1] * s)); clearTimeout(kT); kT = setTimeout(() => act({}, setHand), 400);
  };
});

// ---------- page actions ----------
let acts = 0;
async function act(o, before, p = pages[cur]) {
  if (!p) return; let res; const d = doc, ps = pages, t = d && { d, ps }; before(p); const n = bump(p); acts++; if (t) hold(t); $('#spin').hidden = false; if (p === pages[cur]) info();
  try { res = await queue(() => rework(p, o, n)); if (d && !p.sample) await saveDoc(d, ps); } catch (e) { console.error(e); toast('Chưa xử lý được trang này, anh/chị thử lại nhé.'); }
  if (t) free(t); if (!--acts) $('#spin').hidden = true;
  if (pages.length) { strips(); info(); place(); drawEd(); if (p === pages[cur]) drawRes(); looks(); }
  return res;
}
$('#bAuto').onclick = async () => { if (await act({ det: true }, () => {}) === false) toast('Không tìm được mép giấy, anh/chị kéo khung bằng tay giúp nhé.'); };
$('#bFull').onclick = () => act({}, p => { p.quad = FULL(); p.found = true; p.crop = 'full'; });
$('#bMan').onclick = () => { if (pages[cur].crop !== 'hand') act({}, p => { if (p.hand) p.quad = p.hand.map(q => q.slice()); setHand(p); }); };
$('#bRotL').onclick = () => act({}, p => { p.rot = (p.rot + 3) % 4; });
$('#bRotR').onclick = () => act({}, p => { p.rot = (p.rot + 1) % 4; });
$('#chips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; const m = b.dataset.m; if (pages[cur].card) store.set('cfilter', cardDef = m); else store.set('filter', filterDef = m); act({}, p => { p.filter = m; }); };
$('#ink').onchange = e => { const v = +e.target.value; if (!pages[cur].card) inkDef = v; act({}, p => { p.ink = v; }); };
$('#bAll').onclick = async () => { const f = pages[cur].filter, k = pages[cur].ink || 0, todo = pages.filter(p => p.filter !== f || (p.ink || 0) !== k); for (const p of todo) await act({}, q => { q.filter = f; q.ink = k; }, p); toast(`Đã đổi ${todo.length} trang.`); };
$('#bDel').onclick = () => {
  const i = cur, d = doc, ps = pages, [p] = ps.splice(i, 1); saveDoc(); if (ps.length) show(); else leave('work');
  toast(ps.length ? `Đã xóa trang ${i + 1}.` : 'Đã xóa trang cuối, tài liệu cũng được bỏ.', 6000, 'Hoàn tác', () => { ps.splice(i, 0, p); saveDoc(d, ps); if (pages !== ps) { doc = d; pages = ps; } cur = i; work(); });
};
$('#bRe').onclick = () => { if (doc) camOpen({ swap: pages[cur] }); else toast('Đây là ảnh mẫu, anh/chị chụp giấy thật để thay nhé.'); };
$('#bBack').onclick = () => leave('work');
$('#docT').onclick = () => { if (doc) rename(doc); };
strip.onclick = e => {
  const t = e.target.closest('[data-i]'), m = e.target.closest('[data-mv]');
  if (t) { cur = +t.dataset.i; tab(pages[cur].found ? $('#panes').dataset.tab : 'ed'); show(); }
  if (m) { const j = cur + +m.dataset.mv; [pages[cur], pages[j]] = [pages[j], pages[cur]]; cur = j; saveDoc(); strips(); info(); }
};
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) tab(b.dataset.t); };
$('#bDone').onclick = () => { tab('res'); scrollTo(0, 0); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (stack.length && stack[stack.length - 1].name !== 'work') leave(stack[stack.length - 1].name); return; }
  if (screen_ !== 'work' || !pages.length || e.target.closest('.h,.s,input,.sheet,.cam') || e.altKey || e.ctrlKey || e.metaKey) return;
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d && pages[cur + d]) { cur += d; show(); }
});
// the buttons of the home screen always start a new document
const fresh = () => { if (screen_ === 'home' && !has('view')) { doc = null; pages = []; cur = -1; } };
let want = { card: false, swap: null }; // what the next picture is for
$('#hUp').onclick = () => { fresh(); want = {}; $('#fUp').click(); };
$('#hCam').onclick = () => { if (has('set')) leave('set'); fresh(); camOpen({}); }; $('#hId').onclick = () => { fresh(); camOpen({ card: true }); };
$('#bUp2').onclick = () => { want = { card: isCards(pages) }; $('#fUp').click(); }; $('#bCam2').onclick = $('#vCam').onclick = () => camOpen({ card: isCards(pages) });
for (const id of ['#fCam', '#fUp']) $(id).onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addFiles(f, want); };
document.addEventListener('paste', e => { const f = [...(e.clipboardData && e.clipboardData.files || [])]; if (f.length) { e.preventDefault(); fresh(); addFiles(f); } });
document.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('over'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
document.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('over'); if (e.dataTransfer.files.length) { fresh(); addFiles(e.dataTransfer.files); } });
$$('.sheet').forEach(s => { s.addEventListener('click', e => { if (e.target === s || e.target.closest('[data-close]')) leave(s.id); }); });

// ---------- live camera ----------
const vid = $('#vid'), live = $('#live'), tip = $('#tip');
let camT = null, expo = null, seen = null, stream = null, camRun = 0, camN = 0, auto = store.get('auto', '1') === '1', taking = false;
const native = () => { if (EMBED && want.card && !want.swap) { toast('Anh/chị chọn ảnh mặt trước rồi mặt sau của thẻ.', 6000); $('#fUp').click(); } else $('#fCam').click(); };
const stopCam = () => { if (stream) stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; };
const media = v => navigator.mediaDevices.getUserMedia({ audio: false, video: v });
const FULLRES = { width: { ideal: 2560 }, height: { ideal: 1920 } }; // 4:3, the whole sensor: 16:9 and 4K modes crop in on many phones
// Phones list every lens as its own camera and may hand out the zoom one. Sort the back lenses with the main one first.
const kind = l => /tele|chụp xa|zoom/i.test(l) ? 'Zoom xa' : /ultra|siêu rộng|cực rộng|góc rộng/i.test(l) ? 'Góc rộng' : /dual|triple|quad|kép|ba ống|bốn/i.test(l) ? 'Tự động' : '';
async function backLenses() {
  const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'), named = all.filter(d => d.label);
  let back = named.filter(d => /back|rear|environment|sau/i.test(d.label)); if (!back.length) back = named.filter(d => !/front|user|trước|facetime/i.test(d.label));
  const rank = d => { const k = kind(d.label), m = d.label.match(/(\d+)\s*,?\s*facing/i) || d.label.match(/camera2?\s*(\d+)/i); return (k === 'Zoom xa' ? 300 : k === 'Góc rộng' ? 200 : k ? 100 : 0) + (m ? +m[1] : 0); };
  return back.map(d => ({ id: d.deviceId, label: d.label, r: rank(d) })).sort((a, b) => a.r - b.r);
}
async function camStart(run, want) { // want: deviceId picked by hand
  let list = await backLenses(); const saved = want || store.get('lens', '');
  stopCam(); let s = null;
  if (!list.length) { s = await media({ facingMode: { ideal: 'environment' } }); list = await backLenses(); } // labels only appear once allowed
  if (run !== camRun) { if (s) s.getTracks().forEach(t => t.stop()); return false; }
  const order = [...new Set([list.some(l => l.id === saved) ? saved : '', ...list.map(l => l.id)].filter(Boolean))];
  if (order.length && s) { s.getTracks().forEach(t => t.stop()); s = null; }
  let err = null;
  for (const id of order.slice(0, 4)) { try { s = await media({ deviceId: { exact: id }, ...FULLRES }); break; } catch (e) { err = e; if (e.name === 'NotAllowedError') throw e; } }
  if (!s) { try { s = await media({ facingMode: { ideal: 'environment' }, ...FULLRES }); } catch (e) { throw err || e; } }
  if (run !== camRun) { s.getTracks().forEach(t => t.stop()); return false; }
  stream = s; vid.srcObject = s; await vid.play(); camFit();
  const tr = s.getVideoTracks()[0], cap = tr.getCapabilities ? tr.getCapabilities() : {}, now = (tr.getSettings && tr.getSettings().deviceId) || '';
  tr.onended = () => camClose();
  const z = cap.zoom && cap.zoom.max > cap.zoom.min ? cap.zoom : null, zoomTo = v => tr.applyConstraints({ advanced: [{ zoom: Math.min(z.max, Math.max(z.min, v)) }] }).catch(() => {});
  if (z) await zoomTo(1);
  // phones expose for the whole scene and burn white paper out: keep room to pull it down
  const ev = cap.exposureCompensation; expo = null;
  if (ev && ev.max > ev.min) { const step = Math.max(ev.step || 0.1, 0.33); expo = { v: 0, t: 0, lo: Math.max(ev.min, -2), hi: Math.min(ev.max, 1.3), step, set(v) { this.v = Math.min(this.hi, Math.max(this.lo, v)); this.t = performance.now(); return tr.applyConstraints({ advanced: [{ exposureCompensation: this.v }] }).catch(() => { expo = null; }); } }; await expo.set(0); }
  if (cap.focusMode && cap.focusMode.includes('continuous')) tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  const torch = $('#camTorch'); torch.hidden = !cap.torch; torch.setAttribute('aria-pressed', 'false');
  torch.onclick = async () => { const on = torch.getAttribute('aria-pressed') !== 'true'; try { await tr.applyConstraints({ advanced: [{ torch: on }] }); torch.setAttribute('aria-pressed', on); } catch (e) { torch.hidden = true; } };
  // lens buttons
  const box = $('#lens'); box.innerHTML = ''; const add = (t, on, fn) => { const b = document.createElement('button'); b.textContent = t; if (on !== null) b.setAttribute('aria-pressed', on); b.onclick = fn; box.appendChild(b); return b; };
  if (list.length > 1) {
    const p = document.createElement('p'); p.textContent = 'Hình bị phóng to hoặc mờ? Đổi ống kính:'; box.appendChild(p);
    list.slice(0, 5).forEach((l, i) => add(kind(l.label) || (list.some(x => kind(x.label)) ? 'Thường' : 'Ống ' + (i + 1)), l.id === now, async () => {
      if (taking || l.id === now) return; store.set('lens', l.id); tip.textContent = 'Đang đổi ống kính…';
      try { await camStart(camRun, l.id); } catch (e) { camFail(e); }
    }));
  } else if (z) {
    const steps = [z.min < 0.95 ? z.min : 0, 1, 2].filter(v => v && v <= z.max);
    steps.forEach(v => add(String(+v.toFixed(1)).replace('.', ',') + '×', v === 1, e => { zoomTo(v); box.querySelectorAll('[aria-pressed]').forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); }));
  }
  add('Ảnh có sẵn', null, () => { const w = want; camClose(); want = w; $('#fUp').click(); });
  if (iOS || droid) add('Camera của máy', null, () => { const w = want; camClose(); want = w; native(); });
  requestAnimationFrame(camFit); return true;
}
function camFail(e) {
  console.warn('camera', e); camClose();
  toast(e && e.name === 'NotAllowedError' ? 'App chưa được phép dùng camera. Anh/chị cho phép trong cài đặt trình duyệt, hoặc dùng camera của máy.' : 'Không mở được camera trong app.', 9000, 'Dùng camera của máy', native);
}
function camKind(card) { // paper or card
    want.card = card; $$('#camMode button').forEach(b => b.setAttribute('aria-pressed', !!b.dataset.c === card)); $('#camMode').hidden = !!want.swap; live.setAttribute('points', ''); first = null; guide();
}
$('#camMode').onclick = e => { const b = e.target.closest('button'); if (b && !taking) camKind(!!b.dataset.c); };
function guide() { // a card-shaped outline to aim for
  const W = vid.videoWidth, H = vid.videoHeight, g = $('#guide'); if (!want.card || !W) return g.setAttribute('points', '');
  const w = Math.min(0.86 * W, 0.72 * H * 1.586), x = w / W / 2, y = w / 1.586 / H / 2; g.setAttribute('points', [[-x, -y], [x, -y], [x, y], [-x, y]].map(p => (0.5 + p[0]) + ',' + (0.5 + p[1])).join(' '));
}
const side = () => halfCard(camT.ps) ? 'mặt sau' : 'mặt trước';
async function camOpen(o = {}) {
  want = { card: o.swap ? !!o.swap.card : !!o.card, swap: o.swap || null };
  if (EMBED || !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return native();
  const id = ++camRun; camN = 0; camT = target(); camBadge(); live.setAttribute('points', ''); $('#lens').innerHTML = '';
  sheet('cam', camDone); camKind(want.card); tip.textContent = 'Đang mở camera…'; $('#camAuto').setAttribute('aria-pressed', auto); $('#camTorch').hidden = true;
  try { if (await camStart(id)) watch(id); } catch (e) { if (id === camRun) camFail(e); }
}
function camFit() { // size the frame to the video so the overlay lines up exactly
  if (!vid.videoWidth) return; const b = $('#vw').getBoundingClientRect(), s = Math.min(b.width / vid.videoWidth, b.height / vid.videoHeight), f = $('#vf').style;
  f.width = Math.round(vid.videoWidth * s) + 'px'; f.height = Math.round(vid.videoHeight * s) + 'px'; guide();
}
vid.onresize = camFit; addEventListener('resize', camFit);
const camClose = () => leave('cam');
function camDone() {
  camRun++; stopCam(); vid.srcObject = null;
  if (!homing && camN && pages === camT.ps && pages.length) { camN = 0; if (!want.swap) cur = pages.length - 1; landing(); }
  else if (screen_ === 'home' && !has('view') && !homing) unload();
}
// A tiny grey picture of the card, to tell its two sides apart
function sign(d, w, h, q) {
  const o = new Float32Array(24 * 15); let m = 0, v = 0;
  for (let j = 0; j < 15; j++) for (let i = 0; i < 24; i++) { const u = (i + 0.5) / 24, t = (j + 0.5) / 15, x = (1 - t) * ((1 - u) * q[0][0] + u * q[1][0]) + t * ((1 - u) * q[3][0] + u * q[2][0]), y = (1 - t) * ((1 - u) * q[0][1] + u * q[1][1]) + t * ((1 - u) * q[3][1] + u * q[2][1]); let a = 0; for (let b = -2; b <= 2; b += 2) for (let c = -2; c <= 2; c += 2) { const k = (Math.max(0, Math.min(h - 1, (y * h | 0) + b)) * w + Math.max(0, Math.min(w - 1, (x * w | 0) + c))) * 4; a += d[k] + 2 * d[k + 1] + d[k + 2]; } o[j * 24 + i] = a; m += a; }
  m /= o.length; for (let i = 0; i < o.length; i++) { o[i] -= m; v += o[i] * o[i]; } v = Math.sqrt(v) || 1; for (let i = 0; i < o.length; i++) o[i] /= v; return o;
}
const same = (a, b) => { let p = 0, r = 0; for (let i = 0; i < a.length; i++) { p += a[i] * b[i]; r += a[i] * b[a.length - 1 - i]; } return Math.max(p, r); };
let first = null; // the side just photographed
// How is the sheet lit? hot: share of burnt-out pixels, mid / top: typical and brightest paper level
function light(d, w, h, q) {
  const hs = new Uint32Array(256); let n = 0;
  for (let i = 1; i < 40; i++) for (let j = 1; j < 40; j++) { const u = i / 40, v = j / 40, x = (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]), y = (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]), k = (Math.min(h - 1, y * h | 0) * w + Math.min(w - 1, x * w | 0)) * 4; hs[Math.max(d[k], d[k + 1], d[k + 2])]++; n++; }
  const at = p => { let a = 0, b = 0; for (; b < 255; b++) { a += hs[b]; if (a >= n * p) break; } return b; }; let hot = 0; for (let b = 251; b < 256; b++) hot += hs[b];
  return { hot: hot / n, mid: at(0.5), top: at(0.9) };
}
async function watch(id) {
  let last = null, still = 0, armed = true, shot = null, miss = 0, odd = 0; watch.t = performance.now();
  const far = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
  while (id === camRun) {
    const t0 = performance.now();
    let quad = null, glare = false;
    if (vid.readyState >= 2 && !taking) {
      const c = fit(vid, 320), d = px(c); drop(c);
      try { quad = (await run('detect', { d: d.data, w: d.width, h: d.height, fast: true })).quad; } catch (e) {}
      if (id !== camRun) return;
      if (quad) {
        const l = light(d.data, d.width, d.height, quad), now = performance.now();
        if (expo && now - expo.t > 450) { if (l.hot > 0.015 && expo.v > expo.lo) expo.set(expo.v - expo.step * (l.hot > 0.15 ? 2 : 1)); else if (l.top < 150 && expo.v < expo.hi) expo.set(expo.v + expo.step); }
        glare = l.hot > 0.03 && (!expo || expo.v <= expo.lo + 0.01 || l.mid < 215);
      }
      const big = quad && quad.reduce((s, p, i) => { const n = quad[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0) / 2 > (want.card ? 0.1 : 0.15), sg = quad && want.card ? sign(d.data, d.width, d.height, quad) : null, again = !!(sg && first && halfCard(camT.ps) && same(sg, first) > 0.8);
      seen = quad && big ? { quad, ratio: d.width / d.height, sign: sg } : null;
      $('#guide').style.opacity = quad && big ? 0 : 1;
      if (!quad || !big) { quad = null; if (++miss >= 2) { live.setAttribute('points', ''); last = null; still = 0; odd = 0; armed = true; } }
      else {
        miss = 0; live.setAttribute('points', quad.map(p => p.join(',')).join(' '));
        if (shot && far(quad, shot) > 0.07 || sg && first && halfCard(camT.ps) && !again) armed = true;
        // one stray reading is forgiven, two in a row mean the phone or the paper moved
        if (last && far(quad, last) < 0.018) { still += performance.now() - watch.t; last = quad; odd = 0; } else if (last && !odd) odd = 1; else { still = 0; last = quad; odd = 0; }
      }
      watch.t = performance.now();
      if (!taking) tip.textContent = want.card && !want.swap && again ? 'Đã xong mặt trước, lật thẻ sang mặt sau' : !quad ? (want.card ? `Đặt ${want.swap ? 'thẻ' : side() + ' thẻ'} vào khung` : 'Đưa camera thấy trọn tờ giấy') : glare ? `${want.card ? 'Thẻ' : 'Giấy'} bị lóa đèn, nghiêng máy một chút` : !auto ? `Đã thấy ${want.card ? 'thẻ' : 'tờ giấy'}, bấm nút tròn để chụp` : !armed ? 'Đã chụp. Đổi sang trang khác' : 'Giữ yên máy…';
      if (auto && armed && !again && !odd && quad && still > (glare ? 3000 : 900)) { armed = false; shot = quad; still = 0; snap(); }
    } else { watch.t = performance.now(); still = 0; } // the time spent taking a photo is not time held steady
    await new Promise(r => setTimeout(r, Math.max(30, 140 - (performance.now() - t0))));
  }
}
watch.t = 0;
async function snap() {
  if (taking || !stream || vid.readyState < 2) return;
  taking = true; let end = false; const fl = $('#fl'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
  if (navigator.vibrate) navigator.vibrate(40);
  tip.textContent = 'Giữ yên, đang chụp…';
  try {
    let img = null; const hint = seen, o = want, tr = stream.getVideoTracks()[0];
    if (window.ImageCapture) { // a real photo: far more detail and less grain than a video frame
      try {
        const lamp = $('#camTorch').getAttribute('aria-pressed') === 'true';
        img = await decode(await Promise.race([new ImageCapture(tr).takePhoto(lamp ? {} : { fillLightMode: 'off' }).catch(() => new ImageCapture(tr).takePhoto()), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 5000))]));
        if (Math.max(img.width, img.height) < Math.max(vid.videoWidth, vid.videoHeight)) { drop(img); img = null; }
      } catch (e) { console.warn('photo', e && e.message); img = null; }
    }
    img = img || fit(vid, MAXSRC);
    camN++; const t = camT, p = await queue(() => addImage(t, async () => img, hint, o)); if (o.card) first = hint && hint.sign; if (pages === t.ps) camBadge(p);
    if ($('#cam').hidden) { if (pages === t.ps) landing(); else home(); }
    else if (o.swap || o.card && !halfCard(t.ps)) { tip.textContent = o.swap ? 'Đã chụp lại' : 'Đủ hai mặt thẻ'; end = true; setTimeout(() => { taking = false; if (camT === t && !$('#cam').hidden) camClose(); }, 450); } // no more photos while the camera closes
  } catch (e) { console.error(e); camN = Math.max(0, camN - 1); toast('Chưa chụp được, anh/chị thử lại nhé.'); }
  if (!end) taking = false;
}
function camBadge(p) { const b = $('#camLast'); b.disabled = !p; b.style.backgroundImage = p ? `url(${p.thumb})` : ''; b.innerHTML = p ? `<span>${sheetsOf(pages).length}</span>` : ''; }
$('#shot').onclick = snap; $('#camOk').onclick = $('#camLast').onclick = camClose;
const setAuto = v => { auto = v; store.set('auto', v ? '1' : '0'); $('#camAuto').setAttribute('aria-pressed', v); };
$('#camAuto').onclick = () => setAuto(!auto);
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) camClose(); });

// ---------- saving and sharing ----------
let dlP = null; const claudeDl = () => dlP = dlP || Promise.resolve(window.claude.use('downloads')).catch(() => null);
if (EMBED) setTimeout(claudeDl, 0);
const canShare = !EMBED && !!navigator.canShare && (() => { try { return navigator.canShare({ files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] }); } catch (e) { return false; } })();
const two = n => String(n).padStart(2, '0');
const autoName = () => { const d = new Date(); return `Tài liệu ${two(d.getDate())}-${two(d.getMonth() + 1)}-${d.getFullYear()} ${two(d.getHours())}h${two(d.getMinutes())}`; };
const cleanName = s => s.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f#%&{}]/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 90) || autoName();
const mb = n => n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : (n / 1e6).toFixed(1).replace('.', ',') + ' MB';
let built = null, job = 0, exList = null; // exList: several documents being sent together, [{name, ps}]
async function deflate(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); }
// one page in the chosen format: {blob, w, h} or {bits, w, h} for crisp black and white in a PDF
async function pageOf(p) {
  const lo = opt.q === 'lo' && opt.fmt !== 'png', want = opt.fmt === 'png' ? 'image/png' : 'image/jpeg', pdfBits = opt.fmt === 'pdf' && p.filter === 'bw' && window.CompressionStream;
  if (!pdfBits && !lo && p.out.type === want) return { blob: p.out, w: p.ow, h: p.oh };
  const im = await decode(p.out), top = p.card ? [1400, 2400] : [2400, 3500], up = pdfBits ? Math.min(2, top[lo ? 0 : 1] / Math.max(im.width, im.height)) : 1; let c;
  if (up > 1) { c = mk(Math.round(im.width * up), Math.round(im.height * up)); const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height); } else c = fit(im, lo && !pdfBits ? (p.card ? 1100 : 1700) : 9999); // smooth edges first, then black and white
  drop(im); const w = c.width, h = c.height, r = pdfBits ? { bits: await deflate(Core.pack1(px(c).data, w, h)), w, h } : { blob: await toBlob(c, want, lo ? 0.68 : 0.88), w, h }; drop(c); return r;
}
// both sides of a card drawn on an A4 sheet
const spots = l => Core.sheet(l.map(p => ({ w: p.ow, h: p.oh })), opt.card === 'big');
async function a4(l, W) {
  const c = mk(W, Math.round(W * 297 / 210)), x = c.getContext('2d', { willReadFrequently: true }), k = W / 210, at = spots(l); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
  for (let i = 0; i < l.length; i++) { const im = await decode(l[i].out); x.drawImage(im, at[i].x * k, at[i].y * k, at[i].dw * k, at[i].dh * k); drop(im); } return c;
}
async function build(id) { // -> {n: sheets, items: [{d: document, i, of, blob}]}
  const items = []; let n = 0; const lo = opt.q === 'lo' && opt.fmt !== 'png', u8 = async r => r.bits ? r : { jpeg: new Uint8Array(await r.blob.arrayBuffer()), w: r.w, h: r.h };
  for (const [d, t] of (exList || [{ ps: pages }]).entries()) {
    let S = sheetsOf(t.ps); if (!exList && opt.range === 'one') S = S.filter(l => l.includes(pages[cur])); const pg = [], got = []; n += S.length;
    for (const l of S) {
      if (id !== job) return null;
      if (l[0].card && opt.fmt !== 'pdf') { const c = await a4(l, lo ? 1240 : 2480); got.push(await toBlob(c, opt.fmt === 'png' ? 'image/png' : 'image/jpeg', lo ? 0.72 : 0.9)); drop(c); }
      else if (l[0].card) { const at = spots(l), it = []; for (let i = 0; i < l.length; i++) it.push({ ...await u8(await pageOf(l[i])), ...at[i] }); pg.push({ items: it }); }
      else { const r = await pageOf(l[0]); if (opt.fmt === 'pdf') pg.push(await u8(r)); else got.push(r.blob); }
    }
    if (opt.fmt === 'pdf') got.push(new Blob(Core.pdf(pg, opt.size), { type: 'application/pdf' })); got.forEach((blob, i) => items.push({ d, i, of: got.length, blob }));
  }
  return { items, n };
}
function files() {
  const used = new Set(), nm = exList ? exList.map(t => { let a = cleanName(t.name), k = 2; while (used.has(a.toLowerCase())) a = cleanName(t.name) + ' (' + k++ + ')'; used.add(a.toLowerCase()); return a; }) : [cleanName($('#name').value)];
  return built.items.map(o => new File([o.blob], `${nm[o.d]}${o.of > 1 ? ' ' + two(o.i + 1) : ''}.${opt.fmt}`, { type: o.blob.type }));
}
async function prepare() {
  const id = ++job; built = null;
  $$('.seg[data-o]').forEach(s => s.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', opt[s.dataset.o] === b.dataset.v)));
  const all = exList ? exList.flatMap(t => t.ps) : pages, cards = all.some(p => p.card);
  $('#fName').hidden = !!exList; $('#exT').textContent = exList ? `Gửi ${exList.length} tài liệu` : 'Lưu tệp hoặc gửi'; $('#fCard').hidden = !cards;
  $('#fRange').hidden = !!exList || sheetsOf(pages).length < 2 || screen_ !== 'work'; $('#fSize').hidden = opt.fmt !== 'pdf' || all.every(p => p.card); $('#fQ').hidden = opt.fmt === 'png'; $('#exImgs').hidden = true;
  $('#bShare').disabled = $('#bDl').disabled = true; const inf = $('#exInfo'); inf.textContent = 'Đang chuẩn bị tệp…'; inf.classList.add('on');
  try {
    const r = await queue(() => build(id)); if (id !== job || !r) return;
    built = r; const size = mb(r.items.reduce((s, o) => s + o.blob.size, 0));
    inf.textContent = opt.fmt === 'pdf' ? `${r.items.length} tệp PDF, ${r.n} trang, ${size}` : `${r.n} ảnh ${opt.fmt.toUpperCase()}, ${size}`;
    $('#bShare').disabled = $('#bDl').disabled = false;
  } catch (e) { console.error(e); if (id === job) inf.textContent = 'Chưa tạo được tệp. Anh/chị đóng bảng này rồi thử lại.'; }
  if (id === job) inf.classList.remove('on');
}
function exportDoc(list) { hush(); exList = Array.isArray(list) ? list : null; opt.range = 'all'; $('#name').value = doc ? doc.name : 'Ảnh mẫu'; $('#bShare').hidden = !canShare; sheet('ex', () => { job++; built = null; exList = null; if (screen_ !== 'home') return; if (has('view')) drawView(); else unload(); }); prepare(); }
$('#save').onclick = $('#vSh').onclick = () => exportDoc();
$('#name').onchange = e => { const v = cleanName(e.target.value); e.target.value = v; if (doc) { doc.name = v; saveDoc(doc, pages, false); if (screen_ === 'work') paint(); else if (has('view')) $('#vT').textContent = v; } };
$('#name').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('#ex').addEventListener('click', e => {
  const b = e.target.closest('.seg button'); if (!b) return;
  const k = b.parentNode.dataset.o; opt[k] = b.dataset.v; if (k !== 'range') store.set(k === 'size' ? 'psize' : k, opt[k]); prepare();
});
$('#bShare').onclick = async () => {
  if (!built) return;
  try { await navigator.share({ files: files() }); leave('ex'); toast('Đã chuyển tệp sang ứng dụng anh/chị chọn.'); }
  catch (e) { if (e.name !== 'AbortError') toast('Máy không gửi trực tiếp được, anh/chị dùng nút “Lưu về máy” nhé.', 5000); }
};
$('#bDl').onclick = async () => {
  if (!built) return; const fs = files(), done = () => { leave('ex'); toast(fs.length > 1 ? `Đã lưu ${fs.length} tệp.` : `Đã lưu “${fs[0].name}”.`, 5000); };
  if (!EMBED) {
    for (const f of fs) { const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); await new Promise(r => setTimeout(r, 350)); }
    return done();
  }
  const dl = await claudeDl(); if (!dl) return manual();
  for (const f of fs) {
    for (let t = 0; ; t++) {
      try { await dl.save({ filename: f.name, data: f }); break; }
      catch (e) {
        const c = e && e.code;
        if (c === 'rate_limited' && t < 4) { await new Promise(r => setTimeout(r, 1500)); continue; }
        if (c === 'declined') return toast('Đã hủy lưu.');
        return manual();
      }
    }
  }
  done();
};
function manual() { // viewer that cannot save files: show the pages so they can be kept with a long press
  const b = $('#exImgs'); b.innerHTML = ''; (exList ? exList.flatMap(t => t.ps) : pages).forEach((p, i) => { const im = new Image(); im.src = URL.createObjectURL(p.out); im.alt = 'Trang ' + (i + 1); b.appendChild(im); });
  b.hidden = false; $('#exInfo').textContent = 'Chỗ đang mở không cho lưu tệp. Nhấn giữ từng ảnh bên dưới rồi chọn lưu hình.';
}

// ---------- installing ----------
let bip = null; const isApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const canInst = v => { $('#bInstall').hidden = $('#sInst').hidden = !v; }; if (!EMBED && !isApp && (iOS || droid)) canInst(true);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); bip = e; if (!isApp) canInst(true); });
addEventListener('appinstalled', () => { canInst(false); toast('Đã cài app ra màn hình chính.'); });
$('#bInstall').onclick = $('#sInst').onclick = async () => {
  if (bip) { const e = bip; bip = null; e.prompt(); return; }
  $('#iosL').innerHTML = (iOS ? ['Mở trang này bằng <b>Safari</b>.', 'Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên lên).', 'Kéo xuống, chọn <b>Thêm vào MH chính</b>, rồi bấm <b>Thêm</b>.'] : ['Mở trang này bằng <b>Chrome</b>.', 'Bấm nút <b>⋮</b> ở góc trên bên phải.', 'Chọn <b>Thêm vào màn hình chính</b> hoặc <b>Cài đặt ứng dụng</b>.']).map(t => `<li>${t}</li>`).join('');
  sheet('ios');
};
let swReg = null;
if (!EMBED && 'serviceWorker' in navigator && document.querySelector('link[rel=manifest]')) {
  let had = !!navigator.serviceWorker.controller, used = false; addEventListener('pointerdown', () => { used = true; }, { capture: true, once: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => { // a new version has been downloaded
    if (had) { if (!used && !pages.length) location.reload(); // never under the user's hands
       else toast('App có bản mới.', 0, 'Tải lại', () => location.reload()); }
    had = true;
  });
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); }); }).catch(e => console.warn('sw', e));
}
if (navigator.storage && navigator.storage.persist && isApp) navigator.storage.persist().catch(() => {});

// ---------- sample photo ----------
async function sample() {
  try { await Promise.all([document.fonts.load('700 34px "Inter Tight"', 'BIÊN'), document.fonts.load('18px Inter', 'Biên bản')]); } catch (e) {}
  const W = 1400, H = 1050, c = mk(W, H), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#6b5240'); g.addColorStop(1, '#2b2019'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) { x.strokeStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.1})`; x.lineWidth = 1 + Math.random() * 3; const y = Math.random() * H; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(W * 0.3, y + 24, W * 0.6, y - 24, W, y + 10); x.stroke(); }
  x.save(); x.translate(W / 2 + 20, H / 2); x.transform(1, 0.02, -0.07, 1, 0, 0); x.rotate(-0.12);
  const pw = 622, ph = 880, L = -pw / 2 + 60, T = -ph / 2;
  x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 40; x.shadowOffsetX = 18; x.shadowOffsetY = 26; x.fillStyle = '#f4f1ea'; x.fillRect(-pw / 2, T, pw, ph); x.shadowColor = 'transparent';
  x.fillStyle = '#18202b'; x.font = '700 34px "Inter Tight", Inter, sans-serif'; x.fillText('BIÊN BẢN HỌP NHÓM', L, T + 104);
  x.fillStyle = '#5a6170'; x.font = '17px Inter, sans-serif'; x.fillText('Tài liệu mẫu để thử app', L, T + 140); x.fillStyle = '#2a303a'; x.font = '18px Inter, sans-serif';
  ['1. Thống nhất ra mắt bản thử nghiệm vào', '    cuối tháng Một.', '2. Nhóm thiết kế hoàn thiện màn hình quét', '    và màn hình lưu PDF trước thứ Sáu.', '3. Kiểm tra nhận diện mép giấy trên nền', '    bàn gỗ, bàn trắng và ánh sáng yếu.', '4. Thêm tùy chọn đen trắng cho hóa đơn.', '', 'Người ghi biên bản: Lan', 'Ý kiến khác: không có.'].forEach((t, i) => x.fillText(t, L, T + 210 + i * 40));
  x.strokeStyle = '#1d3a8a'; x.lineWidth = 3; x.beginPath(); x.moveTo(L + 300, T + 740); x.bezierCurveTo(L + 340, T + 700, L + 380, T + 780, L + 430, T + 730); x.stroke();
  x.strokeStyle = '#c62f2f'; x.lineWidth = 4; x.beginPath(); x.arc(L + 350, T + 720, 56, 0, 7); x.stroke(); x.restore();
  const l = x.createRadialGradient(W * 0.35, H * 0.3, 80, W * 0.5, H * 0.5, W * 0.8); l.addColorStop(0, 'rgba(255,240,210,.12)'); l.addColorStop(1, 'rgba(0,0,0,.38)'); x.fillStyle = l; x.fillRect(0, 0, W, H);
  return c;
}
$('#bSample').onclick = async () => { toast('Đang xử lý ảnh mẫu…', 0); try { const p = await queue(async () => makePage(await sample(), true)); doc = null; pages = [p]; cur = 0; hush(); tab('res'); work(); } catch (e) { console.error(e); toast('Chưa mở được ảnh mẫu.'); } };

// ---------- library ----------
let docs = [];
const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
function when(ms) {
  const d = new Date(ms), n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), ago = Math.round((day(n) - day(d)) / 864e5), hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return ago === 0 ? 'Hôm nay ' + hm : ago === 1 ? 'Hôm qua ' + hm : `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
}
const I = p => `<svg class="i" viewBox="0 0 24 24">${p}</svg>`;
let lay = pick('lay', ['list', 'grid']), order = pick('sort', ['new', 'old', 'name']), sel = null; // sel: ids picked, in the order they were tapped
const ICO = { grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>', list: '<rect x="4" y="4.5" width="5" height="6" rx="1.2"/><rect x="4" y="13.5" width="5" height="6" rx="1.2"/><path d="M13 6h7M13 9h4M13 15h7M13 18h4"/>' };
async function home() {
  try { docs = await Kho.all('docs'); } catch (e) { console.warn(e); }
  if (screen_ === 'home') { paint(); drawList(); }
}
const lastBk = () => { const t = +store.get('bk', 0); return t ? 'Lần sao lưu gần nhất: ' + when(t) : 'Chưa sao lưu lần nào'; };
function drawList() {
  const k = plain($('#q').value.trim()), by = { new: (a, b) => b.updated - a.updated, old: (a, b) => a.updated - b.updated, name: (a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }) }[order];
  const L = docs.filter(d => plain(d.name).includes(k)).sort(by), box = $('#list'); box.textContent = ''; box.className = lay === 'grid' ? 'grid' : '';
  $('#blank').hidden = docs.length > 0; $('#libH').hidden = !docs.length; $('#none').hidden = !docs.length || L.length > 0;
  $('#bLay').innerHTML = I(ICO[lay === 'grid' ? 'list' : 'grid']); $('#bLay').title = lay === 'grid' ? 'Xem dạng danh sách' : 'Xem dạng lưới'; $('#bLay').setAttribute('aria-label', $('#bLay').title);
  $('#foot').textContent = `Tài liệu chỉ nằm trên máy này. ${lastBk()}.`; $('#foot').hidden = !docs.length;
  L.forEach((d, n) => {
    const el = document.createElement('div'), quick = !n && order === 'new' && !k; el.className = 'd' + (quick ? ' top1' : ''); el.dataset.id = d.id;
    el.innerHTML = `<button class="o"><span class="im"><img alt=""></span><span class="tx"><b></b><small><span></span><i></i></small></span></button><span class="ck" aria-hidden="true"></span><button class="mo" data-k="menu">${I('<path d="M12 5.5h.01M12 12h.01M12 18.5h.01" stroke-width="3.6"/>')}</button>` + (quick ? '<div class="ac"><button data-k="send">Gửi</button><button data-k="add">Chụp thêm</button><button data-k="edit">Chỉnh sửa</button></div>' : '');
    el.querySelector('img').src = d.thumb || 'data:,'; el.querySelector('b').textContent = d.name; el.querySelector('small span').textContent = when(d.updated); el.querySelector('i').textContent = d.n + ' trang';
    const o = el.querySelector('.o'); o.setAttribute('aria-label', `Xem ${d.name}, ${d.n} trang`); o.onclick = () => { if (held) { held = false; return; } sel ? pickTap(d.id) : openView(d.id); }; hold1(o, d.id);
    const on = (n, t, fn) => { const b = el.querySelector(`[data-k=${n}]`); if (b) { b.setAttribute('aria-label', t + ' ' + d.name); b.onclick = fn; } };
    on('menu', 'Thao tác với', () => menu(d)); on('send', 'Gửi hoặc lưu', () => run1(d.id, exportDoc)); on('add', 'Chụp thêm vào', () => run1(d.id, more)); on('edit', 'Chỉnh sửa', () => run1(d.id, edit)); box.appendChild(el);
  });
  marks(); if (lay === 'grid') sharpen();
}
const more = () => camOpen({ card: isCards(pages) }), edit = () => { tab('res'); work(); };
// thumbnails made before 1.6 are too small for the tile view: redo them quietly, one by one
let shp = false;
async function sharpen() {
  if (shp) return; shp = true;
  for (const d0 of docs.filter(d => !d.tv)) {
    try {
      if (doc || busy.has(d0.id) || lay !== 'grid') continue; const p = await Kho.get('pages', d0.order[0]); if (!p) continue; const im = await decode(p.out), u = thumbOf(im); drop(im); const d = await Kho.get('docs', d0.id); if (!d || doc || busy.has(d.id)) continue;
      d.thumb = d0.thumb = u; d.tv = d0.tv = 1; await Kho.put('docs', d); const el = document.querySelector(`.d[data-id="${d.id}"] img`); if (el) el.src = u;
    } catch (e) {}
  }
  shp = false;
}

// picking several documents
let held = false;
function hold1(o, id) { // press and hold starts picking
  let t = 0, x = 0, y = 0; const no = () => clearTimeout(t);
  o.onpointerdown = e => { held = false; if (sel || e.button) return; x = e.clientX; y = e.clientY; no(); t = setTimeout(() => { held = true; if (navigator.vibrate) navigator.vibrate(20); picking(id); }, 480); };
  o.onpointermove = e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) no(); }; o.onpointerup = o.onpointercancel = o.onpointerleave = no; o.oncontextmenu = e => e.preventDefault();
}
function picking(id) { hush(); sel = id ? [id] : []; enter('sel', () => { sel = null; paint(); marks(); }); paint(); marks(); }
function pickTap(id) { const i = sel.indexOf(id); if (i < 0) sel.push(id); else sel.splice(i, 1); marks(); }
function marks() {
  const n = sel ? sel.length : 0; $('#libT').innerHTML = sel ? (n ? 'Đã chọn ' + n : 'Chọn tài liệu') : `Tài liệu<span id="libN">${docs.length}</span>`;
  for (const id of ['#bSort', '#bLay', '#bPick']) $(id).hidden = !!sel; $('#pAll').hidden = $('#pNo').hidden = !sel;
  $$('.d').forEach(el => { const i = sel ? sel.indexOf(+el.dataset.id) : -1; el.classList.toggle('on', i >= 0); el.querySelector('.ck').textContent = i >= 0 ? i + 1 : ''; const o = el.querySelector('.o'); sel ? o.setAttribute('aria-pressed', i >= 0) : o.removeAttribute('aria-pressed'); });
  $('#sSend').disabled = $('#sDel').disabled = !n; $('#sJoin').disabled = n < 2; $('#pAll').textContent = sel && n && n === $$('.d').length ? 'Bỏ chọn' : 'Tất cả';
}
$('#bPick').onclick = () => picking(); $('#pNo').onclick = () => leave('sel');
$('#pAll').onclick = () => { const all = $$('.d').map(e => +e.dataset.id); sel = sel.length === all.length ? [] : all; marks(); };
const picked = async () => (await Promise.all(sel.map(i => busy.has(i) ? busy.get(i).d : Kho.get('docs', i)))).filter(Boolean);
$('#sSend').onclick = async () => {
  const ds = await picked(); if (!ds.length) return; leave('sel'); if (ds.length === 1) return run1(ds[0].id, exportDoc);
  const L = []; for (const d of ds) { const ps = busy.has(d.id) ? busy.get(d.id).ps.slice() : (await Promise.all(d.order.map(i => Kho.get('pages', i)))).filter(p => p && p.out); if (ps.length) L.push({ name: d.name, ps }); } if (L.length) exportDoc(L);
};
$('#sJoin').onclick = async () => {
  const ds = await picked(); if (ds.length < 2) return; if (ds.some(d => busy.has(d.id))) return toast('App đang xử lý một tài liệu trong số này, anh/chị đợi vài giây nhé.');
  const add = k => ds.reduce((a, d) => a + d[k], 0), d = { ...newDoc(), name: ds[0].name, order: ds.flatMap(x => x.order), n: add('n'), size: add('size'), thumb: ds[0].thumb, tv: ds[0].tv }; leave('sel');
  await quiet(Kho.put('docs', d).then(() => Kho.del('docs', ds.map(x => x.id)))); await home();
  toast(`Đã gộp ${ds.length} tài liệu thành “${d.name}”, ${d.n} trang.`, 9000, 'Hoàn tác', async () => { for (const x of ds) await quiet(Kho.put('docs', x)); await quiet(Kho.del('docs', [d.id])); home(); });
};
$('#sDel').onclick = async () => { const ds = await picked(); if (!ds.length) return; leave('sel'); erase(ds); };
async function erase(ds) {
  await quiet(Kho.del('docs', ds.map(d => d.id))); await home();
  toast(ds.length > 1 ? `Đã xóa ${ds.length} tài liệu.` : `Đã xóa “${ds[0].name}”.`, 9000, 'Hoàn tác', async () => { for (const d of ds) await quiet(Kho.put('docs', d)); home(); });
}
$('#bLay').onclick = () => { lay = lay === 'grid' ? 'list' : 'grid'; store.set('lay', lay); drawList(); };
$('#bSort').onclick = () => { $$('#srt [data-s]').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === order)); sheet('srt'); };
$('#srt').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; order = b.dataset.s; store.set('sort', order); leave('srt'); drawList(); });
$('#q').oninput = drawList;
async function run1(id, fn) { try { if (await loadDoc(id)) return fn(); } catch (e) { console.error(e); } unload(); toast('Chưa mở được tài liệu này.'); }
let mDoc = null;
function menu(d) { mDoc = d; $('#menuT').textContent = d.name; $('#menuN').textContent = `${d.n} trang, ${mb(d.size)}, sửa lần cuối ${when(d.updated).toLowerCase()}`; sheet('menu'); }
$('#menu').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const d = mDoc; leave('menu');
  if (b.dataset.a === 'edit') run1(d.id, edit); if (b.dataset.a === 'add') run1(d.id, more);
  if (b.dataset.a === 'send') run1(d.id, exportDoc);
  if (b.dataset.a === 'name') rename(d);
  if (b.dataset.a === 'del') erase([d]);
});
let rDoc = null;
function rename(d) { rDoc = d; $('#rnI').value = d.name; sheet('rn'); setTimeout(() => { $('#rnI').focus(); $('#rnI').select(); }, 60); }
$('#rnF').onsubmit = e => { e.preventDefault(); const d = rDoc; d.name = cleanName($('#rnI').value); leave('rn'); quiet(Kho.put('docs', d)).then(() => screen_ === 'work' ? paint() : home()); };

// reading view
let urls = [];
function showView() { $('#vP').classList.remove('big'); sheet('view', () => { drop1(); if (screen_ === 'home') unload(); }); drawView(); $('#vP').scrollTop = 0; }
const openView = id => run1(id, showView);
function drop1() { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; $('#vP').textContent = ''; }
let vRun = 0;
function drawView() {
  drop1(); const S = sheetsOf(pages), run = ++vRun, src = (im, b) => { const u = URL.createObjectURL(b); urls.push(u); im.src = u; }; $('#vT').textContent = doc.name; $('#vN').textContent = S.length + ' trang';
  S.forEach((l, i) => {
    const p = l[0], im = new Image(); im.width = p.card ? 1654 : p.ow; im.height = p.card ? 2339 : p.oh; im.style.height = 'auto'; im.alt = 'Trang ' + (i + 1); $('#vP').appendChild(im);
    if (!p.card) { im.loading = 'lazy'; src(im, p.out); } else a4(l, 1654).then(async c => { const b = await toBlob(c, 'image/jpeg', 0.9); drop(c); if (run === vRun) src(im, b); }).catch(e => console.warn(e));
  });
}
$('#vP').onclick = e => { // tap to zoom where you tapped
  const im = e.target.closest('img'); if (!im) return; const b = $('#vP'), a = im.getBoundingClientRect(), fx = (e.clientX - a.left) / a.width, fy = (e.clientY - a.top) / a.height; b.classList.toggle('big');
  const n = im.getBoundingClientRect(), v = b.getBoundingClientRect(); b.scrollLeft += n.left + n.width * fx - v.left - v.width / 2; b.scrollTop += n.top + n.height * fy - v.top - v.height / 2;
};
$('#vX').onclick = () => leave('view'); $('#vEd').onclick = edit;

// backup
let pack = null; const bkSay = (t, on) => { const e = $('#bkI'); e.textContent = t; e.classList.toggle('on', !!on); };
const bkSize = () => bkSay(docs.length ? `Trong kho có ${docs.length} tài liệu, ${docs.reduce((a, d) => a + d.n, 0)} trang, khoảng ${mb(docs.reduce((a, d) => a + d.size, 0))}.` : 'Kho đang trống.');
$('#bBk').onclick = $('#hBk').onclick = () => { pack = null; $('#bkGo').textContent = 'Tạo bản sao lưu'; $('#bkGo').disabled = !docs.length; $('#bkIn').disabled = false; bkSize(); sheet('bk', () => { pack = null; }); };
$('#bkGo').onclick = async () => {
  if (pack) return saveBlob(pack); $('#bkGo').disabled = $('#bkIn').disabled = true;
  try {
    const b = await Kho.backup(docs, cleanName, (i, n) => bkSay(`Đang gói tài liệu ${i}/${n}…`, true)), d = new Date();
    pack = new File([b], `Sao luu Quet tai lieu ${two(d.getDate())}-${two(d.getMonth() + 1)}-${d.getFullYear()}.zip`, { type: 'application/zip' });
    bkSay(`Đã gói xong ${docs.length} tài liệu, ${mb(b.size)}. Bấm nút dưới để lưu tệp.`); $('#bkGo').textContent = 'Lưu tệp sao lưu';
  } catch (e) { console.error(e); bkSay('Chưa gói được. Anh/chị xóa bớt tài liệu hoặc thử lại.'); }
  $('#bkGo').disabled = $('#bkIn').disabled = false;
};
async function saveBlob(f) {
  if (EMBED) { const dl = await claudeDl(); if (!dl) return bkSay('Chỗ đang mở không cho lưu tệp.'); try { await dl.save({ filename: f.name, data: f }); } catch (e) { return bkSay('Chưa lưu được tệp.'); } }
  else {
    let sent = false; if (iOS && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); sent = true; } catch (e) { if (e.name === 'AbortError') return; } }
    if (!sent) { const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  }
  store.set('bk', Date.now()); leave('bk'); if (has('set')) fillSet(); else drawList(); toast('Đã lưu tệp sao lưu. Anh/chị cất thêm một bản vào Google Drive hoặc máy tính nhé.', 7000);
}
$('#bkIn').onclick = () => $('#fBk').click();
$('#fBk').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('#bkGo').disabled = $('#bkIn').disabled = true; bkSay('Đang đọc tệp…', true);
  try { const r = await Kho.restore(f, newId, (i, n) => bkSay(`Đang khôi phục ${i}/${n}…`, true)); await home(); pack = null; $('#bkGo').textContent = 'Tạo bản sao lưu'; bkSay(`Đã khôi phục ${r.added} tài liệu.` + (r.same ? ` ${r.same} tài liệu đã có sẵn nên được giữ nguyên.` : '')); }
  catch (x) { console.error(x); bkSay(/zip|listing/.test(x.message) ? 'Tệp này không phải bản sao lưu của app.' : 'Chưa khôi phục được, có thể máy hết chỗ lưu.'); await home(); }
  $('#bkGo').disabled = !docs.length; $('#bkIn').disabled = false;
};
// ---------- settings ----------
function fillSet() {
  $('#sBk').textContent = docs.length ? `${docs.length} tài liệu, ${mb(docs.reduce((a, d) => a + d.size, 0))}. ${lastBk()}` : 'Chưa có tài liệu nào để sao lưu';
  $('#sAuto').checked = auto; $$('#set .seg[data-o] button').forEach(b => b.setAttribute('aria-pressed', opt[b.parentNode.dataset.o] === b.dataset.v)); const th = store.get('theme', ''); $$('#sTheme button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === th));
}
$('#hSet').onclick = () => { if (has('set')) return; hush(); enter('set', () => { paint(); drawList(); }); paint(); fillSet(); scrollTo(0, 0); };
$('#sAuto').onchange = e => setAuto(e.target.checked);
$('#set').addEventListener('click', e => { const b = e.target.closest('.seg[data-o] button'); if (b) { const k = b.parentNode.dataset.o; store.set(k, opt[k] = b.dataset.v); fillSet(); } });
$('#sTheme').onclick = e => { const b = e.target.closest('button'); if (!b) return; store.set('theme', b.dataset.v); if (b.dataset.v) document.documentElement.dataset.theme = b.dataset.v; else delete document.documentElement.dataset.theme; fillSet(); };
$('#gLook').hidden = $('#sTell').hidden = $('#sUpd').hidden = EMBED; if (EMBED) $('#sTell').closest('.grp').hidden = true;
$('#sTell').onclick = async () => {
  const url = location.origin + location.pathname.replace(/index\.html$/, '');
  if (navigator.share) { try { await navigator.share({ title: 'Quét tài liệu', text: 'App quét giấy tờ bằng điện thoại, chạy ngay trên máy:', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Đã chép đường dẫn của app.'); } catch (e) { toast(url, 9000); }
};
$('#sUpd').onclick = async () => {
  if (!swReg) return toast('Chỗ đang mở không kiểm tra được bản mới.'); toast('Đang kiểm tra…', 0);
  try { const r = await swReg.update() || swReg; if (r.installing || r.waiting) toast('Có bản mới, app đang tải về…', 0); else toast('Anh/chị đang dùng bản mới nhất.'); } catch (e) { toast('Chưa kiểm tra được, máy có đang vào mạng không ạ?'); }
};
addEventListener('kho-blocked', () => toast('App đang mở ở một cửa sổ khác. Anh/chị đóng cửa sổ đó để tiếp tục.', 0, 'Đã hiểu', () => {}));

tab('res');
home().then(async () => { if (await Kho.temporary() && !EMBED) toast('Trình duyệt này không cho lưu tài liệu. Anh/chị mở bằng cửa sổ thường, không dùng chế độ ẩn danh.', 9000); quiet(sweep()); });
}
