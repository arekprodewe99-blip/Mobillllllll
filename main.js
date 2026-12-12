"use strict";

/* ===================== Jaringan P2P (WebRTC DataChannel, signaling manual) ===================== */
class Net {
  constructor() {
    this.pc = null; this.ctl = null; this.st = null;
    this.open = 0; this.connected = false; this.closing = false; this.lost = false;
    this.onMessage = null; this.onOpen = null; this.onClose = null; this.onStatus = function () {};
  }
  static supported() { return typeof RTCPeerConnection !== "undefined"; }
  static enc(d) {
    const b = new TextEncoder().encode(JSON.stringify(d));
    let s = "";
    b.forEach(c => { s += String.fromCharCode(c); });
    return btoa(s);
  }
  static dec(t) {
    const s = atob(String(t).replace(/\s+/g, ""));
    const b = Uint8Array.from(s, c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(b));
  }
  _pc() {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this._lost();
    };
    this.pc = pc;
    return pc;
  }
  _wire(ch) {
    ch.onopen = () => {
      this.open++;
      if (this.open >= 2 && !this.connected) {
        this.connected = true;
        this.onStatus("Terhubung!");
        if (this.onOpen) this.onOpen();
      }
    };
    ch.onclose = () => this._lost();
    ch.onmessage = e => { try { if (this.onMessage) this.onMessage(JSON.parse(e.data)); } catch (_) {} };
  }
  _ice() {
    const pc = this.pc;
    return new Promise(res => {
      if (pc.iceGatheringState === "complete") return res();
      let done = false;
      const fin = () => {
        if (done) return;
        done = true; clearTimeout(t);
        pc.removeEventListener("icegatheringstatechange", chk);
        res();
      };
      const chk = () => { if (pc.iceGatheringState === "complete") fin(); };
      const t = setTimeout(fin, 3000);
      pc.addEventListener("icegatheringstatechange", chk);
    });
  }
  async createOffer() {
    const pc = this._pc();
    this.ctl = pc.createDataChannel("ctl");
    this.st = pc.createDataChannel("st", { ordered: false, maxRetransmits: 0 });
    this._wire(this.ctl); this._wire(this.st);
    await pc.setLocalDescription(await pc.createOffer());
    await this._ice();
    return Net.enc(pc.localDescription);
  }
  async acceptOffer(code) {
    const pc = this._pc();
    pc.ondatachannel = e => {
      if (e.channel.label === "ctl") this.ctl = e.channel; else this.st = e.channel;
      this._wire(e.channel);
    };
    await pc.setRemoteDescription(Net.dec(code));
    await pc.setLocalDescription(await pc.createAnswer());
    await this._ice();
    return Net.enc(pc.localDescription);
  }
  async acceptAnswer(code) { await this.pc.setRemoteDescription(Net.dec(code)); }
  send(m, reliable) {
    const ch = reliable === false ? this.st : this.ctl;
    if (ch && ch.readyState === "open") { try { ch.send(JSON.stringify(m)); } catch (_) {} }
  }
  _lost() {
    if (this.lost || this.closing) return;
    this.lost = true; this.connected = false;
    if (this.onClose) this.onClose();
  }
  close() {
    this.closing = true; this.connected = false;
    try { if (this.ctl) this.ctl.close(); } catch (_) {}
    try { if (this.st) this.st.close(); } catch (_) {}
    try { if (this.pc) this.pc.close(); } catch (_) {}
  }
}

/* ===================== Setup dasar ===================== */
const $ = id => document.getElementById(id);
const canvas = $("gameCanvas");
const game = new Game(canvas, $("minimap"));
const store = game.store;

const input = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
const keyInput = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
const touchInput = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
const padInput = { left: false, right: false, gas: false, brake: false, drift: false, item: false };

const el = {
  hud: $("hud"), controls: $("controls"), menu: $("menu-screen"), lobby: $("lobby-screen"),
  pause: $("pause-screen"), finish: $("finish-screen"),
  pos: $("hud-pos"), lap: $("lap"), timer: $("timer"), best: $("best"), speed: $("speed"),
  itemSlot: $("hud-item"), itemIcon: $("item-icon"), itemCount: $("item-count"),
  countdown: $("countdown"), wrong: $("wrong-way"), toast: $("toast"),
  status: $("net-status")
};

