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
  // ---- document finder ----
  // Grey closing (max then min): wipes text, table rules and thin joints so only large areas keep their edges
  function closing(src, w, h, r) {
    // running max/min in constant time per pixel (van Herk)
    const K = 2 * r + 1, line = (a, o, p, st, n, max, g, b) => {
      const m = n + 2 * r, none = max ? -1e9 : 1e9, at = i => { const t = i - r; return t < 0 || t >= n ? none : a[p + t * st]; };
      if (max) { for (let i = 0; i < m; i++) { const v = at(i); g[i] = i % K === 0 || g[i - 1] < v ? v : g[i - 1]; } for (let i = m - 1; i >= 0; i--) { const v = at(i); b[i] = i % K === K - 1 || i === m - 1 || b[i + 1] < v ? v : b[i + 1]; } for (let i = 0; i < n; i++) o[p + i * st] = g[i + 2 * r] > b[i] ? g[i + 2 * r] : b[i]; }
      else { for (let i = 0; i < m; i++) { const v = at(i); g[i] = i % K === 0 || g[i - 1] > v ? v : g[i - 1]; } for (let i = m - 1; i >= 0; i--) { const v = at(i); b[i] = i % K === K - 1 || i === m - 1 || b[i + 1] > v ? v : b[i + 1]; } for (let i = 0; i < n; i++) o[p + i * st] = g[i + 2 * r] < b[i] ? g[i + 2 * r] : b[i]; }
    };
    const g = new Float32Array(Math.max(w, h) + 2 * r), b = new Float32Array(Math.max(w, h) + 2 * r);
    const pass = (a, max) => { const t = new Float32Array(w * h), o = new Float32Array(w * h); for (let y = 0; y < h; y++) line(a, t, y * w, 1, w, max, g, b); for (let x = 0; x < w; x++) line(t, o, x, w, h, max, g, b); return o; };
    return pass(pass(src, true), false);
  }
  // Colour gradient: per pixel, the strongest channel wins
  function grad(chs, w, h) {
    const N = w * h, m = new Float32Array(N); m.gx = new Float32Array(N); m.gy = new Float32Array(N);
    for (const c of chs) { const g = sobel(c, w, h); for (let i = 0; i < N; i++) if (g[i] > m[i]) { m[i] = g[i]; m.gx[i] = g.gx[i]; m.gy[i] = g.gy[i]; } }
    m.norm = Math.max(14, 4 * percentile(m, 0.5));
    return m;
  }
  const TH = 180;
  function lines(m, w, h, max) {
    const D = Math.ceil(Math.hypot(w, h)), R = 2 * D + 1, H = new Float32Array(TH * R), t0 = m.norm * 0.45;
    const C = [], S = []; for (let t = 0; t < TH; t++) { C.push(Math.cos(t * Math.PI / TH)); S.push(Math.sin(t * Math.PI / TH)); }
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, v = m[i]; if (v < t0) continue;
      let a = Math.round(Math.atan2(m.gy[i], m.gx[i]) * TH / Math.PI); const wt = Math.min(1, v / m.norm);
      for (let k = -2; k <= 2; k++) { const t = ((a + k) % TH + TH) % TH; H[t * R + Math.round(x * C[t] + y * S[t]) + D] += wt; }
    }
    const out = [], minV = Math.min(w, h) * 0.12;
    for (let n = 0; n < max; n++) {
      let bi = -1, bv = minV;
      for (let i = 1; i < H.length - 1; i++) { const v = H[i] + 0.5 * (H[i - 1] + H[i + 1]); if (v > bv) { bv = v; bi = i; } }
      if (bi < 0) break;
      const t = Math.floor(bi / R), r = bi - t * R - D; out.push({ c: C[t], s: S[t], r, t, v: bv });
      for (let k = -4; k <= 4; k++) { let tt = t + k, rr = r; if (tt < 0) { tt += TH; rr = -r; } else if (tt >= TH) { tt -= TH; rr = -r; } for (let q = -6; q <= 6; q++) { const j = rr + q + D; if (j >= 0 && j < R) H[tt * R + j] = 0; } }
    }
    return out;
  }
  function cross(A, B) { const d = A.c * B.s - A.s * B.c; return Math.abs(d) < 0.2 ? null : [(A.r * B.s - B.r * A.s) / d, (A.c * B.r - B.c * A.r) / d]; }
  // How much of segment a-b lies on an edge that runs along it (0..1)
  function along(ms, w, h, a, b, n, t0, t1) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L; let s = 0, c = 0;
    for (let i = 0; i <= n; i++) {
      const t = t0 + (t1 - t0) * i / n, X = a[0] + dx * t, Y = a[1] + dy * t; let best = 0, seen = false;
      for (let k = -2; k <= 2; k++) {
        const x = Math.round(X + nx * k), y = Math.round(Y + ny * k); if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        seen = true; const j = y * w + x; for (const m of ms) { const v = Math.abs(m.gx[j] * nx + m.gy[j] * ny) / m.norm; if (v > best) best = v; }
      }
      if (seen) { s += Math.min(1, best); c++; }
    }
    return c ? s / c : -1;
  }
  const W1 = 0.35, W2 = 0.15, W3 = 0.15, W4 = 0.35; // tuned on 240 test photos, checked on 300 others
  function analyse(q, F, w, h, N) {
    const { ms, col } = F, af = area(q) / N; if (af < 0.05) return 0;
    const cen = [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
    // typical paper colour: median over a grid inside
    const G = [[], [], []];
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) { const u = i / 8, v = j / 8; const x = Math.round((1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0])), y = Math.round((1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1])); if (x < 0 || y < 0 || x >= w || y >= h) continue; for (let c = 0; c < 3; c++) G[c].push(col[c][y * w + x]); }
    if (G[0].length < 20) return 0;
    const P = G.map(g => g.sort((a, b) => a - b)[g.length >> 1]);
    let sum = 0, mn = 1, colS = 0; const E = [];
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; let nx = -dy / L, ny = dx / L;
      if ((cen[0] - a[0]) * nx + (cen[1] - a[1]) * ny < 0) { nx = -nx; ny = -ny; } // inwards
      const e = along(ms, w, h, a, b, 40, 0.04, 0.96); if (e < 0) return 0;
      let di = 0, dq = 0, step = 0, n = 0;
      for (let k = 1; k < 16; k++) {
        const t = k / 16, X = a[0] + dx * t, Y = a[1] + dy * t, xi = Math.round(X + nx * 5), yi = Math.round(Y + ny * 5), xo = Math.round(X - nx * 5), yo = Math.round(Y - ny * 5);
        if (xi < 0 || yi < 0 || xi >= w || yi >= h || xo < 0 || yo < 0 || xo >= w || yo >= h) continue;
        let A = 0, B = 0, S = 0; for (let c = 0; c < 3; c++) { const I = col[c][yi * w + xi], O = col[c][yo * w + xo]; A += (I - P[c]) ** 2; B += (O - P[c]) ** 2; S += (I - O) ** 2; }
        di += Math.sqrt(A); dq += Math.sqrt(B); step += Math.min(1, Math.sqrt(S) / 14); n++;
      }
      const cs = n ? (1 - W3) * step / n + W3 * Math.max(0, Math.min(1, 0.5 + (dq - di) / n / 40)) : 0.5;
      colS += cs / 4;
      const side = 0.75 * e + 0.25 * cs; sum += side / 4; if (side < mn) mn = side;
      const px = 24 / L; E.push(along(ms, w, h, a, b, 8, -px, -px * 0.25), along(ms, w, h, a, b, 8, 1 + px * 0.25, 1 + px)); // does the edge run on past the corner?
    }
    if (mn < 0.3) return 0;
    let sc = (0.4 * sum + 0.6 * mn) * (0.65 + 0.35 * colS) * Math.pow(Math.min(1, af / 0.9), W4);
    // Real corners end the paper. If both neighbours of a side carry on past it, that side is a line printed
    // on the page (letterhead band, frame, table) or a joint in the floor, not the edge of the sheet.
    let run = 0, all = 0; for (let i = 0; i < 4; i++) { const u = Math.max(0, E[((i + 3) % 4) * 2 + 1]), v = Math.max(0, E[((i + 1) % 4) * 2]); run = Math.max(run, Math.min(u, v)); all += (u + v) / 8; }
    sc *= (1 - W1 * run) * (1 - W2 * all);
    if (af > 0.97) sc *= 0.5;
    return sc;
  }
  function features(d, w, h) {
    const N = w * h, Y = toGray(d, w, h), Cb = new Float32Array(N), Cr = new Float32Array(N), sat = new Float32Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) { const r = d[j], g = d[j + 1], b = d[j + 2]; Cb[i] = 128 + 1.6 * (b - Y[i]); Cr[i] = 128 + 1.6 * (r - Y[i]); sat[i] = Math.min(255, 3 * (Math.max(r, g, b) - Math.min(r, g, b))); }
    const bl = c => boxBlur(boxBlur(c, w, h, 1), w, h, 1), y1 = bl(Y), cb = bl(boxBlur(Cb, w, h, 1)), cr = bl(boxBlur(Cr, w, h, 1)), y2 = closing(y1, w, h, 4);
    return { y1, sat: bl(sat), ms: [grad([y1, cb, cr], w, h), grad([y2, cb, cr], w, h)], col: [boxBlur(y2, w, h, 1), cb, cr] };
  }
  // Returns the four corners, normalized [[x,y]x4] (TL,TR,BR,BL), or null. fast: for the live camera view
  function detect(d, w, h, fast) {
    const N = w * h, F = features(d, w, h), cand = [];
    // 1) quads built from long straight edges
    const L = lines(F.ms[1], w, h, fast ? 12 : 18); for (const l of lines(F.ms[0], w, h, fast ? 6 : 14)) if (!L.some(k => Math.min(Math.abs(k.t - l.t), TH - Math.abs(k.t - l.t)) < 4 && Math.abs(Math.abs(k.r) - Math.abs(l.r)) < 5)) L.push(l);
    const pairs = [], ang = (a, b) => { const x = Math.abs(a.t - b.t); return Math.min(x, TH - x); };
    const cx = w / 2, cy = h / 2, sd = l => l.c * cx + l.s * cy - l.r;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      if (ang(L[i], L[j]) > 24) continue;
      const flip = L[i].c * L[j].c + L[i].s * L[j].s < 0 ? -1 : 1, gap = Math.abs(sd(L[i]) - flip * sd(L[j])); if (gap < Math.min(w, h) * 0.2) continue;
      pairs.push([L[i], L[j], L[i].v + L[j].v]);
    }
    pairs.sort((a, b) => b[2] - a[2]); pairs.length = Math.min(pairs.length, fast ? 40 : 90);
    const quick = [], box = (p) => p[0] > -w * 0.04 && p[1] > -h * 0.04 && p[0] < w * 1.04 && p[1] < h * 1.04;
    for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
      const [a, b] = pairs[i], [c, e] = pairs[j]; if (ang(a, c) < 45 || ang(b, e) < 45) continue;
      const p1 = cross(a, c), p2 = cross(c, b), p3 = cross(b, e), p4 = cross(e, a); if (!p1 || !p2 || !p3 || !p4 || ![p1, p2, p3, p4].every(box)) continue;
      const q = order([p1, p2, p3, p4]); if (!sane(q) || area(q) < N * 0.06) continue;
      let mn = 1, sm = 0; for (let k = 0; k < 4; k++) { const v = along(F.ms, w, h, q[k], q[(k + 1) % 4], 14, 0.06, 0.94); if (v < mn) mn = v; sm += v; }
      if (mn > 0.25) quick.push([(0.15 * sm + 0.4 * mn) * Math.pow(area(q) / N, 0.35), q]);
    }
    quick.sort((a, b) => b[0] - a[0]); for (const k of quick.slice(0, fast ? 25 : 70)) cand.push(k[1]);
    // 2) quads around areas of one brightness or colour
    if (!fast || cand.length < 3) for (const g of [F.y1, F.sat]) cand.push(...regions(g, w, h));
    let best = null, bs = 0;
    for (const q0 of cand) {
      for (const q of [q0, refine(F.ms[0], w, h, q0, 4)]) { const s = analyse(q, F, w, h, N); if (s > bs) { bs = s; best = q; } }
    }
    if (!best || bs < (fast ? 0.44 : 0.41)) return null; // empty tables score up to 0.42, real pages from 0.45
    best = refine(F.ms[0], w, h, best, 3);
    const mx = best.reduce((s, p) => s + p[0], 0) / 4, my = best.reduce((s, p) => s + p[1], 0) / 4;
    best = best.map(([x, y]) => { const dx = mx - x, dy = my - y, l = Math.hypot(dx, dy) || 1; return [x + dx / l * 1.2, y + dy / l * 1.2]; });
    return best.map(([x, y]) => [Math.max(0, Math.min(1, x / w)), Math.max(0, Math.min(1, y / h))]);
  }
  function regions(g, w, h) {
    const N = w * h, mag = sobel(g, w, h), hulls = [], minA = N * 0.05, t = otsu(g), out4 = [];
    for (const pol of [1, 0]) {
      let m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = (g[i] > t) === !!pol ? 1 : 0;
      hulls.push(...topComps(morph(morph(m, w, h, 2, false), w, h, 2, true), w, h, 2, minA));
    }
    const med = Math.max(1.5, percentile(mag, 0.5));
    for (const thr of [3 * med, 6 * med, 12 * med, percentile(mag, 0.9)]) {
      let e = new Uint8Array(N); for (let i = 0; i < N; i++) e[i] = mag[i] > thr ? 1 : 0;
      e = morph(e, w, h, 1, true);
      const out = new Uint8Array(N), st = new Int32Array(N); let sp = 0;
      const seed = i => { if (!e[i] && !out[i]) { out[i] = 1; st[sp++] = i; } };
      for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
      while (sp) { const q = st[--sp], x = q % w; if (x > 0) seed(q - 1); if (x < w - 1) seed(q + 1); if (q >= w) seed(q - w); if (q < N - w) seed(q + w); }
      const ins = new Uint8Array(N); for (let i = 0; i < N; i++) ins[i] = out[i] ? 0 : 1;
      hulls.push(...topComps(morph(ins, w, h, 3, false), w, h, 3, minA));
    }
    for (const hp of hulls) for (const mode of [reduce4, wrap4]) {
      const r = mode(hp); if (!r) continue;
      let q = order(r); if (!sane(q) || area(q) > area(hp) * 1.25) continue;
      q = refine(mag, w, h, q, 10); if (area(q) / N < 0.05 || q.some(p => p[0] < -w * 0.06 || p[1] < -h * 0.06 || p[0] > w * 1.06 || p[1] > h * 1.06)) continue;
      out4.push(q);
    }
    return out4;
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
  const ID1 = 85.6 / 53.98; // bank and identity cards all share this shape
  function outSize(q, cap, card) {
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let ow = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), oh = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
    // a sheet within 7% of the A-series ratio is taken as A4/A5, so pages come out undistorted and fill the PDF page
    const r = Math.max(ow, oh) / Math.min(ow, oh);
    if (card && Math.abs(r / ID1 - 1) < 0.2) { if (ow > oh) oh = ow / ID1; else ow = oh / ID1; }
    else if (Math.abs(r / Math.SQRT2 - 1) < 0.07) { if (ow > oh) oh = ow / Math.SQRT2; else ow = oh / Math.SQRT2; }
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
  // ---- colour modes ----
  // Principle: never push paper to white by force (that wipes pale print). Measure how dark ink really is in each
  // part of the page and deepen it; paper turns white because the lighting has been divided out.
  function shrink(d, w, h, k) { // area average, 3 float channels
    const W = Math.ceil(w / k), H = Math.ceil(h / k), o = [0, 1, 2].map(() => new Float32Array(W * H)), n = new Float32Array(W * H);
    for (let y = 0; y < h; y++) { const Y = (y / k | 0) * W; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, j = Y + (x / k | 0); o[0][j] += d[i]; o[1][j] += d[i + 1]; o[2][j] += d[i + 2]; n[j]++; } }
    for (const c of o) for (let j = 0; j < n.length; j++) c[j] /= n[j];
    return { c: o, W, H };
  }
  // Light falling on the paper, per pixel of a small copy: closing removes ink, then large dark or coloured
  // patches (letterheads, photos) are recognised and bridged so that they keep their colour
  function lighting(d, w, h) {
    const k = Math.max(1, Math.round(Math.max(w, h) / 520)), { c, W, H } = shrink(d, w, h, k), N = W * H, r = Math.max(4, Math.round(Math.max(W, H) / 75));
    const B = c.map(a => closing(boxBlur(a, W, H, 1), W, H, r)), L = new Float32Array(N); for (let i = 0; i < N; i++) L[i] = 0.3 * B[0][i] + 0.59 * B[1][i] + 0.11 * B[2][i];
    const med = a => { const v = Float32Array.from(a).sort(); return v[v.length >> 1]; }, hi = percentile(L, 0.6), bright = [[], [], []];
    for (let i = 0; i < N; i += 3) if (L[i] > hi * 0.75) for (let q = 0; q < 3; q++) bright[q].push(B[q][i] / L[i]);
    const tone = bright.map(b => b.length ? med(b) : 1);
    // level of the surrounding paper, on a coarse grid
    const s = 8, gw = Math.ceil(W / s), gh = Math.ceil(H / s), g = new Float32Array(gw * gh); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const j = (y / s | 0) * gw + (x / s | 0); if (L[y * W + x] > g[j]) g[j] = L[y * W + x]; }
    const pass = 5, m1 = new Float32Array(gw * gh); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let v = 0; for (let j = Math.max(0, y - pass); j <= Math.min(gh - 1, y + pass); j++) for (let i = Math.max(0, x - pass); i <= Math.min(gw - 1, x + pass); i++) v = Math.max(v, g[j * gw + i]); m1[y * gw + x] = v; }
    const odd = hi < 235 ? 0.13 : hi > 250 ? 0.32 : 0.13 + (hi - 235) / 15 * 0.19; // burnt-out pages lose their true tint, so judge colour less strictly
    const ref = boxBlur(m1, gw, gh, 2), bad = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, l = Math.max(1, L[i]); let dc = 0; for (let q = 0; q < 3; q++) dc = Math.max(dc, Math.abs(B[q][i] / l - tone[q])); if (l < ref[(y / s | 0) * gw + (x / s | 0)] * 0.33 || dc > odd) bad[i] = 1; }
    const near = morph(Uint8Array.from(bad), W, H, 2, true), good = new Float32Array(N); for (let i = 0; i < N; i++) good[i] = near[i] ? 0 : 1;
    if (near.some(v => v)) { // fill from the paper around, wider and wider
      const cur = B.map((b, q) => b.map((v, i) => v * good[i])); let wt = good.slice(), F = cur, left = true;
      for (let rr = 6; rr <= 200 && left; rr *= 2) { const nw = boxBlur(boxBlur(good, W, H, rr), W, H, rr), nf = cur.map(a => boxBlur(boxBlur(a, W, H, rr), W, H, rr)); left = false; for (let i = 0; i < N; i++) if (near[i]) { if (nw[i] > 0.04) { for (let q = 0; q < 3; q++) B[q][i] = nf[q][i] / nw[i]; near[i] = 0; } else left = true; } }
      if (left) for (let i = 0; i < N; i++) if (near[i]) for (let q = 0; q < 3; q++) B[q][i] = hi * tone[q];
    }
    return { B: B.map(a => boxBlur(boxBlur(a, W, H, 2), W, H, 2)), W, H, k };
  }
  const lerp = (a, W, H, k, w) => { // returns a row reader for a small map
    const X0 = new Int32Array(w), FX = new Float32Array(w); for (let x = 0; x < w; x++) { const u = Math.max(0, Math.min(W - 1.001, (x + 0.5) / k - 0.5)); X0[x] = u | 0; FX[x] = u - X0[x]; }
    return (y, out) => { const v = Math.max(0, Math.min(H - 1.001, (y + 0.5) / k - 0.5)), y0 = v | 0, fy = v - y0, p = y0 * W, q = Math.min(H - 1, y0 + 1) * W; for (let x = 0; x < w; x++) { const i = X0[x], j = Math.min(W - 1, i + 1), t = a[p + i] + (a[p + j] - a[p + i]) * FX[x], b = a[q + i] + (a[q + j] - a[q + i]) * FX[x]; out[x] = t + (b - t) * fy; } };
  };
  function filter(d, w, h, mode, ink, exact) { // exact: the frame was set by hand, leave its edges alone
    if (mode === 'orig') return d;
    const N = w * h, { B, W, H, k } = lighting(d, w, h), rd = B.map(b => lerp(b, W, H, k, w)), row = [0, 1, 2].map(() => new Float32Array(w));
    const out = new Uint8ClampedArray(N * 4), push = Math.pow(2, (ink || 0) * 0.4);
    if (mode === 'light') { // natural look: even light, paper almost white, tones kept
      const lut = new Uint8ClampedArray(1101); for (let i = 0; i <= 1100; i++) { const v = i / 1000; lut[i] = 255 * Math.min(1, Math.pow(Math.min(1, v * 0.985), 1.12 * push)); }
      for (let y = 0; y < h; y++) { for (let q = 0; q < 3; q++) rd[q](y, row[q]); for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; for (let q = 0; q < 3; q++) out[i + q] = lut[Math.min(1100, d[i + q] / Math.max(12, row[q][x]) * 1000 | 0)]; out[i + 3] = 255; } }
      if (!exact) trim(out, w, h); return out;
    }
    // ink depth per channel, 0 = paper
    const D = [0, 1, 2].map(() => new Float32Array(N)), S = new Float32Array(N);
    for (let y = 0; y < h; y++) {
      for (let q = 0; q < 3; q++) rd[q](y, row[q]);
      for (let x = 0, i = y * w; x < w; x++, i++) { const a = 1 - d[i * 4] / Math.max(12, row[0][x]), b = 1 - d[i * 4 + 1] / Math.max(12, row[1][x]), c = 1 - d[i * 4 + 2] / Math.max(12, row[2][x]); D[0][i] = a; D[1][i] = b; D[2][i] = c; S[i] = 0.5 * (0.3 * a + 0.59 * b + 0.11 * c) + 0.5 * Math.max(a, b, c); }
    }
    // camera noise, from paper pixels
    const hs = new Uint32Array(400); let cnt = 0; for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) { const i = y * w + x; if (S[i] < 0.12 && S[i - 2] < 0.12 && S[i + 2] < 0.12) { hs[Math.min(399, Math.abs(S[i] - 0.5 * (S[i - 2] + S[i + 2])) * 2000 | 0)]++; cnt++; } }
    let acc = 0, nz = 0; for (; nz < 399; nz++) { acc += hs[nz]; if (acc * 2 >= cnt) break; } const sig = Math.max(0.004, nz / 2000 * 1.21);
    if (sig > 0.026) { // dim light: average the colour grain away first
      const m = Math.min(0.8, 0.5 + (sig - 0.026) * 20); for (let q = 0; q < 3; q++) { const z = boxBlur(D[q], w, h, 1), a = D[q]; for (let i = 0; i < N; i++) a[i] += m * (z[i] - a[i]); }
      for (let i = 0; i < N; i++) S[i] = 0.5 * (0.3 * D[0][i] + 0.59 * D[1][i] + 0.11 * D[2][i]) + 0.5 * Math.max(D[0][i], D[1][i], D[2][i]);
    }
    // crisper strokes
    const sharp = sig < 0.012 ? 0.9 : sig < 0.026 ? 0.6 : 0.3, rad = Math.max(1, Math.round(Math.max(w, h) / 1500)), bl = boxBlur(S, w, h, rad);
    for (let i = 0; i < N; i++) { const e = sharp * (S[i] - bl[i]); S[i] += e; D[0][i] += e; D[1][i] += e; D[2][i] += e; }
    // broad patches (highlighter, table headers, pictures) as opposed to strokes: opening at small scale
    const sm = new Float32Array(W * H), sn = new Float32Array(W * H); for (let y = 0; y < h; y++) { const Y = (y / k | 0) * W; for (let x = 0, i = y * w; x < w; x++, i++) { const j = Y + (x / k | 0); sm[j] += S[i]; sn[j]++; } }
    for (let j = 0; j < sm.length; j++) sm[j] = -Math.max(0, sm[j] / sn[j]);
    const fill = boxBlur(closing(sm, W, H, Math.max(3, Math.round(Math.max(W, H) / 110))), W, H, 1); for (let j = 0; j < fill.length; j++) fill[j] = -fill[j];
    const rf = lerp(fill, W, H, k, w), P = new Float32Array(w);
    // how dark is ink around here? 96th percentile of ink pixels per cell, spread to neighbouring cells
    const cs = Math.max(12, Math.round(Math.max(w, h) / 36)), cw = Math.ceil(w / cs), ch = Math.ceil(h / cs), th = Math.max(0.09, 4.5 * sig), dep = new Float32Array(cw * ch), wide = [0, 0], wt = new Float32Array(cw * ch), hh = new Uint32Array(64);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      hh.fill(0); let n = 0, t = 0; for (let y = cy * cs; y < Math.min(h, cy * cs + cs); y++) for (let x = cx * cs; x < Math.min(w, cx * cs + cs); x++) { t++; const v = S[y * w + x]; if (v > th && bl[y * w + x] > th * 0.4 && fill[Math.min(H - 1, y / k | 0) * W + Math.min(W - 1, x / k | 0)] < v * 0.5) { n++; hh[Math.min(63, v * 64 | 0)]++; wide[0] += bl[y * w + x]; wide[1] += v; } }
      if (n < t * 0.012) continue; let m = 0, b = 63; for (; b > 0; b--) { m += hh[b]; if (m >= n * 0.12) break; } const f = Math.min(1, n / t / 0.05); dep[cy * cw + cx] = (b + 0.5) / 64 * f; wt[cy * cw + cx] = f;
    }
    let sd = 0, sw = 0; for (let i = 0; i < dep.length; i++) { sd += dep[i]; sw += wt[i]; } const page = sw ? sd / sw : 0.8, bd = boxBlur(boxBlur(dep, cw, ch, 1), cw, ch, 1), bw = boxBlur(boxBlur(wt, cw, ch, 1), cw, ch, 1);
    const gain = new Float32Array(cw * ch); for (let i = 0; i < gain.length; i++) gain[i] = Math.max(1, Math.min(4.2, 0.95 / Math.max(0.12, 7 * sig, (bd[i] + 0.12 * page) / (bw[i] + 0.12)))) * push;
    const soft = wide[1] ? wide[0] / wide[1] : 0.8, cut = Math.max(0.40, Math.min(0.52, 0.52 - (soft - 0.72) / 0.16 * 0.12)); // blurred strokes spread, thin ones break: move the black/white point
    const rg = lerp(gain, cw, ch, cs, w), G = new Float32Array(w), tau = Math.min(0.17, Math.max(0.045, 3.2 * sig)) / Math.max(0.7, Math.min(1.4, push)), tb = Math.max(0.02, 2.4 * sig);
    for (let y = 0; y < h; y++) {
      rg(y, G); rf(y, P);
      for (let x = 0, i = y * w; x < w; x++, i++) {
        const o = i * 4, s = S[i], p = Math.max(0, P[x]); out[o + 3] = 255; if (s <= 0) { out[o] = out[o + 1] = out[o + 2] = mode === 'bw' ? 255 : 253; continue; }
        const m0 = bl[i], calm = (s < tau ? s / tau : 1) * (m0 < tb ? Math.max(0, m0 / tb) ** 2 : 1); // grain and show-through fade out smoothly
        if (mode === 'bw') { // on a pale patch, judge ink against the patch; a dark patch stays solid
          const t = p <= 0.45 ? 1 : p >= 0.65 ? 0 : (0.65 - p) / 0.2, q = t * (s - p) / (1 - p) + (1 - t) * s;
          const v = (1 - q * calm * G[x] - cut) / 0.3; out[o] = out[o + 1] = out[o + 2] = 255 * (v < 0 ? 0 : v > 1 ? 1 : v); continue;
        }
        const st = Math.max(0, 1 - p / s), f = (1 + (G[x] - 1) * st) * calm; // strokes are deepened, patches keep their own shade
        let a = D[0][i] * f, b = D[1][i] * f, c = D[2][i] * f; const m = Math.max(a, b, c); if (m > 0.97) { const z = 0.97 / m; a *= z; b *= z; c *= z; }
        a = 253 * (1 - a); b = 253 * (1 - b); c = 253 * (1 - c); if (mode === 'gray') a = b = c = 0.3 * a + 0.59 * b + 0.11 * c;
        out[o] = a; out[o + 1] = b; out[o + 2] = c;
      }
    }
    if (!exact) trim(out, w, h);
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
  // Sheets are never perfectly flat, so a straight crop can leave a thin wedge of table along an edge.
  // Learn the table colour just outside each side and the paper colour just inside, then paint such wedges
  // with paper colour. Works on the raw flattened page o (from source d with corners q, in pixels).
  function clean(o, ow, oh, d, w, h, q) {
    const K = 48, M = Math.round(Math.min(ow, oh) * 0.045), m0 = Math.min(w, h);
    const pick = (x, y) => { let r = 0, g = 0, b = 0, n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = Math.round(x) + i, Y = Math.round(y) + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = (Y * w + X) * 4; r += d[k]; g += d[k + 1]; b += d[k + 2]; n++; } return n > 12 ? [r / n, g / n, b / n] : null; };
    const med = a => { const v = a.filter(Boolean); if (!v.length) return null; return [0, 1, 2].map(c => v.map(p => p[c]).sort((x, y) => x - y)[v.length >> 1]); };
    const dist = (r, g, b, c) => Math.hypot(r - c[0], g - c[1], b - c[2]);
    const cx = (q[0][0] + q[2][0]) / 2, cy = (q[0][1] + q[2][1]) / 2;
    for (let s = 0; s < 4; s++) {
      const a = q[s], b = q[(s + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; if ((cx - a[0]) * nx + (cy - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
      const at = (t, off) => pick(a[0] + (b[0] - a[0]) * t + nx * off, a[1] + (b[1] - a[1]) * t + ny * off);
      const B = [], P = []; for (let k = 0; k < K; k++) { const t = (k + 0.5) / K; B.push(at(t, -m0 * 0.012) || at(t, -m0 * 0.006)); P.push(med([at(t, m0 * 0.03), at(t, m0 * 0.04), at(t, m0 * 0.05), at(t, m0 * 0.06), at(t, m0 * 0.075)])); }
      const loc = (A, k, r) => med(A.slice(Math.max(0, k - r), k + r + 1));
      const LB = B.map((_, k) => loc(B, k, 3)), LP = P.map((_, k) => loc(P, k, 5));
      const n = s % 2 ? oh : ow, step = [ow, -1, -ow, 1][s] * 4, along = [4, ow * 4, 4, ow * 4][s];
      const base = i => (s === 0 ? i : s === 1 ? i * ow + ow - 1 : s === 2 ? (oh - 1) * ow + i : i * ow) * 4;
      const seg = i => { const k = Math.min(K - 1, Math.floor(i / n * K)); return s < 2 ? k : K - 1 - k; };
      const dep = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const k = seg(i), bc = LB[k], pc = LP[k]; if (!bc || !pc) continue; const gap = dist(bc[0], bc[1], bc[2], pc); if (gap < 14) continue;
        const thr = Math.max(14, gap * 0.55), lum = pc[0] + pc[1] + pc[2]; let miss = 0, last = -1;
        for (let t = 0, p = base(i); t < M && miss < 7; t++, p += step) {
          const l = i > 0 ? p - along : p, r = i < n - 1 ? p + along : p, R = (o[l] + o[p] + o[r]) / 3, G = (o[l + 1] + o[p + 1] + o[r + 1]) / 3, Bl = (o[l + 2] + o[p + 2] + o[r + 2]) / 3;
          const db = dist(R, G, Bl, bc), dp = dist(R, G, Bl, pc);
          if (db < thr && db < dp) { last = t; miss = 0; } else miss++;
        }
        if (last >= 0) { let t = last + 1, p = base(i) + step * t; while (t < last + 9 && t < M && o[p] + o[p + 1] + o[p + 2] < lum - 30) { t++; p += step; } dep[i] = t + 1; }
      }
      const W = Math.max(5, Math.round(n * 0.012)), buf = [];
      for (let i = 0; i < n; i++) {
        buf.length = 0; for (let k = -W; k <= W; k += 2) buf.push(dep[Math.min(n - 1, Math.max(0, i + k))]); buf.sort((x, y) => x - y);
        const t1 = Math.min(M, buf[buf.length >> 1]), pc = LP[seg(i)]; if (!t1 || !pc) continue;
        for (let t = 0, p = base(i); t < t1; t++, p += step) { o[p] = pc[0]; o[p + 1] = pc[1]; o[p + 2] = pc[2]; }
      }
    }
    return o;
  }
  // Cards are printed in colour from edge to edge, so there is no paper to turn white: stretch the tones evenly and keep the colours.
  function tone(d, w, h, ink) {
    const hs = new Uint32Array(256); let n = 0; for (let i = 0; i < d.length; i += 28) { hs[(d[i] * 77 + d[i + 1] * 151 + d[i + 2] * 28) >> 8]++; n++; }
    const at = p => { let a = 0, b = 0; for (; b < 255; b++) { a += hs[b]; if (a >= n * p) break; } return b; };
    const lo = Math.min(40, at(0.01) * 0.6), hi = Math.max(at(0.97), lo + 90), g = Math.min(2.2, 240 / (hi - lo)), k = Math.pow(2, (ink || 0) * 0.35) * 1.04, lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(Math.min(1, Math.max(0, (v - lo) * g / 255)), k);
    const Y = new Float32Array(w * h); for (let i = 0; i < Y.length; i++) Y[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
    const bl = boxBlur(Y, w, h, Math.max(1, Math.round(w / 1100))), out = new Uint8ClampedArray(d.length);
    for (let i = 0; i < Y.length; i++) { let e = Y[i] - bl[i]; e = Math.abs(e) < 3 ? 0 : e * 0.7; for (let q = 0; q < 3; q++) out[i * 4 + q] = lut[Math.max(0, Math.min(255, d[i * 4 + q] + e)) | 0]; out[i * 4 + 3] = 255; }
    return out;
  }
  // the four round corners of a card show the table behind it: paint them white
  function round(d, w, h) {
    if (Math.abs(Math.max(w, h) / Math.min(w, h) / ID1 - 1) > 0.02) return d;
    const r = Math.max(w, h) * 0.0385;
    for (let y = 0; y < r; y++) for (let x = 0; x < r; x++) {
      const a = Math.min(1, Math.max(0, Math.hypot(r - x - 0.5, r - y - 0.5) - r + 0.5)); if (!a) continue;
      for (const i of [y * w + x, y * w + w - 1 - x, (h - 1 - y) * w + x, (h - 1 - y) * w + w - 1 - x]) for (let q = 0; q < 3; q++) d[i * 4 + q] += (255 - d[i * 4 + q]) * a;
    }
    return d;
  }
  // The shape of a card is known: of the frame found in the photo and the one seen live, keep the one closest to it
  function likeCard(t, hint) {
    const odd = q => { const p = q.map(v => [v[0] * t.w, v[1] * t.h]), L = i => Math.hypot(p[(i + 1) % 4][0] - p[i][0], p[(i + 1) % 4][1] - p[i][1]), a = L(0), b = L(1), c = L(2), e = L(3), l = Math.max(a + c, b + e), k = Math.min(a + c, b + e); return Math.abs(Math.log(l / k / ID1)) + Math.abs(Math.log(a / c)) + Math.abs(Math.log(b / e)); };
    const q = detect(t.d, t.w, t.h); return q && hint ? odd(hint) < odd(q) - 0.08 ? hint : q : q || hint;
  }
  const paint = (f, m, mode, ink, exact) => m.card ? (m.whole ? x => x : x => round(x, f.w, f.h))(mode === 'color' ? tone(f.d, f.w, f.h, ink) : filter(f.d, f.w, f.h, mode, ink, true)) : filter(f.d, f.w, f.h, mode, ink, exact);
  // Guess how many clockwise quarter-turns make the text upright. d: RGBA of the flattened page.
  function orient(d, w, h, card) { // card: always read lying down, and only turned over when the text clearly says so
    const s = Math.min(1, 900 / Math.max(w, h)), W = Math.max(8, Math.round(w * s)), H = Math.max(8, Math.round(h * s));
    const sm = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (Math.min(h - 1, Math.floor(y / s)) * w + Math.min(w - 1, Math.floor(x / s))) * 4, o = (y * W + x) * 4;
      sm[o] = d[i]; sm[o + 1] = d[i + 1]; sm[o + 2] = d[i + 2]; sm[o + 3] = 255;
    }
    const bw = filter(sm, W, H, 'bw');
    // ink mask, ignoring a 4% margin where page edges and shadows live
    const mx = Math.round(W * 0.04), my = Math.round(H * 0.04);
    const ink = (x, y) => x >= mx && y >= my && x < W - mx && y < H - my && bw[(y * W + x) * 4] < 110 ? 1 : 0;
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
    if (!vr && !vc && !card) return 0;
    const vertical = card ? h > w : vc > vr;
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
    if (down > up * (card ? 1.6 : 1.1)) flip = 2;
    return ((vertical ? 1 : 0) + flip) % 4;
  }
  // Pack an RGBA black/white page to 1 bit per pixel (1 = white), rows padded to bytes
  function pack1(d, w, h) {
    const rb = (w + 7) >> 3, out = new Uint8Array(rb * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] > 127) out[y * rb + (x >> 3)] |= 128 >> (x & 7);
    return out;
  }
  // Minimal PDF. pages: [{jpeg|bits, w, h}] one picture per page, or [{items: [{jpeg|bits, w, h, x, y, dw, dh}]}] an A4 page with
  // pictures placed in millimetres from the top left. bits = zlib-deflated pack1. size: 'a4'|'fit'
  function pdf(pages, size) {
    const enc = new TextEncoder(), parts = [], offs = []; let off = 0;
    const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); off += b.length; };
    const f = v => (Math.round(v * 100) / 100).toString(), MM = 72 / 25.4;
    const laid = pages.map(p => {
      if (p.items) return { PW: 595.28, PH: 841.89, im: p.items.map(o => ({ o, x: o.x * MM, y: 841.89 - (o.y + o.dh) * MM, dw: o.dw * MM, dh: o.dh * MM })) };
      const land = p.w > p.h; let PW = land ? 841.89 : 595.28, PH = land ? 595.28 : 841.89, dw, dh, x, y;
      if (size === 'a4') { const s = Math.min(PW / p.w, PH / p.h); dw = p.w * s; dh = p.h * s; x = (PW - dw) / 2; y = (PH - dh) / 2; }
      else { const s = 841.89 / Math.max(p.w, p.h); PW = dw = p.w * s; PH = dh = p.h * s; x = y = 0; }
      return { PW, PH, im: [{ o: p, x, y, dw, dh }] };
    });
    let N = 2; for (const l of laid) { l.id = N + 1; N += 2 + l.im.length; }
    push('%PDF-1.4\n%âãÏÓ\n');
    offs[1] = off; push('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
    offs[2] = off; push(`2 0 obj\n<</Type/Pages/Count ${laid.length}/Kids[${laid.map(l => `${l.id} 0 R`).join(' ')}]>>\nendobj\n`);
    for (const { PW, PH, im, id } of laid) {
      offs[id] = off;
      push(`${id} 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(PW)} ${f(PH)}]/Resources<</XObject<<${im.map((_, k) => `/Im${k} ${id + 2 + k} 0 R`).join('')}>>>>/Contents ${id + 1} 0 R>>\nendobj\n`);
      const cs = im.map((m, k) => `q ${f(m.dw)} 0 0 ${f(m.dh)} ${f(m.x)} ${f(m.y)} cm /Im${k} Do Q`).join('\n');
      offs[id + 1] = off; push(`${id + 1} 0 obj\n<</Length ${cs.length}>>\nstream\n${cs}\nendstream\nendobj\n`);
      im.forEach(({ o }, k) => {
        offs[id + 2 + k] = off;
        const body = o.bits || o.jpeg, kind = o.bits ? '/ColorSpace/DeviceGray/BitsPerComponent 1/Filter/FlateDecode' : '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode';
        push(`${id + 2 + k} 0 obj\n<</Type/XObject/Subtype/Image/Width ${o.w}/Height ${o.h}${kind}/Length ${body.length}>>\nstream\n`);
        push(body); push('\nendstream\nendobj\n');
      });
    }
    const sx = off;
    push(`xref\n0 ${N + 1}\n0000000000 65535 f \n`);
    for (let i = 1; i <= N; i++) push(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<</Size ${N + 1}/Root 1 0 R>>\nstartxref\n${sx}\n%%EOF\n`);
    return parts;
  }
  // Where the sides of a card go on an A4 sheet, in millimetres. cards: [{w, h}] one or two; big: enlarged for easy reading
  function sheet(cards, big) {
    const gap = 18, b = cards.map(c => { const k = 85.6 / Math.max(c.w, c.h); return [c.w * k, c.h * k]; }), sum = b.reduce((a, c) => a + c[1], 0);
    const s = big ? Math.min(1.7, 180 / Math.max(...b.map(c => c[0])), (297 - 30 - gap) / Math.max(sum, 108)) : 1, full = Math.max(sum, cards.length < 2 ? sum * 2 : sum) * s + gap;
    let y = Math.max(15, (297 - full) * 0.42); return b.map(([w, h]) => { const o = { x: (210 - w * s) / 2, y, dw: w * s, dh: h * s }; y += h * s + gap; return o; });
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
  const flat = (d, w, h, quad, cap, tidy, card, auto) => {
    let q = quad.map(p => [p[0] * w, p[1] * h]); if (card && auto) { const m = [0, 1].map(k => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4); q = q.map(p => [p[0] + (m[0] - p[0]) * 0.012, p[1] + (m[1] - p[1]) * 0.012]); } // a hair inside the edge: no table, no shadow
    const [ow, oh] = outSize(q, card ? Math.min(cap, 1800) : cap, card), o = warp(d, w, h, q, ow, oh);
    const whole = quad.every(p => (p[0] < 0.004 || p[0] > 0.996) && (p[1] < 0.004 || p[1] > 0.996));
    return { d: tidy && !whole ? clean(o, ow, oh, d, w, h, q) : o, w: ow, h: oh };
  };
  const jobs = {
    detect: m => ({ quad: detect(m.d, m.w, m.h, m.fast) }),
    load: m => { S = m; return {}; },
    process(m) {
      if (!S || S.id !== m.id) throw new Error('not loaded');
      let quad = m.quad, found = true;
      if (m.det) { quad = (m.card ? likeCard(m.det, m.hint) : detect(m.det.d, m.det.w, m.det.h)) || m.hint; found = !!quad; quad = quad || m.quad || [[0, 0], [1, 0], [1, 1], [0, 1]]; }
      const f = flat(S.d, S.w, S.h, quad, m.cap, !m.exact && !m.card, m.card && !m.whole, !m.exact);
      let out = null, rot = m.rot;
      if (rot == null) rot = orient(f.d, f.w, f.h, m.card);
      out = paint(f, m, m.filter, m.ink, m.exact);
      return Object.assign({ quad, found, rot }, rotate(out, f.w, f.h, rot));
    },
    preview(m) {
      if (!S || S.id !== m.id) throw new Error('not loaded');
      const f = flat(S.sd, S.sw, S.sh, m.quad, m.cap, false, m.card && !m.whole);
      return rotate(paint(f, m, m.filter, m.ink, true), f.w, f.h, m.rot);
    },
    looks(m) { // small sample of every colour mode
      if (!S || S.id !== m.id) throw new Error('not loaded');
      const f = flat(S.sd, S.sw, S.sh, m.quad, m.cap, false, m.card && !m.whole); return { list: m.modes.map(k => rotate(paint({ d: f.d.slice(), w: f.w, h: f.h }, m, k, k === 'orig' ? 0 : m.ink), f.w, f.h, m.rot)) };
    }
  };
  return { detect, warp, outSize, filter, pdf, sheet, pack1, orient, rotate, jobs };
})();
if (typeof module !== 'undefined') module.exports = Core;
