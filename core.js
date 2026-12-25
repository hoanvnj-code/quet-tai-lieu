const Core = (() => {
  function toGray(d, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return g;
  }
  function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const o = y * w; let s = 0;
      for (let x = -r; x <= r; x++) s += src[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s / k;
        s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s / k;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  }
  function sobel(g, w, h) {
    const m = new Float32Array(w * h), GX = new Float32Array(w * h), GY = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1] + g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1];
      const gy = -g[i - w - 1] - 2 * g[i - w] - g[i - w + 1] + g[i + w - 1] + 2 * g[i + w] + g[i + w + 1];
      m[i] = Math.hypot(gx, gy); GX[i] = gx; GY[i] = gy;
    }
    m.gx = GX; m.gy = GY;
    return m;
  }
  function percentile(a, p) {
    let max = 0;
    for (let i = 0; i < a.length; i++) if (a[i] > max) max = a[i];
    if (!max) return 0;
    const B = 2048, hs = new Uint32Array(B);
    for (let i = 0; i < a.length; i++) hs[Math.min(B - 1, (a[i] / max * (B - 1)) | 0)]++;
    const t = p * a.length; let c = 0;
    for (let b = 0; b < B; b++) { c += hs[b]; if (c >= t) return (b + 1) / (B - 1) * max; }
    return max;
  }
  function otsu(g) {
    const hs = new Float64Array(256);
    for (let i = 0; i < g.length; i++) hs[Math.max(0, Math.min(255, g[i] | 0))]++;
    const n = g.length; let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hs[i];
    let sb = 0, wb = 0, best = -1, t = 127;
    for (let i = 0; i < 256; i++) {
      wb += hs[i]; if (!wb) continue;
      const wf = n - wb; if (!wf) break;
      sb += i * hs[i];
      const v = wb * wf * (sb / wb - (sum - sb) / wf) ** 2;
      if (v > best) { best = v; t = i; }
    }
    return t;
  }
  function morph(mask, w, h, r, dil) {
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    const hit = dil ? 1 : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 1 - hit;
      for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w && mask[y * w + xx] === hit) { v = hit; break; } }
      tmp[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 1 - hit;
      for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h && tmp[yy * w + x] === hit) { v = hit; break; } }
      out[y * w + x] = v;
    }
    return out;
  }
  function components(mask, w, h) {
    const lab = new Int32Array(w * h), stack = new Int32Array(w * h), areas = [0];
    let n = 0;
    for (let i = 0; i < w * h; i++) {
      if (!mask[i] || lab[i]) continue;
      n++; let sp = 0, area = 0;
      stack[sp++] = i; lab[i] = n;
      while (sp) {
        const p = stack[--sp]; area++;
        const x = p % w;
        if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = n; stack[sp++] = p - 1; }
        if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = n; stack[sp++] = p + 1; }
        if (p >= w && mask[p - w] && !lab[p - w]) { lab[p - w] = n; stack[sp++] = p - w; }
        if (p < w * (h - 1) && mask[p + w] && !lab[p + w]) { lab[p + w] = n; stack[sp++] = p + w; }
      }
      areas.push(area);
    }
    return { lab, areas };
  }
  function hull(p) {
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    up.pop(); lo.pop();
    return lo.concat(up);
  }
  function compHull(lab, w, h, id) {
    const pts = [];
    for (let y = 0; y < h; y++) {
      const o = y * w; let a = -1, b = -1;
      for (let x = 0; x < w; x++) if (lab[o + x] === id) { if (a < 0) a = x; b = x; }
      if (a >= 0) { pts.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]); }
    }
    return pts.length > 2 ? hull(pts) : null;
  }
  function reduce4(pts) {
    const p = pts.slice();
    while (p.length > 4) {
      let mi = 0, ma = Infinity;
      for (let i = 0; i < p.length; i++) {
        const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
        const ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
        if (ar < ma) { ma = ar; mi = i; }
      }
      p.splice(mi, 1);
    }
    return p.length === 4 ? p : null;
  }
  // Smallest-growth quad AROUND a hull: removes edges by extending the two neighbours until they meet.
  // Rebuilds the true corner when it is folded, torn or rounded.
  function wrap4(pts) {
    const p = pts.slice();
    while (p.length > 4) {
      let bi = -1, bc = null, ba = Infinity;
      const n = p.length;
      for (let i = 0; i < n; i++) {
        const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n];
        const A = { p: a, d: [b[0] - a[0], b[1] - a[1]] }, B = { p: c, d: [d[0] - c[0], d[1] - c[1]] };
        const den = A.d[0] * B.d[1] - A.d[1] * B.d[0];
        if (Math.abs(den) < 1e-6) continue;
        const t = ((c[0] - a[0]) * B.d[1] - (c[1] - a[1]) * B.d[0]) / den;
        const u = ((c[0] - a[0]) * A.d[1] - (c[1] - a[1]) * A.d[0]) / den;
        if (t < 1 || u > 0) continue; // must lie beyond b along a->b and before c along c->d
        const x = [a[0] + A.d[0] * t, a[1] + A.d[1] * t];
        const ar = Math.abs((x[0] - b[0]) * (c[1] - b[1]) - (x[1] - b[1]) * (c[0] - b[0]));
        if (ar < ba) { ba = ar; bi = i; bc = x; }
      }
      if (bi < 0) return null;
      const j = (bi + 1) % n;
      p[bi] = bc; p.splice(j, 1);
    }
    return p.length === 4 ? p : null;
  }
  function order(q) {
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    const s = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    let k = 0;
    for (let i = 1; i < 4; i++) if (s[i][0] + s[i][1] < s[k][0] + s[k][1]) k = i;
    return [0, 1, 2, 3].map(i => s[(i + k) % 4]);
  }
  function area(q) {
    let s = 0;
    for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(s) / 2;
  }
  function sane(q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
      const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
      const cr = v1[0] * v2[1] - v1[1] * v2[0];
      const s = Math.sign(cr);
      if (!s || (sign && s !== sign)) return false;
      sign = s;
      const ang = Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1)))) * 180 / Math.PI;
      if (ang < 35 || ang > 145) return false;
    }
    return true;
  }
  function fitLine(pts) {
    const n = pts.length; let mx = 0, my = 0;
    for (const p of pts) { mx += p[0]; my += p[1]; }
    mx /= n; my /= n;
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of pts) { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    return { p: [mx, my], d: [Math.cos(th), Math.sin(th)] };
  }
  function lineDist(L, p) { return Math.abs((p[0] - L.p[0]) * L.d[1] - (p[1] - L.p[1]) * L.d[0]); }
  function meet(A, B) {
    const den = A.d[0] * B.d[1] - A.d[1] * B.d[0];
    if (Math.abs(den) < 1e-6) return null;
    const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / den;
    return [A.p[0] + A.d[0] * t, A.p[1] + A.d[1] * t];
  }
  // Snap each side to the strongest nearby edge, then intersect the fitted lines
  function refine(mag, w, h, q, R) {
    R = R || 7;
    const lines = [];
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      let pts = [];
      for (let s = 0; s <= 40; s++) {
        const t = 0.08 + 0.84 * s / 40; let best = 0, bp = null;
        for (let k = -R; k <= R; k++) {
          const x = a[0] + dx * t + nx * k, y = a[1] + dy * t + ny * k, xi = Math.round(x), yi = Math.round(y);
          if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) continue;
          const j = yi * w + xi, v = Math.abs(mag.gx[j] * nx + mag.gy[j] * ny); if (v > best) { best = v; bp = [x, y]; }
        }
        if (bp) pts.push(bp);
      }
      if (pts.length < 8) return q;
      let Ln = fitLine(pts);
      for (let r = 0; r < 2; r++) {
        const keep = pts.filter(p => lineDist(Ln, p) < 1.5);
        if (keep.length < 8) break;
        pts = keep; Ln = fitLine(pts);
      }
      lines.push(Ln);
    }
    const out = [];
    for (let i = 0; i < 4; i++) { const c = meet(lines[(i + 3) % 4], lines[i]); if (!c) return q; out.push(c); }
    const diag = Math.hypot(w, h);
    for (let i = 0; i < 4; i++) if (Math.hypot(out[i][0] - q[i][0], out[i][1] - q[i][1]) > diag * 0.05) return q;
    return sane(out) ? out : q;
  }
  function support(mag, w, h, a, b, norm) {
    const n = 48, dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    let s = 0;
    for (let i = 1; i < n; i++) {
      const t = i / n; let best = 0;
      for (let k = -3; k <= 3; k++) {
        const x = Math.round(a[0] + dx * t + nx * k), y = Math.round(a[1] + dy * t + ny * k);
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        const j = y * w + x, v = Math.abs(mag.gx[j] * nx + mag.gy[j] * ny); if (v > best) best = v;
      }
      s += Math.min(1, best / norm);
    }
    return s / (n - 1);
  }
  function topComps(mask, w, h, k, minArea) {
    const { lab, areas } = components(mask, w, h);
    const ids = areas.map((a, i) => [a, i]).filter(x => x[1] && x[0] >= minArea).sort((a, b) => b[0] - a[0]).slice(0, k);
    return ids.map(([, id]) => compHull(lab, w, h, id)).filter(Boolean);
  }
  // Find a document quadrilateral. Returns [[x,y]x4] normalized (TL,TR,BR,BL) or null.
  function detect(d, w, h) {
    const N = w * h;
    const gray = toGray(d, w, h), chroma = new Float32Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) {
      const r = d[j], g = d[j + 1], b = d[j + 2];
      chroma[i] = Math.min(255, 3 * (Math.max(r, g, b) - Math.min(r, g, b)));
    }
    let win = null;
    for (const ch of [gray, chroma]) {
      const r = search(boxBlur(boxBlur(ch, w, h, 1), w, h, 1), w, h);
      if (r && (!win || r.bs > win.bs)) win = r;
    }
    if (!win || win.bs < 0.4) return null;
    let best = refine(win.mag, w, h, win.best);
    const cx = best.reduce((s, p) => s + p[0], 0) / 4, cy = best.reduce((s, p) => s + p[1], 0) / 4;
    best = best.map(([x, y]) => { const dx = cx - x, dy = cy - y, L = Math.hypot(dx, dy) || 1; return [x + dx / L * 1.5, y + dy / L * 1.5]; });
    return best.map(([x, y]) => [Math.max(0, Math.min(1, x / w)), Math.max(0, Math.min(1, y / h))]);
  }
  function search(g, w, h) {
    const N = w * h;
    const mag = sobel(g, w, h);
    const norm = Math.max(8, 4 * percentile(mag, 0.5));
    const hulls = [];
    const minA = N * 0.05;
    const t = otsu(g);
    for (const pol of [1, 0]) {
      let m = new Uint8Array(N);
      for (let i = 0; i < N; i++) m[i] = (g[i] > t) === !!pol ? 1 : 0;
      m = morph(morph(m, w, h, 2, false), w, h, 2, true);
      hulls.push(...topComps(m, w, h, 2, minA));
    }
    const med = Math.max(1.5, percentile(mag, 0.5));
    for (const thr of [3 * med, 6 * med, 12 * med, percentile(mag, 0.9)]) {
      let e = new Uint8Array(N);
      for (let i = 0; i < N; i++) e[i] = mag[i] > thr ? 1 : 0;
      e = morph(e, w, h, 1, true);
      const out = new Uint8Array(N), st = new Int32Array(N); let sp = 0;
      const seed = i => { if (!e[i] && !out[i]) { out[i] = 1; st[sp++] = i; } };
      for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
      while (sp) {
        const q = st[--sp], x = q % w;
        if (x > 0) seed(q - 1); if (x < w - 1) seed(q + 1);
        if (q >= w) seed(q - w); if (q < N - w) seed(q + w);
      }
      const ins = new Uint8Array(N);
      for (let i = 0; i < N; i++) ins[i] = out[i] ? 0 : 1;
      hulls.push(...topComps(morph(ins, w, h, 3, false), w, h, 3, minA));
    }
    let best = null, bs = 0;
    for (const hp of hulls) for (const mode of [reduce4, wrap4]) {
      const r = mode(hp); if (!r) continue;
      let q = order(r);
      if (!sane(q)) continue;
      const ha = Math.max(1, area(hp));
      if (area(q) > ha * 1.25) continue;
      q = refine(mag, w, h, q, 10);
      const af = area(q) / N;
      if (af < 0.05) continue;
      if (q.some(p => p[0] < -w * 0.06 || p[1] < -h * 0.06 || p[0] > w * 1.06 || p[1] > h * 1.06)) continue;
      const sides = [0, 1, 2, 3].map(i => support(mag, w, h, q[i], q[(i + 1) % 4], norm));
      const mean = sides.reduce((a, b) => a + b, 0) / 4, mn = Math.min(...sides);
      if (mn < 0.35) continue;
      let sc = (0.4 * mean + 0.6 * mn) * Math.pow(Math.min(1, af / 0.9), 0.6) * Math.min(1, area(q) / ha / 0.9);
      if (af > 0.97) sc *= 0.5;
      if (sc > bs) { bs = sc; best = q; }
    }
    return best ? { best, bs, mag } : null;
  }
  function solve(A, b) {
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  // H maps dst -> src
  function homography(src, dst) {
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dst[i], [u, v] = src[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    const h = solve(A, B); h.push(1); return h;
  }
  function outSize(q, cap) {
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let ow = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), oh = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
    // a sheet within 7% of the A-series ratio is taken as A4/A5, so pages come out undistorted and fill the PDF page
    const r = Math.max(ow, oh) / Math.min(ow, oh);
    if (Math.abs(r / Math.SQRT2 - 1) < 0.07) { if (ow > oh) oh = ow / Math.SQRT2; else ow = oh / Math.SQRT2; }
    const s = Math.min(1, cap / Math.max(ow, oh));
    return [Math.max(2, Math.round(ow * s)), Math.max(2, Math.round(oh * s))];
  }
  // q in source pixel coords
  function warp(sd, sw, sh, q, ow, oh) {
    const H = homography(q, [[0, 0], [ow, 0], [ow, oh], [0, oh]]);
    const out = new Uint8ClampedArray(ow * oh * 4);
    for (let y = 0; y < oh; y++) {
      const Y = y + 0.5;
      for (let x = 0; x < ow; x++) {
        const X = x + 0.5, den = H[6] * X + H[7] * Y + 1;
        let u = (H[0] * X + H[1] * Y + H[2]) / den - 0.5, v = (H[3] * X + H[4] * Y + H[5]) / den - 0.5;
        u = Math.max(0, Math.min(sw - 1.001, u)); v = Math.max(0, Math.min(sh - 1.001, v));
        const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        const o = (y * ow + x) * 4;
        for (let c = 0; c < 3; c++) {
          const a = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * fx, b = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * fx;
          out[o + c] = a + (b - a) * fy;
        }
        out[o + 3] = 255;
      }
    }
    return out;
  }
  // Even out lighting: divide by estimated paper colour
  function normalize(d, w, h) {
    const bs = Math.max(6, Math.round(Math.max(w, h) / 40)), gw = Math.ceil(w / bs), gh = Math.ceil(h / bs);
    const grid = [0, 1, 2].map(() => new Float32Array(gw * gh));
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const hs = [new Uint32Array(64), new Uint32Array(64), new Uint32Array(64)]; let n = 0;
      for (let y = gy * bs; y < Math.min(h, gy * bs + bs); y += 2) for (let x = gx * bs; x < Math.min(w, gx * bs + bs); x += 2) {
        const i = (y * w + x) * 4; n++;
        for (let c = 0; c < 3; c++) hs[c][d[i + c] >> 2]++;
      }
      for (let c = 0; c < 3; c++) {
        let acc = 0, v = 63; const t = n * 0.1;
        for (; v > 0; v--) { acc += hs[c][v]; if (acc >= t) break; }
        grid[c][gy * gw + gx] = v * 4 + 2;
      }
    }
    const bg = grid.map(gr => {
      let m = new Float32Array(gw * gh);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        let v = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const xx = Math.min(gw - 1, Math.max(0, x + i)), yy = Math.min(gh - 1, Math.max(0, y + j));
          v = Math.max(v, gr[yy * gw + xx]);
        }
        m[y * gw + x] = v;
      }
      m = boxBlur(boxBlur(m, gw, gh, 1), gw, gh, 1);
      return m;
    });
    let lum = [];
    for (let i = 0; i < gw * gh; i++) lum.push(0.3 * bg[0][i] + 0.59 * bg[1][i] + 0.11 * bg[2][i]);
    lum.sort((a, b) => a - b);
    const floor = Math.max(60, lum[Math.floor(lum.length * 0.5)] * 0.55);
    const out = new Uint8ClampedArray(d.length), px = [0, 0, 0], LW = [0.3, 0.59, 0.11];
    for (let y = 0; y < h; y++) {
      let gyf = (y + 0.5) / bs - 0.5; gyf = Math.max(0, Math.min(gh - 1, gyf));
      const y0 = Math.floor(gyf), y1 = Math.min(gh - 1, y0 + 1), fy = gyf - y0;
      for (let x = 0; x < w; x++) {
        let gxf = (x + 0.5) / bs - 0.5; gxf = Math.max(0, Math.min(gw - 1, gxf));
        const x0 = Math.floor(gxf), x1 = Math.min(gw - 1, x0 + 1), fx = gxf - x0;
        const i = (y * w + x) * 4;
        let mx = 0, mn = 9, lum = 0;
        for (let c = 0; c < 3; c++) {
          const G = bg[c];
          const a = G[y0 * gw + x0] + (G[y0 * gw + x1] - G[y0 * gw + x0]) * fx;
          const b = G[y1 * gw + x0] + (G[y1 * gw + x1] - G[y1 * gw + x0]) * fx;
          const B = Math.max(floor, a + (b - a) * fy);
          const v = Math.min(1, d[i + c] / B * 1.08);
          px[c] = v; lum += v * LW[c]; if (v > mx) mx = v; if (v < mn) mn = v;
        }
        // near-white and nearly colourless = paper: push it to pure white
        let k = lum <= 0.78 ? 0 : lum >= 0.92 ? 1 : (lum - 0.78) / 0.14;
        const sat = mx - mn; k *= sat <= 0.07 ? 1 : sat >= 0.15 ? 0 : (0.15 - sat) / 0.08;
        k = k * k * (3 - 2 * k);
        for (let c = 0; c < 3; c++) { const v = Math.pow(px[c], 1.5); out[i + c] = 255 * (v + (1 - v) * k); }
        out[i + 3] = 255;
      }
    }
    trim(out, w, h);
    return out;
  }
  // Wipe slivers of table left along the page edges. Marches inwards from each edge over pale, weakly
  // coloured pixels only, so ink and stamps that touch the edge are never erased.
  function trim(o, w, h) {
    const M = Math.round(Math.min(w, h) * 0.022);
    const march = (p0, step) => {
      let white = 0;
      for (let k = 0, p = p0; k < M && white < 5; k++, p += step) {
        const r = o[p], g = o[p + 1], b = o[p + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mn > 247) { white++; continue; }
        if (mx < 120 || mx - mn > 80) break;
        white = 0; o[p] = o[p + 1] = o[p + 2] = 255;
      }
    };
    for (let y = 0; y < h; y++) { march(y * w * 4, 4); march((y * w + w - 1) * 4, -4); }
    for (let x = 0; x < w; x++) { march(x * 4, w * 4); march(((h - 1) * w + x) * 4, -w * 4); }
  }
  function filter(d, w, h, mode) {
    if (mode === 'orig') return d;
    const n = normalize(d, w, h);
    if (mode === 'color') return n;
    const g = toGray(n, w, h);
    const out = new Uint8ClampedArray(d.length);
    if (mode === 'gray') {
      for (let i = 0, j = 0; i < g.length; i++, j += 4) { out[j] = out[j + 1] = out[j + 2] = g[i]; out[j + 3] = 255; }
      return out;
    }
    // bw: Bradley adaptive threshold
    const S = Math.max(8, Math.round(Math.max(w, h) / 14)), r = S >> 1, T = 0.18;
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    for (let y = 0; y < h; y++) {
      const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1);
        const sum = I[yb * (w + 1) + xb] - I[ya * (w + 1) + xb] - I[yb * (w + 1) + xa] + I[ya * (w + 1) + xa];
        const mean = sum / ((xb - xa) * (yb - ya)), v = g[y * w + x];
        const o = (y * w + x) * 4;
        out[o] = out[o + 1] = out[o + 2] = (v < mean * (1 - T) && v < 200) ? 0 : 255; out[o + 3] = 255;
      }
    }
    return out;
  }
  // Guess how many clockwise quarter-turns make the text upright. d: RGBA of the flattened page.
  function orient(d, w, h) {
    const s = Math.min(1, 900 / Math.max(w, h)), W = Math.max(8, Math.round(w * s)), H = Math.max(8, Math.round(h * s));
    const sm = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (Math.min(h - 1, Math.floor(y / s)) * w + Math.min(w - 1, Math.floor(x / s))) * 4, o = (y * W + x) * 4;
      sm[o] = d[i]; sm[o + 1] = d[i + 1]; sm[o + 2] = d[i + 2]; sm[o + 3] = 255;
    }
    const bw = filter(sm, W, H, 'bw');
    // ink mask, ignoring a 4% margin where page edges and shadows live
    const mx = Math.round(W * 0.04), my = Math.round(H * 0.04);
    const ink = (x, y) => x >= mx && y >= my && x < W - mx && y < H - my && bw[(y * W + x) * 4] === 0 ? 1 : 0;
    const wig = p => {
      // spread of the lightly smoothed profile: text lines make the profile across them swing between ink and gaps
      const n = p.length; if (n < 8) return 0;
      const q = new Float64Array(n);
      for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = -1; k <= 1; k++) if (i + k >= 0 && i + k < n) { s += p[i + k]; c++; } q[i] = s / c; }
      let lo = 0, hi = n - 1; while (lo < n && !q[lo]) lo++; while (hi > lo && !q[hi]) hi--;
      if (hi - lo < 8) return 0;
      let m = 0; for (let i = lo; i <= hi; i++) m += q[i]; m /= hi - lo + 1;
      let v = 0; for (let i = lo; i <= hi; i++) v += (q[i] - m) ** 2; v /= hi - lo + 1;
      return Math.sqrt(v) / (m || 1);
    };
    const T = 3;
    // 1) are text lines horizontal or vertical? vote over tiles so stamps and borders don't dominate
    let vr = 0, vc = 0;
    for (let ty = 0; ty < T; ty++) for (let tx = 0; tx < T; tx++) {
      const x0 = Math.floor(tx * W / T), x1 = Math.floor((tx + 1) * W / T), y0 = Math.floor(ty * H / T), y1 = Math.floor((ty + 1) * H / T);
      const rows = new Float64Array(y1 - y0), cols = new Float64Array(x1 - x0); let n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (ink(x, y)) { rows[y - y0]++; cols[x - x0]++; n++; }
      if (n < (x1 - x0) * (y1 - y0) * 0.01) continue;
      const r = wig(rows), c = wig(cols);
      if (r > c * 1.2) vr += n; else if (c > r * 1.2) vc += n;
    }
    if (!vr && !vc) return 0;
    const vertical = vc > vr;
    // 2) upright or upside down? Vietnamese/Latin text carries more marks above the x-height band than below
    const RW = vertical ? H : W, RH = vertical ? W : H;
    const at = vertical ? (x, y) => ink(y, H - 1 - x) : ink;
    let up = 0, down = 0;
    for (let tx = 0; tx < T; tx++) {
      const x0 = Math.floor(tx * RW / T), x1 = Math.floor((tx + 1) * RW / T);
      const pr = new Float64Array(RH);
      for (let y = 0; y < RH; y++) for (let x = x0; x < x1; x++) pr[y] += at(x, y);
      const sorted = Array.from(pr).filter(v => v > 0).sort((p, q) => p - q);
      if (sorted.length < 10) continue;
      const ref = sorted[Math.floor(sorted.length * 0.9)], th = ref * 0.06;
      let y = 0;
      while (y < RH) {
        if (pr[y] < th) { y++; continue; }
        let e = y; while (e < RH && pr[e] >= th) e++;
        if (e - y >= 5 && e - y < RH / 10) {
          let bm = 0; for (let k = y; k < e; k++) bm = Math.max(bm, pr[k]);
          let t = y, bb = e - 1;
          while (pr[t] < bm * 0.5) t++;
          while (pr[bb] < bm * 0.5) bb--;
          for (let k = y; k < t; k++) up += pr[k];
          for (let k = bb + 1; k < e; k++) down += pr[k];
        }
        y = e;
      }
    }
    let flip = 0;
    if (down > up * 1.1) flip = 2;
    return ((vertical ? 1 : 0) + flip) % 4;
  }
  // Pack an RGBA black/white page to 1 bit per pixel (1 = white), rows padded to bytes
  function pack1(d, w, h) {
    const rb = (w + 7) >> 3, out = new Uint8Array(rb * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] > 127) out[y * rb + (x >> 3)] |= 128 >> (x & 7);
    return out;
  }
  // Minimal PDF, one image per page. pages: [{jpeg|bits:Uint8Array, w, h}] (bits = zlib-deflated pack1), size: 'a4'|'fit'
  function pdf(pages, size) {
    const enc = new TextEncoder(), parts = [], offs = []; let off = 0;
    const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); off += b.length; };
    const f = v => (Math.round(v * 100) / 100).toString();
    const n = pages.length, N = 2 + 3 * n;
    push('%PDF-1.4\n%âãÏÓ\n');
    offs[1] = off; push('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
    offs[2] = off; push(`2 0 obj\n<</Type/Pages/Count ${n}/Kids[${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}]>>\nendobj\n`);
    pages.forEach((p, i) => {
      const id = 3 + 3 * i, land = p.w > p.h;
      let PW = land ? 841.89 : 595.28, PH = land ? 595.28 : 841.89, dw, dh, x, y;
      if (size === 'a4') {
        const s = Math.min(PW / p.w, PH / p.h); dw = p.w * s; dh = p.h * s; x = (PW - dw) / 2; y = (PH - dh) / 2;
      } else {
        const s = 841.89 / Math.max(p.w, p.h); PW = dw = p.w * s; PH = dh = p.h * s; x = y = 0;
      }
      offs[id] = off;
      push(`${id} 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(PW)} ${f(PH)}]/Resources<</XObject<</Im0 ${id + 2} 0 R>>>>/Contents ${id + 1} 0 R>>\nendobj\n`);
      const cs = `q ${f(dw)} 0 0 ${f(dh)} ${f(x)} ${f(y)} cm /Im0 Do Q`;
      offs[id + 1] = off; push(`${id + 1} 0 obj\n<</Length ${cs.length}>>\nstream\n${cs}\nendstream\nendobj\n`);
      offs[id + 2] = off;
      const body = p.bits || p.jpeg, kind = p.bits ? '/ColorSpace/DeviceGray/BitsPerComponent 1/Filter/FlateDecode' : '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode';
      push(`${id + 2} 0 obj\n<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}${kind}/Length ${body.length}>>\nstream\n`);
      push(body); push('\nendstream\nendobj\n');
    });
    const sx = off;
    push(`xref\n0 ${N + 1}\n0000000000 65535 f \n`);
    for (let i = 1; i <= N; i++) push(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<</Size ${N + 1}/Root 1 0 R>>\nstartxref\n${sx}\n%%EOF\n`);
    return parts;
  }
  function rotate(d, w, h, r) {
    r = ((r % 4) + 4) % 4;
    if (!r) return { d, w, h };
    const a = new Uint32Array(d.buffer, d.byteOffset, w * h), o = new Uint32Array(w * h), W = r % 2 ? h : w, H = r % 2 ? w : h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = r === 1 ? h - 1 - y : r === 2 ? w - 1 - x : y, Y = r === 1 ? x : r === 2 ? h - 1 - y : w - 1 - x;
      o[Y * W + X] = a[y * w + x];
    }
    return { d: new Uint8ClampedArray(o.buffer), w: W, h: H };
  }
  // ---- jobs, run in worker.js (or on the page itself when workers are unavailable) ----
  let S = null; // the page whose pixels are loaded: {id, d, w, h, sd, sw, sh}
  const flat = (d, w, h, quad, cap) => {
    const q = quad.map(p => [p[0] * w, p[1] * h]), [ow, oh] = outSize(q, cap);
    return { d: warp(d, w, h, q, ow, oh), w: ow, h: oh };
  };
  const jobs = {
    detect: m => ({ quad: detect(m.d, m.w, m.h) }),
    load: m => { S = m; return {}; },
    process(m) {
      if (!S || S.id !== m.id) throw new Error('not loaded');
      let quad = m.quad, found = true;
      if (m.det) { quad = detect(m.det.d, m.det.w, m.det.h); found = !!quad; quad = quad || m.quad || [[0, 0], [1, 0], [1, 1], [0, 1]]; }
      const f = flat(S.d, S.w, S.h, quad, m.cap);
      let out = null, rot = m.rot;
      if (rot == null) { out = filter(f.d, f.w, f.h, 'color'); rot = orient(out, f.w, f.h); }
      if (!out || m.filter !== 'color') out = filter(f.d, f.w, f.h, m.filter);
      return Object.assign({ quad, found, rot }, rotate(out, f.w, f.h, rot));
    },
    preview(m) {
      if (!S || S.id !== m.id) throw new Error('not loaded');
      const f = flat(S.sd, S.sw, S.sh, m.quad, m.cap);
      return rotate(filter(f.d, f.w, f.h, m.filter), f.w, f.h, m.rot);
    }
  };
  return { detect, warp, outSize, filter, pdf, pack1, orient, rotate, jobs };
})();
if (typeof module !== 'undefined') module.exports = Core;
