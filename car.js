"use strict";

/* ===== Helper umum (dipakai game.js & main.js) ===== */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/* ===== Data kart ===== */
const KART_TYPES = [
  { id: "balanced", name: "RIKO", label: "Balanced", color: "#ed3945", top: 6.3, accel: 0.115, handling: 1.0, charge: 1.0, stats: [3, 3, 3] },
  { id: "drift", name: "NOVA", label: "Drift / Tech", color: "#2f8fff", top: 6.0, accel: 0.125, handling: 1.16, charge: 1.35, stats: [2, 4, 5] },
  { id: "speed", name: "BOLT", label: "Speed", color: "#ffc61a", top: 6.8, accel: 0.095, handling: 0.87, charge: 0.9, stats: [5, 2, 2] }
];
const AI_COLORS = ["#35d07f", "#b66cff", "#ff8a3d", "#34d6e6"];
const ITEM_ICONS = { mushroom: "🍄", triple: "🍄", green: "🟢", red: "🔴", banana: "🍌", star: "⭐" };
const DRIFT_COLORS = ["#cfd8dc", "#4fb3ff", "#ffa03a", "#c76bff"];

/* ===== Kelas Kart ===== */
class Kart {
  constructor(id, typeIdx, name, opts) {
    opts = opts || {};
    this.id = id;
    this.type = KART_TYPES[typeIdx % KART_TYPES.length];
    this.name = name;
    this.color = opts.color || this.type.color;
    this.kind = opts.kind || "ai"; // "human" | "ai"
    this.local = opts.local !== false; // disimulasikan di perangkat ini
    this.owner = 0;
    this.slot = id;
    this.auto = false; // human yang sudah finish -> autopilot
    this.aiLane = 0;
    this.aiSkill = 0.95;
    this.aiItemT = 0;
    this.stuckT = 0;
    this.inp = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
    this.length = 40;
    this.width = 24;
    this.reset(0, 0, 0);
  }

  reset(x, y, angle) {
    this.x = x; this.y = y; this.angle = angle;
    this.vx = 0; this.vy = 0; this.speed = 0;
    this.tx = x; this.ty = y; this.ta = angle;
    this.statMul = 1;
    this.boostT = 0; this.boostMax = 1; this.starT = 0;
    this.spinT = 0; this.spinMax = 1100; this.spinDir = 1; this.graceT = 0;
    this.drift = 0; this.charge = 0; this.level = 0;
    this.wantDrift = false; this.driftHeld = false; this.hopT = 0; this.stallT = 0;
    this.item = null; this.rolling = 0; this.itemPrev = false;
    this.offroad = false; this.padCd = 0; this.slipT = 0;
    this.idx = 0; this.u = 0; this.maxU = 0; this.gate = -1;
    this.lap = 0; this.lapStart = 0; this.finished = false; this.finishTime = 0;
    this.rank = 0; this.dist = 0; this.lat = 0; this.steerVis = 0;
    this.lL = null; this.lR = null;
  }

  spin(g) {
    if (this.starT > 0 || this.spinT > 0 || this.graceT > 0) return false;
    this.spinT = this.spinMax = 1100;
    this.spinDir = Math.random() < 0.5 ? -1 : 1;
    this.speed *= 0.25;
    this.boostT = 0;
    this.drift = 0; this.charge = 0; this.level = 0; this.wantDrift = false;
    g.fxHit(this);
    return true;
  }

  endDrift(g) {
    if (this.drift && this.level > 0 && this.speed > 2) {
      const dur = [0, 600, 1000, 1500][this.level];
      this.boostT = Math.max(this.boostT, dur);
      this.boostMax = dur;
      g.fxMiniTurbo(this, this.level);
    }
    this.drift = 0; this.charge = 0; this.level = 0;
  }