let selKart = clamp(store.d.kart | 0, 0, KART_TYPES.length - 1);
let selTrack = clamp(store.d.track | 0, 0, TRACKS.length - 1);
let paused = false, finishShown = false, finishAt = 0, finishRefresh = 0;
let net = null, role = null, guestType = 1, lastMode = "solo";
const POS = ["1ST", "2ND", "3RD", "4TH"];

function formatTime(ms) {
  if (!ms || ms < 0) return "--:--.-";
  const tenths = Math.floor(ms / 100);
  const m = Math.floor(tenths / 600), s = Math.floor(tenths / 10) % 60, d = tenths % 10;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0") + "." + d;
}

/* ===================== Toast ===================== */
let toastTimer = 0;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 1400);
}
game.onToast = showToast;

/* ===================== Mute ===================== */
function refreshMute() {
  const m = game.sfx.muted;
  $("mute-btn").textContent = m ? "🔇" : "🔊";
  $("menu-mute-btn").textContent = m ? "🔇 Suara: Mati" : "🔊 Suara: Nyala";
}
function toggleMute() {
  game.sfx.muted = !game.sfx.muted;
  store.d.muted = game.sfx.muted;
  store.save();
  if (!game.sfx.muted) { game.sfx.ensure(); game.sfx.click(); }
  refreshMute();
}
$("mute-btn").addEventListener("click", toggleMute);
$("menu-mute-btn").addEventListener("click", toggleMute);
refreshMute();
window.addEventListener("pointerdown", () => game.sfx.unlock(), { once: true });
window.addEventListener("keydown", () => game.sfx.unlock(), { once: true });

/* ===================== Input: sentuhan multi-touch + geser antar tombol ===================== */
const ctrlBtns = Array.from(document.querySelectorAll(".control-btn"));
const touches = new Map();

function refreshTouch() {
  for (const k in touchInput) touchInput[k] = false;
  touches.forEach(p => {
    const e = document.elementFromPoint(p.x, p.y);
    const b = e && e.closest ? e.closest(".control-btn") : null;
    if (b && b.dataset.key) touchInput[b.dataset.key] = true;
  });
  for (const b of ctrlBtns) b.classList.toggle("pressed", !!touchInput[b.dataset.key]);
}
function clearTouch() { touches.clear(); refreshTouch(); }

for (const b of ctrlBtns) {
  b.addEventListener("pointerdown", e => {
    e.preventDefault();
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { b.releasePointerCapture(e.pointerId); } catch (_) {}
    refreshTouch();
  });
}
window.addEventListener("pointermove", e => {
  if (!touches.has(e.pointerId)) return;
  e.preventDefault();
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  refreshTouch();
}, { passive: false });
const endTouch = e => {
  if (!touches.has(e.pointerId)) return;
  touches.delete(e.pointerId);
  refreshTouch();
};
window.addEventListener("pointerup", endTouch);
window.addEventListener("pointercancel", endTouch);
el.controls.addEventListener("contextmenu", e => e.preventDefault());
document.addEventListener("contextmenu", e => { if (game.inRace()) e.preventDefault(); });
el.controls.addEventListener("touchstart", e => e.preventDefault(), { passive: false });
el.controls.addEventListener("touchmove", e => e.preventDefault(), { passive: false });

/* ===================== Input: keyboard ===================== */
const KEYS = {
  ArrowUp: "gas", KeyW: "gas", ArrowDown: "brake", KeyS: "brake",
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  Space: "drift", ShiftLeft: "drift", ShiftRight: "drift",
  KeyE: "item", Enter: "item", KeyX: "item"
};
window.addEventListener("keydown", e => {
  if (!game.inRace()) return;
  const k = KEYS[e.code];
  if (k) { e.preventDefault(); keyInput[k] = true; }
  if ((e.code === "Escape" || e.code === "KeyP") && !e.repeat) { e.preventDefault(); setPaused(!paused); }
});
window.addEventListener("keyup", e => {
  const k = KEYS[e.code];
  if (k) { if (game.inRace()) e.preventDefault(); keyInput[k] = false; }
});

function clearAllInput() {
  for (const k in keyInput) keyInput[k] = false;
  for (const k in padInput) padInput[k] = false;
  clearTouch();
}
window.addEventListener("blur", clearAllInput);
document.addEventListener("visibilitychange", () => {
  clearAllInput();
  if (document.hidden && game.inRace() && game.mode === "solo" && !finishShown) setPaused(true);
});

