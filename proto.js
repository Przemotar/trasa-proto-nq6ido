// Prototype of the rebuilt guide: one full-screen offline map (MapLibre + pmtiles from the page's own files),
// one bottom sheet (three heights) whose top strip is the only place for messages and the player.
// State machine: docs/stany.md. Presets (menu "Pokaż stan" or PROTO.preset(id)) jump to any state for review.
{
  const $ = (s, r = document) => r.querySelector(s);
  const NB = ' ';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const LS = { get(k, d) { try { const v = localStorage.getItem('pp:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('pp:' + k, JSON.stringify(v)); } catch (e) { /* no storage */ } } };
  const R = 6371000, RAD = Math.PI / 180;
  const hav = (a, b) => { const x = Math.sin((b[0] - a[0]) * RAD / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const bearing = (a, b) => { const y = Math.sin((b[1] - a[1]) * RAD) * Math.cos(b[0] * RAD), x = Math.cos(a[0] * RAD) * Math.sin(b[0] * RAD) - Math.sin(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.cos((b[1] - a[1]) * RAD); return (Math.atan2(y, x) / RAD + 360) % 360; };
  const mTxt = (m) => (m < 100 ? Math.max(5, Math.round(m / 5) * 5) : m < 1000 ? Math.round(m / 10) * 10 : (m / 1000).toFixed(1).replace('.', ',')) + NB + (m < 1000 ? 'm' : 'km');
  const minTxt = (m) => Math.max(1, Math.round(m / 75)) + NB + 'min';
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const pl = (n, f) => `${n}${NB}${n === 1 ? f[0] : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? f[1] : f[2]}`;
  const KADR = ['punkt', 'punkty', 'punktów'];
  const LAYER = { ludzie: 'Ludzie', detal: 'Detal', przyroda: 'Przyroda', mit: 'Legenda', legenda: 'Legenda' };
  const LAYER_IC = { ludzie: 'ludzie', detal: 'detal', przyroda: 'przyroda', mit: 'mit', legenda: 'mit' };
  const TIER = { T1: 'Źródło oficjalne', T2: 'Źródło fachowe', T3: 'Przewodnik lub prasa', T4: 'Słabe źródło' };
  const qs = new URLSearchParams(location.search);
  const root = document.documentElement;
  const dayTheme = () => LS.get('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const theme = qs.get('theme') || (LS.get('saver', false) ? 'dark' : dayTheme());
  root.dataset.theme = theme;

  let D = null, map = null;
  const S = {
    view: 'day', pi: null, n: null, sheet: 'mid', mode: 'full', intro: false, done: new Set(), packDone: new Set(),
    track: null, justEnded: null, inside: null, reader: null, receipt: null, plan: null, menu: false, srcOn: false, moreInfo: false,
    gps: { on: false, ll: null, acc: 15, hd: null, t: 0, sim: false, denied: false }, dismissed: new Set(), dl: { st: 'none', pct: 0 }, offline: false, moved: false, saver: LS.get('saver', false),
  };

  // ---------- day model ----------
  const placeKadry = (p) => {
    if (S.mode === 'heat') return p.kadry.filter((k) => (k.tier || 1) === 1);
    if (S.mode === 'one') { const s = p.kadry.find((k) => k.star) || [...p.kadry].filter((k) => (k.tier || 1) === 1 && !k.quiet).sort((a, b) => b.core.sec - a.core.sec)[0] || p.kadry[0]; return [s]; }
    return p.kadry;
  };
  const places = () => D.places.filter((p) => !p.noMap);
  const stops = () => places().flatMap((p) => placeKadry(p).map((k) => ({ pi: p.pi, k })));
  const stopOf = (key) => { for (const p of D.places) { const k = p.kadry.find((x) => x.key === key); if (k) return { pi: p.pi, k }; } return null; };
  const points = (p) => p.kadry.filter((k) => !k.intro), introOf = (p) => p.kadry.find((k) => k.intro);
  const undone = (pi) => { const started = points(D.places[pi]).some((k) => S.done.has(k.key)); return stops().find((s) => s.pi === pi && !S.done.has(s.k.key) && !(s.k.intro && started)); };
  const kt = (k) => (k.intro ? k.title : `${k.n}. ${k.title}`), nOf = (k, p) => (k.intro ? 'wstęp' : `${p.noMap ? 'temat' : D.live ? 'punkt' : 'kadr'} ${k.n} z ${points(p).length}`);
  const viewed = () => (D.live && !S.track && (S.view === 'place' || S.view === 'kadr') && S.pi != null && !D.places[S.pi].noMap ? S.pi : null);
  function nextStop() {
    if (!D.live) return stops().find((s) => !S.done.has(s.k.key)) || null;
    const v = viewed();
    if (v != null && undone(v)) { const k = S.view === 'kadr' && D.places[v].kadry.find((x) => x.n === S.n); return k ? { pi: v, k } : undone(v); }
    if (S.goal != null) { const u = undone(S.goal); if (u) return u; S.goal = null; }
    const open = places().filter((p) => undone(p.pi));
    if (!open.length) return null;
    if (S.gps.on && S.gps.ll) open.sort((a, b) => hav(S.gps.ll, a.ll) - hav(S.gps.ll, b.ll));
    S.goal = open[0].pi; S.goalAuto = true;
    return undone(S.goal);
  }
  const seen = (pi) => D.places.some((p) => p.pi === pi && !p.noMap) && points(D.places[pi]).every((k) => S.done.has(k.key));
  const quietRun = (st) => { const ks = placeKadry(D.places[st.pi]); const i = ks.indexOf(st.k); let j = i; while (j < ks.length && ks[j].quiet) j++; return ks.slice(i, j); };
  const audioMin = (p) => Math.round(p.kadry.reduce((a, k) => a + (k.core.sec || 0), 0) / 60);
  const legOf = (key) => D.legs[key] || D.legs[key.replace(/-0$/, '-1')] || null;
  const placeName = (pi) => D.places[pi].short || D.places[pi].name;
  const MB = (b) => (b / 1e6).toFixed(1).replace('.', ',') + NB + 'MB';
  const visitH = () => (D.visitMin / 60).toFixed(1).replace('.', ',');

  // distance from the live position along the planned route (if close to it), else straight line x 1.25
  function remaining(st) {
    const tgt = st.k.ll;
    if (D.live && S.gps.on && S.gps.ll) { const w = walk(st.pi); return w ? { m: w.m, live: true, w } : { m: hav(S.gps.ll, D.places[st.pi].ll) * 1.25, live: true }; }
    if (!S.gps.on || !S.gps.ll) { const lg = legOf(st.k.key); return { m: lg ? lg.m : 0, live: false }; }
    const me = S.gps.ll, lg = legOf(st.k.key);
    if (lg && lg.line.length > 1) {
      const pts = lg.line.map((c) => [c[1], c[0]]);
      let best = Infinity, bi = 0, bt = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], kx = Math.cos(a[0] * RAD);
        const ax = (b[1] - a[1]) * kx, ay = b[0] - a[0], px = (me[1] - a[1]) * kx, py = me[0] - a[0];
        const t = Math.max(0, Math.min(1, (px * ax + py * ay) / (ax * ax + ay * ay || 1)));
        const q = [a[0] + ay * t, a[1] + (b[1] - a[1]) * t], d = hav(me, q);
        if (d < best) { best = d; bi = i; bt = t; }
      }
      if (best < 40) {
        let m = hav(me, [pts[bi][0] + (pts[bi + 1][0] - pts[bi][0]) * bt, pts[bi][1] + (pts[bi + 1][1] - pts[bi][1]) * bt]) * 0 + (1 - bt) * hav(pts[bi], pts[bi + 1]);
        for (let i = bi + 1; i < pts.length - 1; i++) m += hav(pts[i], pts[i + 1]);
        return { m: m + best, live: true };
      }
    }
    return { m: hav(me, tgt) * 1.25, live: true };
  }
  const gpsGood = () => S.gps.on && S.gps.ll && S.gps.acc <= 50 && Date.now() - S.gps.t < (D.live ? (S.saver ? 75000 : 120000) : 30000);

  // ---------- guidance: what the strip says (docs/stany.md, P0..P12) ----------
  // Live guide: one thread. walk -> here -> listen -> next point of this place -> place done -> walk.
  // S.here = the place being visited (kept until its last point, even if GPS puts you a bit outside), S.fin = just finished.
  function guideLive() {
    if (S.track) return { id: player.paused() ? 'P5' : 'P4' };
    const v = viewed(), at = atPlace();
    if (v != null && seen(v)) return { id: 'SEEN', pi: v };
    const nx = nextStop();
    if (!nx) return { id: 'P11' };
    if (S.here != null && !undone(S.here)) S.here = null;
    if (nx.pi === S.here || nx.pi === at) return { id: 'P3', nx, cont: D.places[nx.pi].kadry.some((k) => S.done.has(k.key)) };
    if (v == null && at != null && undone(at)) return { id: 'P3', nx: undone(at) };
    if (v == null && S.fin != null) return { id: 'FIN', pi: S.fin, nx, r: remaining(nx) };
    return gpsGood() ? { id: 'P1', nx, r: remaining(nx) } : { id: 'P1b', nx, r: remaining(nx) };
  }
  // street route to a place, kept while you stay on it
  let net = null; const routes = new Map();
  function walk(pi) {
    if (!net || !S.gps.on || !S.gps.ll) return null;
    const ll = (undone(pi)?.k.ll) || D.places[pi].ll; let c = routes.get(pi); if (c && c.to !== ll) c = null; let f = c && NAV.follow(c.r, S.gps.ll);
    if (!f || f.off > 35) { const r = net.route(S.gps.ll, ll, atPlace() != null); if (!r) return null; routes.set(pi, { r, to: ll }); f = NAV.follow(r, S.gps.ll); }
    return f && { ...f, m: f.off + f.m + hav(f.line[f.line.length - 1], ll) };
  }
  const turnTxt = (w) => (!w ? '' : !w.turn ? 'Prosto aż do celu' : `${w.turn.m < 15 ? 'Teraz' : `Za ${mTxt(w.turn.m)}`} ${w.turn.side}${/^[\x20-\u024f]+$/.test(w.turn.name) ? `, ${w.turn.name}` : ''}`);
  const topic = () => D.places[0].noMap && D.places[0].kadry.find((k) => !S.done.has(k.key));
  // you reach a place: the first point opens by itself (photo, where to stand); the recording waits for a tap
  function arrive() {
    if (!D.live || S.track || S.view !== 'day' || S.menu) return;
    const g = guideLive(); if (g.id !== 'P3' || S.arrived === g.nx.pi) return;
    S.arrived = S.here = S.goal = g.nx.pi; S.goalAuto = false; S.fin = null; S.view = 'kadr'; S.pi = g.nx.pi; S.n = g.nx.k.n; S.sheet = 'mid';
    try { navigator.vibrate && navigator.vibrate(150); } catch (e) { /* no vibration */ }
    render(); frame();
  }
  function guide() {
    if (D.live) return guideLive();
    if (S.offline && S.dl.st !== 'done') return { id: 'P12' };
    if (S.track) return { id: S.track.pack ? 'P8' : player.paused() ? 'P5' : 'P4' };
    if (!S.intro && !S.done.size) return { id: 'P0' };
    if (S.inside) return { id: 'P9' };
    const nx = nextStop();
    if (!nx) return D.live && viewed() != null ? { id: 'SEEN', pi: viewed() } : { id: 'P11' };
    const last = S.justEnded && stopOf(S.justEnded);
    if (!D.live && last && last.pi !== nx.pi) return { id: 'P10', nx, last };
    if (D.live && viewed() != null && seen(viewed())) return { id: 'SEEN', pi: viewed() };
    if (nx.k.quiet && !S.packDone.has(nx.k.key) && !(D.live && gpsGood() && atPlace() !== nx.pi)) return { id: 'P7', nx, run: quietRun(nx) };
    if (gpsGood()) {
      const near = stops().filter((s) => !S.done.has(s.k.key) && !S.dismissed.has(s.k.key) && s.k.ll).map((s) => ({ s, d: hav(S.gps.ll, s.k.ll) })).sort((a, b) => a.d - b.d)[0];
      if (D.live && viewed() != null) { if (atPlace() === nx.pi) return { id: 'P3', nx }; }
      else if (near && near.d <= (D.live ? 60 : S.gps.acc > 20 ? 35 : 25)) return { id: 'P3', nx: near.s };
      const r = remaining(nx);
      return { id: r.m <= 60 ? 'P2' : 'P1', nx, r };
    }
    return { id: 'P1b', nx, r: remaining(nx) };
  }

  // ---------- player (real audio from the page's files; a timer where the prototype has no recording) ----------
  const au = $('#au');
  const player = (() => {
    let sim = null, url = null;
    const api = {
      async play(src, sec) {
        api.stop();
        if (src) {
          try { const r = await fetch(src); url = URL.createObjectURL(await r.blob()); au.src = url; au.playbackRate = 1; await au.play(); return; } catch (e) { /* fall back to the timer */ }
        }
        sim = { t: 0, d: sec || 60, paused: false, iv: setInterval(() => { if (!sim.paused) { sim.t += 0.25; if (sim.t >= sim.d) { api.stop(); onEnded(); } tick(); } }, 250) };
      },
      stop() { if (sim) { clearInterval(sim.iv); sim = null; } au.pause(); if (url) { URL.revokeObjectURL(url); url = null; } au.removeAttribute('src'); },
      paused: () => (sim ? sim.paused : au.paused),
      toggle() { if (sim) sim.paused = !sim.paused; else if (au.paused) au.play(); else au.pause(); render(); },
      seek(s) { if (sim) sim.t = Math.max(0, Math.min(sim.d - 0.5, s)); else if (au.duration) au.currentTime = Math.max(0, Math.min(au.duration - 0.3, s)); tick(); },
      t: () => (sim ? sim.t : au.currentTime || 0),
      d: () => (sim ? sim.d : au.duration || S.track?.sec || 0),
      simulated: () => !!sim,
    };
    return api;
  })();
  au.addEventListener('ended', () => { player.stop(); onEnded(); });
  let tickAt = 0; au.addEventListener('timeupdate', () => { if (Date.now() - tickAt > 950) { tickAt = Date.now(); tick(); } });
  au.addEventListener('play', () => { render(); bat.note(); });
  au.addEventListener('pause', () => { render(); bat.note(); });

  function playStop(key, pack) {
    const st = stopOf(key); if (!st) return;
    S.track = { key, pi: st.pi, sec: st.k.core.sec, pack: pack || null };
    S.justEnded = null; S.dismissed.delete(key);
    if (D.live && !D.places[st.pi].noMap) { S.goal = S.here = S.arrived = st.pi; S.goalAuto = false; S.fin = null; }
    if (D.live && !pack) { S.view = 'kadr'; S.pi = st.pi; S.n = st.k.n; S.plan = null; if (S.sheet === 'min') S.sheet = 'mid'; setTimeout(() => { const b = $('#body'); if (b) b.scrollTop = 0; frame(); }, 60); }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: kt(st.k), artist: `${placeName(st.pi)} · ${nOf(st.k, D.places[st.pi])}`, album: D.title });
      navigator.mediaSession.setActionHandler('seekbackward', () => player.seek(player.t() - 15));
      navigator.mediaSession.setActionHandler('nexttrack', () => act('here'));
    }
    player.play(st.k.core.a, st.k.core.sec);
    render();
  }
  function playLayer(key, li) {
    const st = stopOf(key); const l = st && st.k.layers[li]; if (!l) return;
    S.track = { key, pi: st.pi, sec: l.sec, pack: null, layer: li, lt: l.title };
    S.justEnded = null;
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: l.title, artist: placeName(st.pi), album: D.title });
    player.play(l.a, l.sec);
    render();
  }
  function saveDone() { if (D.live) LS.set('done:' + D.title, [...S.done]); }
  function onEnded() {
    const tr = S.track; if (!tr) return;
    if (tr.layer != null) { S.track = null; render(); return; }
    S.done.add(tr.key); S.track = null; saveDone(); setTimeout(wakeGps, 0);
    if (tr.pack) {
      const i = tr.pack.indexOf(tr.key);
      if (i < tr.pack.length - 1) { playStop(tr.pack[i + 1], tr.pack); return; }
      tr.pack.forEach((k) => S.packDone.add(k));
      S.inside = { pi: tr.pi, keys: tr.pack };
      render(); return;
    }
    S.justEnded = tr.key;
    if (D.live) {
      const u = !D.places[tr.pi].noMap && undone(tr.pi);
      if (u) { S.view = 'kadr'; S.pi = tr.pi; S.n = u.k.n; render(); frame(); $('#body').scrollTop = 0; return; }
      S.view = 'day'; S.pi = null; S.sheet = S.follow ? 'min' : 'mid';
      if (!D.places[tr.pi].noMap) { S.fin = tr.pi; S.here = null; S.goal = null; S.follow = false; S.sheet = 'mid'; }
      nextStop(); render(); frame({ withMe: true }); arrive(); return;
    }
    const nx = nextStop(), lg = nx && legOf(nx.k.key);
    if (nx && nx.pi === tr.pi && !nx.k.quiet && lg && lg.m <= 15 && !D.live) { playStop(nx.k.key); return; } // auto-next only within 15 m
    render();
  }
  function tick() {
    if (document.hidden) return;
    const bar = $('#bar .prog i'); if (!bar || !S.track) return;
    const t = player.t(), d = player.d() || 1;
    bar.style.width = (100 * t / d).toFixed(1) + '%';
    const tt = $('#bar [data-time]'); if (tt) tt.textContent = `${clock(t)} / ${clock(d)}`;
  }

  // ---------- strip ----------
  // distance to a place = to its nearest point (a stupa with a statue 100 m away is one place)
  const toPlace = (p) => Math.min(hav(S.gps.ll, p.ll), ...p.kadry.filter((k) => k.ll).map((k) => hav(S.gps.ll, k.ll)));
  const atPlace = () => { if (!D.live || !gpsGood()) return null; const n = places().map((p) => ({ p, d: toPlace(p) })).sort((a, b) => a.d - b.d)[0]; return n && n.d <= 45 ? n.p.pi : null; };
  const onSite = () => { if (!D.live) return false; const at = S.here != null ? S.here : atPlace(); if (S.track) return S.track.pi === at; return guide().id === 'P3'; };
  const stepTxt = (st) => { if (!gpsGood() || !st.k.ll) return ''; const d = hav(S.gps.ll, st.k.ll); return d > 15 ? ` · ok. ${mTxt(d)} stąd` : ''; };
  function stripLive(g, S2, go, kmLine) {
    const name = (pi) => `${D.places[pi].num}. ${esc(placeName(pi))}`, btn = (a, t, x = '') => `<button type="button" class="btn-s" data-act="${a}" ${x}>${t}</button>`;
    const p3n = g.id === 'P3' && points(D.places[g.nx.pi]).length;
    switch (g.id) {
      case 'P3': if (g.nx.k.intro) return S2({ lbl: `${ic('pin')}Jesteście przy: ${esc(placeName(g.nx.pi))}`, ttl: esc(g.nx.k.title), sub: `Krótki wstęp, potem ${pl(p3n, KADR)}`, sec: btn('seen', 'Odhacz całe miejsce', `data-pi="${g.nx.pi}"`), primary: g.nx.k.core.a ? go('play', 'play', 'Słuchaj', `data-key="${g.nx.k.key}"`) : go('skipstop', 'arrow', 'Dalej', `data-key="${g.nx.k.key}"`) });
        return S2({ lbl: g.cont ? `${ic('check')}Teraz punkt ${g.nx.k.n} z ${p3n}${stepTxt(g.nx)}` : `${ic('pin')}Jesteście przy: ${esc(placeName(g.nx.pi))}`, ttl: esc(g.nx.k.title), sub: `Stańcie: ${esc((g.nx.k.look || '').replace(/^./, (c) => c.toLowerCase()))}`, sub2: true, sec: g.cont ? btn('skipstop', 'Pomiń punkt', `data-key="${g.nx.k.key}"`) + btn('seen', 'Kończymy tu', `data-pi="${g.nx.pi}"`) : btn('seen', 'Odhacz całe miejsce', `data-pi="${g.nx.pi}"`), primary: go('play', 'play', 'Słuchaj', `data-key="${g.nx.k.key}"`) });
      case 'FIN': return S2({ lbl: `${ic('check')}${esc(placeName(g.pi))}: wszystko odsłuchane`, ttl: `Dalej: ${esc(placeName(g.nx.pi))}`, sub: g.r.m > 1 ? `${minTxt(g.r.m)} · ${mTxt(g.r.m)} pieszo` : '', sec: btn('seen', 'Pomiń, już byliśmy', `data-pi="${g.nx.pi}"`), primary: go('follow', 'arrow', 'Dalej') });
      case 'P1': { const f = S.view === 'day' && S.sheet === 'min'; return S2({ km: kmLine(g.nx, g.r), lbl: `Idźcie do: ${name(g.nx.pi)}`, sub: turnTxt(g.r.w), sec: btn('seen', viewed() != null ? 'Odhacz, już byliśmy' : 'Pomiń, już byliśmy', `data-pi="${g.nx.pi}"`), primary: f ? (S.saver ? go('locate', 'target', 'Gdzie jestem?') : go('center', 'target', 'Wyśrodkuj')) : go('follow', 'arrow', 'Prowadź') }); }
      case 'P1b': return S2({ lbl: viewed() != null ? 'Wybrane miejsce' : 'Następne miejsce', ttl: name(g.nx.pi), sub: S.gps.denied ? 'Lokalizacja zablokowana. W Chrome: kłódka, potem Uprawnienia.' : !S.gps.on ? '' : asleep() ? 'GPS śpi. Stuknijcie, żeby sprawdzić drogę.' : 'Szukam, gdzie jesteście…', sub2: true, sec: btn('seen', viewed() != null ? 'Odhacz, już byliśmy' : 'Pomiń, już byliśmy', `data-pi="${g.nx.pi}"`), primary: S.gps.denied || (S.gps.on && !asleep()) ? (g.nx.k.core.a ? go('play', 'play', 'Słuchaj', `data-key="${g.nx.k.key}"`) : go('kadr', 'book', 'Czytaj', `data-key="${g.nx.k.key}"`)) : go('locate', 'target', 'Gdzie jestem?') });
      case 'P11': { const k = topic(); return S2({ lbl: `${ic('check')}Koniec trasy`, ttl: 'Wszystkie miejsca obejrzane', sub: k ? `Zostało nagranie: ${esc(k.title)}` : '', primary: k ? go('play', 'play', 'Słuchaj', `data-key="${k.key}"`) : '' }); }
    }
    return null;
  }
  function strip() {
    const g = guide();
    const placeTitle = (st) => (st.k.n === 1 ? `${D.places[st.pi].num}. ${esc(placeName(st.pi))}` : `${st.k.n}. ${esc(st.k.title)}`);
    const dirArrow = (st) => (S.gps.ll && gpsGood() ? `<svg class="ic dir" style="transform:rotate(${Math.round(bearing(S.gps.ll, (D.live && walk(st.pi)?.ahead) || st.k.ll) - (map ? map.getBearing() : 0))}deg)" aria-hidden="true"><use href="#i-arrow"/></svg>` : ic('walk'));
    const online = navigator.onLine && !S.offline;
    const gm = (st) => (online ? `<a class="btn-s" href="https://www.google.com/maps/dir/?api=1&amp;destination=${st.k.ll[0]},${st.k.ll[1]}&amp;travelmode=walking" target="_blank" rel="noopener">${ic('ext')}Mapy Google</a>` : '');
    const go = (act, icon, cap, extra = '') => `<button type="button" class="s-go" data-act="${act}" ${extra}><span class="s-c">${ic(icon)}</span><span class="s-cap">${cap}</span></button>`;
    // one layout for every state: text column (label, title, sub, secondary) + one primary on the right
    const S2 = ({ lbl = '', km = '', ttl = '', sub = '', sub2 = false, sec = '', primary = '' }) => `<div class="s"><div class="s-t">${km ? `<p class="b-km">${km}</p>` : ''}${lbl ? `<p class="b-lbl">${lbl}</p>` : ''}${ttl ? `<p class="b-ttl">${ttl}</p>` : ''}${sub ? `<p class="b-sub${sub2 ? ' two' : ''}">${sub}</p>` : ''}${sec ? `<div class="s-sec">${sec}</div>` : ''}</div>${primary}</div>`;
    const kmLine = (st, r, approx) => (r.m < 1 ? '' : `${dirArrow(st)}<b>${minTxt(r.m)}</b><small>${approx ? 'ok.' + NB : ''}${mTxt(r.m)}</small>`);
    if (D.live) { const h = stripLive(g, S2, go, kmLine); if (h != null) return h; }
    switch (g.id) {
      case 'SEEN': {
        const p = D.places[g.pi], k = (S.view === 'kadr' && p.kadry.find((x) => x.n === S.n && x.core.a)) || p.kadry.find((x) => x.core.a);
        return S2({ lbl: `${ic('check')}Już obejrzane`, ttl: `${p.num}. ${esc(placeName(g.pi))}`, sec: `<button type="button" class="btn-s" data-act="seen" data-pi="${g.pi}">Cofnij odhaczenie</button>`, primary: go('play', 'play', 'Słuchaj', `data-key="${k.key}"`) });
      }
      case 'P0': {
        const k = D.places[0].kadry[0];
        return S2({ lbl: 'Na początek · wstęp do dnia', ttl: esc(k.title.split(':')[0]), sub: clock(k.core.sec), sec: `<button type="button" class="btn-s" data-act="skipintro">Pomiń wstęp</button>`, primary: go('intro', 'play', D.live ? 'Słuchaj' : 'Posłuchajcie') });
      }
      case 'P1': case 'P1b': case 'P2': {
        const walking = !!S.justEnded, denied = g.id === 'P1b' && S.gps.denied;
        const lbl = g.id === 'P2' ? `Już blisko: ${placeTitle(g.nx)}` : `${walking ? 'Idźcie dalej' : 'Do celu'}: ${placeTitle(g.nx)}`;
        const sub = g.id === 'P2' ? esc(g.nx.k.look || '') : denied ? (window.top !== window ? 'W tym podglądzie lokalizacja jest wyłączona. Menu ⋯ → „Zasymuluj spacer”.' : 'Lokalizacja zablokowana. W Chrome: kłódka → Uprawnienia.') : '';
        const sec = g.id === 'P2' ? `<button type="button" class="btn-s" data-act="kadr" data-key="${g.nx.k.key}">Więcej</button>` : walking ? `<button type="button" class="btn-s" data-act="repeat">${ic('repeat')}Powtórz</button>` : g.id === 'P1b' && !denied ? `<button type="button" class="btn-s" data-act="locate">${ic('target')}Gdzie jestem?</button>` : !denied && g.nx.k.n === 1 && g.r.m > 250 ? gm(g.nx) : '';
        if (D.live && !denied) {
          const skip = `<button type="button" class="btn-s" data-act="seen" data-pi="${g.nx.pi}">${viewed() != null ? 'Odhacz, już byliśmy' : 'Pomiń, już byliśmy'}</button>`;
          if (g.id === 'P1b') return S2({ lbl: viewed() != null ? 'Wybrane miejsce' : 'Następne miejsce', ttl: `${D.places[g.nx.pi].num}. ${esc(placeName(g.nx.pi))}`, sec: skip, primary: go('locate', 'target', 'Gdzie jestem?') });
          const nav = online ? `<a class="s-go" href="https://www.google.com/maps/dir/?api=1&amp;destination=${D.places[g.nx.pi].ll[0]},${D.places[g.nx.pi].ll[1]}&amp;travelmode=walking" target="_blank" rel="noopener"><span class="s-c">${ic('arrow')}</span><span class="s-cap">Prowadź</span></a>` : go('here', 'play', 'Słuchaj');
          return S2({ km: kmLine(g.nx, g.r), lbl: `Idźcie do: ${D.places[g.nx.pi].num}. ${esc(placeName(g.nx.pi))}`, sec: skip, primary: nav });
        }
        const been = '';
        return S2({ km: kmLine(g.nx, g.r, g.id === 'P1b'), lbl, sub: D.live && !denied ? '' : sub, sub2: denied, sec: D.live ? been : sec, primary: go('here', 'play', D.live ? 'Słuchaj' : 'Jesteśmy') });
      }
      case 'P3':
        return S2({ lbl: D.live ? `${ic('pin')}Jesteście przy: ${esc(placeName(g.nx.pi))}` : `${ic('pin')}Jesteście przy`, ttl: `${g.nx.k.n}. ${esc(g.nx.k.title)}`, sub: D.live ? `Punkt ${g.nx.k.n} z ${D.places[g.nx.pi].kadry.length} · ${clock(g.nx.k.core.sec)}` : `Nagranie ${clock(g.nx.k.core.sec)}`, sec: `${D.live ? `<button type="button" class="btn-s" data-act="seen" data-pi="${g.nx.pi}">Odhacz całe miejsce</button>` : `<button type="button" class="btn-s" data-act="dismiss" data-key="${g.nx.k.key}">To nie tu</button>`}`, primary: go('play', 'play', D.live ? 'Słuchaj' : 'Posłuchajcie', `data-key="${g.nx.k.key}"`) });
      case 'P4': case 'P5': case 'P8': {
        const st = stopOf(S.track.key), pk = S.track.pack;
        const lbl = pk ? `${ic('quiet')}Przed wejściem · ${pk.indexOf(S.track.key) + 1} z ${pk.length}` : `${g.id === 'P5' ? 'Pauza · ' : ''}${esc(placeName(st.pi))} · ${nOf(st.k, D.places[st.pi])}`;
        const sec = pk ? `<button type="button" class="btn-s" data-act="skip">Pomiń</button>` : `<button type="button" class="btn-s" data-act="b15" aria-label="Cofnij 15 sekund">${ic('back15')}15 s</button>`;
        return `<div class="prog"><i style="width:${(100 * player.t() / (player.d() || 1)).toFixed(1)}%"></i><input type="range" min="0" max="1000" value="0" aria-label="Przewiń nagranie" data-act="scrub"></div>`
          + S2({ lbl, ttl: `<button type="button" class="ttl-link" data-act="opentrack">${esc(S.track?.lt || kt(st.k))}${D.live ? '' : NB + '›'}</button>`, sec: `${sec}<span class="s-time" data-time>${clock(player.t())} / ${clock(player.d())}</span>`, sub: D.live && D.places[st.pi].noMap && S.follow && gpsGood() ? ((n) => { const w = n && walk(n.pi); return w ? `Do ${esc(placeName(n.pi))}: ${mTxt(w.m)}. ${turnTxt(w)}` : ''; })(nextStop()) : player.simulated() ? 'W prototypie bez dźwięku: odliczanie zamiast nagrania.' : '', sub2: true, primary: go('toggle', player.paused() ? 'play' : 'pause', player.paused() ? 'Graj' : 'Pauza') });
      }
      case 'P7': {
        const sec = g.run.reduce((a, k) => a + k.core.sec, 0), a = g.run[0].n, b = g.run[g.run.length - 1].n;
        return S2({ lbl: `${ic('quiet')}Przed wejściem: w środku cisza`, ttl: `Posłuchajcie teraz ${g.run.length > 1 ? `punktów ${a}–${b}` : `punktu ${a}`}`, sub: `${clock(sec)} · potem czytacie z ekranu`, sec: `<button type="button" class="btn-s" data-act="readnow">${ic('book')}Czytaj w środku</button>`, primary: go('pack', 'play', D.live ? 'Słuchaj' : 'Posłuchajcie') });
      }
      case 'P9': {
        const st = stopOf(S.inside.keys[0]);
        return S2({ lbl: `${ic('quiet')}Cisza w środku`, ttl: `${st.k.n}. ${esc(st.k.title)}`, sub: 'Czytajcie z ekranu, nie zgaśnie', primary: go('read', 'book', 'Czytaj', `data-key="${st.k.key}"`) });
      }
      case 'P10': {
        const r = remaining(g.nx);
        return S2({ km: kmLine(g.nx, r, !S.gps.on), lbl: `${ic('check')}${esc(placeName(g.last.pi))} odsłuchany. Dalej: ${D.places[g.nx.pi].num}. ${esc(placeName(g.nx.pi))}`, sec: D.live ? `<button type="button" class="btn-s" data-act="seen" data-pi="${g.nx.pi}">${ic('check')}Byliśmy tu</button>` : gm(g.nx), primary: go('here', 'play', D.live ? 'Słuchaj' : 'Jesteśmy') });
      }
      case 'P11':
        return S2({ lbl: `${ic('check')}Koniec trasy`, ttl: `Wszystkie ${places().length} miejsc odsłuchane`, sec: `<button type="button" class="btn-s" data-act="copyfb">Kopiuj opinie</button>` });
      case 'P12':
        return S2({ lbl: 'Brak internetu', ttl: 'Ten dzień nie jest na telefonie', sub: 'Gdy wróci zasięg, wszystko działa od razu.' });
    }
    return '';
  }

  const offTxt = () => (S.dl.st === 'done' ? 'Działa też bez internetu.' : S.dl.st === 'run' ? 'Zapisuje się na telefonie, żeby działał bez internetu.' : 'Na razie działa tylko z internetem.');
  function chip() {
    const oc = $('#ochip'), k = D.live && S.dl.st === 'done' && S.dl.seen; oc.className = 'ochip' + (S.dl.st === 'done' ? ' ok' : ''); oc.disabled = D.live; oc.hidden = S.dl.st === 'none' || k; $('#top').classList.toggle('busy', !oc.hidden);
    oc.innerHTML = S.dl.st === 'done' ? `${ic('check')}<span>Offline</span>` : `<span>Zapisuję ${S.dl.pct}%</span>`; oc.setAttribute('aria-label', offTxt());
  }

  // ---------- sheet content ----------
  function rowPlace(p) {
    const ks = placeKadry(p).filter((k) => !k.intro), dn = ks.filter((k) => S.done.has(k.key)).length, nx = nextStop();
    const cls = dn === ks.length ? ' done' : nx && nx.pi === p.pi ? ' next' : '';
    return `<button type="button" class="row${cls}" data-act="place" data-pi="${p.pi}"><span class="n">${p.num}</span>${p.hero ? `<img src="${p.hero}" alt="" loading="lazy">` : ''}<span class="t"><b>${esc(p.name)}</b><span class="meta">${D.live ? (dn === ks.length ? 'Byliśmy' : S.gps.on && S.gps.ll ? `${mTxt(nx && nx.pi === p.pi ? remaining(nx).m : hav(S.gps.ll, p.ll) * 1.25)} stąd` : `ok.${NB}${p.minutes}${NB}min`) : `zwiedzanie ok.${NB}${p.minutes}${NB}min · audio ${audioMin(p)}${NB}min`}</span></span><span class="end meta">${D.live ? (nx && nx.pi === p.pi ? `<span class="now">${atPlace() === p.pi ? 'Tu' : 'Cel'}</span>` : '') : dn === ks.length ? ic('check') : nx && nx.pi === p.pi && dn ? `${dn}/${ks.length}` : nx && nx.pi === p.pi ? '<span class="now">Teraz</span>' : ''}</span></button>`;
  }
  function viewDay() {
    const ps = places();
    const legs = (p, i) => { if (!i) return ''; const lg = legOf(placeKadry(p)[0].key); return lg ? `<div class="leg">${ic('walk')}${mTxt(lg.m)} · ok.${NB}${minTxt(lg.m)} pieszo</div>` : ''; };
    const sum = stops().reduce((a, s) => a + s.k.core.sec, 0);
    const intro = D.places[0];
    if (S.offline && S.dl.st !== 'done') return `<div class="sec"><h3>Bez internetu</h3><p style="margin-top:8px">Ten dzień nie jest jeszcze na telefonie, więc bez zasięgu nie ma nagrań ani zdjęć. Mapa i trasa z ostatniej wizyty zostały.</p><p style="margin-top:8px">Gdy wróci zasięg, wszystko działa od razu. Przy Wi-Fi pobierzcie dzień (${MB(D.bytes)}), żeby działał też w świątyniach.</p></div>`;
    const ended = !nextStop() && S.intro;
    if (D.live) {
      const tabs = `<div class="sec tabs"><div class="seg" role="group" aria-label="Co słuchamy">${[['route', 'Trasa'], ['city', 'O mieście']].map(([v, t]) => `<button type="button" data-act="tab" data-v="${v}" aria-pressed="${(S.tab || 'route') === v}">${t}</button>`).join('')}</div></div>`;
      const cap = `<p class="cap" style="padding:8px var(--px) 0"><b id="offcap">${offTxt()}</b> Głos syntetyczny. Mapa © OpenStreetMap, Protomaps.</p>`;
      if (S.tab === 'city') return `${tabs}<div class="sec"><div class="rows">${intro.kadry.map((k) => `<button type="button" class="row${S.done.has(k.key) ? ' done' : ''}" data-act="play" data-key="${k.key}">${k.img ? `<img src="${k.img}" alt="" loading="lazy">` : ''}<span class="t"><b>${esc(k.title)}</b><span class="meta">${clock(k.core.sec)}</span></span><span class="end">${ic(S.done.has(k.key) ? 'check' : 'play')}</span></button>`).join('')}</div></div>${cap}`;
      const tk = ['P1', 'FIN'].includes(guide().id) && topic();
      const way = tk ? `<div class="sec way"><button type="button" class="row" data-act="play" data-key="${tk.key}">${tk.img ? `<img src="${tk.img}" alt="">` : ''}<span class="t"><span class="meta">Posłuchajcie w drodze</span><b>${esc(tk.title)}</b><span class="meta">${clock(tk.core.sec)}</span></span><span class="end">${ic('play')}</span></button></div>` : '';
      return `${way}${tabs}<div class="sec"><div class="rows">${[...ps].sort((a, b) => (nextStop()?.pi === b.pi) - (nextStop()?.pi === a.pi) || seen(a.pi) - seen(b.pi)).map((p) => `<div class="rw">${rowPlace(p)}<button type="button" class="tick${seen(p.pi) ? ' on' : ''}" data-act="seen" data-pi="${p.pi}" aria-pressed="${seen(p.pi)}" aria-label="${seen(p.pi) ? 'Cofnij: byliśmy' : 'Byliśmy'}: ${esc(p.name)}">${ic('check')}</button></div>`).join('')}</div></div><div class="sec"><div class="sec-h"><h3>Zasady</h3></div>${(D.musts || []).map((m) => `<p style="padding:4px 0">${esc(m)}</p>`).join('')}</div>${cap}`;
    }
    return `${S.dl.st !== 'done' && !D.live ? `<div class="sec" id="dlsec"><div class="sec-h"><h3>Bez internetu</h3></div>${dlBlock()}</div>` : ''}${ended ? '' : `<div class="sec"><div class="chips">${(D.musts || []).map((m, i) => `<span class="chip">${ic(['ticket', 'shirt', 'door', 'quiet'][i] || 'info')}${esc(m)}</span>`).join('')}</div></div>`}
${D.live ? '' : `<div class="sec"><div class="seg" role="group" aria-label="Tryb dnia">${[['full', 'Pełne'], ['heat', 'W upale'], ['one', '1 rzecz']].map(([v, t]) => `<button type="button" data-act="mode" data-v="${v}" aria-pressed="${S.mode === v}">${t}</button>`).join('')}</div><p class="meta" style="margin-top:8px">${pl(stops().length, KADR)} · audio ${Math.round(sum / 60)}${NB}min + ${Math.round(stops().reduce((a, x) => a + x.k.layers.reduce((b, l) => b + (l.sec || 0), 0), 0) / 60)}${NB}min dodatków</p></div>`}
<div class="sec"><div class="sec-h"><h3>Trasa</h3><span class="meta">${pl(ps.length, ['miejsce', 'miejsca', 'miejsc'])}</span></div><div class="rows">${ps.map((p, i) => legs(p, i) + rowPlace(p)).join('')}</div></div>
<div class="sec"><div class="sec-h"><h3>${D.live ? 'O mieście i kraju' : 'Na początek'}</h3>${D.live ? '<span class="meta">do posłuchania gdziekolwiek</span>' : ''}</div><div class="rows">${intro.kadry.map((k) => `<button type="button" class="row${S.done.has(k.key) ? ' done' : ''}" data-act="play" data-key="${k.key}">${D.live && k.img ? `<img src="${k.img}" alt="" loading="lazy">` : `<span class="ph">${ic(S.done.has(k.key) ? 'check' : 'play')}</span>`}<span class="t"><b>${esc(k.title)}</b><span class="meta">${clock(k.core.sec)}</span></span></button>`).join('')}</div></div>
<p class="cap" style="padding:8px var(--px) 0">Głos syntetyczny. Mapa © OpenStreetMap, Protomaps.${D.live ? ' Działa z internetem.' : ' Prototyp: dane z dnia w Luang Prabang.'}</p>`;
  }
  function dlBlock() {
    const mb = MB(D.bytes);
    if (S.dl.st === 'done') return `<p>${ic('check')}</p><p style="margin-top:-28px;padding-left:34px"><b>Dzień jest na telefonie.</b> Mapa, nagrania, zdjęcia i plany działają bez zasięgu.</p>`;
    if (S.dl.st === 'run') return `<p><b>Pobieram ${S.dl.pct}%</b> · ${Math.round(S.dl.pct * 1.53)} z 153 plików</p><div class="pbar"><i style="width:${S.dl.pct}%"></i></div><p class="meta" style="margin-top:8px">Możecie zablokować telefon: pobieranie idzie dalej, a po utracie zasięgu wznowi się samo.</p>`;
    return `<p>Online wszystko działa od razu. Pobierzcie przy Wi-Fi, żeby działało też w świątyni bez zasięgu.</p><button type="button" class="solid" data-act="dl">${ic('download')}Pobierz na telefon · ${mb}</button>`;
  }
  function whereLine(pi) {
    const p = D.places[pi];
    if (!D.live || p.noMap || !S.track || S.here === pi) return '';
    if (!gpsGood()) return S.gps.denied ? '<p class="here off">Nie wiem, czy tu jesteście: lokalizacja jest zablokowana w Chrome.</p>' : S.gps.on ? '<p class="here off">Szukam, gdzie jesteście…</p>' : `<button type="button" class="here ask" data-act="locate">${ic('target')}Sprawdź, czy to tu</button>`;
    const near = places().map((q) => ({ q, d: hav(S.gps.ll, q.ll) })).sort((a, b) => a.d - b.d)[0];
    if (near.d <= 60 && near.q.pi === pi) return onSite() ? '' : `<p class="here yes">${ic('check')}Jesteście na miejscu</p>`;
    const d = hav(S.gps.ll, p.ll) * 1.25;
    const go = `<button type="button" data-act="goal" data-pi="${pi}">Prowadź</button>`;
    return near.d <= 60
      ? `<p class="here no"><span>To nie tu. Jesteście przy: <b>${esc(near.q.name)}</b></span><button type="button" data-act="place" data-pi="${near.q.pi}">Pokaż</button></p>`
      : `<p class="here no"><span>To nie tu. Stąd <b>${mTxt(d)}</b>, ok.${NB}${minTxt(d)} pieszo</span>${go}</p>`;
  }
  function viewPlace(pi) {
    const p = D.places[pi], ks = placeKadry(p).filter((k) => !k.intro), io = introOf(p);
    const hours = p.before.find((b) => b.k === 'Godziny');
    const shortRows = [['ticket', 'Bilet'], ['shirt', 'Strój'], ['clock', 'Godziny'], ['door', 'Wejście']].map(([i, k]) => { const b = p.before.find((x) => x.k === k); return b ? `<div class="fact">${ic(i)}<span class="k">${k}</span><span class="v">${esc(b.v)}</span>${k === 'Godziny' && !D.live ? '<span class="open">otwarte</span>' : ''}</div>` : ''; }).filter(Boolean).slice(0, 3).join('');
    let list = '', i = 0;
    while (i < ks.length) {
      const k = ks[i];
      if (k.quiet) {
        const run = []; while (i < ks.length && ks[i].quiet) run.push(ks[i++]);
        const sec = run.reduce((a, x) => a + x.core.sec, 0);
        list += `<button type="button" class="pack" data-act="pack" data-key="${run[0].key}"><span class="t"><span class="label" style="margin:0">${ic('quiet')}</span><b>Przed wejściem: posłuchajcie ${run.length > 1 ? `punktów ${run[0].n}–${run[run.length - 1].n}` : `punktu ${run[0].n}`}</b><span class="meta">${clock(sec)} · w środku czytacie z ekranu</span></span><span class="pp">${ic('play')}</span></button>`;
        list += run.map(kRow).join('');
        continue;
      }
      list += kRow(k); i++;
    }
    const hidden = points(p).length - ks.length;
    return `${whereLine(pi)}<div class="kh"><h2>${esc(p.name)}</h2><p class="meta">Miejsce ${p.num} z ${places().length} · zwiedzanie ok.${NB}${p.minutes}${NB}min · audio ${audioMin(p)}${NB}min</p>
<div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:6px">${p.plan ? `<button type="button" class="linkbtn" data-act="plan" data-pi="${pi}">${ic('plan')}Plan i trasa</button>` : ''}${navigator.onLine && !S.offline && !p.kadry.some((k) => S.done.has(k.key)) && !(S.gps.on && S.gps.ll && hav(S.gps.ll, p.ll) < 250) ? `<a class="linkbtn" href="https://www.google.com/maps/dir/?api=1&amp;destination=${p.ll[0]},${p.ll[1]}&amp;travelmode=walking" target="_blank" rel="noopener">${ic('ext')}Mapy Google</a>` : ''}</div></div>
${io ? `<div class="sec txt"><div class="sec-h"><h3>${esc(io.title)}</h3>${io.core.a ? `<button type="button" class="linkbtn" data-act="play" data-key="${io.key}">${ic('play')}${clock(io.core.sec)}</button>` : ''}</div>${textHtml(pi, io)}</div>` : ''}
${D.live && !p.before.length ? '' : `<div class="sec"><div class="sec-h"><h3>Zanim wejdziecie</h3><button type="button" class="linkbtn" data-act="more">${S.moreInfo ? 'Mniej' : 'Wszystko'}${ic(S.moreInfo ? 'chevu' : 'chevd')}</button></div><div class="facts">${S.moreInfo ? p.before.map((b) => `<div style="padding:6px 0"><span class="label">${esc(b.k)}</span><p>${esc(b.v)}</p></div>`).join('') : shortRows}</div></div>`}
<div class="sec"><div class="sec-h"><h3>Przystanki</h3><span class="meta">${pl(ks.length, KADR)}</span></div><div class="rows">${list}</div>${hidden ? `<p class="meta" style="padding-top:8px">+ ${pl(hidden, KADR)} w trybie pełnym</p>` : ''}</div>`;
    function kRow(k) {
      const nx = nextStop(), playing = S.track?.key === k.key, done = S.done.has(k.key), isNext = nx && nx.k.key === k.key;
      return `<button type="button" class="row${done ? ' done' : isNext ? ' next' : ''}" data-act="kadr" data-key="${k.key}"><span class="n">${k.n}</span>${k.img ? `<img src="${k.img}" alt="" loading="lazy">` : `<span class="ph">${ic(D.live ? 'play' : 'quiet')}</span>`}<span class="t"><b>${esc(k.title)}</b><span class="meta">${clock(k.core.sec)}${k.layers.length ? ` · +${k.layers.length}${NB}${k.layers.length === 1 ? 'dodatek' : 'dodatki'}` : ''}${k.quiet ? ' · cicho' : ''}</span></span><span class="end">${playing ? '<span class="now">Gra</span>' : done ? ic('check') : isNext ? '<span class="now">Następny</span>' : ''}</span></button>`;
    }
  }
  function textHtml(pi, k, read) {
    const facts = D.facts[pi] || {};
    if (k.core.segs) {
      let h = '';
      for (const s of k.core.segs) {
        if (typeof s === 'string') h += esc(s).replace(/\n\s*\n/g, '</p><p>').replace(/\n/g, ' ');
        else { const leg = s[1].some((id) => facts[id]?.y === 'legenda'); h += `<span class="cl${S.srcOn || read ? '' : ''}${S.srcOn ? ' on' : ''}${leg ? ' leg' : ''}" ${S.srcOn ? `role="button" tabindex="0" data-act="receipt" data-pi="${pi}" data-key="${k.key}" data-f="${s[1].join(',')}"` : ''}>${esc(s[0])}</span>`; }
      }
      return `<p>${h}</p>`;
    }
    return esc(k.core.text).split(/\n\s*\n/).map((x) => `<p>${x}</p>`).join('');
  }
  function viewKadr(pi, n) {
    const p = D.places[pi], k = p.kadry.find((x) => x.n === n), i = p.kadry.indexOf(k);
    const prev = p.kadry[i - 1], next = p.kadry[i + 1];
    const srcN = k.core.segs ? k.core.segs.filter((s) => typeof s !== 'string').length : 0;
    const playing = S.track?.key === k.key;
    if (k.intro && !k.core.a) return `<div class="kh"><h2>${esc(p.name)}</h2></div><div class="sec txt">${textHtml(pi, k)}</div>${k.img ? `<img class="photo" src="${k.img}" alt="${esc(p.name)}"><p class="credit">Zdjęcie: ${esc(k.credit || '')}</p>` : ''}`;
    return `${whereLine(pi)}${k.img ? `<img class="photo" src="${k.img}" alt="${esc(k.title)}">${k.credit ? `<p class="credit">Zdjęcie: ${esc(k.credit)}</p>` : ''}` : `${D.live ? '' : `<div class="nophoto">${ic('quiet')}Wnętrze bez zdjęć. Opis i „gdzie stanąć” niżej.</div>`}`}
<div class="kh"><h2>${k.intro ? esc(p.name) : esc(kt(k))}</h2><p class="meta">${k.intro ? esc(k.title) : `${esc(placeName(pi))} · ${nOf(k, p)}`}${k.core.a ? ` · nagranie ${clock(k.core.sec)}` : ''}${k.quiet ? ' · w środku cisza' : ''}</p>
${k.look && !(D.live && guide().id === 'P3') ? `<div class="where"><span class="label">Gdzie stanąć</span><p>${esc(k.look)}</p></div>` : ''}
${!playing && !k.quiet && !D.live ? `<button type="button" class="ghost" data-act="play" data-key="${k.key}">${ic('play')}Posłuchajcie · ${clock(k.core.sec)}</button>` : k.quiet ? `<button type="button" class="ghost" data-act="read" data-key="${k.key}">${ic('book')}Czytaj w środku</button>` : ''}
${k.layers.length ? `<div class="tiles">${k.layers.map((l, li) => `<button type="button" class="tile" data-act="layer" data-key="${k.key}" data-li="${li}"><span class="label">${ic(LAYER_IC[l.kind] || 'info')}${LAYER[l.kind] || 'Dodatek'}</span><b>${esc(l.title)}</b><span class="meta">${clock(l.sec)} · dodatek</span></button>`).join('')}</div>` : ''}</div>
${k.find.length ? `<div class="sec find"><div class="sec-h"><h3>Wypatrzcie</h3></div>${k.find.map((f) => `<label><input type="checkbox">${esc(f)}</label>`).join('')}</div>` : ''}
<div class="sec txt">${k.intro ? '' : '<div class="sec-h"><h3>Tekst nagrania</h3></div>'}${srcN ? `<div class="srcbar"><button type="button" class="switch" data-act="src" aria-pressed="${S.srcOn}"><i></i>Pokaż źródła</button><span class="meta">${srcN} zdań ze źródłem</span></div>` : ''}${textHtml(pi, k)}</div>
${k.next ? `<div class="sec"><span class="label">${ic('walk')}Potem</span><p>${esc(k.next)}</p></div>` : ''}
<div class="sec"><div class="knav"><button type="button" data-act="kadr" data-key="${prev?.key || ''}" ${prev ? '' : 'disabled'}>${ic('back')}${prev ? esc(kt(prev)) : 'Początek'}</button><button type="button" data-act="kadr" data-key="${next?.key || ''}" ${next ? '' : 'disabled'}>${next ? esc(kt(next)) : 'Koniec miejsca'}${ic('chev')}</button></div></div>
${D.live ? '' : '<div class="sec"><div class="fb"><button type="button">Znaleźliśmy</button><button type="button">Nudne albo błąd</button></div></div>'}`;
  }
  function viewReceipt() {
    const { pi, key, f } = S.receipt, k = stopOf(key).k, facts = D.facts[pi] || {};
    const seg = k.core.segs.find((s) => typeof s !== 'string' && s[1].join(',') === f.join(','));
    return `<div class="sec"><button type="button" class="back-row" data-act="unreceipt">${ic('back')}Wróć do tekstu</button>
<p style="font-weight:700;margin-top:6px">${esc(seg ? seg[0] : '')}</p>
${f.map((id) => facts[id]).filter(Boolean).map((x) => { let host = ''; try { host = new URL(x.u).hostname.replace(/^www\./, ''); } catch (e) { /* no url */ } return `<div style="margin-top:18px"><span class="label">${x.y === 'legenda' ? 'Legenda, nie fakt historyczny' : x.y === 'hipoteza' ? 'Hipoteza' : 'Źródło'}</span><p>${esc(x.c)}</p>${x.q ? `<p class="quote">${esc(x.q)}</p>` : ''}<p class="meta" style="margin-top:8px">${esc(host)}</p>${x.t ? `<span class="tier">${TIER[x.t] || esc(x.t)}</span>` : ''}${navigator.onLine ? `<p><a class="linkbtn" href="${esc(x.u)}" target="_blank" rel="noopener">${ic('ext')}Otwórz źródło</a></p>` : '<p class="meta" style="margin-top:8px">Źródło otworzy się po powrocie do sieci.</p>'}</div>`; }).join('')}</div>`;
  }
  function viewPlan(pi) {
    const p = D.places[pi];
    return `<div class="sec"><button type="button" class="back-row" data-act="unplan">${ic('back')}${esc(placeName(pi))}</button>
<div class="planbox" id="planbox">${p.plan || '<p class="pad">Brak planu.</p>'}<div class="zoom"><button type="button" data-act="pz" data-v="1.4" aria-label="Przybliż">+</button><button type="button" data-act="pz" data-v="0.7" aria-label="Oddal">−</button></div></div>
<div class="legend"><span><i style="background:var(--saf);box-shadow:0 0 0 2px var(--fg)"></i>następny</span><span><i style="background:var(--lac)"></i>przed wami</span><span><i style="background:#7d736a"></i>odsłuchany</span><span><i style="background:var(--fg);width:10px;height:10px"></i>brama</span></div>
<p class="cap" style="margin-top:8px">Schemat, nie w skali. Stuknijcie numer, żeby otworzyć kadr.</p></div>`;
  }
  function fixPlan(pi) {
    const svg = $('#planbox svg'); if (!svg) return;
    const p = D.places[pi], nx = nextStop();
    svg.querySelectorAll('.pin').forEach((a) => { const k = p.kadry[+a.dataset.k]; if (!k) return; a.removeAttribute('href'); a.setAttribute('role', 'button'); a.dataset.act = 'kadr'; a.dataset.key = k.key; a.classList.toggle('done', S.done.has(k.key)); a.classList.toggle('cur', !!nx && nx.k.key === k.key); });
    const boxes = [...svg.querySelectorAll('.pin .dot')].map((c) => c.getBoundingClientRect());
    const hit = (r, q) => r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top;
    svg.querySelectorAll('text.pl').forEach((t) => { const r = t.getBoundingClientRect(); if (boxes.some((q) => hit(r, q))) t.style.display = 'none'; else boxes.push(r); });
  }
  const PRESETS = [['k0', 'Ekran główny'], ['p0', 'Dzień: start'], ['day-full', 'Dzień: arkusz pełny'], ['p1', 'W drodze do pałacu (GPS)'], ['p1b', 'W drodze bez GPS'], ['p2', 'Już blisko'], ['p3', 'Jesteście przy przystanku'], ['p4', 'Gra nagranie'], ['p5', 'Pauza'], ['p6', 'Po nagraniu: idźcie dalej'], ['p7', 'Przed wejściem do sal'], ['p8', 'Paczka przed wejściem gra'], ['p9', 'W środku: cisza'], ['k4', 'Tryb czytania'], ['k5', 'Paragon (źródło zdania)'], ['k6', 'Plan miejsca'], ['p10', 'Miejsce skończone'], ['p11', 'Koniec dnia'], ['k7', 'Pobieranie'], ['p12', 'Bez internetu, niepobrany'], ['k8', 'Lokalizacja zablokowana']];
  function viewMenu() {
    return `<div class="sec menu"><button type="button" class="back-row" data-act="unmenu">${ic('back')}Zamknij menu</button>
${D.live ? `<button type="button" class="row" data-act="saver" aria-pressed="${S.saver}"><span class="ph">${ic('battery')}</span><span class="t"><b>Oszczędzanie baterii: ${S.saver ? 'włączone' : 'wyłączone'}</b><span class="meta">GPS tylko, gdy odblokujecie telefon albo stukniecie, ciemny ekran, prostsza mapa</span></span></button>
<button type="button" class="row" data-act="bat"><span class="ph">${ic('info')}</span><span class="t"><b>Ile zjada bateria</b><span class="meta">Dziennik zużycia z tego telefonu</span></span></button>` : ''}
<button type="button" class="row" data-act="simwalk" ${D.live ? 'hidden' : ''}><span class="ph">${ic('walk')}</span><span class="t"><b>Zasymuluj spacer do następnego przystanku</b><span class="meta">Kropka idzie po trasie, pasek liczy metry</span></span></button>
<button type="button" class="row" data-act="theme"><span class="ph">${ic('info')}</span><span class="t"><b>Motyw: ${root.dataset.theme === 'dark' ? 'ciemny' : 'jasny'}</b><span class="meta">Stuknijcie, żeby zmienić</span></span></button>
${D.live ? `<a class="row" href="${D.otherHref}"><span class="ph">${ic('pin')}</span><span class="t"><b>${esc(D.otherTitle)}</b><span class="meta">Przejdź na drugą trasę</span></span></a></div>` : `<div class="sec-h" style="margin-top:16px"><h3>Pokaż stan</h3><span class="meta">prototyp</span></div>
<div class="rows">${PRESETS.map(([id, t]) => `<button type="button" class="row" data-act="preset" data-v="${id}" style="min-height:52px"><span class="t"><b>${t}</b></span>${ic('chev')}</button>`).join('')}</div></div>`}`;
  }
  function viewHome() {
    return `<div class="h-hero" style="background-image:url('${D.cover}')"><div><h1>${esc(D.title)}</h1><p>${pl(places().length, ['miejsce', 'miejsca', 'miejsc'])} · ok.${NB}${visitH()}${NB}h zwiedzania · audio ${D.audioMin}${NB}min</p></div></div>
<button type="button" class="h-go" data-act="openday"><span class="t"><span>${S.done.size ? 'Kontynuujcie' : 'Dziś'}</span><b>${S.done.size ? 'Mapa dnia i następny przystanek' : 'Otwórzcie mapę dnia'}</b></span><span class="pp">${ic('chev')}</span></button>
<div class="sec"><div class="sec-h"><h3>Wszystkie dni</h3></div><div class="rows"><button type="button" class="row" data-act="openday"><img src="${D.cover}" alt=""><span class="t"><b>${esc(D.title)}</b><span class="meta">${pl(places().length, ['miejsce', 'miejsca', 'miejsc'])} · ok.${NB}${visitH()}${NB}h zwiedzania · audio ${D.audioMin}${NB}min</span><span class="okchip" ${D.live ? 'hidden' : ''}>${S.dl.st === 'done' ? `${ic('check')}Na telefonie` : `${ic('download')}Do pobrania · ${MB(D.bytes)}`}</span></span></button></div>${D.live ? `<a class="row" href="${D.otherHref}"><span class="ph">${ic('pin')}</span><span class="t"><b>${esc(D.otherTitle)}</b></span></a>` : '<p class="cap" style="margin-top:8px">W prototypie jeden dzień; w aplikacji tu są wszystkie dni wyjazdu.</p>'}</div>`;
  }
  function viewReader() {
    const st = stopOf(S.reader), p = D.places[st.pi], run = S.inside?.keys || [st.k.key], i = run.indexOf(st.k.key);
    const prev = run[i - 1] && stopOf(run[i - 1]).k, next = run[i + 1] && stopOf(run[i + 1]).k;
    return `<div class="r-top"><p>Cisza · ${esc(placeName(st.pi))} · kadr ${st.k.n} z ${p.kadry.length}</p><button type="button" data-act="unread" aria-label="Zamknij czytanie">${ic('close')}</button></div>
<div class="r-body"><h2>${st.k.n}. ${esc(st.k.title)}</h2>${st.k.look ? `<p class="r-where"><b>Gdzie stanąć.</b> ${esc(st.k.look)}</p>` : ''}<div class="txt">${textHtml(st.pi, st.k, true)}</div></div>
<div class="r-nav"><button type="button" data-act="read" data-key="${prev?.key || ''}" ${prev ? '' : 'disabled'}>${ic('back')}<span>${prev ? `${prev.n}. ${esc(prev.title)}` : 'Pierwsza sala'}</span></button><button type="button" data-act="${next ? 'read' : 'unread'}" data-key="${next?.key || ''}"><span>${next ? `${next.n}. ${esc(next.title)}` : 'Wychodzimy'}</span>${ic('chev')}</button></div>`;
  }

  // ---------- render ----------
  let wake = null;
  const put = (el, h) => { if (el._h !== h) { el._h = h; el.innerHTML = h; } };
  function render() {
    const home = $('#home');
    home.hidden = S.view !== 'home';
    if (S.view === 'home') home.innerHTML = viewHome();
    const rd = $('#reader');
    rd.hidden = !S.reader;
    if (S.reader) { rd.innerHTML = viewReader(); if (!wake) navigator.wakeLock?.request('screen').then((w) => { wake = w; }).catch(() => {}); } else if (wake) { wake.release().catch(() => {}); wake = null; }
    put($('#bar'), strip());
    sheet.classList.toggle('onsite', onSite());
    const body = $('#body');
    const sc = body.scrollTop, sig = [S.view, S.pi, S.n, S.menu, S.bat, !!S.receipt, S.plan].join('|');
    const planWas = S.plan;
    put(body, S.menu ? (S.bat ? viewBat() : viewMenu()) : S.receipt ? viewReceipt() : S.plan != null ? viewPlan(S.plan) : S.view === 'kadr' ? viewKadr(S.pi, S.n) : S.view === 'place' ? viewPlace(S.pi) : viewDay());
    if (sig === render.sig) body.scrollTop = sc; else body.scrollTop = 0;
    render.sig = sig;
    if (planWas != null && !S.menu && !S.receipt) fixPlan(planWas);
    const pl0 = D.places[S.pi];
    $('#back').style.display = D.live && S.view === 'day' && !S.menu && S.plan == null ? 'none' : '';
    $('#ttl').innerHTML = `<span>${S.view === 'kadr' || S.view === 'place' ? esc(placeName(S.pi)) : esc(D.title.split(':')[0])}</span>`;
    if (D.live) chip();
    else {
    const oc = $('#ochip');
    const offNo = S.offline && S.dl.st !== 'done';
    oc.className = 'ochip' + (S.dl.st === 'done' ? ' ok' : offNo ? ' no' : '');
    oc.hidden = S.dl.st === 'none' && !offNo;
    oc.disabled = offNo;
    oc.innerHTML = S.dl.st === 'done' ? `${ic('check')}<span>Offline</span>` : S.dl.st === 'run' ? `<span>Pobieram ${S.dl.pct}%</span>` : '<span>Brak sieci</span>';
    oc.setAttribute('aria-label', S.dl.st === 'done' ? 'Dzień jest na telefonie: szczegóły' : S.dl.st === 'run' ? 'Pobieranie: szczegóły' : 'Brak internetu');
    }
    root.classList.toggle('sheet-max', S.sheet === 'max');
    const lc = $('#locate');
    lc.className = 'fab locate' + (S.gps.on ? (S.moved ? ' recenter' : asleep() ? '' : ' on') : '');
    if (D.live) { const b = $('#saver'); b.hidden = false; b.classList.toggle('on', S.saver); b.setAttribute('aria-pressed', S.saver); b.querySelector('span').textContent = S.saver ? 'Oszczędzam' : 'Oszczędzaj'; }
    sizeSheet();
    drawMap();
    tick();
  }

  // ---------- sheet heights ----------
  const sheet = $('#sheet');
  let dragH = null;
  function heights() {
    const vh = innerHeight, min = $('#grip').offsetHeight + $('#bar').offsetHeight;
    return { min, mid: Math.max(min + 120, Math.round(vh * (D && D.live ? (S.view === 'kadr' ? 0.64 : 0.5) : 0.4))), max: Math.round(vh * 0.92) };
  }
  function sizeSheet() {
    sheet.classList.toggle('min', S.sheet === 'min' && dragH == null);
    const h = heights(), v = dragH ?? h[S.sheet];
    root.style.setProperty('--sheeth', v + 'px');
  }
  (() => {
    let y0 = 0, h0 = 0, t0 = 0, moved = false;
    const down = (e) => { if (e.target.closest('button,a,input')) return; y0 = e.clientY; h0 = heights()[S.sheet]; t0 = Date.now(); moved = false; sheet.classList.add('drag'); e.currentTarget.setPointerCapture(e.pointerId); };
    const move = (e) => { if (!sheet.classList.contains('drag')) return; const dy = y0 - e.clientY; if (Math.abs(dy) > 6) moved = true; const h = heights(); dragH = Math.max(h.min, Math.min(h.max, h0 + dy)); sizeSheet(); };
    const up = (e) => {
      if (!sheet.classList.contains('drag')) return; sheet.classList.remove('drag');
      const h = heights();
      if (!moved) { if (e.currentTarget.id === 'grip') S.sheet = S.sheet === 'min' ? 'mid' : S.sheet === 'mid' ? 'max' : 'min'; }
      else { const v = (y0 - e.clientY) / Math.max(1, Date.now() - t0), cur = dragH; S.sheet = v > 0.5 ? (S.sheet === 'min' ? 'mid' : 'max') : v < -0.5 ? (S.sheet === 'max' ? 'mid' : 'min') : ['min', 'mid', 'max'].sort((a, b) => Math.abs(h[a] - cur) - Math.abs(h[b] - cur))[0]; }
      dragH = null; sizeSheet(); padMap();
    };
    for (const el of [$('#grip'), $('#bar')]) { el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); }
  })();

  // ---------- map ----------
  const markers = { places: [], kadry: [], me: null };
  function addOverlays() {
    if (!map.getSource('route')) {
      map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addSource('tonext', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addSource('acc', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addSource('ends', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'acc', type: 'fill', source: 'acc', paint: { 'fill-color': '#1f6fe0', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': root.dataset.theme === 'dark' ? '#14100e' : '#ffffff', 'line-width': ['case', ['get', 'active'], 11, 7] } });
      map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['get', 'done'], '#8d837a', '#a3161a'], 'line-width': ['case', ['get', 'active'], 7, 4], 'line-opacity': ['case', ['get', 'active'], 1, ['get', 'done'], 0.7, 0.55] } });
      map.addLayer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': '#a3161a', 'circle-stroke-width': 4 } });
      map.addSource('walk', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'walk-case', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 11 } });
      map.addLayer({ id: 'walk', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1f6fe0', 'line-width': 7 } });
      map.addLayer({ id: 'tonext', type: 'line', source: 'tonext', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1f6fe0', 'line-width': 4, 'line-dasharray': [0.5, 2] } });
    }
  }
  function mk(cls, num, name, side, act, data) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = `mk ${cls}${side === 'left' ? ' left' : ''}`;
    el.innerHTML = `<span class="num">${num}</span>${name ? `<span class="nm">${esc(name)}</span>` : ''}`;
    el.dataset.act = act; Object.assign(el.dataset, data);
    el.setAttribute('aria-label', name ? `${num}. ${name}` : `Przystanek ${num}`);
    return el;
  }
  function buildMarkers() {
    const ps = places();
    for (const p of ps) {
      const midLon = ps.reduce((a, q) => a + q.ll[1], 0) / ps.length;
      const side = !D.live && p.ll[1] > midLon + 0.0015 ? 'left' : 'right';
      const at = (p.kadry[0] && p.kadry[0].ll) || p.ll;
      const m = new maplibregl.Marker({ element: mk('', p.num, placeName(p.pi), side, 'place', { pi: p.pi }), anchor: side === 'left' ? 'right' : 'left', offset: [side === 'left' ? 18 : -18, 0] }).setLngLat([at[1], at[0]]);
      m._pi = p.pi; markers.places.push(m);
      for (const k of p.kadry) {
        if (!k.ll || k.intro) continue;
        const prevSame = p.kadry.find((q) => q !== k && !q.intro && q.n < k.n && q.ll && hav(q.ll, k.ll) < 4);
        if (prevSame) { const host = markers.kadry.find((x) => x._key === prevSame.key) || markers.kadry.find((x) => x._grp && x._grp.includes(prevSame.key)); if (host) { host._grp = (host._grp || [host._key]).concat(k.key); host.getElement().querySelector('.num').textContent = `${prevSame.n}–${k.n}`; host.getElement().classList.add('grp'); } continue; }
        const km = new maplibregl.Marker({ element: mk('small', k.n, '', 'right', 'kadr', { key: k.key }) }).setLngLat([k.ll[1], k.ll[0]]);
        km._pi = p.pi; km._key = k.key; markers.kadry.push(km);
      }
    }
    const me = document.createElement('div'); me.className = 'me'; me.innerHTML = '<b></b><i></i>';
    markers.me = new maplibregl.Marker({ element: me, rotationAlignment: 'map' }).setLngLat([0, 0]);
    markers.me.getElement().style.zIndex = D.live ? '5' : '0';
    markers.places.concat(markers.kadry).forEach((m) => { m.getElement().style.zIndex = '2'; });
  }
  function circle(ll, r) { const pts = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * 2 * Math.PI; pts.push([ll[1] + (r / (R * Math.cos(ll[0] * RAD))) / RAD * Math.sin(a), ll[0] + (r / R) / RAD * Math.cos(a)]); } return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] } }; }
  const setSrc = (id, d) => { const x = map.getSource(id), j = JSON.stringify(d); if (x._j !== j) { x._j = j; x.setData(d); } };
  const pixels = () => (qs.get('pr') ? +qs.get('pr') : Math.min(devicePixelRatio || 1, S.saver ? 1.5 : 2));
  function drawMap() {
    if (!map) return;
    if (!map.isStyleLoaded() || !map.getSource('route')) { if (!drawMap.wait) { drawMap.wait = true; map.once('idle', () => { drawMap.wait = false; addOverlays(); drawMap(); }); } return; }
    const nx = nextStop(), inPlace = S.view === 'place' || S.view === 'kadr' || S.plan != null;
    const feats = [];
    for (const [key, lg] of Object.entries(D.legs)) {
      const st = stopOf(key); if (!st) continue;
      const between = st.k.n === 1;
      const vis = placeKadry(D.places[st.pi]).includes(st.k);
      if (!vis || (D.live && S.gps.on && S.gps.ll)) continue;
      if (inPlace ? !(st.pi === S.pi || (between && st.pi === S.pi)) : !between) continue;
      feats.push({ type: 'Feature', properties: { done: S.done.has(key), active: !!nx && (nx.k.key === key || (!!nx.k.intro && st.pi === nx.pi && between)) }, geometry: { type: 'LineString', coordinates: lg.line } });
    }
    setSrc('route', { type: 'FeatureCollection', features: feats });
    const act0 = feats.find((f) => f.properties.active);
    setSrc('ends', { type: 'FeatureCollection', features: act0 && !(S.gps.on && S.gps.ll) ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: act0.geometry.coordinates[0] } }] : [] });
    const showMe = S.gps.on && S.gps.ll;
    if (D.live) {
      const lead = showMe && nx && (S.track ? D.places[S.track.pi].noMap && nx.pi !== S.here && nx.pi !== atPlace() : ['P1', 'FIN'].includes(guide().id));
      const w = lead ? walk(nx.pi) : null, L = (c) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c.map((p) => [p[1], p[0]]) } }), e = w && ((undone(nx.pi)?.k.ll) || D.places[nx.pi].ll), cur0 = S.track ? stopOf(S.track.key) : nx, target = cur0 && cur0.pi === S.pi && cur0.k.ll;
      setSrc('walk', { type: 'FeatureCollection', features: w && w.line.length > 1 ? [L(w.line)] : [] });
      setSrc('tonext', { type: 'FeatureCollection', features: w ? [L([S.gps.ll, w.line[0]]), L([w.line[w.line.length - 1], e])] : lead ? [L([S.gps.ll, D.places[nx.pi].ll])] : showMe && inPlace && target && hav(S.gps.ll, target) > 8 ? [L([S.gps.ll, target])] : [] });
    } else setSrc('tonext', { type: 'FeatureCollection', features: showMe && nx && hav(S.gps.ll, nx.k.ll) > 25 && remaining(nx).m > 0 && (D.live || !legNear(nx)) ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[S.gps.ll[1], S.gps.ll[0]], [nx.k.ll[1], nx.k.ll[0]]] } }] : [] });
    setSrc('acc', { type: 'FeatureCollection', features: showMe ? [circle(S.gps.ll, S.gps.acc)] : [] });
    const g = guide(), cur = S.track?.key || (D.live && S.view === 'kadr' && D.places[S.pi].kadry.find((k) => k.n === S.n)?.key) || (g.nx && g.nx.k.key), cur1 = cur && cur.replace(/-0$/, '-1');
    for (const m of markers.places) {
      const p = D.places[m._pi], ks = points(p), done = ks.every((k) => S.done.has(k.key)), isNext = nx && nx.pi === p.pi;
      const show = !inPlace || p.pi !== S.pi;
      const el = m.getElement(); el.classList.toggle('done', done); el.classList.toggle('next', !!isNext && !inPlace);
      if (show) m.addTo(map); else m.remove();
    }
    for (const m of markers.kadry) {
      const st = stopOf(m._key), vis = inPlace && m._pi === S.pi && placeKadry(D.places[m._pi]).includes(st.k);
      const keys = m._grp || [m._key];
      const el = m.getElement(); el.classList.toggle('done', keys.every((k) => S.done.has(k))); el.classList.toggle('next', keys.includes(cur1)); el.style.zIndex = keys.includes(cur1) ? '4' : '2';
      if (vis) m.addTo(map); else m.remove();
    }
    if (showMe) { markers.me.setLngLat([S.gps.ll[1], S.gps.ll[0]]).addTo(map); const el = markers.me.getElement(); el.classList.toggle('stale', !gpsGood()); el.querySelector('b').style.transform = `rotate(${S.gps.hd ?? 0}deg)`; el.querySelector('b').style.display = S.gps.hd == null ? 'none' : ''; } else markers.me.remove();
  }
  function declutter() {
    if (!D.live || !map) return;
    const ms = markers.places.filter((m) => m.getElement().isConnected).sort((a, b) => b.getElement().classList.contains('next') - a.getElement().classList.contains('next'));
    const hit = (r, q) => r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top;
    ms.forEach((m) => { const el = m.getElement(), nx = el.classList.contains('next'); el.classList.remove('tiny'); el.style.zIndex = nx ? '4' : '2'; });
    const grow = (r, k) => ({ left: r.left - k, right: r.right + k, top: r.top - k, bottom: r.bottom + k });
    const taken = [];
    if (markers.me && markers.me.getElement().isConnected) taken.push({ m: null, r: markers.me.getElement().getBoundingClientRect() });
    for (const m of ms) {
      const el = m.getElement(), r = grow(el.querySelector('.num').getBoundingClientRect(), 2);
      if (!el.classList.contains('next') && taken.some((t) => hit(r, t.r))) { el.classList.add('tiny'); el.style.zIndex = '1'; } else taken.push({ m, r });
    }
    const fab = $('#locate').getBoundingClientRect(); if (fab.width) taken.push({ m: null, r: fab });
    for (const m of ms) {
      const nm = m.getElement().querySelector('.nm'); if (!nm) continue;
      if (m.getElement().classList.contains('tiny')) { nm.style.visibility = 'hidden'; continue; }
      nm.style.visibility = 'visible';
      const r = nm.getBoundingClientRect();
      if (r.right > innerWidth - 2 || r.left < 2 || taken.some((t) => t.m !== m && hit(r, t.r))) nm.style.visibility = 'hidden'; else taken.push({ m: null, r });
    }
  }
  function legNear(st) { const lg = legOf(st.k.key); if (!lg || !S.gps.ll) return false; return lg.line.some((c) => hav(S.gps.ll, [c[1], c[0]]) < 40); }
  function pad() { const h = heights()[S.sheet]; const b = Math.min(h, innerHeight * (D && D.live ? 0.66 : 0.6)); return D && D.live ? { top: 104, bottom: b + 88, left: 40, right: S.view === 'day' ? 138 : 56 } : { top: 84, bottom: b + 96, left: 56, right: 56 }; }
  function padMap() { frame(); }
  function frame(opts = {}) {
    if (!map) return;
    if (D.live && (S.saver || opts.auto || document.hidden)) opts = { ...opts, instant: true };
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    const pts = [];
    const nav = D.live && S.gps.ll && (S.view === 'day' || (S.view === 'kadr' && D.places[S.pi].noMap));
    if (nav) opts = { ...opts, withMe: true };
    if (S.view === 'kadr') { const k = stopOf(D.places[S.pi].kadry.find((x) => x.n === S.n).key).k; if (k.ll && D.live && S.gps.ll && hav(S.gps.ll, k.ll) < 250) { const b = new maplibregl.LngLatBounds(); [k.ll, S.gps.ll].forEach((p) => b.extend([p[1], p[0]])); map.fitBounds(b, { padding: { ...pad(), right: 70, left: 70 }, maxZoom: 18.9, duration: opts.instant ? 0 : 700 }); return; } if (k.ll) { map.easeTo({ center: [k.ll[1], k.ll[0]], zoom: 18.6, padding: pad(), duration: opts.instant ? 0 : 600 }); return; } }
    if (S.view === 'place' || S.plan != null) D.places[S.pi].kadry.forEach((k) => k.ll && pts.push(k.ll));
    else places().forEach((p) => pts.push(p.ll));
    if (opts.withMe && S.gps.ll) { pts.length = 0; pts.push(S.gps.ll); const nx = nextStop(); if (nx) { pts.push(nx.k.ll); if (S.view === 'day' || nav) { pts.push(D.places[nx.pi].ll); const w = D.live && walk(nx.pi); if (w) w.line.forEach((p) => pts.push(p)); } } }
    if (opts.leg) { const nx = nextStop(); const lg = nx && legOf(nx.k.key); if (lg) { pts.length = 0; lg.line.forEach((c) => pts.push([c[1], c[0]])); } }
    if (!pts.length) return;
    const b = new maplibregl.LngLatBounds(); pts.forEach((p) => b.extend([p[1], p[0]]));
    map.fitBounds(b, { padding: pad(), maxZoom: D.live && S.view === 'day' ? 17.4 : S.view === 'day' && !opts.withMe && !opts.leg ? 16.2 : 18.6, duration: opts.instant ? 0 : 600 });
    S.moved = false;
  }
  async function initMap() {
    const base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    const buf = await (await fetch(U('map/' + (D.mapFile || 'lp.pmtiles')))).arrayBuffer();
    const src = { getKey: () => 'lp', getBytes: async (o, l) => ({ data: buf.slice(o, o + l) }) };
    const protocol = new pmtiles.Protocol();
    protocol.add(new pmtiles.PMTiles(src));
    maplibregl.addProtocol('pmtiles', protocol.tile);
    const style = async (t) => { const s = await (await fetch(U(`map/style-${t}.json`))).json(); s.glyphs = base + 'map/fonts/{fontstack}/{range}.pbf'; return s; };
    map = new maplibregl.Map({ container: 'map', pixelRatio: pixels(), fadeDuration: 0, canvasContextAttributes: { contextType: qs.get('gl') === '2' ? 'webgl2' : 'webgl' }, style: await style(root.dataset.theme), center: D.center || [102.139, 19.892], zoom: 15, attributionControl: false, pitchWithRotate: false, dragRotate: false, maxZoom: 19.5, minZoom: 12 });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-left');
    map._styleFor = style;
    map.on('style.load', () => { addOverlays(); drawMap(); });
    map.on('error', (e) => console.error('map error', e.error && (e.error.message || e.error), e.sourceId || ''));
    map.on('load', () => { $('#mapwait').hidden = true; addOverlays(); drawMap(); frame({ instant: true }); });
    if (map.isStyleLoaded()) { addOverlays(); drawMap(); }
    map.on('render', bat.frame);
    map.on('moveend', declutter); map.on('idle', declutter);
    map.on('dragstart', () => { if (S.gps.on) { S.moved = true; render(); } });
    buildMarkers();
  }

  // ---------- GPS (real on a phone, simulated in the menu) ----------
  // Battery: GPS is on only while one position is being found. Saver: one position per look at the phone or tap.
  let watch = null, simIv = null, pollT = null, busy = false, still = 0, fails = 0, since = 0;
  const asleep = () => D.live && S.saver && S.gps.on && !busy && !gpsGood();
  // seconds to the next position; null = none until you touch the phone, unlock it or the recording ends
  function every() {
    if (S.saver) return null;
    if (S.track && S.here != null) return null;
    if (!S.gps.ll) return 5;
    let t = 60; const g = guide(), nx = nextStop();
    if (g.id === 'P3') t = 25;
    else if (nx) { const w = walk(nx.pi), d = w ? Math.min(w.turn ? w.turn.m : Infinity, w.m - 45) : remaining(nx).m - 45; t = Math.max(8, Math.min(45, (d - 25) / 1.4 * 0.7)); }
    return Math.min(60, t * Math.min(3, 1 + still * 0.5));
  }
  function poll(tries = 0) {
    clearTimeout(pollT); pollT = 0;
    if (!S.gps.on || document.hidden || busy) return;
    busy = true; since = Date.now(); if (S.saver) render();
    const end = () => { busy = false; bat.gps(Date.now() - since); clearTimeout(pollT); pollT = 0; };
    const next = (sec) => { if (sec != null) pollT = setTimeout(poll, sec * 1000); else if (S.saver) pollT = setTimeout(render, 76000); };
    navigator.geolocation.getCurrentPosition((p) => {
      end();
      if (p.coords.accuracy > 40 && tries < 2 && S.gps.ll) { pollT = setTimeout(() => poll(tries + 1), 1500); return; }
      fails = 0; const was = S.gps.ll; onFix(p); still = was && hav(was, S.gps.ll) < 8 ? still + 1 : 0; next(every());
    }, (e) => { end(); if (e.code === 1) { S.gps.on = false; S.gps.denied = true; } else { fails++; next(S.saver && fails > 1 ? null : Math.min(120, 8 * 2 ** (fails - 1))); } render(); }, { enableHighAccuracy: true, maximumAge: 4000, timeout: 15000 });
  }
  // after any tap: if the next position should be planned and is not (a recording was stopped), plan it
  function ensure() { if (D.live && S.gps.on && !busy && !pollT && !document.hidden && every() != null) poll(); }
  function wakeGps() { still = fails = 0; if (D.live && S.gps.on) poll(); }
  document.addEventListener('visibilitychange', () => { bat.note(); if (!document.hidden) { render(); if (!(S.track && S.here != null) && Date.now() - S.gps.t > 15000) wakeGps(); } else { clearTimeout(pollT); pollT = 0; } });
  // a touch means you are looking: refresh an old position (not in the saver, there it is the button's job)
  document.addEventListener('pointerdown', () => { if (D && D.live && !S.saver && S.gps.on && !(S.track && S.here != null) && Date.now() - S.gps.t > 20000) wakeGps(); }, { passive: true });

  // ---------- battery log: kept only on this phone, no positions in it ----------
  // row = [time, level 0..1, charging, screen on, recording plays, saver, s of GPS so far, positions so far, map frames so far, build, first row of a visit]
  const bat = (() => {
    let b = null, ms = 0, n = 0, frames = 0, rows = LS.get('bat', []), first = 1;
    const note = () => {
      if (!b || !D || !D.live) return;
      const st = [b.level, b.charging ? 1 : 0, document.hidden ? 0 : 1, S.track && !player.paused() ? 1 : 0, S.saver ? 1 : 0], l = rows[rows.length - 1];
      if (!first && l && st.every((x, i) => x === l[i + 1])) return;
      rows.push([Date.now(), ...st, Math.round(ms / 1000), n, frames, window.BUILD || '', first]); first = 0; if (rows.length > 800) rows = rows.slice(-800); LS.set('bat', rows);
    };
    if (navigator.getBattery) navigator.getBattery().then((x) => { b = x; x.addEventListener('levelchange', () => { note(); if (S.bat) render(); }); x.addEventListener('chargingchange', note); note(); }).catch(() => {});
    // what one state costs: time and percent between rows, the state is that of the earlier row
    const sum = (from = Date.now() - 12 * 3600e3) => {
      const G = {}, r = rows.filter((x) => x[0] >= from); if (b) r.push([Date.now(), b.level, b.charging ? 1 : 0, 0, 0, 0, Math.round(ms / 1000), n, frames, '', 0]);
      for (let i = 1; i < r.length; i++) {
        const p = r[i - 1], q = r[i]; if (p[2] || q[2] || q[1] > p[1]) continue;
        const k = q[10] ? 'closed' : !p[3] ? (p[4] ? 'audio' : 'pocket') : p[5] ? 'saver' : 'screen', g = G[k] = G[k] || { ms: 0, pct: 0, gps: 0, n: 0 };
        g.ms += q[0] - p[0]; g.pct += (p[1] - q[1]) * 100; if (!q[10]) { g.gps += q[6] - p[6]; g.n += q[7] - p[7]; }
      }
      return G;
    };
    return { note, gps: (t) => { ms += t; n++; }, frame: () => { frames++; }, sum, level: () => b && Math.round(b.level * 100), has: () => !!b, text: () => JSON.stringify({ phone: navigator.userAgent, now: Date.now(), rows }) };
  })();
  function viewBat() {
    const G = bat.sum(), name = { screen: 'Ekran włączony', saver: 'Ekran włączony, oszczędzanie', audio: 'Nagranie przy zgaszonym ekranie', pocket: 'Zgaszony ekran, apka otwarta', closed: 'Apka zamknięta' };
    const row = (k) => { const g = G[k]; if (!g || g.ms < 60000) return ''; const min = Math.round(g.ms / 60000), p = Math.round(g.pct); return `<div class="batrow"><b>${name[k]}</b><span class="meta">${min}${NB}min, ubyło ${p}%${min >= 20 && p >= 2 ? ` (ok.${NB}${Math.round(g.pct / g.ms * 3600e3)}% na godzinę)` : ''}${g.n ? ` · GPS włączony ${Math.round(g.gps / 60) ? Math.round(g.gps / 60) + NB + 'min' : g.gps + NB + 's'}` : ''}</span></div>`; };
    const L = Object.keys(name).map(row).join('');
    return `<div class="sec menu"><button type="button" class="back-row" data-act="unbat">${ic('back')}Menu</button><h2>Bateria${bat.has() ? `: ${bat.level()}%` : ''}</h2>
${!bat.has() ? '<p style="margin-top:10px">Ta przeglądarka nie podaje stanu baterii.</p>' : L || '<p style="margin-top:10px">Dziennik dopiero się zaczął. Zajrzyjcie tu po kilkunastu minutach.</p>'}
<p class="meta" style="margin-top:12px">To zużycie całego telefonu z ostatnich 12 godzin, w pełnych procentach. Zapis zostaje na telefonie i nie zawiera miejsc, w których byliście.</p>
<button type="button" class="solid" data-act="batcopy">${S.batCopied ? 'Skopiowane' : 'Kopiuj dziennik'}</button></div>`;
  }
  function setSaver(on) {
    S.saver = on; LS.set('saver', on); still = fails = 0; clearTimeout(pollT); bat.note();
    root.classList.toggle('saver', on);
    const t = on ? 'dark' : dayTheme();
    if (map) map.setPixelRatio(pixels());
    if (t !== root.dataset.theme) { root.dataset.theme = t; if (map) map._styleFor(t).then((x) => map.setStyle(x, { diff: false })); }
    render(); if (S.gps.on && !(S.track && S.here != null)) poll();
  }
  function gpsOn() {
    if (!('geolocation' in navigator)) { S.gps.denied = true; render(); return; }
    S.gps.on = true; S.gps.sim = false; render();
    if (D.live) { poll(); return; }
    watch = navigator.geolocation.watchPosition(onFix, (e) => { if (e.code !== 1) { render(); return; } S.gps.on = false; S.gps.denied = true; render(); }, { enableHighAccuracy: true, maximumAge: 2000 });
  }
  function onFix(p) {
      if (S.gps.sim) return;
      S.gps.n = (S.gps.n || 0) + 1;
      const prev = S.gps.ll; S.gps.ll = [p.coords.latitude, p.coords.longitude]; S.gps.acc = p.coords.accuracy; S.gps.t = Date.now();
      if (p.coords.heading != null && !Number.isNaN(p.coords.heading)) S.gps.hd = p.coords.heading; else if (prev && hav(prev, S.gps.ll) > 3) S.gps.hd = bearing(prev, S.gps.ll);
      if (D.live && S.here != null && toPlace(D.places[S.here]) > 200) S.here = null;
      if (!S.gpsFramed) { S.gpsFramed = true; if (D.live && S.goalAuto) S.goal = null; nextStop(); S.framedAt = S.gps.ll; frame({ withMe: true }); }
      else if (D.live && (S.view === 'day' || S.view === 'kadr') && !S.moved && (!S.framedAt || hav(S.framedAt, S.gps.ll) > (S.view === 'kadr' ? 8 : 20))) { S.framedAt = S.gps.ll; frame({ withMe: true, auto: true }); }
      render(); arrive();
  }
  function simWalk() {
    clearInterval(simIv); if (watch != null) { navigator.geolocation.clearWatch(watch); watch = null; }
    let nx = nextStop(); if (!nx) return;
    if (nx.k.quiet) { S.packDone.add(nx.k.key); }
    const lg = legOf(nx.k.key); const line = lg && lg.line.length > 1 ? lg.line.map((c) => [c[1], c[0]]) : [[nx.k.ll[0] - 0.003, nx.k.ll[1] - 0.002], nx.k.ll];
    const segs = []; let tot = 0; for (let i = 0; i < line.length - 1; i++) { const d = hav(line[i], line[i + 1]); segs.push(d); tot += d; }
    const startAt = Math.max(0, tot - 520), steps = 40;
    S.gps = { ...S.gps, on: true, sim: true, acc: 12, t: Date.now(), denied: false };
    S.menu = false; S.sheet = 'min'; S.justEnded = S.justEnded || null;
    let s = 0;
    const at = (dist) => { let acc = 0; for (let i = 0; i < segs.length; i++) { if (acc + segs[i] >= dist) { const f = (dist - acc) / (segs[i] || 1); return { ll: [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f], hd: bearing(line[i], line[i + 1]) }; } acc += segs[i]; } return { ll: line[line.length - 1], hd: S.gps.hd }; };
    const p0 = at(startAt); S.gps.ll = p0.ll; S.gps.hd = p0.hd;
    frame({ withMe: true });
    simIv = setInterval(() => { s++; const p = at(startAt + (tot - startAt - 8) * Math.min(1, s / steps)); S.gps.ll = p.ll; S.gps.hd = p.hd; S.gps.t = Date.now(); render(); if (s >= steps) clearInterval(simIv); }, 600);
    render();
  }

  // ---------- presets (prototype review) ----------
  function at(key, back) { const st = stopOf(key), lg = legOf(key); if (!lg) return st.k.ll; const pts = lg.line.map((c) => [c[1], c[0]]); let rem = back; for (let i = pts.length - 1; i > 0; i--) { const d = hav(pts[i - 1], pts[i]); if (d >= rem) { const f = rem / d; return [pts[i][0] + (pts[i - 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i - 1][1] - pts[i][1]) * f]; } rem -= d; } return pts[0]; }
  function doneUntil(key) { S.done.clear(); S.intro = true; for (const s of stops()) { if (s.k.key === key) break; S.done.add(s.k.key); } D.places[0].kadry.forEach((k) => S.done.add(k.key)); }
  function preset(id) {
    player.stop(); clearInterval(simIv);
    Object.assign(S, { view: 'day', pi: null, n: null, sheet: 'mid', mode: 'full', intro: false, track: null, justEnded: null, inside: null, reader: null, receipt: null, plan: null, menu: false, srcOn: false, moreInfo: false, offline: false, moved: false });
    S.done = new Set(); S.packDone = new Set(); S.dismissed = new Set();
    S.gps = { on: false, ll: null, acc: 12, hd: null, t: 0, sim: true, denied: false };
    S.dl = { st: 'done', pct: 100 };
    const gpsAt = (ll, hd) => { S.gps = { on: true, ll, acc: 12, hd, t: Date.now() + 1e9, sim: true, denied: false }; };
    const pal = D.places[2];
    switch (id) {
      case 'k0': S.view = 'home'; S.dl = { st: 'none', pct: 0 }; break;
      case 'p0': S.dl = { st: 'none', pct: 0 }; break;
      case 'day-full': S.sheet = 'max'; S.dl = { st: 'none', pct: 0 }; doneUntil('1-1'); S.done.clear(); S.intro = true; break;
      case 'p1': doneUntil('2-1'); S.justEnded = null; S.sheet = 'min'; gpsAt(at('2-1', 450), 225); break;
      case 'p1b': doneUntil('2-1'); S.sheet = 'mid'; break;
      case 'p2': doneUntil('2-1'); S.sheet = 'min'; gpsAt(at('2-1', 45), 230); break;
      case 'p3': doneUntil('2-1'); S.view = 'place'; S.pi = 2; S.sheet = 'mid'; gpsAt([pal.kadry[0].ll[0] + 0.00005, pal.kadry[0].ll[1] - 0.00004], 200); break;
      case 'p4': case 'p5': doneUntil('2-2'); S.view = 'kadr'; S.pi = 2; S.n = 2; playStop('2-2'); if (id === 'p5') setTimeout(() => { player.seek(42); player.toggle(); }, 1500); else setTimeout(() => player.seek(42), 1500); break;
      case 'p6': doneUntil('2-3'); S.justEnded = '2-2'; S.view = 'place'; S.pi = 2; S.sheet = 'mid'; break;
      case 'p7': doneUntil('2-4'); S.view = 'place'; S.pi = 2; S.sheet = 'mid'; break;
      case 'p8': doneUntil('2-5'); S.view = 'place'; S.pi = 2; S.sheet = 'min'; playStop('2-5', ['2-4', '2-5', '2-6', '2-7']); break;
      case 'p9': doneUntil('2-8'); ['2-4', '2-5', '2-6', '2-7'].forEach((k) => S.packDone.add(k)); S.inside = { pi: 2, keys: ['2-4', '2-5', '2-6', '2-7'] }; S.view = 'place'; S.pi = 2; S.sheet = 'min'; break;
      case 'k4': doneUntil('2-8'); ['2-4', '2-5', '2-6', '2-7'].forEach((k) => S.packDone.add(k)); S.inside = { pi: 2, keys: ['2-4', '2-5', '2-6', '2-7'] }; S.view = 'place'; S.pi = 2; S.reader = '2-6'; break;
      case 'k5': { doneUntil('2-3'); S.view = 'kadr'; S.pi = 2; S.n = 2; S.sheet = 'max'; S.srcOn = true; const k = pal.kadry[1]; const seg = (k.core.segs || []).find((s) => typeof s !== 'string'); if (seg) S.receipt = { pi: 2, key: k.key, f: seg[1] }; break; }
      case 'k6': doneUntil('2-3'); S.view = 'place'; S.pi = 2; S.plan = 2; S.sheet = 'max'; break;
      case 'p10': doneUntil('3-1'); S.justEnded = '2-8'; S.sheet = 'min'; break;
      case 'p11': doneUntil('zzz'); S.justEnded = null; break;
      case 'k7': S.dl = { st: 'run', pct: 42 }; S.sheet = 'max'; S.intro = true; break;
      case 'p12': S.dl = { st: 'none', pct: 0 }; S.offline = true; S.intro = true; doneUntil('2-1'); break;
      case 'k8': doneUntil('2-1'); S.gps.denied = true; S.sheet = 'min'; break;
    }
    render();
    frame({ instant: true, withMe: ['p1', 'p2'].includes(id), leg: ['p1b', 'p6', 'p10', 'k8'].includes(id) });
    $('#body').scrollTop = 0;
    if (id === 'p1' || id === 'p2') { S.gps.t = Date.now() + 1e9; }
  }

  // ---------- offline (live): the whole guide is kept on the phone, by itself, after the first opening ----------
  const A = window.ASSETS || {}, U = (p) => (A[p] ? `${p}?h=${A[p]}` : p);
  const PRE = 'live:' + location.pathname.replace(/[^/]*$/, '') + ':';
  let keeping = false;
  async function keep() {
    if (keeping || !window.BUILD || !('serviceWorker' in navigator) || !('caches' in window)) return;
    keeping = true;
    try {
      await navigator.serviceWorker.register('sw.js');
      const name = PRE + window.BUILD, c = await caches.open(name), olds = (await caches.keys()).filter((k) => k.startsWith(PRE) && k !== name);
      if (await c.match('complete')) { S.dl = { st: 'done', pct: 100, seen: true }; }
      else {
        S.dl = { st: 'run', pct: 0 }; chip();
        const L = await (await fetch('files.json?net=' + window.BUILD, { cache: 'no-store' })).json(), sum = L.reduce((a, f) => a + f[1], 0); let got = 0;
        const one = async ([u, b]) => {
          if (!(await c.match(u))) {
            let r = null; for (const k of olds) { r = await (await caches.open(k)).match(u); if (r) break; }
            for (let t = 0; !r && t < 3; t++) { try { const x = await fetch(u + (u.includes('?') ? '&' : '?') + 'net', { cache: 'no-store' }); if (x.ok) r = x; } catch (e) { await new Promise((z) => setTimeout(z, 1500 * (t + 1))); } }
            if (!r) throw new Error(u);
            await c.put(u, r);
          }
          got += b; const p = Math.floor(100 * got / sum); if (p !== S.dl.pct) { S.dl.pct = p; chip(); }
        };
        const queue = [...L]; await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await one(queue.shift()); }));
        await c.put('complete', new Response('1'));
        for (const k of olds) await caches.delete(k);
        S.dl = { st: 'done', pct: 100 }; setTimeout(() => { S.dl.seen = true; chip(); }, 8000);
        try { navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* not supported */ }
      }
    } catch (e) { S.dl = { st: 'none', pct: S.dl.pct }; S.dl.err = String(e.message || e); }
    keeping = false; chip(); const cap = $('#offcap'); if (cap) cap.textContent = offTxt();
  }
  addEventListener('online', () => { if (D && D.live && S.dl.st !== 'done') keep(); });

  // ---------- actions ----------
  function act(a, el = {}) {
    const ds = el.dataset || {};
    switch (a) {
      case 'intro': playStop(D.places[0].kadry[0].key); break;
      case 'skipintro': S.intro = true; render(); break;
      case 'play': if (ds.key) { const st = stopOf(ds.key); if (st.pi === 0) S.intro = true; playStop(ds.key); } break;
      case 'here': { const g = guide(); const nx = g.nx || nextStop(); if (!nx) break; if (nx.k.quiet) { S.packDone.delete(nx.k.key); render(); break; } if (!D.live && (S.view !== 'day' || nx.k.n === 1)) { S.view = 'place'; S.pi = nx.pi; frame(); } playStop(nx.k.key); break; }
      case 'repeat': if (S.justEnded) playStop(S.justEnded); break;
      case 'dismiss': S.dismissed.add(ds.key); render(); break;
      case 'toggle': player.toggle(); break;
      case 'b15': player.seek(player.t() - 15); break;
      case 'skip': player.stop(); onEnded(); break;
      case 'opentrack': if (S.track) { const st = stopOf(S.track.key); S.view = 'kadr'; S.pi = st.pi; S.n = st.k.n; S.sheet = 'max'; render(); frame(); } break;
      case 'pack': { const nx = ds.key ? stopOf(ds.key) : nextStop(); const run = quietRun(nx).map((k) => k.key); playStop(run[0], run); break; }
      case 'readnow': { const nx = nextStop(); const run = quietRun(nx).map((k) => k.key); run.forEach((k) => S.packDone.add(k)); S.inside = { pi: nx.pi, keys: run }; S.reader = run[0]; render(); break; }
      case 'read': if (ds.key) { S.reader = ds.key; render(); } break;
      // "Wychodzimy" (data-key="") ends the silent part; × only closes the reading view (still inside, P9 stays)
      case 'unread': if (S.inside && ds.key === '') { S.inside.keys.forEach((k) => S.done.add(k)); S.inside = null; saveDone(); } S.reader = null; render(); break;
      case 'day': S.view = 'day'; S.pi = null; S.sheet = 'mid'; render(); frame(); break;
      case 'openday': S.view = 'day'; render(); setTimeout(() => { map && map.resize(); frame({ instant: true }); }, 50); break;
      case 'place': S.view = 'place'; S.pi = +ds.pi; S.sheet = 'mid'; S.plan = null; render(); frame(); break;
      case 'kadr': if (ds.key) { const st = stopOf(ds.key); S.view = 'kadr'; S.pi = st.pi; S.n = st.k.n; S.plan = null; if (S.sheet === 'min') S.sheet = 'mid'; render(); frame(); } break;
      case 'back': if (S.menu && S.bat) S.bat = false; else if (S.menu) S.menu = false; else if (S.receipt) S.receipt = null; else if (S.plan != null) S.plan = null; else if (S.view === 'kadr') S.view = 'place'; else if (S.view === 'place') { S.view = 'day'; S.pi = null; } else S.view = 'home'; render(); frame(); break;
      case 'mode': S.mode = ds.v; render(); break;
      case 'seen': {
        const pi = +ds.pi, ks = D.places[pi].kadry.map((k) => k.key), off = seen(pi);
        if (S.track && S.track.pi === pi) { player.stop(); S.track = null; }
        ks.forEach((k) => (off ? S.done.delete(k) : S.done.add(k))); S.justEnded = null; S.inside = null; S.goal = S.fin = null; if (S.here === pi) S.here = null; if (off && S.arrived === pi) S.arrived = null; saveDone();
        if (!off && S.view !== 'day') { S.view = 'day'; S.pi = null; S.sheet = 'mid'; }
        nextStop(); render(); if (S.view === 'day') frame({ withMe: true }); break;
      }
      case 'goal': S.goal = +ds.pi; S.here = S.fin = null; S.goalAuto = false; S.justEnded = null; S.view = 'day'; S.pi = null; S.sheet = 'mid'; render(); frame({ withMe: true }); break;
      case 'follow': S.fin = null; S.follow = true; S.view = 'day'; S.pi = null; S.moved = false; S.sheet = 'min'; render(); frame({ withMe: true }); arrive(); wakeGps(); break;
      case 'center': S.moved = false; frame({ withMe: true }); render(); wakeGps(); break;
      case 'skipstop': { const st = stopOf(ds.key); S.done.add(ds.key); saveDone(); const u = undone(st.pi); if (u) { S.here = st.pi; S.view = 'kadr'; S.pi = st.pi; S.n = u.k.n; } else { S.fin = st.pi; S.here = null; S.goal = null; S.view = 'day'; S.pi = null; } nextStop(); render(); frame(u ? {} : { withMe: true }); break; }
      case 'tab': S.tab = ds.v; if (S.sheet === 'min') S.sheet = 'mid'; render(); break;
      case 'more': S.moreInfo = !S.moreInfo; render(); break;
      case 'plan': S.plan = +ds.pi; S.sheet = 'max'; render(); break;
      case 'unplan': S.plan = null; S.sheet = 'mid'; render(); break;
      case 'pz': { const svg = $('#planbox svg'); if (svg) { const z = Math.max(1, Math.min(4, (+svg.dataset.z || 1) * +ds.v)); svg.dataset.z = z; svg.style.transform = `scale(${z})`; $('#planbox').scrollTo?.(0, 0); } break; }
      case 'src': S.srcOn = !S.srcOn; render(); break;
      case 'receipt': S.receipt = { pi: +ds.pi, key: ds.key, f: ds.f.split(',') }; S.sheet = 'max'; render(); break;
      case 'unreceipt': S.receipt = null; render(); break;
      case 'menu': S.menu = !S.menu; S.bat = false; if (S.menu) S.sheet = 'max'; render(); break;
      case 'unmenu': S.menu = false; S.sheet = 'mid'; render(); break;
      case 'preset': preset(ds.v); break;
      case 'simwalk': simWalk(); break;
      case 'theme': { const t = root.dataset.theme === 'dark' ? 'light' : 'dark'; root.dataset.theme = t; LS.set('theme', t); map._styleFor(t).then((s) => map.setStyle(s, { diff: false })); render(); break; }
      case 'saver': setSaver(!S.saver); break;
      case 'bat': S.bat = true; S.batCopied = false; render(); break;
      case 'unbat': S.bat = false; render(); break;
      case 'batcopy': navigator.clipboard.writeText(bat.text()).then(() => { S.batCopied = true; render(); }).catch(() => {}); break;
      case 'locate': if (!S.gps.on) gpsOn(); else { S.moved = false; frame({ withMe: true }); render(); wakeGps(); } break;
      case 'offline': S.view = S.view === 'home' ? 'day' : S.view; S.view = 'day'; S.pi = null; S.sheet = 'max'; S.menu = false; S.receipt = null; S.plan = null; render(); frame(); $('#body').scrollTop = 0; break;
      case 'dl': S.dl = { st: 'run', pct: 0 }; render(); { const iv = setInterval(() => { S.dl.pct = Math.min(100, S.dl.pct + 7); if (S.dl.pct >= 100) { S.dl.st = 'done'; clearInterval(iv); } render(); }, 300); } break;
      case 'copyfb': try { navigator.clipboard.writeText('Opinie z dnia (prototyp)'); } catch (e) { /* refused */ } break;
      case 'grip': break;
      case 'layer': if (ds.key) playLayer(ds.key, +ds.li); break;
    }
  }
  document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (!el || el.disabled) return; if (el.tagName === 'A' && el.getAttribute('href')) return; e.preventDefault(); act(el.dataset.act, el); ensure(); });
  document.addEventListener('input', (e) => { if (e.target.dataset.act === 'scrub') { player.seek(+e.target.value / 1000 * player.d()); } });
  addEventListener('resize', () => { sizeSheet(); });
  addEventListener('online', render); addEventListener('offline', render);

  (async () => {
    D = await (await fetch(((p) => (window.ASSETS?.[p] ? `${p}?h=${window.ASSETS[p]}` : p))(qs.get('d') === '2' ? 'data-2.json' : 'data.json'))).json();
    S.mode = 'full'; for (const p of D.places) { const io = introOf(p), k = points(p).find((x) => x.ll); if (io && k) io.ll = k.ll; }
    if (D.live) { root.classList.add('live'); root.classList.toggle('saver', S.saver); (LS.get('done:' + D.title, []) || []).forEach((k) => S.done.add(k)); S.intro = true; S.sheet = 'mid'; document.title = D.title; }
    if (D.live && D.graph) fetch(U(D.graph)).then((r) => r.json()).then((j) => { net = NAV.load(j); render(); if (S.gps.ll && S.view === 'day') frame({ withMe: true }); }).catch(() => {});
    render();
    if (qs.get('nomap')) $('#mapwait').textContent = 'Tu jest mapa (test bez mapy)';
    else try { await initMap(); } catch (e) { $('#mapwait').textContent = 'Mapa nie wczytała się: ' + e.message; }
    const p = qs.get('state'); if (p) { if (!map || map.loaded()) preset(p); else map && map.once('load', () => preset(p)); }
    if (D.live) { try { const pm = await navigator.permissions.query({ name: 'geolocation' }); if (pm.state === 'granted') gpsOn(); } catch (e) { /* no Permissions API */ } }
    if (D.live) setTimeout(keep, 1500);
    window.PROTO = { bat, setSaver, poll: () => { still = 0; return poll(); }, keep, every, preset, S, act, get map() { return map; } };
  })();
}
