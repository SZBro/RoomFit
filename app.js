/*
 * RoomFit — a local 2D apartment / house layout planner.
 *
 * Everything is stored in the browser (localStorage) and can be exported to JSON.
 * All lengths are stored internally in INCHES; the unit toggle only changes
 * how lengths are shown and how typed values without a unit are read.
 */
'use strict';
(() => {
  // ------------------------------------------------------------------ constants
  const STORE_KEY = 'roomfit.v1';
  const CM = 2.54;                 // centimeters per inch
  const WALL_PX = 3;               // wall line width on screen
  const HANDLE_PX = 6;             // radius of drag handles on screen
  const MIN_SCALE = 0.15, MAX_SCALE = 40;
  const SNAP_STEP = { imperial: 3, metric: 5 / CM };   // 3 in  /  5 cm
  const NUDGE = { imperial: [1, 12], metric: [1 / CM, 10 / CM] };
  const DEFAULT_DOOR = 32, DEFAULT_WINDOW = 36;
  const FLOOR_FILL = '#fffdf8';

  const DEFAULT_LIBRARY = [
    ['Queen bed', 60, 80, '#8fb3de'],
    ['King bed', 76, 80, '#8fb3de'],
    ['Full bed', 54, 75, '#8fb3de'],
    ['Twin bed', 38, 75, '#8fb3de'],
    ['Sofa', 84, 36, '#e3a27c'],
    ['Loveseat', 60, 36, '#e3a27c'],
    ['Armchair', 32, 34, '#e3a27c'],
    ['Coffee table', 48, 24, '#d9c27a'],
    ['Dining table', 60, 36, '#d9c27a'],
    ['Desk', 48, 24, '#d9c27a'],
    ['Office chair', 26, 26, '#b5b5b5'],
    ['Dresser', 60, 18, '#c39bd3'],
    ['Nightstand', 20, 16, '#c39bd3'],
    ['Bookshelf', 32, 12, '#c39bd3'],
    ['TV stand', 60, 16, '#9fcf9a'],
    ['Refrigerator', 30, 30, '#b5b5b5'],
  ];

  // ------------------------------------------------------------------ helpers
  const $ = (id) => document.getElementById(id);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const normDeg = (d) => { d = d % 360; if (d < 0) d += 360; return Math.round(d * 100) / 100; };
  const num = (v, fallback) => (Number.isFinite(+v) ? +v : fallback);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }

  // ------------------------------------------------------------------ units
  function fmtLen(inches) {
    if (!Number.isFinite(inches)) return '';
    const neg = inches < 0 ? '-' : '';
    const a = Math.abs(inches);
    if (state.units === 'metric') {
      const cm = a * CM;
      if (cm >= 300) return `${neg}${trim(cm / 100, 2)} m`;
      return `${neg}${trim(cm, cm < 10 ? 1 : 0)} cm`;
    }
    const t = Math.round(a * 2) / 2;           // nearest half inch
    const ft = Math.floor(t / 12);
    const inch = Math.round((t - ft * 12) * 2) / 2;
    if (ft && inch) return `${neg}${ft}' ${inch}"`;
    if (ft) return `${neg}${ft}'`;
    return `${neg}${inch}"`;
  }
  function trim(n, digits) {
    return String(+n.toFixed(digits));
  }
  function fmtArea(sqIn) {
    if (state.units === 'metric') return `${trim(sqIn * 0.00064516, 2)} m²`;
    return `${trim(sqIn / 144, 1)} sq ft`;
  }

  /**
   * Parse a typed length into inches. Accepts things like
   *   6' 4"   6ft 4in   76"   76   12'   2.4m   240cm   2400mm
   * A plain number is read as inches (ft/in mode) or centimeters (m/cm mode);
   * a plain number right after feet is read as inches ("6' 4").
   */
  function parseLen(str) {
    if (str == null) return NaN;
    const s = String(str).trim().toLowerCase().replace(/,/g, '.');
    if (!s) return NaN;
    const re = /(-?\d*\.?\d+)\s*(mm|cm|m|feet|foot|ft|'|’|′|inches|inch|in|"|”|″)?/g;
    let total = 0, found = false, last = null, m;
    while ((m = re.exec(s))) {
      found = true;
      const v = parseFloat(m[1]);
      let u = m[2];
      if (!u) u = last === 'ft' ? 'in' : (state.units === 'metric' ? 'cm' : 'in');
      if (["feet", "foot", "ft", "'", '’', '′'].includes(u)) { total += v * 12; last = 'ft'; }
      else if (['inches', 'inch', 'in', '"', '”', '″'].includes(u)) { total += v; last = 'in'; }
      else if (u === 'mm') { total += v / 25.4; last = 'mm'; }
      else if (u === 'cm') { total += v / CM; last = 'cm'; }
      else if (u === 'm') { total += (v * 100) / CM; last = 'm'; }
    }
    return found ? total : NaN;
  }
  const lenPlaceholder = () => (state.units === 'metric' ? 'e.g. 203 cm' : `e.g. 6' 8"`);
  const snapStep = () => SNAP_STEP[state.units];

  // ------------------------------------------------------------------ state
  function newLayout(name) {
    return { id: uid(), name, rooms: [], polys: [], items: [], openings: [] };
  }

  function sampleLayout() {
    const L = newLayout('Sample 1-bedroom');
    L.rooms.push(
      { id: uid(), name: 'Living room', x: 0, y: 0, w: 168, h: 192, color: '#fffdf8' },
      { id: uid(), name: 'Bedroom', x: 168, y: 0, w: 144, h: 144, color: '#fffdf8' },
      { id: uid(), name: 'Bath', x: 168, y: 144, w: 96, h: 84, color: '#f3f8fb' },
      { id: uid(), name: 'Kitchen', x: 0, y: 192, w: 120, h: 96, color: '#fbf7ee' },
    );
    L.openings.push(
      { id: uid(), kind: 'door', x: 168, y: 100, len: 32, rot: 90, hinge: 'left', flip: true },
      { id: uid(), kind: 'door', x: 144, y: 192, len: 36, rot: 0, hinge: 'right', flip: true },
      { id: uid(), kind: 'door', x: 200, y: 144, len: 28, rot: 0, hinge: 'left', flip: false },
      { id: uid(), kind: 'door', x: 60, y: 192, len: 32, rot: 0, hinge: 'left', flip: false },
      { id: uid(), kind: 'window', x: 0, y: 96, len: 48, rot: 90 },
      { id: uid(), kind: 'window', x: 240, y: 0, len: 40, rot: 0 },
    );
    const it = (name, w, d, color, x, y, rot = 0) => ({ id: uid(), name, w, d, color, x, y, rot });
    L.items.push(
      it('Sofa', 84, 36, '#e3a27c', 84, 18, 0),
      it('Coffee table', 48, 24, '#d9c27a', 84, 72),
      it('TV stand', 60, 16, '#9fcf9a', 84, 150, 180),
      it('Armchair', 32, 34, '#e3a27c', 22, 140, 90),
      it('Queen bed', 60, 80, '#8fb3de', 240, 40),
      it('Nightstand', 20, 16, '#c39bd3', 198, 8),
      it('Nightstand', 20, 16, '#c39bd3', 282, 8),
      it('Dresser', 60, 18, '#c39bd3', 270, 135),
      it('Refrigerator', 30, 30, '#b5b5b5', 105, 273),
      it('Dining table', 40, 30, '#d9c27a', 40, 255),
    );
    return L;
  }

  function freshState() {
    const L = sampleLayout();
    return {
      version: 1,
      units: 'imperial',
      snap: true,
      lockWalls: false,
      currentId: L.id,
      layouts: [L],
      library: DEFAULT_LIBRARY.map(([name, w, d, color]) => ({ id: uid(), name, w, d, color })),
    };
  }

  // Make sure anything we load (from storage or an imported file) has sane shapes.
  function normalizeLayout(l) {
    const out = newLayout(typeof l?.name === 'string' && l.name ? l.name.slice(0, 60) : 'Imported layout');
    if (typeof l?.id === 'string') out.id = l.id;
    const arr = (a) => (Array.isArray(a) ? a : []);
    out.rooms = arr(l?.rooms).map((r) => ({
      id: String(r.id || uid()), name: String(r.name ?? 'Room').slice(0, 60),
      x: num(r.x, 0), y: num(r.y, 0), w: Math.max(1, num(r.w, 120)), h: Math.max(1, num(r.h, 120)),
      color: typeof r.color === 'string' ? r.color : FLOOR_FILL,
    }));
    out.polys = arr(l?.polys).map((p) => ({
      id: String(p.id || uid()), name: String(p.name ?? 'Area').slice(0, 60),
      closed: p.closed !== false,
      points: arr(p.points).map((q) => ({ x: num(q.x, 0), y: num(q.y, 0) })),
      color: typeof p.color === 'string' ? p.color : FLOOR_FILL,
    })).filter((p) => p.points.length >= 2);
    out.items = arr(l?.items).map((i) => ({
      id: String(i.id || uid()), name: String(i.name ?? 'Item').slice(0, 60),
      x: num(i.x, 0), y: num(i.y, 0), w: Math.max(0.5, num(i.w, 24)), d: Math.max(0.5, num(i.d, 24)),
      rot: normDeg(num(i.rot, 0)), color: typeof i.color === 'string' ? i.color : '#8fb3de',
    }));
    out.openings = arr(l?.openings).map((o) => ({
      id: String(o.id || uid()), kind: o.kind === 'window' ? 'window' : 'door',
      x: num(o.x, 0), y: num(o.y, 0), len: Math.max(1, num(o.len, DEFAULT_DOOR)), rot: num(o.rot, 0),
      hinge: o.hinge === 'right' ? 'right' : 'left', flip: !!o.flip,
    }));
    return out;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.layouts) || !s.layouts.length) return null;
      const layouts = s.layouts.map(normalizeLayout);
      return {
        version: 1,
        units: s.units === 'metric' ? 'metric' : 'imperial',
        snap: s.snap !== false,
        lockWalls: !!s.lockWalls,
        currentId: layouts.some((l) => l.id === s.currentId) ? s.currentId : layouts[0].id,
        layouts,
        library: Array.isArray(s.library)
          ? s.library.map((x) => ({ id: String(x.id || uid()), name: String(x.name ?? 'Item').slice(0, 40), w: Math.max(0.5, num(x.w, 24)), d: Math.max(0.5, num(x.d, 24)), color: typeof x.color === 'string' ? x.color : '#8fb3de' }))
          : [],
      };
    } catch (err) {
      console.warn('Could not load saved data', err);
      return null;
    }
  }

  let state = load() || freshState();
  let saveTimer = null;
  let lastSaved = null;
  let saveError = false;

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 250);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      lastSaved = new Date();
      saveError = false;
    } catch (err) {
      saveError = true;
      console.error(err);
    }
    updateStatus();
  }

  const cur = () => state.layouts.find((l) => l.id === state.currentId) || state.layouts[0];

  // ------------------------------------------------------------------ undo / redo
  let undoStack = [], redoStack = [];
  function pushHistory() {
    undoStack.push(JSON.stringify(cur()));
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  }
  function replaceCurrent(json) {
    const idx = state.layouts.findIndex((l) => l.id === state.currentId);
    state.layouts[idx] = JSON.parse(json);
    if (sel && !selObj()) sel = null;
    commit();
  }
  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify(cur()));
    replaceCurrent(undoStack.pop());
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify(cur()));
    replaceCurrent(redoStack.pop());
  }
  function resetHistory() { undoStack = []; redoStack = []; updateUndoButtons(); }
  function updateUndoButtons() {
    $('undo').disabled = !undoStack.length;
    $('redo').disabled = !redoStack.length;
  }

  /** Record history, apply a change, then save and redraw. */
  function mutate(fn) {
    pushHistory();
    fn();
    commit();
  }
  function commit() {
    save();
    requestRender();
    refreshProps();
    refreshLayouts();
    updateUndoButtons();
  }

  // ------------------------------------------------------------------ view
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  const view = { s: 2.5, ox: 40, oy: 40 };   // screen = world * s + o
  let dpr = window.devicePixelRatio || 1;
  let W = 0, H = 0;

  const w2s = (x, y) => ({ x: x * view.s + view.ox, y: y * view.s + view.oy });
  const s2w = (x, y) => ({ x: (x - view.ox) / view.s, y: (y - view.oy) / view.s });

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    requestRender();
  }

  function fitView() {
    const b = bounds(cur());
    if (!b) { view.s = 2.5; view.ox = W / 2 - 120 * view.s; view.oy = H / 2 - 120 * view.s; requestRender(); return; }
    const pad = 50;
    const bw = Math.max(b.x1 - b.x0, 24), bh = Math.max(b.y1 - b.y0, 24);
    view.s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min((W - pad * 2) / bw, (H - pad * 2) / bh)));
    view.ox = (W - bw * view.s) / 2 - b.x0 * view.s;
    view.oy = (H - bh * view.s) / 2 - b.y0 * view.s;
    requestRender();
  }

  function bounds(L) {
    const pts = [];
    for (const r of L.rooms) pts.push({ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h });
    for (const p of L.polys) pts.push(...p.points);
    for (const i of L.items) pts.push(...itemCorners(i));
    for (const o of L.openings) pts.push({ x: o.x, y: o.y });
    if (!pts.length) return null;
    return {
      x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)),
      x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)),
    };
  }

  function zoomAt(sx, sy, factor) {
    const ns = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.s * factor));
    const w = s2w(sx, sy);
    view.s = ns;
    view.ox = sx - w.x * ns;
    view.oy = sy - w.y * ns;
    requestRender();
  }

  // ------------------------------------------------------------------ geometry
  function toWorld(o, lx, ly) {
    const c = Math.cos(rad(o.rot)), s = Math.sin(rad(o.rot));
    return { x: o.x + lx * c - ly * s, y: o.y + lx * s + ly * c };
  }
  function toLocal(o, p) {
    const c = Math.cos(rad(-o.rot)), s = Math.sin(rad(-o.rot));
    const dx = p.x - o.x, dy = p.y - o.y;
    return { x: dx * c - dy * s, y: dx * s + dy * c };
  }
  function itemCorners(it) {
    const w = it.w / 2, d = it.d / 2;
    return [toWorld(it, -w, -d), toWorld(it, w, -d), toWorld(it, w, d), toWorld(it, -w, d)];
  }
  function pointInItem(p, it, shrink = 0) {
    const l = toLocal(it, p);
    return Math.abs(l.x) <= it.w / 2 - shrink && Math.abs(l.y) <= it.d / 2 - shrink;
  }
  function pointInPoly(p, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  function segProject(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    return { q, t, d: dist(p, q) };
  }
  function polyArea(pts) {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
    return Math.abs(a / 2);
  }
  function polyCentroid(pts) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const f = pts[j].x * pts[i].y - pts[i].x * pts[j].y;
      a += f; cx += (pts[j].x + pts[i].x) * f; cy += (pts[j].y + pts[i].y) * f;
    }
    if (Math.abs(a) < 1e-6) {
      return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    }
    return { x: cx / (3 * a), y: cy / (3 * a) };
  }
  /** Separating-axis test for two convex polygons; touching edges do not count. */
  function polysOverlap(A, B) {
    for (const P of [A, B]) {
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        let ax = -(b.y - a.y), ay = b.x - a.x;
        const l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l;
        let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
        for (const p of A) { const v = p.x * ax + p.y * ay; minA = Math.min(minA, v); maxA = Math.max(maxA, v); }
        for (const p of B) { const v = p.x * ax + p.y * ay; minB = Math.min(minB, v); maxB = Math.max(maxB, v); }
        if (maxA <= minB + 0.05 || maxB <= minA + 0.05) return false;
      }
    }
    return true;
  }

  function floorShapes(L) {
    return L.rooms.length + L.polys.filter((p) => p.closed && p.points.length >= 3).length;
  }
  function inFloor(p, L, tol = 0.3) {
    for (const r of L.rooms) {
      if (p.x >= r.x - tol && p.x <= r.x + r.w + tol && p.y >= r.y - tol && p.y <= r.y + r.h + tol) return true;
    }
    for (const poly of L.polys) {
      if (!poly.closed || poly.points.length < 3) continue;
      if (pointInPoly(p, poly.points)) return true;
      for (let i = 0; i < poly.points.length; i++) {
        if (segProject(p, poly.points[i], poly.points[(i + 1) % poly.points.length]).d <= tol) return true;
      }
    }
    return false;
  }

  function wallSegments(L) {
    const segs = [];
    for (const r of L.rooms) {
      const a = { x: r.x, y: r.y }, b = { x: r.x + r.w, y: r.y }, c = { x: r.x + r.w, y: r.y + r.h }, d = { x: r.x, y: r.y + r.h };
      segs.push([a, b], [b, c], [d, c], [a, d]);
    }
    for (const p of L.polys) {
      const n = p.points.length;
      for (let i = 0; i < n - 1; i++) segs.push([p.points[i], p.points[i + 1]]);
      if (p.closed && n >= 3) segs.push([p.points[n - 1], p.points[0]]);
    }
    return segs;
  }
  function nearestWall(p, L, maxD) {
    let best = null;
    for (const [a, b] of wallSegments(L)) {
      const r = segProject(p, a, b);
      if (r.d <= maxD && (!best || r.d < best.d)) {
        best = { x: r.q.x, y: r.q.y, d: r.d, angle: normDeg(deg(Math.atan2(b.y - a.y, b.x - a.x))) };
      }
    }
    if (best && best.angle >= 180) best.angle -= 180;   // keep doors/windows consistently oriented
    return best;
  }
  /** Choose which side of the wall a door swings to: prefer the side that is floor. */
  function autoSide(o, L) {
    const n = { x: -Math.sin(rad(o.rot)), y: Math.cos(rad(o.rot)) };
    const plus = inFloor({ x: o.x + n.x * 12, y: o.y + n.y * 12 }, L, 0);
    const minus = inFloor({ x: o.x - n.x * 12, y: o.y - n.y * 12 }, L, 0);
    o.flip = !plus && minus;
  }

  /** Door swing geometry in the door's local frame. */
  function doorGeom(o) {
    const hx = o.hinge === 'right' ? o.len / 2 : -o.len / 2;
    const a0 = hx < 0 ? 0 : Math.PI;                 // pointing at the other jamb
    const a1 = o.flip ? -Math.PI / 2 : Math.PI / 2;  // pointing at the open leaf
    let delta = a1 - a0;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    return { hx, a0, a1, delta };
  }
  function doorSamples(o) {
    const g = doorGeom(o), pts = [];
    for (let ri = 1; ri <= 6; ri++) {
      const r = (o.len * ri) / 6;
      for (let ai = 0; ai <= 10; ai++) {
        const a = g.a0 + (g.delta * ai) / 10;
        pts.push(toWorld(o, g.hx + Math.cos(a) * r, Math.sin(a) * r));
      }
    }
    return pts;
  }

  // ------------------------------------------------------------------ fit analysis
  let analysis = { overlap: new Set(), outside: new Set(), blocked: new Set(), msgs: [] };

  function analyze(L) {
    const res = { overlap: new Set(), outside: new Set(), blocked: new Set(), msgs: [] };
    const corners = L.items.map(itemCorners);
    for (let i = 0; i < L.items.length; i++) {
      for (let j = i + 1; j < L.items.length; j++) {
        if (polysOverlap(corners[i], corners[j])) {
          res.overlap.add(L.items[i].id); res.overlap.add(L.items[j].id);
          res.msgs.push({ cls: 'overlap', id: L.items[j].id, text: `${L.items[i].name} overlaps ${L.items[j].name}` });
        }
      }
    }
    if (floorShapes(L)) {
      L.items.forEach((it, i) => {
        const c = corners[i];
        const probes = [...c, ...c.map((p, k) => ({ x: (p.x + c[(k + 1) % 4].x) / 2, y: (p.y + c[(k + 1) % 4].y) / 2 }))];
        if (probes.some((p) => !inFloor(p, L))) {
          res.outside.add(it.id);
          res.msgs.push({ cls: 'outside', id: it.id, text: `${it.name} goes past the walls` });
        }
      });
    }
    for (const o of L.openings) {
      if (o.kind !== 'door') continue;
      const samples = doorSamples(o);
      for (const it of L.items) {
        if (samples.some((p) => pointInItem(p, it, 0.25))) {
          res.blocked.add(it.id); res.blocked.add(o.id);
          res.msgs.push({ cls: 'blocked', id: it.id, text: `${it.name} blocks a door swing` });
        }
      }
    }
    return res;
  }

  // ------------------------------------------------------------------ selection & tools
  let tool = 'select';
  let sel = null;          // { kind: 'item' | 'room' | 'poly' | 'opening', id }
  let drag = null;
  let draft = null;        // wall tool: { points: [] }
  let lenBuf = '';         // typed wall length
  let measure = null;      // { a, b }
  let cursor = null;       // world position of the mouse
  let spaceDown = false;
  let shiftDown = false;

  const collections = { item: 'items', room: 'rooms', poly: 'polys', opening: 'openings' };
  function selObj() {
    if (!sel) return null;
    return cur()[collections[sel.kind]].find((o) => o.id === sel.id) || null;
  }
  function select(s) {
    sel = s;
    refreshProps();
    requestRender();
  }

  function setTool(t) {
    tool = t;
    draft = null; lenBuf = '';
    if (t !== 'measure') measure = null;
    document.querySelectorAll('#tools button').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    canvas.style.cursor = t === 'select' ? 'default' : 'crosshair';
    updateHint();
    requestRender();
  }

  function updateHint() {
    const h = $('hint');
    const hints = {
      select: 'Drag furniture to move it. Drag the round handle to rotate. Drag empty space to pan, use the wheel to zoom.',
      room: 'Drag to draw a rectangular room. You can type exact sizes in the Selection panel afterwards.',
      wall: draft && draft.points.length
        ? `Click to add corners. Type a length and press Enter to place an exact wall${lenBuf ? `: <b>${escapeHtml(lenBuf)}</b>` : ''}. Click the first point or press Enter to close. Shift locks to 90°. Esc cancels.`
        : 'Click to start drawing walls. Use this for L-shaped or angled spaces.',
      door: 'Click on a wall to add a door. Press F to flip the swing side and H to switch the hinge.',
      window: 'Click on a wall to add a window.',
      measure: 'Drag to measure the distance between two points.',
    };
    h.innerHTML = hints[tool] || '';
  }
  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const snapOn = (e) => state.snap && !(e && e.altKey);
  function snapPt(p, e) {
    if (!snapOn(e)) return { x: p.x, y: p.y };
    const s = snapStep();
    return { x: Math.round(p.x / s) * s, y: Math.round(p.y / s) * s };
  }
  function snapVal(v, e) {
    if (!snapOn(e)) return v;
    const s = snapStep();
    return Math.round(v / s) * s;
  }

  function hitTest(p) {
    const L = cur();
    const tolW = 6 / view.s;
    if (!state.lockWalls) {
      for (let i = L.openings.length - 1; i >= 0; i--) {
        const o = L.openings[i], l = toLocal(o, p);
        if (Math.abs(l.x) <= o.len / 2 && Math.abs(l.y) <= Math.max(4, tolW * 1.5)) return { kind: 'opening', id: o.id };
      }
    }
    for (let i = L.items.length - 1; i >= 0; i--) if (pointInItem(p, L.items[i])) return { kind: 'item', id: L.items[i].id };
    if (!state.lockWalls) {
      for (let i = L.polys.length - 1; i >= 0; i--) {
        const poly = L.polys[i];
        if (poly.closed && poly.points.length >= 3 && pointInPoly(p, poly.points)) return { kind: 'poly', id: poly.id };
        for (let k = 0; k < poly.points.length - 1; k++) {
          if (segProject(p, poly.points[k], poly.points[k + 1]).d <= tolW) return { kind: 'poly', id: poly.id };
        }
      }
      for (let i = L.rooms.length - 1; i >= 0; i--) {
        const r = L.rooms[i];
        if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return { kind: 'room', id: r.id };
      }
    }
    return null;
  }

  function rotateHandlePos(it) {
    return toWorld(it, 0, -it.d / 2 - 22 / view.s);
  }

  function hitHandle(sp) {
    const o = selObj();
    if (!o) return null;
    const near = (wp) => { const s = w2s(wp.x, wp.y); return Math.hypot(s.x - sp.x, s.y - sp.y) <= HANDLE_PX + 3; };
    if (sel.kind === 'item') {
      if (near(rotateHandlePos(o))) return { type: 'rotate' };
    } else if (sel.kind === 'room') {
      const cs = [{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h }, { x: o.x, y: o.y + o.h }];
      for (let i = 0; i < 4; i++) if (near(cs[i])) return { type: 'corner', fixed: cs[(i + 2) % 4] };
    } else if (sel.kind === 'poly') {
      for (let i = 0; i < o.points.length; i++) if (near(o.points[i])) return { type: 'vertex', index: i };
    } else if (sel.kind === 'opening') {
      const ends = [toWorld(o, -o.len / 2, 0), toWorld(o, o.len / 2, 0)];
      for (let i = 0; i < 2; i++) if (near(ends[i])) return { type: 'openEnd', fixed: ends[1 - i] };
    }
    return null;
  }

  /** Pull axis-aligned furniture flush against nearby axis-aligned walls. */
  function magnet(it) {
    const r = normDeg(it.rot);
    if (r % 90 !== 0) return;
    const swap = r === 90 || r === 270;
    const hw = (swap ? it.d : it.w) / 2, hd = (swap ? it.w : it.d) / 2;
    const tol = 10 / view.s;
    let bestX = null, bestY = null;
    for (const [a, b] of wallSegments(cur())) {
      if (Math.abs(a.x - b.x) < 1e-6) {           // vertical wall
        const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        if (it.y + hd <= y0 || it.y - hd >= y1) continue;
        for (const edge of [-hw, hw]) {
          const dx = a.x - (it.x + edge);
          if (Math.abs(dx) < tol && (!bestX || Math.abs(dx) < Math.abs(bestX))) bestX = dx;
        }
      } else if (Math.abs(a.y - b.y) < 1e-6) {    // horizontal wall
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
        if (it.x + hw <= x0 || it.x - hw >= x1) continue;
        for (const edge of [-hd, hd]) {
          const dy = a.y - (it.y + edge);
          if (Math.abs(dy) < tol && (!bestY || Math.abs(dy) < Math.abs(bestY))) bestY = dy;
        }
      }
    }
    if (bestX) it.x += bestX;
    if (bestY) it.y += bestY;
  }

  /** Lock a point to horizontal / vertical relative to `from`. */
  function ortho(from, p) {
    return Math.abs(p.x - from.x) >= Math.abs(p.y - from.y) ? { x: p.x, y: from.y } : { x: from.x, y: p.y };
  }

  function wallPreviewPoint(p, e) {
    let q = snapPt(p, e);
    const pts = draft.points;
    const last = pts[pts.length - 1];
    if (e && e.shiftKey) q = ortho(last, q);
    if (pts.length >= 3) {
      const f = w2s(pts[0].x, pts[0].y), s = w2s(q.x, q.y);
      if (Math.hypot(f.x - s.x, f.y - s.y) < 10) return { ...pts[0], closing: true };
    }
    return q;
  }

  function finishWall(close) {
    if (!draft) return;
    const pts = draft.points;
    if (pts.length >= 2) {
      const closed = close && pts.length >= 3;
      const L = cur();
      mutate(() => {
        const poly = { id: uid(), name: closed ? `Area ${L.polys.length + 1}` : `Wall ${L.polys.length + 1}`, closed, points: pts.map((p) => ({ ...p })), color: FLOOR_FILL };
        L.polys.push(poly);
        sel = { kind: 'poly', id: poly.id };
      });
    }
    draft = null; lenBuf = '';
    setTool('select');
  }

  function placeOpening(kind, p) {
    const L = cur();
    const w = nearestWall(p, L, Math.max(18, 30 / view.s));
    const o = {
      id: uid(), kind, x: w ? w.x : p.x, y: w ? w.y : p.y,
      len: kind === 'door' ? DEFAULT_DOOR : DEFAULT_WINDOW, rot: w ? w.angle : 0, hinge: 'left', flip: false,
    };
    if (kind === 'door') autoSide(o, L);
    mutate(() => { L.openings.push(o); sel = { kind: 'opening', id: o.id }; });
    setTool('select');
  }

  function placeFromLibrary(lib) {
    const c = s2w(W / 2, H / 2);
    const L = cur();
    const it = { id: uid(), name: lib.name, w: lib.w, d: lib.d, rot: 0, color: lib.color, x: snapVal(c.x), y: snapVal(c.y) };
    mutate(() => { L.items.push(it); sel = { kind: 'item', id: it.id }; });
    setTool('select');
  }

  // ------------------------------------------------------------------ selection actions
  function rotateSel(by) {
    const o = selObj();
    if (!o) return;
    if (sel.kind === 'item' || sel.kind === 'opening') mutate(() => { o.rot = normDeg(o.rot + by); });
    else if (sel.kind === 'room') mutate(() => { const cx = o.x + o.w / 2, cy = o.y + o.h / 2; [o.w, o.h] = [o.h, o.w]; o.x = cx - o.w / 2; o.y = cy - o.h / 2; });
  }
  function deleteSel() {
    if (!sel) return;
    const L = cur(), key = collections[sel.kind], id = sel.id;
    mutate(() => { L[key] = L[key].filter((o) => o.id !== id); sel = null; });
  }
  function duplicateSel() {
    const o = selObj();
    if (!o) return;
    const L = cur(), key = collections[sel.kind];
    const c = clone(o); c.id = uid();
    const off = 12;
    if (sel.kind === 'poly') c.points.forEach((p) => { p.x += off; p.y += off; });
    else { c.x += off; c.y += off; }
    if (c.name) c.name = c.name.replace(/( copy)?$/, ' copy');
    mutate(() => { L[key].push(c); sel = { kind: sel.kind, id: c.id }; });
  }
  function nudge(dx, dy) {
    const o = selObj();
    if (!o) return;
    mutate(() => {
      if (sel.kind === 'poly') o.points.forEach((p) => { p.x += dx; p.y += dy; });
      else { o.x += dx; o.y += dy; }
    });
  }
  function reorderSel(toFront) {
    if (!sel || sel.kind !== 'item') return;
    const L = cur();
    const i = L.items.findIndex((o) => o.id === sel.id);
    mutate(() => { const [it] = L.items.splice(i, 1); toFront ? L.items.push(it) : L.items.unshift(it); });
  }
  function saveSelToLibrary() {
    const o = selObj();
    if (!o || sel.kind !== 'item') return;
    state.library.push({ id: uid(), name: o.name, w: o.w, d: o.d, color: o.color });
    save();
    refreshLibrary();
  }

  // ------------------------------------------------------------------ pointer input
  function evtPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    const sp = evtPoint(e);
    const p = s2w(sp.x, sp.y);
    canvas.setPointerCapture(e.pointerId);

    if (e.button === 1 || e.button === 2 || spaceDown) {
      drag = { type: 'pan', sx: sp.x, sy: sp.y, ox: view.ox, oy: view.oy };
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;

    if (tool === 'select') {
      const h = hitHandle(sp);
      if (h) { drag = { ...h, hist: false }; return; }
      const hit = hitTest(p);
      if (hit) {
        if (!sel || sel.kind !== hit.kind || sel.id !== hit.id) select(hit);
        drag = { type: 'move', start: p, orig: clone(selObj()), hist: false };
      } else {
        if (sel) select(null);
        drag = { type: 'pan', sx: sp.x, sy: sp.y, ox: view.ox, oy: view.oy };
        canvas.style.cursor = 'grabbing';
      }
    } else if (tool === 'room') {
      const a = snapPt(p, e);
      drag = { type: 'newroom', a, b: a };
    } else if (tool === 'wall') {
      if (!draft) { draft = { points: [snapPt(p, e)] }; lenBuf = ''; updateHint(); requestRender(); return; }
      const q = wallPreviewPoint(p, e);
      if (q.closing) { finishWall(true); return; }
      const last = draft.points[draft.points.length - 1];
      if (dist(last, q) > 0.01) draft.points.push({ x: q.x, y: q.y });
      lenBuf = '';
      updateHint();
      requestRender();
    } else if (tool === 'door' || tool === 'window') {
      placeOpening(tool, p);
    } else if (tool === 'measure') {
      const a = snapPt(p, e);
      measure = { a, b: a };
      drag = { type: 'measure' };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const sp = evtPoint(e);
    const p = s2w(sp.x, sp.y);
    cursor = p;
    shiftDown = e.shiftKey;

    if (!drag) {
      if (tool === 'select' && !spaceDown) {
        canvas.style.cursor = hitHandle(sp) ? 'pointer' : hitTest(p) ? 'move' : 'default';
      }
      if (tool === 'wall' && draft) requestRender();
      updateStatus();
      return;
    }

    const L = cur();
    switch (drag.type) {
      case 'pan':
        view.ox = drag.ox + (sp.x - drag.sx);
        view.oy = drag.oy + (sp.y - drag.sy);
        break;
      case 'move': {
        const o = selObj();
        if (!o) break;
        let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        if (Math.hypot(dx, dy) * view.s < 2 && !drag.hist) break;   // ignore tiny jitters on click
        if (!drag.hist) { pushHistory(); drag.hist = true; }
        dx = snapVal(dx, e); dy = snapVal(dy, e);
        if (sel.kind === 'poly') {
          o.points = drag.orig.points.map((q) => ({ x: q.x + dx, y: q.y + dy }));
        } else if (sel.kind === 'opening') {
          const target = { x: drag.orig.x + (p.x - drag.start.x), y: drag.orig.y + (p.y - drag.start.y) };
          const w = nearestWall(target, L, Math.max(18, 30 / view.s));
          if (w) { o.x = w.x; o.y = w.y; if (Math.abs(normDeg(w.angle - o.rot) % 180) > 0.01) { o.rot = w.angle; autoSide(o, L); } }
          else { o.x = target.x; o.y = target.y; }
        } else {
          o.x = drag.orig.x + dx; o.y = drag.orig.y + dy;
          if (sel.kind === 'item' && snapOn(e)) magnet(o);
        }
        break;
      }
      case 'rotate': {
        const o = selObj();
        if (!drag.hist) { pushHistory(); drag.hist = true; }
        let a = deg(Math.atan2(p.y - o.y, p.x - o.x)) + 90;
        if (snapOn(e)) a = Math.round(a / 15) * 15;
        o.rot = normDeg(a);
        break;
      }
      case 'corner': {
        const o = selObj();
        if (!drag.hist) { pushHistory(); drag.hist = true; }
        const q = snapPt(p, e), f = drag.fixed;
        o.x = Math.min(q.x, f.x); o.y = Math.min(q.y, f.y);
        o.w = Math.max(1, Math.abs(q.x - f.x)); o.h = Math.max(1, Math.abs(q.y - f.y));
        break;
      }
      case 'vertex': {
        const o = selObj();
        if (!drag.hist) { pushHistory(); drag.hist = true; }
        o.points[drag.index] = snapPt(p, e);
        break;
      }
      case 'openEnd': {
        const o = selObj();
        if (!drag.hist) { pushHistory(); drag.hist = true; }
        // project the cursor onto the opening's axis; the other end stays put
        const ax = { x: Math.cos(rad(o.rot)), y: Math.sin(rad(o.rot)) };
        let t = (p.x - drag.fixed.x) * ax.x + (p.y - drag.fixed.y) * ax.y;
        const sign = Math.sign(t) || 1;
        const len = Math.max(6, snapVal(Math.abs(t), e));
        t = sign * len;
        o.len = len;
        o.x = drag.fixed.x + (ax.x * t) / 2; o.y = drag.fixed.y + (ax.y * t) / 2;
        break;
      }
      case 'newroom':
        drag.b = snapPt(p, e);
        break;
      case 'measure': {
        let b = snapPt(p, e);
        if (e.shiftKey) b = ortho(measure.a, b);
        measure.b = b;
        break;
      }
    }
    requestRender();
    updateStatus();
  });

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.type === 'pan') { canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair'; return; }
    if (d.type === 'newroom') {
      const x = Math.min(d.a.x, d.b.x), y = Math.min(d.a.y, d.b.y);
      const w = Math.abs(d.a.x - d.b.x), h = Math.abs(d.a.y - d.b.y);
      if (w >= 6 && h >= 6) {
        const L = cur();
        const room = { id: uid(), name: `Room ${L.rooms.length + 1}`, x, y, w, h, color: FLOOR_FILL };
        mutate(() => { L.rooms.push(room); sel = { kind: 'room', id: room.id }; });
        setTool('select');
      }
      requestRender();
      return;
    }
    if (d.hist) commit();
    else requestRender();
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => { if (!drag) { cursor = null; updateStatus(); } });

  canvas.addEventListener('dblclick', (e) => {
    if (tool === 'wall' && draft) { finishWall(true); e.preventDefault(); }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const sp = evtPoint(e);
    const amount = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(sp.x, sp.y, Math.exp(-amount * 0.0015));
  }, { passive: false });

  // ------------------------------------------------------------------ keyboard
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (typing) { if (e.key === 'Escape') t.blur(); return; }

    const ctrl = e.ctrlKey || e.metaKey;
    shiftDown = e.shiftKey;

    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); return; }
    if (ctrl) return;

    // Typing an exact wall length while drawing walls.
    if (tool === 'wall' && draft && draft.points.length) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const len = parseLen(lenBuf);
        if (lenBuf && len > 0) {
          const last = draft.points[draft.points.length - 1];
          let dir = cursor ? { x: cursor.x - last.x, y: cursor.y - last.y } : { x: 1, y: 0 };
          if (Math.hypot(dir.x, dir.y) < 1e-6) dir = { x: 1, y: 0 };
          const ang = Math.atan2(dir.y, dir.x);
          const snapped = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
          const a = e.shiftKey || Math.abs(ang - snapped) < rad(8) ? snapped : ang;
          draft.points.push({ x: last.x + Math.cos(a) * len, y: last.y + Math.sin(a) * len });
          lenBuf = '';
        } else {
          finishWall(true);
          return;
        }
        updateHint(); requestRender();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (lenBuf) lenBuf = lenBuf.slice(0, -1);
        else if (draft.points.length > 1) draft.points.pop();
        else draft = null;
        updateHint(); requestRender();
        return;
      }
      if (e.key.length === 1 && /[0-9.'" a-z]/i.test(e.key) && (lenBuf || /[0-9.]/.test(e.key))) {
        e.preventDefault();
        lenBuf += e.key;
        updateHint();
        return;
      }
    }

    switch (e.key) {
      case 'Escape':
        if (draft) { draft = null; lenBuf = ''; updateHint(); requestRender(); }
        else if (measure) { measure = null; requestRender(); }
        else if (tool !== 'select') setTool('select');
        else select(null);
        break;
      case ' ':
        spaceDown = true; canvas.style.cursor = 'grab'; e.preventDefault();
        break;
      case '1': setTool('select'); break;
      case '2': setTool('room'); break;
      case '3': setTool('wall'); break;
      case '4': setTool('door'); break;
      case '5': setTool('window'); break;
      case '6': setTool('measure'); break;
      case '0': fitView(); break;
      case 'r': case 'R': rotateSel(e.shiftKey ? -90 : 90); break;
      case 'f': case 'F': { const o = selObj(); if (o && sel.kind === 'opening') mutate(() => { o.flip = !o.flip; }); break; }
      case 'h': case 'H': { const o = selObj(); if (o && sel.kind === 'opening') mutate(() => { o.hinge = o.hinge === 'left' ? 'right' : 'left'; }); break; }
      case 'Delete': case 'Backspace': e.preventDefault(); deleteSel(); break;
      case 'Enter': if (tool === 'wall' && draft) finishWall(true); break;
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
        if (!sel) return;
        e.preventDefault();
        const step = NUDGE[state.units][e.shiftKey ? 1 : 0];
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        nudge(dx, dy);
        break;
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    shiftDown = e.shiftKey;
    if (e.key === ' ') { spaceDown = false; canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair'; }
  });
  window.addEventListener('blur', () => { spaceDown = false; });

  // ------------------------------------------------------------------ rendering
  let renderQueued = false;
  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(render);
  }

  function worldT() { ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy); }
  function screenT() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }

  function drawGrid() {
    const metric = state.units === 'metric';
    let minor = metric ? 50 / CM : 12;            // 50 cm  / 1 ft
    const ratio = metric ? 2 : 5;                 // 1 m    / 5 ft
    while (minor * view.s < 9) minor *= ratio;
    const major = minor * ratio;
    const tl = s2w(0, 0), br = s2w(W, H);
    screenT();
    for (const [step, color] of [[minor, '#ebe6da'], [major, '#d9d2c2']]) {
      ctx.beginPath();
      for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
        const sx = Math.round(x * view.s + view.ox) + 0.5;
        ctx.moveTo(sx, 0); ctx.lineTo(sx, H);
      }
      for (let y = Math.floor(tl.y / step) * step; y <= br.y; y += step) {
        const sy = Math.round(y * view.s + view.oy) + 0.5;
        ctx.moveTo(0, sy); ctx.lineTo(W, sy);
      }
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.stroke();
    }
    // scale bar
    const label = metric ? (major * CM >= 100 ? `${trim(major * CM / 100, 2)} m` : `${trim(major * CM, 0)} cm`) : fmtLen(major);
    const len = major * view.s;
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(10, H - 30, len + 16 + ctx.measureText(label).width + 10, 22);
    ctx.strokeStyle = '#555'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(18, H - 14); ctx.lineTo(18 + len, H - 14);
    ctx.moveTo(18, H - 19); ctx.lineTo(18, H - 9); ctx.moveTo(18 + len, H - 19); ctx.lineTo(18 + len, H - 9); ctx.stroke();
    ctx.fillStyle = '#444'; ctx.font = '12px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    ctx.fillText(label, 26 + len, H - 14);
  }

  function text(wx, wy, lines, { rot = 0, size = 12, color = '#333', bold = false, bg = null, clip = null } = {}) {
    const s = w2s(wx, wy);
    ctx.save();
    screenT();
    ctx.translate(s.x, s.y);
    if (rot) ctx.rotate(rot);
    if (clip) { ctx.beginPath(); ctx.rect(-clip.w / 2, -clip.h / 2, clip.w, clip.h); ctx.clip(); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lh = size * 1.25;
    lines.forEach((ln, i) => {
      ctx.font = `${i === 0 && bold ? '600 ' : ''}${i === 0 ? size : size - 1}px system-ui, sans-serif`;
      const y = (i - (lines.length - 1) / 2) * lh;
      if (bg) {
        const w = ctx.measureText(ln).width + 8;
        ctx.fillStyle = bg; ctx.fillRect(-w / 2, y - lh / 2, w, lh);
      }
      ctx.fillStyle = color;
      if (clip) ctx.fillText(ln, 0, y, Math.max(10, clip.w - 4));   // squeeze long text to fit
      else ctx.fillText(ln, 0, y);
    });
    ctx.restore();
  }

  function dimLabel(a, b, offsetPx) {
    // label a length centered on segment a-b, pushed sideways by offsetPx (screen)
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    let ang = Math.atan2(b.y - a.y, b.x - a.x);
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;
    text(mx + (nx * offsetPx) / view.s, my + (ny * offsetPx) / view.s, [fmtLen(dist(a, b))], { rot: ang, size: 11, color: '#1d4fa3', bg: 'rgba(255,255,255,.85)' });
  }

  function handle(wp, color = '#fff') {
    const s = w2s(wp.x, wp.y);
    screenT();
    ctx.beginPath(); ctx.arc(s.x, s.y, HANDLE_PX, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#2f6fd6'; ctx.lineWidth = 2; ctx.stroke();
  }

  function render() {
    renderQueued = false;
    if (!W || !H) return;
    const L = cur();
    screenT();
    ctx.fillStyle = '#f6f4ef';
    ctx.fillRect(0, 0, W, H);
    drawGrid();

    analysis = analyze(L);
    const px = 1 / view.s;    // one screen pixel in world units

    // floors
    worldT();
    for (const r of L.rooms) { ctx.fillStyle = r.color || FLOOR_FILL; ctx.fillRect(r.x, r.y, r.w, r.h); }
    for (const p of L.polys) {
      if (!p.closed || p.points.length < 3) continue;
      ctx.beginPath(); p.points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath();
      ctx.fillStyle = p.color || FLOOR_FILL; ctx.fill();
    }

    // walls
    ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = WALL_PX * px; ctx.lineJoin = 'miter'; ctx.lineCap = 'square';
    for (const r of L.rooms) ctx.strokeRect(r.x, r.y, r.w, r.h);
    for (const p of L.polys) {
      ctx.beginPath(); p.points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      if (p.closed) ctx.closePath();
      ctx.stroke();
    }

    // doors & windows
    for (const o of L.openings) drawOpening(o, px);

    // room labels go under the furniture
    for (const r of L.rooms) {
      const sw = r.w * view.s, sh = r.h * view.s;
      if (sw < 50 || sh < 30) continue;
      const lines = [r.name, `${fmtLen(r.w)} × ${fmtLen(r.h)}`];
      text(r.x + r.w / 2, r.y + r.h / 2, lines, { size: 12, color: '#9a917f', bold: true });
    }
    for (const p of L.polys) {
      if (!p.closed || p.points.length < 3) continue;
      const c = polyCentroid(p.points);
      text(c.x, c.y, [p.name, fmtArea(polyArea(p.points))], { size: 12, color: '#9a917f', bold: true });
    }

    // furniture
    for (const it of L.items) drawItem(it, px);
    for (const it of L.items) drawItemLabel(it);

    drawSelection(px);
    drawDrafts(px);
    refreshWarnings();
    updateStatus();
  }

  function drawOpening(o, px) {
    worldT();
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(rad(o.rot));
    const h = o.len / 2;
    // knock a gap in the wall
    ctx.strokeStyle = FLOOR_FILL; ctx.lineCap = 'butt'; ctx.lineWidth = (WALL_PX + 3) * px;
    ctx.beginPath(); ctx.moveTo(-h, 0); ctx.lineTo(h, 0); ctx.stroke();
    if (o.kind === 'door') {
      const g = doorGeom(o);
      const blocked = analysis.blocked.has(o.id);
      ctx.beginPath(); ctx.moveTo(g.hx, 0);
      ctx.arc(g.hx, 0, o.len, g.a0, g.a1, g.delta < 0); ctx.closePath();
      ctx.fillStyle = blocked ? 'rgba(217,130,43,.25)' : 'rgba(47,111,214,.07)'; ctx.fill();
      ctx.setLineDash([4 * px, 3 * px]);
      ctx.strokeStyle = blocked ? '#d9822b' : '#7d8fb3'; ctx.lineWidth = 1 * px;
      ctx.beginPath(); ctx.arc(g.hx, 0, o.len, g.a0, g.a1, g.delta < 0); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 2 * px;
      ctx.beginPath(); ctx.moveTo(g.hx, 0); ctx.lineTo(g.hx + Math.cos(g.a1) * o.len, Math.sin(g.a1) * o.len); ctx.stroke();
    } else {
      const t = Math.max(3, 5 * px);
      ctx.fillStyle = '#dcebfa'; ctx.fillRect(-h, -t / 2, o.len, t);
      ctx.strokeStyle = '#4a7fbf'; ctx.lineWidth = 1.2 * px;
      ctx.strokeRect(-h, -t / 2, o.len, t);
      ctx.beginPath(); ctx.moveTo(-h, 0); ctx.lineTo(h, 0); ctx.stroke();
    }
    // jambs
    ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 2 * px;
    const j = (WALL_PX + 4) * px;
    ctx.beginPath(); ctx.moveTo(-h, -j); ctx.lineTo(-h, j); ctx.moveTo(h, -j); ctx.lineTo(h, j); ctx.stroke();
    ctx.restore();
  }

  function drawItem(it, px) {
    worldT();
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate(rad(it.rot));
    const over = analysis.overlap.has(it.id), out = analysis.outside.has(it.id), blk = analysis.blocked.has(it.id);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = it.color;
    ctx.fillRect(-it.w / 2, -it.d / 2, it.w, it.d);
    ctx.globalAlpha = 1;
    if (over) { ctx.fillStyle = 'rgba(196,61,61,.28)'; ctx.fillRect(-it.w / 2, -it.d / 2, it.w, it.d); }
    ctx.lineWidth = (over || out || blk ? 2.5 : 1.2) * px;
    ctx.strokeStyle = over ? '#c43d3d' : out || blk ? '#d9822b' : 'rgba(0,0,0,.55)';
    if (out && !over) ctx.setLineDash([5 * px, 3 * px]);
    ctx.strokeRect(-it.w / 2, -it.d / 2, it.w, it.d);
    ctx.setLineDash([]);
    // a little "front" mark so you can see orientation (front = +y side)
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2 * px;
    ctx.beginPath(); ctx.moveTo(-it.w / 4, it.d / 2 - 3 * px); ctx.lineTo(it.w / 4, it.d / 2 - 3 * px); ctx.stroke();
    ctx.restore();
  }

  function drawItemLabel(it) {
    const sw = it.w * view.s, sh = it.d * view.s;
    let r = rad(normDeg(it.rot));
    if (r > Math.PI / 2 && r <= (3 * Math.PI) / 2) r += Math.PI;   // keep text upright-ish
    const cw = sw, ch = sh;   // clip box in the item's own (rotated) frame
    if (cw < 22 || ch < 12) return;
    const lines = ch >= 30 ? [it.name, `${fmtLen(it.w)} × ${fmtLen(it.d)}`] : [it.name];
    text(it.x, it.y, lines, { rot: r, size: Math.min(12, Math.max(9, ch / 3)), color: '#222', bold: true, clip: { w: cw - 4, h: ch - 2 } });
  }

  function drawSelection(px) {
    const o = selObj();
    if (!o) return;
    worldT();
    ctx.strokeStyle = '#2f6fd6'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([5 * px, 4 * px]);
    if (sel.kind === 'item') {
      const c = itemCorners(o);
      ctx.beginPath(); c.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
      const top = toWorld(o, 0, -o.d / 2), hp = rotateHandlePos(o);
      ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(hp.x, hp.y); ctx.stroke();
      handle(hp, '#e4edfb');
      dimLabel(c[0], c[1], -12);
      dimLabel(c[1], c[2], -12);
    } else if (sel.kind === 'room') {
      ctx.strokeRect(o.x, o.y, o.w, o.h);
      ctx.setLineDash([]);
      const cs = [{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h }, { x: o.x, y: o.y + o.h }];
      dimLabel(cs[0], cs[1], -14);
      dimLabel(cs[3], cs[0], -14);
      cs.forEach((q) => handle(q));
    } else if (sel.kind === 'poly') {
      ctx.beginPath(); o.points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); if (o.closed) ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
      const n = o.points.length;
      for (let i = 0; i < (o.closed ? n : n - 1); i++) dimLabel(o.points[i], o.points[(i + 1) % n], -14);
      o.points.forEach((q) => handle(q));
    } else if (sel.kind === 'opening') {
      ctx.setLineDash([]);
      const a = toWorld(o, -o.len / 2, 0), b = toWorld(o, o.len / 2, 0);
      dimLabel(a, b, -16);
      handle(a); handle(b);
    }
    ctx.setLineDash([]);
  }

  function drawDrafts(px) {
    worldT();
    if (drag && drag.type === 'newroom') {
      const x = Math.min(drag.a.x, drag.b.x), y = Math.min(drag.a.y, drag.b.y);
      const w = Math.abs(drag.a.x - drag.b.x), h = Math.abs(drag.a.y - drag.b.y);
      ctx.fillStyle = 'rgba(47,111,214,.08)'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#2f6fd6'; ctx.lineWidth = 2 * px; ctx.strokeRect(x, y, w, h);
      if (w > 0 && h > 0) {
        dimLabel({ x, y }, { x: x + w, y }, -14);
        dimLabel({ x, y: y + h }, { x, y }, 14);
      }
    }
    if (draft && draft.points.length) {
      const pts = draft.points;
      const preview = cursor ? wallPreviewPoint(cursor, { shiftKey: shiftDown }) : null;
      ctx.strokeStyle = '#2f6fd6'; ctx.lineWidth = WALL_PX * px; ctx.lineCap = 'round';
      ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
      if (preview) {
        ctx.setLineDash([6 * px, 4 * px]);
        ctx.beginPath(); ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y); ctx.lineTo(preview.x, preview.y); ctx.stroke();
        ctx.setLineDash([]);
      }
      for (let i = 0; i < pts.length - 1; i++) dimLabel(pts[i], pts[i + 1], -14);
      if (preview) dimLabel(pts[pts.length - 1], preview, -14);
      pts.forEach((q, i) => handle(q, i === 0 && preview?.closing ? '#2f6fd6' : '#fff'));
    }
    if (measure) {
      worldT();
      const { a, b } = measure;
      ctx.strokeStyle = '#c43d3d'; ctx.lineWidth = 2 * px;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      handle(a, '#fff'); handle(b, '#fff');
      if (dist(a, b) > 0.01) dimLabel(a, b, -14);
    }
  }

  // ------------------------------------------------------------------ side panels
  function refreshLayouts() {
    const s = $('layoutSelect');
    s.replaceChildren(...state.layouts.map((l) => el('option', { value: l.id, text: l.name })));
    s.value = state.currentId;
    $('layoutDelete').disabled = state.layouts.length <= 1;
  }

  function refreshLibrary() {
    const ul = $('library');
    ul.replaceChildren(...state.library.map((lib) => el('li', { title: `Place ${lib.name}`, onclick: () => placeFromLibrary(lib) },
      el('span', { class: 'sw', style: `background:${lib.color}` }),
      el('span', { class: 'nm', text: lib.name }),
      el('span', { class: 'dm', text: `${fmtLen(lib.w)} × ${fmtLen(lib.d)}` }),
      el('button', {
        class: 'x', title: `Remove ${lib.name} from library`, 'aria-label': `Remove ${lib.name}`, text: '×',
        onclick: (e) => { e.stopPropagation(); if (confirm(`Remove "${lib.name}" from the library?`)) { state.library = state.library.filter((x) => x.id !== lib.id); save(); refreshLibrary(); } },
      }),
    )));
    if (!state.library.length) ul.append(el('li', { class: 'muted', text: 'Library is empty.' }));
    $('libW').placeholder = `Width (${state.units === 'metric' ? '203 cm' : `6' 8"`})`;
    $('libD').placeholder = `Depth (${state.units === 'metric' ? '90 cm' : '36"'})`;
  }

  function field(label, input) {
    const id = 'f_' + label.replace(/\W+/g, '');
    input.id = id;
    input.dataset.key = id;
    return el('div', { class: 'field' }, el('label', { for: id, text: label }), input);
  }
  function textField(label, value, set) {
    const i = el('input', { value, maxlength: 60 });
    i.addEventListener('change', () => { const v = i.value.trim() || value; mutate(() => set(v)); });
    return field(label, i);
  }
  function lenField(label, value, set, min = 0.5) {
    const i = el('input', { value: fmtLen(value), placeholder: lenPlaceholder() });
    i.addEventListener('change', () => {
      const v = parseLen(i.value);
      if (!(v >= min)) { i.classList.add('bad'); i.title = 'Could not read that length'; return; }
      i.classList.remove('bad');
      mutate(() => set(v));
    });
    return field(label, i);
  }
  function numField(label, value, set) {
    const i = el('input', { type: 'number', value: trim(value, 2), step: 1 });
    i.addEventListener('change', () => { const v = parseFloat(i.value); if (Number.isFinite(v)) mutate(() => set(v)); });
    return field(label, i);
  }
  function colorField(label, value, set) {
    const i = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff' });
    i.addEventListener('change', () => mutate(() => set(i.value)));
    return field(label, i);
  }
  function selectField(label, value, options, set) {
    const i = el('select', {}, ...options.map(([v, t]) => el('option', { value: v, text: t })));
    i.value = value;
    i.addEventListener('change', () => mutate(() => set(i.value)));
    return field(label, i);
  }
  function btns(list) {
    return el('div', { class: 'btnrow' }, ...list.map(([t, fn, cls]) => el('button', { class: cls || '', onclick: fn, text: t })));
  }

  function refreshProps() {
    const box = $('props');
    const focusKey = document.activeElement?.dataset?.key;
    box.replaceChildren();
    const o = selObj();
    if (!o) {
      box.append(el('p', { class: 'muted small', text: 'Nothing selected. Click a room, wall, door or piece of furniture to edit it, or pick something from the library.' }));
      return;
    }
    if (sel.kind === 'item') {
      box.append(
        textField('Name', o.name, (v) => (o.name = v)),
        lenField('Width', o.w, (v) => (o.w = v)),
        lenField('Depth', o.d, (v) => (o.d = v)),
        numField('Rotation °', o.rot, (v) => (o.rot = normDeg(v))),
        colorField('Color', o.color, (v) => (o.color = v)),
        el('p', { class: 'stat', text: `Footprint: ${fmtArea(o.w * o.d)}` }),
        btns([['Rotate 90°', () => rotateSel(90)], ['Duplicate', duplicateSel], ['Save to library', saveSelToLibrary]]),
        btns([['Bring to front', () => reorderSel(true)], ['Send to back', () => reorderSel(false)], ['Delete', deleteSel, 'danger']]),
      );
    } else if (sel.kind === 'room') {
      box.append(
        textField('Name', o.name, (v) => (o.name = v)),
        lenField('Width', o.w, (v) => (o.w = v), 1),
        lenField('Length', o.h, (v) => (o.h = v), 1),
        colorField('Floor color', o.color, (v) => (o.color = v)),
        el('p', { class: 'stat', text: `Area: ${fmtArea(o.w * o.h)}` }),
        btns([['Swap W/L', () => rotateSel(90)], ['Duplicate', duplicateSel], ['Delete', deleteSel, 'danger']]),
      );
    } else if (sel.kind === 'poly') {
      const n = o.points.length;
      let per = 0;
      for (let i = 0; i < (o.closed ? n : n - 1); i++) per += dist(o.points[i], o.points[(i + 1) % n]);
      box.append(
        textField('Name', o.name, (v) => (o.name = v)),
        colorField('Floor color', o.color, (v) => (o.color = v)),
        el('p', { class: 'stat', text: `${o.closed ? `Area: ${fmtArea(polyArea(o.points))} · ` : ''}Wall length: ${fmtLen(per)} · ${n} corners` }),
        el('p', { class: 'muted small', text: 'Drag the round handles to move corners.' }),
        btns([[o.closed ? 'Open shape' : 'Close shape', () => mutate(() => { o.closed = !o.closed; })], ['Duplicate', duplicateSel], ['Delete', deleteSel, 'danger']]),
      );
    } else if (sel.kind === 'opening') {
      const isDoor = o.kind === 'door';
      box.append(
        selectField('Type', o.kind, [['door', 'Door'], ['window', 'Window']], (v) => (o.kind = v)),
        lenField('Width', o.len, (v) => (o.len = v), 1),
        numField('Angle °', o.rot, (v) => (o.rot = normDeg(v))),
      );
      if (isDoor) {
        box.append(
          selectField('Hinge', o.hinge, [['left', 'Left'], ['right', 'Right']], (v) => (o.hinge = v)),
          btns([['Flip swing side (F)', () => mutate(() => { o.flip = !o.flip; })], ['Switch hinge (H)', () => mutate(() => { o.hinge = o.hinge === 'left' ? 'right' : 'left'; })]]),
        );
      }
      box.append(btns([['Duplicate', duplicateSel], ['Delete', deleteSel, 'danger']]));
    }
    if (focusKey) {
      const f = box.querySelector(`[data-key="${focusKey}"]`);
      if (f) f.focus();
    }
  }

  let lastWarnSig = '';
  function refreshWarnings() {
    const sig = analysis.msgs.map((m) => m.text).join('|') + state.units;
    if (sig === lastWarnSig) return;
    lastWarnSig = sig;
    const ul = $('warnings');
    if (!analysis.msgs.length) {
      ul.replaceChildren(el('li', { class: 'ok', text: cur().items.length ? 'Everything fits: no overlaps or blocked doors.' : 'Add furniture to check the fit.' }));
      return;
    }
    ul.replaceChildren(...analysis.msgs.map((m) => el('li', { class: m.cls, text: m.text, title: 'Click to select', onclick: () => select({ kind: 'item', id: m.id }) })));
  }

  function updateStatus() {
    const L = cur();
    let area = 0;
    for (const r of L.rooms) area += r.w * r.h;
    for (const p of L.polys) if (p.closed && p.points.length >= 3) area += polyArea(p.points);
    const st = $('status');
    st.replaceChildren(
      el('span', { text: cursor ? `x ${fmtLen(cursor.x)}  y ${fmtLen(cursor.y)}` : 'x –  y –' }),
      el('span', { text: `Zoom ${Math.round((view.s / 2.5) * 100)}%` }),
      el('span', { text: `Floor area ${fmtArea(area)}` }),
      el('span', { text: `${L.items.length} furniture · ${L.rooms.length + L.polys.length} rooms/walls · ${L.openings.length} doors/windows` }),
      el('span', { class: 'saved', text: saveError ? 'Could not save (storage full?) — use Export' : lastSaved ? `Saved locally ${lastSaved.toLocaleTimeString()}` : 'Saved locally' }),
    );
  }

  function refreshUnits() {
    $('unitImperial').classList.toggle('active', state.units === 'imperial');
    $('unitMetric').classList.toggle('active', state.units === 'metric');
    $('snap').checked = state.snap;
    $('lockWalls').checked = state.lockWalls;
  }

  // ------------------------------------------------------------------ toolbar wiring
  document.querySelectorAll('#tools button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('fit').addEventListener('click', fitView);
  const setUnits = (u) => { state.units = u; save(); refreshUnits(); refreshLibrary(); refreshProps(); lastWarnSig = ''; requestRender(); };
  $('unitImperial').addEventListener('click', () => setUnits('imperial'));
  $('unitMetric').addEventListener('click', () => setUnits('metric'));
  $('snap').addEventListener('change', (e) => { state.snap = e.target.checked; save(); });
  $('lockWalls').addEventListener('change', (e) => {
    state.lockWalls = e.target.checked;
    if (state.lockWalls && sel && sel.kind !== 'item') select(null);
    save();
  });

  $('layoutSelect').addEventListener('change', (e) => {
    state.currentId = e.target.value;
    sel = null; draft = null; measure = null;
    resetHistory(); save(); commit(); fitView();
  });
  $('layoutNew').addEventListener('click', () => {
    const name = prompt('Name for the new layout:', `Layout ${state.layouts.length + 1}`);
    if (name === null) return;
    const L = newLayout(name.trim().slice(0, 60) || `Layout ${state.layouts.length + 1}`);
    state.layouts.push(L); state.currentId = L.id;
    sel = null; resetHistory(); commit(); fitView();
  });
  $('layoutDup').addEventListener('click', () => {
    const L = clone(cur());
    L.id = uid(); L.name = `${L.name} (copy)`;
    state.layouts.push(L); state.currentId = L.id;
    sel = null; resetHistory(); commit();
  });
  $('layoutRename').addEventListener('click', () => {
    const L = cur();
    const name = prompt('Rename layout:', L.name);
    if (name === null || !name.trim()) return;
    L.name = name.trim().slice(0, 60);
    commit();
  });
  $('layoutDelete').addEventListener('click', () => {
    if (state.layouts.length <= 1) return;
    const L = cur();
    if (!confirm(`Delete the layout "${L.name}"? This cannot be undone (export first if you want a backup).`)) return;
    state.layouts = state.layouts.filter((l) => l.id !== L.id);
    state.currentId = state.layouts[0].id;
    sel = null; resetHistory(); commit(); fitView();
  });

  $('libForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('libName').value.trim();
    const w = parseLen($('libW').value), d = parseLen($('libD').value);
    const err = $('libError');
    if (!name || !(w > 0) || !(d > 0)) {
      err.textContent = `Enter a name and two sizes, like ${state.units === 'metric' ? '200 cm × 90 cm' : `6' 8" × 36"`}.`;
      err.hidden = false;
      return;
    }
    err.hidden = true;
    state.library.push({ id: uid(), name: name.slice(0, 40), w, d, color: $('libColor').value });
    $('libName').value = $('libW').value = $('libD').value = '';
    save(); refreshLibrary();
  });

  // export / import
  function download(filename, blob) {
    const a = el('a', { href: URL.createObjectURL(blob), download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const stamp = () => new Date().toISOString().slice(0, 10);
  const safeName = (s) => s.replace(/[^\w-]+/g, '_').slice(0, 40) || 'layout';

  $('exportJson').addEventListener('click', () => {
    saveNow();
    download(`roomfit-${stamp()}.json`, new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  });
  $('exportPng').addEventListener('click', () => {
    const keep = sel; sel = null; renderQueued = false; render();
    canvas.toBlob((b) => { if (b) download(`${safeName(cur().name)}-${stamp()}.png`, b); sel = keep; requestRender(); });
  });
  $('importJson').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const incoming = Array.isArray(data.layouts) ? data.layouts : (data.rooms || data.items ? [data] : null);
      if (!incoming || !incoming.length) throw new Error('No layouts found in that file.');
      const added = incoming.map((l) => { const n = normalizeLayout(l); n.id = uid(); return n; });
      state.layouts.push(...added);
      if (Array.isArray(data.library)) {
        const have = new Set(state.library.map((x) => `${x.name}|${x.w}|${x.d}`));
        for (const x of data.library) {
          const item = { id: uid(), name: String(x.name ?? 'Item').slice(0, 40), w: Math.max(0.5, num(x.w, 24)), d: Math.max(0.5, num(x.d, 24)), color: typeof x.color === 'string' ? x.color : '#8fb3de' };
          if (!have.has(`${item.name}|${item.w}|${item.d}`)) state.library.push(item);
        }
      }
      state.currentId = added[0].id;
      sel = null; resetHistory(); commit(); refreshLibrary(); fitView();
      alert(`Imported ${added.length} layout${added.length > 1 ? 's' : ''}.`);
    } catch (err) {
      alert(`Could not import that file: ${err.message}`);
    }
  });

  window.addEventListener('beforeunload', saveNow);

  // ------------------------------------------------------------------ start
  new ResizeObserver(() => { const first = !W; resize(); if (first) fitView(); }).observe(canvas);
  refreshUnits();
  refreshLayouts();
  refreshLibrary();
  refreshProps();
  updateUndoButtons();
  setTool('select');
})();