/* ===================== Input: gamepad ===================== */
let padStartPrev = false;
function pollPad() {
  for (const k in padInput) padInput[k] = false;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p || !p.connected) continue;
    const ax = p.axes[0] || 0, B = i => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.4));
    padInput.left = ax < -0.3 || B(14);
    padInput.right = ax > 0.3 || B(15);
    padInput.gas = B(0) || B(7);
    padInput.brake = B(1) || B(6);
    padInput.drift = B(4) || B(5);
    padInput.item = B(2) || B(3);
    const start = B(9);
    if (start && !padStartPrev && game.inRace()) setPaused(!paused);
    padStartPrev = start;
    break;
  }
}
function mergeInput() {
  for (const k in input) input[k] = keyInput[k] || touchInput[k] || padInput[k];
}

/* ===================== Menu ===================== */
function renderMenu() {
  const ko = $("kart-options");
  ko.innerHTML = KART_TYPES.map((t, i) => {
    const bars = t.stats.map(v => "<div class='bars'><i style='width:" + v * 20 + "%'></i></div>").join("");
    return "<div class='card kart" + (i === selKart ? " sel" : "") + "' data-i='" + i + "'>" +
      "<div class='sw' style='background:" + t.color + "'></div><b>" + t.name + "</b><small>" + t.label + "</small>" + bars + "</div>";
  }).join("");
  const co = $("circuit-options");
  co.innerHTML = game.tracks.map((tr, i) => {
    const b = game.getBest(i);
    return "<div class='card circ" + (i === selTrack ? " sel" : "") + "' data-i='" + i + "'><b>" + tr.name + "</b>" +
      "<small>Best: " + formatTime(b.time) + "<br>Lap: " + formatTime(b.lap) + "</small></div>";
  }).join("");
}
$("kart-options").addEventListener("click", e => {
  const c = e.target.closest(".card");
  if (!c) return;
  selKart = +c.dataset.i; store.d.kart = selKart; store.save(); game.sfx.click(); renderMenu();
});
$("circuit-options").addEventListener("click", e => {
  const c = e.target.closest(".card");
  if (!c) return;
  selTrack = +c.dataset.i; store.d.track = selTrack; store.save(); game.sfx.click(); renderMenu();
});

function showOnly(which) {
  for (const k of ["menu", "lobby", "pause", "finish"]) el[k].classList.toggle("hidden", k !== which);
}

/* ===================== Alur balapan ===================== */
function soloCfg() {
  const others = [0, 1, 2].filter(t => t !== selKart);
  return {
    mode: "solo", trackIdx: selTrack, localOwner: 0,
    karts: [
      { id: 0, type: selKart, name: "KAMU", kind: "human", owner: 0, slot: 3 },
      { id: 1, type: others[0], name: "RIVAL 1", kind: "ai", owner: 0, slot: 0 },
      { id: 2, type: others[1], name: "RIVAL 2", kind: "ai", owner: 0, slot: 1 },
      { id: 3, type: Math.floor(Math.random() * 3), name: "RIVAL 3", kind: "ai", owner: 0, slot: 2 }
    ]
  };
}
function onlineKarts() {
  const others = [0, 1, 2].filter(t => t !== selKart);
  return [
    { id: 0, type: selKart, name: "P1", kind: "human", owner: 0, slot: 2 },
    { id: 1, type: guestType, name: "P2", kind: "human", owner: 1, slot: 3 },
    { id: 2, type: others[0], name: "RIVAL 1", kind: "ai", owner: 0, slot: 0 },
    { id: 3, type: others[1], name: "RIVAL 2", kind: "ai", owner: 0, slot: 1 }
  ];
}

function beginRace(cfg) {
  lastMode = cfg.mode;
  game.netSend = cfg.mode === "solo" ? null : (t, d, r) => {
    if (net && net.connected) net.send(Object.assign({ t: t }, d), r);
  };
  game.setupRace(cfg);
  paused = false; finishShown = false; finishAt = 0; finishRefresh = 0;
  clearAllInput();
  showOnly("none");
  el.hud.classList.remove("hidden");
  el.controls.classList.remove("hidden");
  $("pause-note").classList.toggle("hidden", cfg.mode === "solo");
  $("restart-btn").classList.toggle("hidden", cfg.mode !== "solo");
  el.toast.classList.remove("show");
}

function startSolo() { closeNet(); beginRace(soloCfg()); }

function backToMenu() {
  closeNet();
  game.stop();
  paused = false; finishShown = false;
  clearAllInput();
  el.hud.classList.add("hidden");
  el.controls.classList.add("hidden");
  renderMenu();
  showOnly("menu");
}

