"use strict";

/* ===================== Penyimpanan lokal ===================== */
const STORE_KEY = "kartrush.final.v1";
class Store {
  constructor() {
    this.d = { kart: 0, track: 0, muted: false, best: {} };
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (s && typeof s === "object") Object.assign(this.d, s);
    } catch (_) {}
    if (!this.d.best || typeof this.d.best !== "object") this.d.best = {};
  }
  save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(this.d)); } catch (_) {} }
  best(id) { return this.d.best[id] || { time: 0, lap: 0 }; }
  setBest(id, o) { this.d.best[id] = Object.assign({ time: 0, lap: 0 }, this.d.best[id], o); this.save(); }
}

/* ===================== Audio sintetis (Web Audio) ===================== */
class SFX {
  constructor() { this.ctx = null; this.master = null; this.muted = false; }
  ensure() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return true; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
      return true;
    } catch (_) { return false; }
  }
  unlock() { if (!this.muted) this.ensure(); }
  tone(f, d, type, vol, slide, delay) {
    if (this.muted || !this.ensure()) return;
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + d);
    g.gain.setValueAtTime(vol || 0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + d + 0.03);
  }
  noise(d, vol, freq, delay) {
    if (this.muted || !this.ensure()) return;
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(c.sampleRate * d));
    const buf = c.createBuffer(1, len, c.sampleRate), a = buf.getChannelData(0);
    for (let i = 0; i < len; i++) a[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = buf;
    const fl = c.createBiquadFilter(); fl.type = "bandpass"; fl.frequency.value = freq || 1500;
    const g = c.createGain();
    g.gain.setValueAtTime(vol || 0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(fl); fl.connect(g); g.connect(this.master);
    s.start(t);
  }
  beep() { this.tone(520, 0.14, "square", 0.16); }
  go() { this.tone(820, 0.4, "square", 0.2); }
  hop() { this.tone(300, 0.1, "square", 0.1, 300); this.noise(0.12, 0.08, 2500); }
  charge(l) { this.tone(480 + l * 180, 0.12, "triangle", 0.18); }
  boost() { this.tone(200, 0.5, "sawtooth", 0.14, 900); this.noise(0.4, 0.16, 900); }
  pickup() { this.tone(660, 0.08, "square", 0.13); this.tone(880, 0.1, "square", 0.13, 0, 0.08); }
  tick() { this.tone(900, 0.04, "square", 0.07); }
  throwIt() { this.tone(700, 0.18, "sawtooth", 0.12, -450); }
  hit() { this.tone(190, 0.45, "sawtooth", 0.2, -120); this.noise(0.3, 0.2, 700); }
  lap() { this.tone(660, 0.12, "square", 0.16); this.tone(990, 0.2, "square", 0.16, 0, 0.12); }
  star() { for (let i = 0; i < 5; i++) this.tone(600 + i * 150, 0.1, "triangle", 0.12, 0, i * 0.07); }
  finish() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.24, "square", 0.16, 0, i * 0.13)); }
  click() { this.tone(500, 0.05, "square", 0.08); }
}

/* ===================== Data & pembangun sirkuit ===================== */
const TRACKS = [
  {
    id: "oval", name: "Circuit 1 - Sunny Oval", short: "Sunny Oval", halfW: 100, grass: "#2f8a4e",
    cp: (function () {
      const a = [], n = 20;
      for (let i = 0; i < n; i++) {
        const t = Math.PI / 2 + (i / n) * TAU, m = 1 + 0.07 * Math.sin(3 * t + 0.6);
        a.push([Math.cos(t) * 2300 * m, Math.sin(t) * 1300 * m]);
      }
      return a;
    })(),
    boxes: [0.1, 0.35, 0.6, 0.85], pads: [0.22, 0.52, 0.8]
  },
  {
    id: "gp", name: "Circuit 2 - Technical GP", short: "Technical GP", halfW: 90, grass: "#5f8a3a",
    cp: [
      [1400, 1100], [400, 1150], [-600, 1100], [-1400, 750], [-1650, 50], [-1300, -500], [-600, -650],
      [-100, -250], [500, -250], [900, -700], [1500, -1100], [2100, -700], [2300, -100], [1900, 600]
    ],
    boxes: [0.08, 0.3, 0.55, 0.78], pads: [0.14, 0.42, 0.66, 0.9]
  }
];

