// Walking routes on the phone, from a street graph shipped with the page (proto/make-graph.mjs). Nothing leaves the phone.
//   const net = NAV.load(json); const r = net.route([lat, lon], [lat, lon])
//   r = {line: [[lat, lon], ...], names: [street of each segment], m: metres along the streets}
//   NAV.follow(r, me) -> {off, line, m, turn: {m, side, name} | null, ahead: [lat, lon]}   what is left from here
(function (root) {
  const RAD = Math.PI / 180;
  const dist = (a, b) => { const k = Math.cos((a[0] + b[0]) / 2 * RAD); return Math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * k); };
  const bear = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * RAD), b[0] - a[0]) / RAD + 360) % 360;
  // nearest point of segment a-b to p: {q, t, d}
  function project(p, a, b) {
    const k = Math.cos(p[0] * RAD) * 111320, ax = (a[1] - p[1]) * k, ay = (a[0] - p[0]) * 110540, bx = (b[1] - p[1]) * k, by = (b[0] - p[0]) * 110540;
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
    return { q: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], t, d: Math.hypot(ax + dx * t, ay + dy * t) };
  }
  function load(j) {
    const N = j.n.length / 2, P = new Array(N), adj = Array.from({ length: N }, () => []), E = [];
    for (let i = 0; i < N; i++) P[i] = [j.n[2 * i] / 1e5, j.n[2 * i + 1] / 1e5];
    for (const w of j.w) for (let i = 2; i < w.length; i++) { const a = w[i - 1], b = w[i], m = dist(P[a], P[b]); E.push([a, b, m, w[0]]); adj[a].push([b, m, w[0]]); adj[b].push([a, m, w[0]]); }
    // candidate street points around p: the nearest ones, up to `win` m farther than the closest street (small for you, wide for a walled temple)
    function snap(p, win) {
      const L = []; let min = Infinity;
      for (const e of E) { const a = P[e[0]], b = P[e[1]]; if (Math.min(Math.abs(a[0] - p[0]), Math.abs(b[0] - p[0])) * 110540 > min + win + e[2]) continue; const r = project(p, a, b); if (r.d < min) min = r.d; if (r.d <= min + win) L.push({ ...r, e }); }
      return L.filter((x) => x.d <= min + win).sort((x, y) => x.d - y.d).slice(0, 40);
    }
    const OFF = 1.6; // a metre off the street counts more than a metre along it
    function route(from, to, wide) { // wide: the start is inside a walled place, not on a street
      const As = snap(from, wide ? 40 : 20), Bs = snap(to, 25);
      if (!As.length || !Bs.length) return null;
      const D = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), pn = new Int32Array(N), start = new Map(), heap = [];
      const up = (i) => { while (i) { const k = (i - 1) >> 1; if (heap[k][0] <= heap[i][0]) break; [heap[k], heap[i]] = [heap[i], heap[k]]; i = k; } };
      const down = () => { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c; } };
      const push = (n, d, p, s, A) => { if (d < D[n]) { D[n] = d; prev[n] = p; pn[n] = s; if (A) start.set(n, A); else start.delete(n); heap.push([d + dist(P[n], to) * 0.98, n, d]); up(heap.length - 1); } };
      for (const A of As) { push(A.e[0], A.d * OFF + A.e[2] * A.t, -1, A.e[3], A); push(A.e[1], A.d * OFF + A.e[2] * (1 - A.t), -1, A.e[3], A); }
      const ends = new Map(); for (const B of Bs) for (const [n, m] of [[B.e[0], B.e[2] * B.t], [B.e[1], B.e[2] * (1 - B.t)]]) { if (!ends.has(n)) ends.set(n, []); ends.get(n).push([m + B.d * OFF, B]); }
      let best = Infinity, end = -1, eb = null;
      for (const A of As) for (const B of Bs) if (A.e === B.e) { const c = A.d * OFF + B.d * OFF + dist(A.q, B.q); if (c < best) { best = c; end = -2; eb = [A, B]; } }
      while (heap.length) {
        const [f, n, d] = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; down(); }
        if (f >= best) break;
        if (d > D[n]) continue;
        for (const [m, B] of ends.get(n) || []) if (d + m < best) { best = d + m; end = n; eb = B; }
        for (const [k, m, s] of adj[n]) push(k, d + m, n, s);
      }
      let line, names;
      if (end === -2) { line = [eb[0].q, eb[1].q]; names = [j.s[eb[0].e[3]]]; }
      else if (end < 0) return null;
      else {
        line = [eb.q]; names = [j.s[eb.e[3]]]; let n = end;
        for (;;) { line.push(P[n]); names.push(j.s[pn[n]]); if (prev[n] < 0) break; n = prev[n]; }
        line.push(start.get(n).q); line.reverse(); names.reverse();
      }
      let m = 0; for (let i = 1; i < line.length; i++) m += dist(line[i - 1], line[i]);
      return { line, names, m };
    }
    return { route, nodes: N };
  }
  function follow(r, me) {
    let best = null;
    for (let i = 0; i < r.line.length - 1; i++) { const p = project(me, r.line[i], r.line[i + 1]); if (!best || p.d < best.d - 0.5) best = { ...p, i }; }
    if (!best) return null;
    const line = [best.q, ...r.line.slice(best.i + 1)], names = r.names.slice(best.i);
    let m = 0; const at = [0]; for (let i = 1; i < line.length; i++) { m += dist(line[i - 1], line[i]); at.push(m); }
    const point = (s) => { s = Math.max(0, Math.min(m, s)); let i = 1; while (i < line.length - 1 && at[i] < s) i++; const l = at[i] - at[i - 1] || 1, t = (s - at[i - 1]) / l; return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]; };
    let turn = null;
    for (let i = 1; i < line.length - 1 && !turn; i++) {
      if (at[i] < 4 || m - at[i] < 8) continue;
      const a = bear(point(at[i] - 14), line[i]), b = bear(line[i], point(at[i] + 14)), d = ((b - a + 540) % 360) - 180;
      if (Math.abs(d) >= 42) turn = { m: at[i], side: Math.abs(d) > 150 ? 'zawróćcie' : d > 0 ? 'w prawo' : 'w lewo', name: names[i] || '' };
    }
    return { off: best.d, line, m, turn, ahead: point(Math.min(18, m)) };
  }
  root.NAV = { load, follow, dist };
})(typeof self !== 'undefined' ? self : globalThis);