function setPaused(p) {
  if (!game.inRace() || finishShown) return;
  paused = p;
  el.pause.classList.toggle("hidden", !p);
  clearAllInput();
}

function renderResults() {
  const res = game.getResults();
  $("results").innerHTML = res.map(r =>
    "<li class='" + (r.me ? "me" : "") + "'><span>" + r.rank + "</span><i style='background:" + r.color + "'></i>" +
    "<span>" + r.name + (r.me ? " (kamu)" : "") + "</span><em>" + (r.finished ? formatTime(r.time) : "balapan…") + "</em></li>"
  ).join("");
  return res;
}

function showFinish() {
  finishShown = true;
  paused = false;
  clearAllInput();
  const res = renderResults();
  const mine = res.find(r => r.me);
  $("finish-title").textContent = mine ? (POS[mine.rank - 1] || mine.rank + "TH") + " — FINISH!" : "FINISH!";
  $("finish-time").textContent = "Waktu kamu: " + formatTime(game.me.finishTime) + (game.newRecord ? " • REKOR BARU!" : "");
  showOnly("finish");
  el.controls.classList.add("hidden");
}
game.onFinish = () => { finishAt = performance.now() + 1500; };

$("solo-btn").addEventListener("click", startSolo);
$("restart-btn").addEventListener("click", () => beginRace(soloCfg()));
$("menu-btn").addEventListener("click", backToMenu);
$("quit-btn").addEventListener("click", backToMenu);
$("pause-btn").addEventListener("click", () => setPaused(true));
$("resume-btn").addEventListener("click", () => setPaused(false));

/* ===================== Lobby multiplayer ===================== */
function setStatus(t) { el.status.textContent = t; }
function showLobbyPart(which) {
  for (const k of ["choose", "host", "guest"]) $("lobby-" + k).classList.toggle("hidden", k !== which);
}
function closeNet() {
  if (net) { net.onClose = null; net.onOpen = null; net.onMessage = null; net.close(); }
  net = null; role = null;
  game.netSend = null;
}
function copyText(ta, btn) {
  const text = ta.value;
  if (!text) return;
  const done = () => { const o = btn.textContent; btn.textContent = "TERSALIN ✓"; setTimeout(() => { btn.textContent = o; }, 1200); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, () => { ta.select(); try { document.execCommand("copy"); done(); } catch (_) {} });
  } else { ta.select(); try { document.execCommand("copy"); done(); } catch (_) {} }
}
function onNetMsg(m) {
  if (!m) return;
  if (m.t === "hello") { guestType = clamp(m.type | 0, 0, KART_TYPES.length - 1); setStatus("Teman siap. Tekan MULAI BALAP."); }
  else if (m.t === "start") {
    beginRace({ mode: "guest", trackIdx: m.trackIdx, karts: m.karts, localOwner: 1 });
  } else game.onNet(m);
}
function newNet(r) {
  closeNet();
  net = new Net(); role = r;
  net.onStatus = setStatus;
  net.onMessage = onNetMsg;
  net.onOpen = () => {
    if (role === "guest") { net.send({ t: "hello", type: selKart }, true); setStatus("Terhubung! Menunggu Host memulai balapan..."); }
    else { setStatus("Terhubung! Tekan MULAI BALAP."); $("net-start-btn").classList.remove("hidden"); $("host-connect-btn").classList.add("hidden"); }
  };
  net.onClose = () => {
    if (game.inRace() && game.mode !== "solo") {
      game.onDisconnect();
      showToast("Koneksi putus — lanjut lawan AI");
    } else if (!game.inRace()) {
      setStatus("Koneksi gagal / terputus. Coba lagi atau pilih Main Lawan AI Saja.");
      $("net-start-btn").classList.add("hidden");
    }
  };
}

$("online-btn").addEventListener("click", () => {
  showOnly("lobby"); showLobbyPart("choose");
  if (!Net.supported()) {
    setStatus("Browser ini tidak mendukung WebRTC. Gunakan Main Lawan AI Saja.");
    $("host-btn").disabled = true; $("join-btn").disabled = true;
  } else {
    setStatus("Pilih peran. Satu HP jadi Host, satu lagi Guest (satu Wi-Fi / hotspot paling stabil).");
    $("host-btn").disabled = false; $("join-btn").disabled = false;
  }
});
$("lobby-back-btn").addEventListener("click", () => { closeNet(); showOnly("menu"); });
$("ai-only-btn").addEventListener("click", startSolo);
document.querySelectorAll(".lobby-cancel").forEach(b => b.addEventListener("click", () => {
  closeNet(); showLobbyPart("choose"); setStatus("Dibatalkan. Pilih peran lagi atau main lawan AI.");
}));