function buildTrack(def) {
  const cp = def.cp, n = cp.length, raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = cp[(i + n - 1) % n], p1 = cp[i], p2 = cp[(i + 1) % n], p3 = cp[(i + 2) % n];
    for (let s = 0; s < 24; s++) {
      const t = s / 24, t2 = t * t, t3 = t2 * t;
      raw.push([
        0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3)
      ]);
    }
  }
  const M = raw.length, cum = [0];
  for (let i = 1; i <= M; i++) {
    const a = raw[i - 1], b = raw[i % M];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const L = cum[M], N = Math.round(L / 26), hw = def.halfW;
  const X = new Float64Array(N), Y = new Float64Array(N);
  let j = 0;
  for (let k = 0; k < N; k++) {
    const d = (k * L) / N;
    while (cum[j + 1] < d) j++;
    const a = raw[j], b = raw[(j + 1) % M], seg = cum[j + 1] - cum[j] || 1, t = (d - cum[j]) / seg;
    X[k] = a[0] + (b[0] - a[0]) * t;
    Y[k] = a[1] + (b[1] - a[1]) * t;
  }
  const TX = new Float64Array(N), TY = new Float64Array(N), NX = new Float64Array(N), NY = new Float64Array(N);
  const ANG = new Float64Array(N), CURV = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const p = (k + 1) % N, q = (k - 1 + N) % N;
    const dx = X[p] - X[q], dy = Y[p] - Y[q], len = Math.hypot(dx, dy) || 1;
    TX[k] = dx / len; TY[k] = dy / len; NX[k] = -TY[k]; NY[k] = TX[k];
    ANG[k] = Math.atan2(dy, dx);
  }
  for (let k = 0; k < N; k++) CURV[k] = angDiff(ANG[(k + 8) % N], ANG[(k - 8 + N) % N]);

  const tr = { id: def.id, name: def.name, short: def.short, halfW: hw, grass: def.grass, N: N, length: L,
    x: X, y: Y, tx: TX, ty: TY, nx: NX, ny: NY, ang: ANG, curv: CURV, boxes: [], pads: [], deco: [] };

  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let k = 0; k < N; k++) {
    if (X[k] < minX) minX = X[k]; if (X[k] > maxX) maxX = X[k];
    if (Y[k] < minY) minY = Y[k]; if (Y[k] > maxY) maxY = Y[k];
  }
  tr.cx = (minX + maxX) / 2; tr.cy = (minY + maxY) / 2; tr.bw = maxX - minX; tr.bh = maxY - minY;

  for (const f of def.boxes) {
    const i = Math.floor(f * N);
    for (const off of [-0.5, 0, 0.5]) tr.boxes.push({ x: X[i] + NX[i] * off * hw, y: Y[i] + NY[i] * off * hw, idx: i, respawn: 0 });
  }
  const lats = [0, 0.4, -0.4];
  def.pads.forEach((f, n2) => {
    const i = Math.floor(f * N), lat = lats[n2 % 3] * hw;
    tr.pads.push({ x: X[i] + NX[i] * lat, y: Y[i] + NY[i] * lat, ang: ANG[i], idx: i });
  });

  const p = new Path2D();
  p.moveTo(X[0], Y[0]);
  for (let k = 1; k < N; k++) p.lineTo(X[k], Y[k]);
  p.closePath();
  tr.path = p;

  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let tries = 0; tries < 320 && tr.deco.length < 110; tries++) {
    const x = minX - 450 + rnd() * (tr.bw + 900), y = minY - 450 + rnd() * (tr.bh + 900);
    let md = 1e18;
    for (let k = 0; k < N; k += 3) { const dx = x - X[k], dy = y - Y[k], d = dx * dx + dy * dy; if (d < md) md = d; }
    if (Math.sqrt(md) > hw + 260) tr.deco.push({ x: x, y: y, r: 18 + rnd() * 26 });
  }
  return tr;
}