  update(inp, dt, g) {
    const f = Math.min(dt / 16.667, 2.5);
    const T = this.type;
    this.boostT = Math.max(0, this.boostT - dt);
    this.starT = Math.max(0, this.starT - dt);
    this.hopT = Math.max(0, this.hopT - dt);
    this.stallT = Math.max(0, this.stallT - dt);
    this.graceT = Math.max(0, this.graceT - dt);
    this.padCd = Math.max(0, this.padCd - dt);

    if (this.rolling > 0) {
      this.rolling -= dt;
      if (this.rolling <= 0) { this.rolling = 0; g.giveItem(this); }
    }
    if (inp.item && !this.itemPrev && this.spinT <= 0) g.useItem(this);
    this.itemPrev = !!inp.item;

    const steer = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    this.steerVis = lerp(this.steerVis, steer, 0.3);
    const boosting = this.boostT > 0 || this.starT > 0;
    let maxSp = T.top * this.statMul;
    if (this.starT > 0) maxSp *= 1.1;
    if (this.boostT > 0) maxSp = Math.max(maxSp, T.top * 1.36);
    if (this.offroad && !boosting) maxSp = T.top * 0.4;

    if (this.spinT > 0) {
      this.spinT -= dt;
      this.angle += this.spinDir * 0.3 * f * (0.35 + 0.65 * Math.max(0, this.spinT) / this.spinMax);
      this.speed *= Math.pow(0.95, f);
      this.drift = 0; this.charge = 0; this.level = 0; this.wantDrift = false;
      this.driftHeld = !!inp.drift;
      if (this.spinT <= 0) this.graceT = 900;
    } else {
      if (this.stallT > 0) {
        this.speed *= Math.pow(0.96, f);
      } else {
        if (inp.gas) this.speed += T.accel * (boosting ? 2.2 : 1) * f;
        if (inp.brake) this.speed -= (this.speed > 0.4 ? 0.24 : 0.09) * f;
        if (!inp.gas && !inp.brake) this.speed *= Math.pow(this.offroad && !boosting ? 0.95 : 0.988, f);
      }

      // Hop & drift
      if (inp.drift && !this.driftHeld && Math.abs(this.speed) > 2.8 && !this.drift && this.hopT <= 0) {
        this.hopT = 230;
        this.wantDrift = true;
        g.fxHop(this);
      }
      if (!inp.drift) this.wantDrift = false;
      this.driftHeld = !!inp.drift;
      if (this.wantDrift && !this.drift && steer !== 0 && this.speed > 2.5) {
        this.drift = steer; this.charge = 0; this.level = 0;
      }
      if (this.drift && (!inp.drift || this.speed < 2)) this.endDrift(g);

      if (this.drift) {
        const d = this.drift;
        this.angle += d * 0.03 * T.handling * (1 + 0.5 * steer * d) * f;
        this.charge += (1 + (steer === d ? 0.3 : 0)) * T.charge * dt;
        const lv = this.charge > 2300 ? 3 : this.charge > 1400 ? 2 : this.charge > 700 ? 1 : 0;
        if (lv > this.level) { this.level = lv; g.fxCharge(this, lv); } else this.level = lv;
      } else if (Math.abs(this.speed) > 0.1 && steer !== 0 && this.stallT <= 0) {
        const dir = this.speed >= 0 ? 1 : -1;
        const rate = 0.043 * T.handling * Math.min(Math.abs(this.speed) / 3, 1.2) *
          (1 - 0.18 * clamp(Math.abs(this.speed) / (T.top * 1.2), 0, 1));
        this.angle += steer * rate * f * dir * (this.offroad ? 0.9 : 1);
      }
    }

    if (this.boostT > 0) this.speed += (maxSp - this.speed) * 0.15 * f;
    else if (this.speed > maxSp) this.speed -= (this.speed - maxSp) * 0.09 * f;
    this.speed = clamp(this.speed, -2.2, 14);

    // Velocity mengikuti heading dengan grip (drift = slide)
    const hx = Math.cos(this.angle), hy = Math.sin(this.angle);
    let grip = this.drift ? 0.07 : this.spinT > 0 ? 0.05 : 0.3;
    if (this.offroad && !boosting) grip *= 0.85;
    const k = 1 - Math.pow(1 - grip, f);
    this.vx += (hx * this.speed - this.vx) * k;
    this.vy += (hy * this.speed - this.vy) * k;
    this.x += this.vx * f;
    this.y += this.vy * f;
  }

  draw(ctx, time) {
    const lift = this.hopT > 0 ? Math.sin((1 - this.hopT / 230) * Math.PI) * 9 : 0;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    // bayangan
    ctx.fillStyle = "rgba(0,0,0,.35)";
    rrect(ctx, -19 + lift * 0.7, -11 + lift * 0.7, 40, 24, 7);
    ctx.fill();
    if (lift) ctx.scale(1 + lift * 0.012, 1 + lift * 0.012);
    if (this.starT > 0) {
      ctx.shadowColor = "hsl(" + ((time / 3) % 360) + ",100%,60%)";
      ctx.shadowBlur = 18;
    }
    // roda
    ctx.fillStyle = "#0b0e11";
    ctx.fillRect(-14, -15, 10, 6);
    ctx.fillRect(9, -15, 10, 6);
    ctx.fillRect(-14, 9, 10, 6);
    ctx.fillRect(9, 9, 10, 6);
    // bodi
    const col = this.starT > 0 ? "hsl(" + ((time / 4) % 360) + ",95%,60%)" : this.color;
    ctx.fillStyle = col;
    ctx.strokeStyle = "#10151a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(22, 0); ctx.lineTo(14, -9); ctx.lineTo(-16, -11); ctx.lineTo(-20, -6);
    ctx.lineTo(-20, 6); ctx.lineTo(-16, 11); ctx.lineTo(14, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,255,255,.7)";
    ctx.fillRect(-12, -2, 24, 4);
    ctx.fillStyle = "#10151a";
    ctx.fillRect(-24, -12, 5, 24);
    // pengemudi
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(-3, 0, 6.5, 0, TAU); ctx.fill();
    ctx.fillStyle = "#1b2733";
    ctx.fillRect(0, -4, 5, 8);
    // lampu
    ctx.fillStyle = "#fff3b0";
    ctx.fillRect(18, -6, 3, 3);
    ctx.fillRect(18, 3, 3, 3);
    ctx.restore();
  }
}