$("host-btn").addEventListener("click", () => {
  showLobbyPart("host");
  $("host-offer").value = ""; $("host-answer").value = "";
  $("net-start-btn").classList.add("hidden"); $("host-connect-btn").classList.remove("hidden");
  setStatus("Membuat kode room...");
  newNet("host");
  net.createOffer().then(code => {
    $("host-offer").value = code;
    setStatus("Kirim kode room ke HP teman, lalu tempel kode jawabannya.");
  }).catch(() => setStatus("Gagal membuat room. Coba lagi atau main lawan AI."));
});
$("host-copy-btn").addEventListener("click", () => copyText($("host-offer"), $("host-copy-btn")));
$("host-connect-btn").addEventListener("click", () => {
  const code = $("host-answer").value.trim();
  if (!code || !net) { setStatus("Tempel kode jawaban dari teman dulu."); return; }
  setStatus("Menghubungkan...");
  net.acceptAnswer(code).catch(() => setStatus("Kode jawaban tidak valid. Periksa lagi."));
});
$("net-start-btn").addEventListener("click", () => {
  if (!net || !net.connected) { setStatus("Belum terhubung."); return; }
  const karts = onlineKarts();
  net.send({ t: "start", trackIdx: selTrack, karts: karts }, true);
  beginRace({ mode: "host", trackIdx: selTrack, karts: karts, localOwner: 0 });
});

$("join-btn").addEventListener("click", () => {
  showLobbyPart("guest");
  $("guest-offer").value = ""; $("guest-answer").value = "";
  setStatus("Tempel kode room dari Host, lalu tekan BUAT JAWABAN.");
  newNet("guest");
});
$("guest-make-btn").addEventListener("click", () => {
  const code = $("guest-offer").value.trim();
  if (!code || !net) { setStatus("Tempel kode room dari Host dulu."); return; }
  setStatus("Membuat jawaban...");
  net.acceptOffer(code).then(ans => {
    $("guest-answer").value = ans;
    setStatus("Kirim kode jawaban ke Host, lalu tunggu hingga terhubung.");
  }).catch(() => setStatus("Kode room tidak valid. Periksa lagi."));
});
$("guest-copy-btn").addEventListener("click", () => copyText($("guest-answer"), $("guest-copy-btn")));

/* ===================== HUD ===================== */
const hudCache = {};
function setText(node, key, val) {
  if (hudCache[key] !== val) { hudCache[key] = val; node.textContent = val; }
}
function updateHud(now) {
  const h = game.getHud();
  if (!h) return;
  setText(el.pos, "pos", POS[h.pos - 1] || h.pos + "TH");
  setText(el.lap, "lap", h.lap + " / " + h.total);
  setText(el.timer, "time", formatTime(h.time));
  setText(el.best, "best", formatTime(h.best));
  setText(el.speed, "speed", String(h.speed));
  setText(el.countdown, "ct", h.ct);
  let icon = "", count = "";
  if (h.rolling) icon = ["🍄", "🟢", "🔴", "🍌", "⭐"][Math.floor(now / 90) % 5];
  else if (h.item) { icon = ITEM_ICONS[h.item.type]; count = h.item.type === "triple" ? "×" + h.item.n : ""; }
  setText(el.itemIcon, "icon", icon);
  setText(el.itemCount, "count", count);
  el.itemSlot.classList.toggle("rolling", h.rolling);
  el.wrong.classList.toggle("hidden", !h.wrong);
}

/* ===================== Loop utama ===================== */
let last = performance.now();
function frame(now) {
  const dt = Math.min(now - last, 40);
  last = now;
  pollPad();
  mergeInput();
  if (game.inRace()) {
    const solo = game.mode === "solo";
    if (!(paused && solo)) game.update(dt, paused || finishShown ? null : input);
    updateHud(now);
    if (!finishShown && game.me && game.me.finished && finishAt && now >= finishAt) showFinish();
    if (finishShown && now - finishRefresh > 500) { finishRefresh = now; renderResults(); }
  }
  game.draw();
  requestAnimationFrame(frame);
}

renderMenu();
showOnly("menu");
requestAnimationFrame(frame);