/* ===================== Game ===================== */
class Game {
  constructor(canvas, minimap) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.mm = minimap || null;
    this.mmx = minimap ? minimap.getContext("2d") : null;
    if (this.mm) { this.mm.width = 240; this.mm.height = 240; }
    this.store = new Store();
    this.sfx = new SFX();
    this.sfx.muted = !!this.store.d.muted;
    this.tracks = TRACKS.map(buildTrack);
    this.track = this.tracks[0];
    this.state = "idle"; // idle | countdown | racing
    this.totalLaps = 3;
    this.mode = "solo";
    this.karts = []; this.me = null;
    this.projs = []; this.parts = []; this.marks = [];
    this.cam = { x: 0, y: 0, zoom: 0.6 };
    this.shake = 0; this.time = 0; this.raceTime = 0; this.countdown = 0;
    this.gasLeft = -1; this.rollTick = 0; this.bumpT = 0; this.wrongT = 0; this.wrongWay = false;
    this.netSend = null; this.netTimer = 0; this.pid = 0;
    this.onToast = null; this.onFinish = null;
    this.dpr = 1; this.w = 0; this.h = 0;
    this.resize();
    window.addEventListener("resize", () => this.resize());
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(canvas);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(r.width * this.dpr)), h = Math.max(1, Math.floor(r.height * this.dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.w = r.width; this.h = r.height;
  }

  toast(msg) { if (this.onToast) this.onToast(msg); }
  inRace() { return this.state === "countdown" || this.state === "racing"; }
  stop() { this.state = "idle"; this.projs = []; this.parts = []; this.marks = []; this.karts = []; this.me = null; }
  getBest(i) { return this.store.best(this.tracks[i].id); }
  byId(id) { for (const k of this.karts) if (k.id === id) return k; return null; }
  vibrate(k, ms) { if (k === this.me && navigator.vibrate) { try { navigator.vibrate(ms); } catch (_) {} } }

  /* ---------- Persiapan balapan ---------- */
  setupRace(o) {
    this.mode = o.mode || "solo";
    this.trackIdx = o.trackIdx;
    this.track = this.tracks[o.trackIdx];
    const tr = this.track, N = tr.N;
    this.projs = []; this.parts = []; this.marks = [];
    for (const b of tr.boxes) b.respawn = 0;
    this.karts = o.karts.map((d, i) => {
      const k = new Kart(d.id, d.type, d.name, { kind: d.kind, local: d.owner === o.localOwner });
      if (d.kind === "ai") k.color = AI_COLORS[i % AI_COLORS.length];
      k.owner = d.owner; k.slot = d.slot;
      k.aiSkill = 0.92 + Math.random() * 0.05;
      k.aiLane = (Math.random() - 0.5) * tr.halfW * 0.8;
      k.statMul = k.kind === "ai" ? k.aiSkill : 1;
      const row = Math.floor(d.slot / 2), col = d.slot % 2, back = 4 + row * 3;
      const idx = (N - back) % N, lat = (col ? 1 : -1) * 36;
      k.reset(tr.x[idx] + tr.nx[idx] * lat, tr.y[idx] + tr.ny[idx] * lat, tr.ang[idx]);
      k.statMul = k.kind === "ai" ? k.aiSkill : 1;
      k.idx = idx; k.u = -back; k.maxU = k.u; k.gate = Math.floor(k.u / (N / 8));
      k.aiItemT = 0;
      return k;
    });
    this.me = this.karts.find(k => k.kind === "human" && k.local) || this.karts[0];
    this.totalLaps = 3;
    this.raceTime = 0; this.countdown = 3800; this.gasLeft = -1; this.shake = 0;
    this.wrongT = 0; this.wrongWay = false; this.netTimer = 0; this.rollTick = 0;
    this.cam.x = this.me.x; this.cam.y = this.me.y;
    this.cam.zoom = this.baseZoom();
    this.state = "countdown";
    this.updateRanks();
  }

  baseZoom() { return Math.min(this.w, this.h) / 640; }

  startGo() {
    this.sfx.go();
    const me = this.me;
    if (me && this.gasLeft >= 0 && this.gasLeft <= 520) {
      this.giveBoost(me, 1000);
      this.toast("ROCKET START!");
    } else if (me && this.gasLeft > 520) {
      me.stallT = 450;
      this.toast("TERLALU CEPAT!");
    }
    for (const k of this.karts) if (k.local && k.kind === "ai" && Math.random() < 0.6) { k.boostT = 700; k.boostMax = 700; }
  }

  /* ---------- Loop update ---------- */
  update(dt, hin) {
    if (this.state === "idle") return;
    const tr = this.track, f = Math.min(dt / 16.667, 2.5);
    this.time += dt;
    const input = hin || this.emptyInput || (this.emptyInput = { left: false, right: false, gas: false, brake: false, drift: false, item: false });

    if (this.state === "countdown") {
      const prev = this.countdown;
      this.countdown -= dt;
      const st = c => (c > 2800 ? 3 : c > 1800 ? 2 : c > 800 ? 1 : 0);
      if (st(prev) !== st(this.countdown) && st(this.countdown) > 0) this.sfx.beep();
      if (input.gas) { if (this.gasLeft < 0) this.gasLeft = prev; } else this.gasLeft = -1;
      if (this.countdown <= 0) { this.state = "racing"; this.startGo(); }
    } else {
      this.raceTime += dt;
    }

    if (this.state === "racing") {
      for (const k of this.karts) {
        if (!k.local) { this.updateRemote(k, dt); this.emitFx(k, dt); continue; }
        this.progress(k, dt);
        k.offroad = k.dist > tr.halfW;
        let inp;
        const driven = k === this.me && !k.auto;
        if (driven) inp = input;
        else {
          if (k.kind === "ai" || k.auto) {
            k.statMul = k.auto ? 0.95 : k.aiSkill + (this.me ? clamp((this.me.u - k.u) / tr.N * 0.6, -0.04, 0.05) : 0);
          }
          inp = this.aiInput(k, dt);
        }
        k.update(inp, dt, this);
        this.progress(k, 0);
        this.checkPads(k);
        this.checkBoxes(k);
        this.slipstream(k, dt);
        this.emitFx(k, dt);
        if (!driven) this.checkStuck(k, dt);
      }
      this.collide();
      this.updateProjs(dt);
      this.updateRanks();
      const me = this.me;
      if (me && me.local && !me.auto) {
        const dot = me.vx * tr.tx[me.idx] + me.vy * tr.ty[me.idx];
        if (dot < -1.5) this.wrongT += dt; else this.wrongT = 0;
        this.wrongWay = this.wrongT > 1200;
        if (me.rolling > 0) { this.rollTick -= dt; if (this.rollTick <= 0) { this.sfx.tick(); this.rollTick = 110; } }
      } else this.wrongWay = false;
      this.sendState(dt);
    }

    for (const b of tr.boxes) if (b.respawn > 0) b.respawn = Math.max(0, b.respawn - dt);
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.x += p.vx * f; p.y += p.vy * f; p.vx *= 0.97; p.vy *= 0.97; p.l -= dt;
      if (p.l <= 0) this.parts.splice(i, 1);
    }
    if (this.parts.length > 320) this.parts.splice(0, this.parts.length - 320);
    while (this.marks.length && this.time - this.marks[0].t > 6000) this.marks.shift();
    if (this.marks.length > 700) this.marks.splice(0, this.marks.length - 700);
    this.shake *= Math.pow(0.9, f);
    if (this.shake < 0.1) this.shake = 0;
    this.updateCamera(dt);
  }

  /* ---------- Progress, lap, checkpoint ---------- */
  progress(k, dt) {
    const tr = this.track, N = tr.N, hw = tr.halfW;
    let best = 1e18, bi = k.idx;
    for (let o = -28; o <= 28; o++) {
      const i = (k.idx + o + N) % N, dx = k.x - tr.x[i], dy = k.y - tr.y[i], d = dx * dx + dy * dy;
      if (d < best) { best = d; bi = i; }
    }
    let d = bi - k.idx;
    if (d < -N / 2) d += N;
    if (d > N / 2) d -= N;
    k.idx = bi; k.u += d;
    k.dist = Math.sqrt(best);
    k.lat = (k.x - tr.x[bi]) * tr.nx[bi] + (k.y - tr.y[bi]) * tr.ny[bi];
    if (k.dist > hw + 200) {
      const s = (hw + 200) / k.dist;
      k.x = tr.x[bi] + (k.x - tr.x[bi]) * s;
      k.y = tr.y[bi] + (k.y - tr.y[bi]) * s;
      k.speed *= 0.92; k.vx *= 0.9; k.vy *= 0.9;
      k.dist = hw + 200;
      if (k === this.me && this.shake < 2) this.shake = 2;
    }
    if (k.u > k.maxU) {
      k.maxU = k.u;
      const g = Math.floor(k.maxU / (N / 8));
      if (g > k.gate) { k.gate = g; this.onGate(k, g); }
    }
  }

  onGate(k, g) {
    if (k.finished || g < 0) return;
    if (g === 0) { k.lap = 1; k.lapStart = this.raceTime; return; }
    if (g % 8 !== 0) return;
    const done = g / 8;
    const lapTime = this.raceTime - k.lapStart;
    k.lapStart = this.raceTime;
    if (k === this.me && !k.auto) {
      const b = this.store.best(this.track.id);
      if (!b.lap || lapTime < b.lap) this.store.setBest(this.track.id, { lap: Math.round(lapTime) });
    }
    if (done >= this.totalLaps) {
      k.finished = true; k.finishTime = this.raceTime; k.lap = this.totalLaps;
      if (k.kind === "human") k.auto = true;
      if (k === this.me) {
        const b = this.store.best(this.track.id);
        this.newRecord = !b.time || k.finishTime < b.time;
        if (this.newRecord) this.store.setBest(this.track.id, { time: Math.round(k.finishTime) });
        this.sfx.finish();
        this.vibrate(k, 60);
        if (this.onFinish) this.onFinish();
      }
    } else {
      k.lap = done + 1;
      if (k === this.me) { this.sfx.lap(); this.toast("LAP " + k.lap + " / " + this.totalLaps); }
    }
  }

  score(k) { return k.finished ? 1e9 - k.finishTime : k.u; }
  updateRanks() {
    const arr = this.karts.slice().sort((a, b) => this.score(b) - this.score(a));
    arr.forEach((k, i) => { k.rank = i; });
  }
  getResults() {
    return this.karts.slice().sort((a, b) => this.score(b) - this.score(a)).map((k, i) => ({
      name: k.name, color: k.color, me: k === this.me, rank: i + 1, finished: k.finished, time: k.finished ? k.finishTime : 0
    }));
  }

  /* ---------- Boost pad, item box, slipstream ---------- */
  checkPads(k) {
    if (k.padCd > 0) return;
    for (const p of this.track.pads) {
      const dx = k.x - p.x, dy = k.y - p.y;
      if (dx * dx + dy * dy < 2500) {
        k.boostT = Math.max(k.boostT, 1000); k.boostMax = 1000; k.padCd = 700;
        if (k === this.me) { this.sfx.boost(); this.vibrate(k, 15); }
        break;
      }
    }
  }
  checkBoxes(k) {
    if (k.item || k.rolling > 0) return;
    for (let i = 0; i < this.track.boxes.length; i++) {
      const b = this.track.boxes[i];
      if (b.respawn > 0) continue;
      const dx = k.x - b.x, dy = k.y - b.y;
      if (dx * dx + dy * dy < 900) {
        b.respawn = 4000; k.rolling = 1300;
        if (k === this.me) { this.sfx.pickup(); this.vibrate(k, 12); }
        if (this.netSend) this.netSend("box", { i: i }, true);
        break;
      }
    }
  }
  slipstream(k, dt) {
    if (k.speed < 4 || k.spinT > 0) { k.slipT = 0; return; }
    const c = Math.cos(k.angle), s = Math.sin(k.angle);
    let inSlip = false;
    for (const o of this.karts) {
      if (o === k || o.speed < 4) continue;
      const dx = o.x - k.x, dy = o.y - k.y, along = dx * c + dy * s, lat = -dx * s + dy * c;
      if (along > 40 && along < 200 && Math.abs(lat) < 28) { inSlip = true; break; }
    }
    if (inSlip) {
      k.slipT += dt;
      if (k === this.me && Math.random() < 0.4) this.emit(k.x + c * 26, k.y + s * 26, -c * 2, -s * 2, 220, 2, "rgba(255,255,255,.7)");
      if (k.slipT > 1100) { k.boostT = Math.max(k.boostT, 650); k.boostMax = 650; k.slipT = 0; if (k === this.me) this.toast("SLIPSTREAM!"); }
    } else k.slipT = Math.max(0, k.slipT - dt * 2);
  }

  checkStuck(k, dt) {
    if (k.spinT <= 0 && Math.abs(k.speed) < 0.6) k.stuckT += dt; else k.stuckT = 0;
    if (k.stuckT > 2200) {
      const tr = this.track, i = k.idx;
      k.x = tr.x[i]; k.y = tr.y[i]; k.angle = tr.ang[i];
      k.vx = k.vy = k.speed = 0; k.stuckT = 0; k.drift = 0; k.charge = 0; k.level = 0;
    }
  }

  collide() {
    const ks = this.karts;
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const a = ks[i], b = ks[j];
        if (!a.local && !b.local) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 >= 900 || d2 < 0.01) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, push = 30 - d;
        const share = a.local && b.local ? 0.5 : 1;
        if (a.local) { a.x -= nx * push * share; a.y -= ny * push * share; a.speed *= 0.985; }
        if (b.local) { b.x += nx * push * share; b.y += ny * push * share; b.speed *= 0.985; }
        if (a.starT > 0 && b.starT <= 0 && b.local) b.spin(this);
        if (b.starT > 0 && a.starT <= 0 && a.local) a.spin(this);
        if ((a === this.me || b === this.me) && this.time - this.bumpT > 250) {
          this.bumpT = this.time; this.sfx.tick(); this.shake = Math.max(this.shake, 2);
        }
      }
    }
  }

  /* ---------- Item ---------- */
  giveItem(k) {
    const W = [
      { banana: 4, green: 4, mushroom: 3, red: 0, triple: 1, star: 0 },
      { banana: 3, green: 3, mushroom: 4, red: 2, triple: 2, star: 1 },
      { banana: 2, green: 2, mushroom: 4, red: 3, triple: 3, star: 2 },
      { banana: 1, green: 1, mushroom: 4, red: 3, triple: 4, star: 4 }
    ][clamp(k.rank, 0, 3)];
    let total = 0;
    for (const t in W) total += W[t];
    let r = Math.random() * total, pick = "mushroom";
    for (const t in W) { r -= W[t]; if (r <= 0) { pick = t; break; } }
    k.item = { type: pick, n: pick === "triple" ? 3 : 1 };
    k.aiItemT = 500 + Math.random() * 1800;
    if (k === this.me) this.sfx.pickup();
  }

  giveBoost(k, ms) {
    k.boostT = Math.max(k.boostT, ms); k.boostMax = ms;
    this.burst(k, 12, ["#ffb347", "#ffe66d", "#ff6b35"]);
    if (k === this.me) { this.sfx.boost(); this.shake = Math.max(this.shake, 3); }
  }

  useItem(k) {
    const it = k.item;
    if (!it || k.rolling > 0) return;
    const me = k === this.me;
    switch (it.type) {
      case "mushroom": this.giveBoost(k, 1400); k.item = null; break;
      case "triple": this.giveBoost(k, 1100); it.n--; if (it.n <= 0) k.item = null; break;
      case "star": k.starT = 7500; if (me) this.sfx.star(); k.item = null; break;
      default: this.spawnProj(it.type, k); k.item = null; if (me) this.sfx.throwIt();
    }
    if (me) this.vibrate(k, 12);
  }

  targetAhead(k) {
    let best = null, bd = 1e18;
    for (const o of this.karts) {
      if (o === k) continue;
      const d = o.u - k.u;
      if (d > 0 && d < bd) { bd = d; best = o; }
    }
    return best;
  }

  spawnProj(type, k) {
    const c = Math.cos(k.angle), s = Math.sin(k.angle), o = type === "banana" ? -34 : 32;
    const p = {
      id: k.id + "-" + (this.pid++), type: type, x: k.x + c * o, y: k.y + s * o, angle: k.angle,
      speed: type === "green" ? 10.5 : type === "red" ? 9.6 : 0, owner: k.id, age: 0,
      life: type === "banana" ? 45000 : 7000, idx: k.idx, target: null
    };
    if (type === "red") p.target = this.targetAhead(k);
    this.projs.push(p);
    if (this.netSend && k.local) {
      this.netSend("proj", { p: { id: p.id, type: type, x: p.x, y: p.y, angle: p.angle, owner: k.id, idx: p.idx, tid: p.target ? p.target.id : -1 } }, true);
    }
  }

  updateProjs(dt) {
    const tr = this.track, N = tr.N, f = Math.min(dt / 16.667, 2.5);
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      p.age += dt; p.life -= dt;
      let dead = p.life <= 0;
      if (p.type !== "banana") {
        if (p.type === "green") this.homeGreen(p, f); else this.homeRed(p, f);
        p.x += Math.cos(p.angle) * p.speed * f;
        p.y += Math.sin(p.angle) * p.speed * f;
        let best = 1e18, bi = p.idx;
        for (let o = -20; o <= 20; o++) {
          const j = (p.idx + o + N) % N, dx = p.x - tr.x[j], dy = p.y - tr.y[j], d = dx * dx + dy * dy;
          if (d < best) { best = d; bi = j; }
        }
        p.idx = bi;
        if (Math.sqrt(best) > tr.halfW + 150) dead = true;
      }
      if (!dead) {
        for (const k of this.karts) {
          if (!k.local) continue;
          if (k.id === p.owner && p.age < 600) continue;
          const dx = k.x - p.x, dy = k.y - p.y, r = p.type === "banana" ? 24 : 26;
          if (dx * dx + dy * dy < r * r) {
            dead = true;
            if (k.starT > 0) this.burst(k, 8, ["#fff", "#ffe66d"]);
            else k.spin(this);
            if (this.netSend) this.netSend("hit", { id: p.id }, true);
            break;
          }
        }
      }
      if (dead) this.projs.splice(i, 1);
    }
  }

  homeGreen(p, f) {
    let best = null, bd = 380 * 380;
    for (const k of this.karts) {
      if (k.id === p.owner) continue;
      const dx = k.x - p.x, dy = k.y - p.y, d = dx * dx + dy * dy;
      if (d < bd && Math.abs(angDiff(Math.atan2(dy, dx), p.angle)) < 0.55) { bd = d; best = k; }
    }
    if (best) {
      const diff = angDiff(Math.atan2(best.y - p.y, best.x - p.x), p.angle);
      p.angle += clamp(diff, -0.035 * f, 0.035 * f);
    }
  }
  homeRed(p, f) {
    const tr = this.track;
    let ang;
    const t = p.target;
    if (t && Math.hypot(t.x - p.x, t.y - p.y) < 650) ang = Math.atan2(t.y - p.y, t.x - p.x);
    else { const ti = (p.idx + 8) % tr.N; ang = Math.atan2(tr.y[ti] - p.y, tr.x[ti] - p.x); }
    p.angle += clamp(angDiff(ang, p.angle), -0.07 * f, 0.07 * f);
  }

  /* ---------- AI ---------- */
  aiInput(k, dt) {
    const tr = this.track, N = tr.N, inp = k.inp, sp = Math.abs(k.speed);
    const look = 7 + Math.floor(sp * 2.2);
    const ti = (k.idx + look) % N;
    const lane = k.aiLane + clamp(tr.curv[ti] * 60, -tr.halfW * 0.45, tr.halfW * 0.45);
    const tx = tr.x[ti] + tr.nx[ti] * lane, ty = tr.y[ti] + tr.ny[ti] * lane;
    const diff = angDiff(Math.atan2(ty - k.y, tx - k.x), k.angle);
    inp.left = diff < -0.05;
    inp.right = diff > 0.05;
    const far = Math.abs(angDiff(tr.ang[(k.idx + look * 3) % N], tr.ang[k.idx]));
    const near = Math.abs(angDiff(tr.ang[(k.idx + look * 2) % N], tr.ang[k.idx]));
    inp.gas = true; inp.brake = false;
    if (far > 1.25 && sp > k.type.top * 0.85) { inp.brake = true; inp.gas = false; }
    if (k.drift) inp.drift = near > 0.18;
    else inp.drift = near > 0.6 && sp > 3.6 && k.spinT <= 0;
    inp.item = false;
    k.aiItemT -= dt;
    if (k.item && k.rolling <= 0 && k.aiItemT <= 0) {
      const t = k.item.type;
      let use = false;
      if (t === "mushroom" || t === "star") use = far < 0.35;
      else if (t === "triple") use = far < 0.35;
      else {
        const c = Math.cos(k.angle), s = Math.sin(k.angle);
        for (const o of this.karts) {
          if (o === k) continue;
          const dx = o.x - k.x, dy = o.y - k.y, along = dx * c + dy * s, lat = Math.abs(-dx * s + dy * c);
          if (t === "green" && along > 60 && along < 420 && lat < 60) use = true;
          if (t === "red" && along > 60 && along < 700) use = true;
          if (t === "banana" && along < -40 && along > -260 && lat < 70) use = true;
        }
        if (!use && k.aiItemT < -5000) use = true;
      }
      if (use) { inp.item = true; k.aiItemT = t === "triple" ? 900 : 400; }
    }
    return inp;
  }

  /* ---------- Jaringan ---------- */
  sendState(dt) {
    if (!this.netSend) return;
    this.netTimer += dt;
    if (this.netTimer < 66) return;
    this.netTimer = 0;
    const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
    const ks = [];
    for (const k of this.karts) {
      if (!k.local) continue;
      ks.push({ id: k.id, x: r1(k.x), y: r1(k.y), a: r3(k.angle), vx: r1(k.vx * 100) / 100, vy: r1(k.vy * 100) / 100,
        sp: r1(k.speed), spin: Math.round(k.spinT), st: Math.round(k.starT), bt: Math.round(k.boostT),
        dr: k.drift, lv: k.level, u: r1(k.u), lap: k.lap, fin: k.finished ? Math.round(k.finishTime) : 0 });
    }
    this.netSend("s", { ks: ks }, false);
  }

  onNet(m) {
    if (!m || !this.inRace()) return;
    if (m.t === "s" && m.ks) {
      for (const s of m.ks) {
        const k = this.byId(s.id);
        if (!k || k.local) continue;
        k.tx = s.x; k.ty = s.y; k.ta = s.a; k.vx = s.vx; k.vy = s.vy; k.speed = s.sp;
        k.spinT = s.spin; k.starT = s.st; k.boostT = s.bt; k.drift = s.dr; k.level = s.lv;
        k.u = s.u; k.lap = s.lap;
        if (s.fin && !k.finished) { k.finished = true; k.finishTime = s.fin; }
      }
    } else if (m.t === "proj" && m.p) {
      if (this.projs.some(q => q.id === m.p.id)) return;
      const p = m.p;
      this.projs.push({ id: p.id, type: p.type, x: p.x, y: p.y, angle: p.angle, owner: p.owner, idx: p.idx, age: 0,
        speed: p.type === "green" ? 10.5 : p.type === "red" ? 9.6 : 0, life: p.type === "banana" ? 45000 : 7000,
        target: p.tid >= 0 ? this.byId(p.tid) : null });
    } else if (m.t === "hit") {
      const i = this.projs.findIndex(q => q.id === m.id);
      if (i >= 0) this.projs.splice(i, 1);
    } else if (m.t === "box") {
      const b = this.track.boxes[m.i];
      if (b) b.respawn = 4000;
    }
  }

  updateRemote(k, dt) {
    const f = Math.min(dt / 16.667, 2.5);
    k.tx += k.vx * f; k.ty += k.vy * f;
    k.x += (k.tx - k.x) * Math.min(1, 0.25 * f);
    k.y += (k.ty - k.y) * Math.min(1, 0.25 * f);
    k.angle += angDiff(k.ta, k.angle) * Math.min(1, 0.3 * f);
    k.hopT = Math.max(0, k.hopT - dt);
    k.boostT = Math.max(0, k.boostT - dt);
    k.starT = Math.max(0, k.starT - dt);
    k.spinT = Math.max(0, k.spinT - dt);
    k.offroad = false;
  }

  onDisconnect() {
    const tr = this.track, N = tr.N;
    for (const k of this.karts) {
      if (k.local) continue;
      k.local = true; k.kind = "ai"; k.auto = true; k.aiSkill = 0.95; k.statMul = 0.95;
      let best = 1e18, bi = 0;
      for (let i = 0; i < N; i++) {
        const dx = k.x - tr.x[i], dy = k.y - tr.y[i], d = dx * dx + dy * dy;
        if (d < best) { best = d; bi = i; }
      }
      k.idx = bi; k.maxU = k.u; k.gate = Math.floor(k.u / (N / 8));
      k.vx = k.vy = 0; k.speed = Math.max(0, k.speed);
    }
    this.netSend = null;
  }

  /* ---------- Efek visual ---------- */
  emit(x, y, vx, vy, life, size, color) {
    this.parts.push({ x: x, y: y, vx: vx, vy: vy, l: life, m: life, s: size, c: color });
  }
  burst(k, n, colors) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = 1 + Math.random() * 4;
      this.emit(k.x, k.y, Math.cos(a) * sp, Math.sin(a) * sp, 400 + Math.random() * 300, 3 + Math.random() * 3, colors[i % colors.length]);
    }
  }
  fxHop(k) {
    if (k === this.me) { this.sfx.hop(); this.vibrate(k, 12); }
    this.burst(k, 5, ["#cfd8dc"]);
  }
  fxCharge(k, lv) { if (k === this.me) this.sfx.charge(lv); }
  fxMiniTurbo(k, lv) {
    this.burst(k, 8 + lv * 4, [DRIFT_COLORS[lv], "#fff"]);
    if (k === this.me) { this.sfx.boost(); this.vibrate(k, 18); this.shake = Math.max(this.shake, 2 + lv); }
  }
  fxHit(k) {
    this.burst(k, 10, ["#ffd43b", "#ff8a3d", "#fff"]);
    if (k === this.me) { this.sfx.hit(); this.vibrate(k, 45); this.shake = Math.max(this.shake, 8); }
  }
  emitFx(k, dt) {
    const c = Math.cos(k.angle), s = Math.sin(k.angle), rx = k.x - c * 14, ry = k.y - s * 14;
    const slide = k.drift !== 0 || k.spinT > 0;
    if (slide && !k.offroad) {
      for (const sd of [-10, 10]) {
        const px = rx - s * sd, py = ry + c * sd, key = sd < 0 ? "lL" : "lR", l = k[key];
        if (l && Math.abs(l.x - px) < 40 && Math.abs(l.y - py) < 40) this.marks.push({ x1: l.x, y1: l.y, x2: px, y2: py, t: this.time });
        k[key] = { x: px, y: py };
      }
    } else { k.lL = null; k.lR = null; }
    if (k.drift) {
      if (k.level > 0) {
        for (let i = 0; i < 2; i++) this.emit(rx - s * (Math.random() < 0.5 ? -10 : 10), ry, -c * 2 + (Math.random() - 0.5) * 3, -s * 2 + (Math.random() - 0.5) * 3, 280, 3, DRIFT_COLORS[k.level]);
      } else if (Math.random() < 0.3) this.emit(rx, ry, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 260, 4, "rgba(220,220,220,.5)");
    }
    if (k.boostT > 0) {
      this.emit(rx - c * 4, ry - s * 4, -c * 3 + (Math.random() - 0.5), -s * 3 + (Math.random() - 0.5), 260, 4 + Math.random() * 3, Math.random() < 0.5 ? "#ff9a3c" : "#ffe66d");
    }
    if (k.offroad && Math.abs(k.speed) > 1.5 && k.boostT <= 0 && k.starT <= 0 && Math.random() < 0.4) {
      this.emit(rx, ry, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 350, 4, "rgba(120,170,90,.55)");
    }
    if (k.starT > 0 && Math.random() < 0.5) {
      this.emit(k.x + (Math.random() - 0.5) * 36, k.y + (Math.random() - 0.5) * 36, 0, 0, 350, 3, "hsl(" + ((this.time / 3) % 360) + ",100%,70%)");
    }
  }

  /* ---------- Kamera ---------- */
  updateCamera(dt) {
    const k = this.me || this.karts[0];
    if (!k) return;
    const f = Math.min(dt / 16.667, 2.5);
    this.cam.x += (k.x + k.vx * 16 - this.cam.x) * Math.min(1, 0.09 * f);
    this.cam.y += (k.y + k.vy * 16 - this.cam.y) * Math.min(1, 0.09 * f);
    const sp = Math.hypot(k.vx, k.vy);
    const zt = this.baseZoom() * (1 - 0.16 * clamp(sp / (k.type.top * 1.2), 0, 1.2) - (k.boostT > 0 ? 0.05 : 0));
    this.cam.zoom += (zt - this.cam.zoom) * Math.min(1, 0.05 * f);
  }

  /* ---------- HUD ---------- */
  getHud() {
    const k = this.me;
    if (!k || !this.track) return null;
    const b = this.store.best(this.track.id);
    let ct = "";
    if (this.state === "countdown") { const c = this.countdown; ct = c > 2800 ? "3" : c > 1800 ? "2" : c > 800 ? "1" : "GO!"; }
    else if (this.state === "racing" && this.raceTime < 900) ct = "GO!";
    return {
      pos: k.rank + 1, lap: clamp(k.lap, 1, this.totalLaps), total: this.totalLaps, time: this.raceTime,
      best: b.time, bestLap: b.lap, speed: Math.round(Math.hypot(k.vx, k.vy) * 26), item: k.item, rolling: k.rolling > 0,
      ct: ct, wrong: this.wrongWay
    };
  }

  /* ---------- Render ---------- */
  draw() {
    const ctx = this.ctx, w = this.w, h = this.h;
    if (!w || !h) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.state === "idle" || !this.track) {
      ctx.fillStyle = "#0e1a22"; ctx.fillRect(0, 0, w, h);
      return;
    }
    const tr = this.track, z = this.cam.zoom, t = this.time;
    ctx.fillStyle = "#17482b";
    ctx.fillRect(0, 0, w, h);
    const sx = (Math.random() - 0.5) * this.shake * 2, sy = (Math.random() - 0.5) * this.shake * 2;
    ctx.save();
    ctx.translate(w / 2 + sx, h / 2 + sy);
    ctx.scale(z, z);
    ctx.translate(-this.cam.x, -this.cam.y);
    const x0 = this.cam.x - w / 2 / z - 140, x1 = this.cam.x + w / 2 / z + 140;
    const y0 = this.cam.y - h / 2 / z - 140, y1 = this.cam.y + h / 2 / z + 140;
    const vis = (x, y) => x > x0 && x < x1 && y > y0 && y < y1;

    this.drawTrack(ctx);
    for (const d of tr.deco) {
      if (!vis(d.x, d.y)) continue;
      ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.arc(d.x + 5, d.y + 6, d.r, 0, TAU); ctx.fill();
      ctx.fillStyle = "#1f6b3a"; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill();
      ctx.fillStyle = "#2a8a4b"; ctx.beginPath(); ctx.arc(d.x - d.r * 0.25, d.y - d.r * 0.25, d.r * 0.55, 0, TAU); ctx.fill();
    }
    this.drawStartLine(ctx);
    for (const p of tr.pads) {
      if (!vis(p.x, p.y)) continue;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
      ctx.fillStyle = "#1b2630"; ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 3;
      rrect(ctx, -42, -tr.halfW * 0.35, 84, tr.halfW * 0.7, 8); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(255,212,59," + (0.6 + 0.4 * Math.sin(t / 120)) + ")"; ctx.lineWidth = 6; ctx.lineJoin = "miter";
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(i * 22 - 8, -18); ctx.lineTo(i * 22 + 6, 0); ctx.lineTo(i * 22 - 8, 18); ctx.stroke();
      }
      ctx.restore();
    }
    this.drawMarks(ctx);
    for (const b of tr.boxes) {
      if (b.respawn > 0 || !vis(b.x, b.y)) continue;
      ctx.save(); ctx.translate(b.x, b.y);
      ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(4, 9, 14, 7, 0, 0, TAU); ctx.fill();
      ctx.translate(0, Math.sin(t / 300 + b.x) * 3 - 4); ctx.rotate(t / 500);
      ctx.fillStyle = "hsl(" + ((t / 6 + b.x) % 360) + ",90%,60%)"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
      rrect(ctx, -13, -13, 26, 26, 5); ctx.fill(); ctx.stroke();
      ctx.rotate(-t / 500); ctx.fillStyle = "#fff"; ctx.font = "bold 18px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("?", 0, 1);
      ctx.restore();
    }
    for (const p of this.projs) {
      if (!vis(p.x, p.y)) continue;
      ctx.save(); ctx.translate(p.x, p.y);
      if (p.type === "banana") {
        const pulse = 1 + 0.08 * Math.sin(t / 150);
        ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(3, 5, 12, 6, 0.5, 0, TAU); ctx.fill();
        ctx.scale(pulse, pulse); ctx.rotate(0.6);
        ctx.fillStyle = "#ffe135"; ctx.strokeStyle = "#6b4a00"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, 0, 13, 6, 0, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#6b4a00"; ctx.fillRect(11, -2, 4, 4);
      } else {
        ctx.rotate(t / 80);
        ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.arc(3, 4, 11, 0, TAU); ctx.fill();
        ctx.fillStyle = p.type === "green" ? "#2ecc71" : "#e74c3c"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(-2, -9, 4, 18);
      }
      ctx.restore();
    }
    const order = this.karts.slice().sort((a, b) => a.y - b.y);
    for (const k of order) k.draw(ctx, t);
    for (const p of this.parts) {
      ctx.globalAlpha = Math.max(0, p.l / p.m);
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    for (const k of this.karts) {
      const human = k.kind === "human" || (k.owner === 1 && this.mode !== "solo");
      ctx.font = "bold " + (human ? 14 : 11) / z + "px Arial";
      ctx.lineWidth = 3 / z; ctx.strokeStyle = "rgba(0,0,0,.7)";
      ctx.fillStyle = k === this.me ? "#ffd43b" : human ? "#7dffb0" : "rgba(255,255,255,.75)";
      const label = k === this.me ? "▼ " + k.name : k.name;
      ctx.strokeText(label, k.x, k.y - 32);
      ctx.fillText(label, k.x, k.y - 32);
    }
    ctx.restore();
    this.drawMinimap();
  }

  drawTrack(ctx) {
    const tr = this.track, p = tr.path, hw = tr.halfW;
    ctx.lineJoin = "round"; ctx.lineCap = "butt"; ctx.setLineDash([]);
    ctx.strokeStyle = "#17482b"; ctx.lineWidth = 2 * (hw + 214); ctx.stroke(p);
    ctx.strokeStyle = tr.grass; ctx.lineWidth = 2 * (hw + 200); ctx.stroke(p);
    ctx.strokeStyle = "rgba(255,255,255,.05)"; ctx.setLineDash([60, 60]); ctx.stroke(p);
    ctx.lineWidth = 2 * hw + 22; ctx.setLineDash([36, 36]);
    ctx.strokeStyle = "#e04646"; ctx.lineDashOffset = 0; ctx.stroke(p);
    ctx.strokeStyle = "#f5f5f0"; ctx.lineDashOffset = 36; ctx.stroke(p);
    ctx.lineDashOffset = 0; ctx.setLineDash([]);
    ctx.strokeStyle = "#454c52"; ctx.lineWidth = 2 * hw; ctx.stroke(p);
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 4; ctx.setLineDash([26, 34]); ctx.stroke(p);
    ctx.setLineDash([]);
  }

  drawStartLine(ctx) {
    const tr = this.track, hw = tr.halfW, m = 12, size = (2 * hw) / m;
    ctx.save(); ctx.translate(tr.x[0], tr.y[0]); ctx.rotate(tr.ang[0]);
    for (let r = 0; r < 2; r++) for (let c = 0; c < m; c++) {
      ctx.fillStyle = (r + c) % 2 ? "#111" : "#fff";
      ctx.fillRect((r - 1) * size, -hw + c * size, size, size);
    }
    ctx.restore();
  }

  drawMarks(ctx) {
    if (!this.marks.length) return;
    const bands = [[], [], []];
    for (const m of this.marks) {
      const age = (this.time - m.t) / 6000;
      bands[age < 0.33 ? 0 : age < 0.66 ? 1 : 2].push(m);
    }
    const alphas = [0.5, 0.32, 0.15];
    ctx.lineWidth = 4; ctx.lineCap = "round";
    for (let b = 0; b < 3; b++) {
      if (!bands[b].length) continue;
      ctx.strokeStyle = "rgba(8,8,8," + alphas[b] + ")";
      ctx.beginPath();
      for (const m of bands[b]) { ctx.moveTo(m.x1, m.y1); ctx.lineTo(m.x2, m.y2); }
      ctx.stroke();
    }
    ctx.lineCap = "butt";
  }

  drawMinimap() {
    const m = this.mmx;
    if (!m || !this.track) return;
    const tr = this.track, S = 240, pad = 22, s = (S - 2 * pad) / Math.max(tr.bw, tr.bh);
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, S, S);
    m.save();
    m.translate(S / 2, S / 2); m.scale(s, s); m.translate(-tr.cx, -tr.cy);
    m.lineJoin = "round";
    m.strokeStyle = "rgba(10,18,24,.9)"; m.lineWidth = 15 / s; m.stroke(tr.path);
    m.strokeStyle = "#aab7c0"; m.lineWidth = 9 / s; m.stroke(tr.path);
    m.fillStyle = "#fff"; m.fillRect(tr.x[0] - 3 / s, tr.y[0] - 9 / s, 6 / s, 18 / s);
    for (const k of this.karts) {
      const human = k.kind === "human" || (k.owner === 1 && this.mode !== "solo");
      m.beginPath(); m.arc(k.x, k.y, (k === this.me ? 10 : 8) / s, 0, TAU);
      m.fillStyle = k.color; m.fill();
      if (human) { m.lineWidth = 3 / s; m.strokeStyle = k === this.me ? "#ffd43b" : "#7dffb0"; m.stroke(); }
    }
    m.restore();
  }
}
