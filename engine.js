// ============================================================
//  失控的指揮家 — 互動引擎
//  介面、流程、計分、排行榜：組員的 index.html（不改動）
//  這個檔案負責：攝影機骨架追蹤 → 手勢判定 → 呼叫介面的 API
//               即時合成音樂、手繪角色圖切換
//  介面狀態一律從 DOM / API 讀取，所以鍵盤模式（組員內建）也有音樂與角色圖。
// ============================================================
const $ = id => document.getElementById(id);
const stage = $('stage');
const spiritEls = [...document.querySelectorAll('.spirit')];
const roleEl = role => spiritEls.find(el => el.dataset.role === role);

const CFG = {
  BPM: 108,
  RAISE_HOLD: 1.0,        // 舉手開場需維持秒數
  BEATS_PER_CYCLE: 2,     // 「開、合」= 兩次轉折算一次指揮
  CONDUCT_ALIVE: 1.0,     // 最後一次轉折後幾秒內算「正在指揮」
  STABLE: 0.25,           // 舉手／交叉需穩定幾秒才算（避免誤觸）
  LOST_RESET: 15,         // 玩家離開多久回到招募畫面
};

// ------------------------------------------------------------
//  狀態：從介面 DOM 讀出哪些精靈失控
// ------------------------------------------------------------
const wild = {}; // role -> {on, since}
spiritEls.forEach(el => wild[el.dataset.role] = { on: false, since: 0 });
function pollWild(t) {
  for (const el of spiritEls) {
    const w = wild[el.dataset.role];
    const on = el.classList.contains('abnormal') || el.classList.contains('needs-correction');
    if (on && !w.on) w.since = t;
    w.on = on;
  }
}
const wildFor = (role, t) => wild[role].on ? t - wild[role].since : 0;

// ------------------------------------------------------------
//  音樂（Web Audio 即時合成，五條聲部對應五隻精靈）
// ------------------------------------------------------------
let AC = null, master, bus = {}, noiseBuf, playing = false, nextStep = 0, stepIdx = 0, energy = 1;
function initAudio() {
  if (AC) return;
  AC = new (window.AudioContext || window.webkitAudioContext)();
  master = AC.createGain(); master.gain.value = 0.8;
  const comp = AC.createDynamicsCompressor(); master.connect(comp); comp.connect(AC.destination);
  for (const r of ['drum', 'bass', 'xylophone', 'synth', 'voice']) { const b = AC.createGain(); b.connect(master); bus[r] = b; }
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.5, AC.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
function env(n, t, a, peak, dec) { n.gain.setValueAtTime(0.0001, t); n.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); n.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
function tone(type, f, t, dur, vol, dest, det = 0) { const o = AC.createOscillator(), e = AC.createGain(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(e); e.connect(dest); env(e, t, 0.005, vol, dur); o.start(t); o.stop(t + dur + 0.05); }
function kick(t, vol, dest) { const o = AC.createOscillator(), e = AC.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); o.connect(e); e.connect(dest); env(e, t, 0.002, vol, 0.25); o.start(t); o.stop(t + 0.3); }
function noiseHit(t, vol, dest, hp, dur) { const s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; const e = AC.createGain(); s.connect(f); f.connect(e); e.connect(dest); env(e, t, 0.002, vol, dur); s.start(t); s.stop(t + dur + 0.05); }

const CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
const BASS = [36, 33, 29, 31];
const MEL = [72, 74, 76, 79, 76, 74, 72, 74, 69, 72, 74, 76, 74, 72, 71, 67];
const VOX = [67, 64, 65, 62];
const STEP = () => 60 / CFG.BPM / 2;
const detune = {};

function playStep(s, t) {
  const bar = Math.floor(s / 8) % 4, pos = s % 8, en = energy, now = performance.now() / 1000;
  // 鼓（暴衝：音量暴增）
  { const loud = wild.drum.on ? 3.2 : 1, v = 0.6 * loud * en;
    if (pos === 0 || pos === 4) kick(t, Math.min(1, v), bus.drum);
    if (pos === 2 || pos === 6) noiseHit(t, 0.25 * loud * en, bus.drum, 1500, 0.12);
    noiseHit(t, 0.05 * loud * en, bus.drum, 7000, 0.03);
    if (wild.drum.on && pos % 2 === 1) kick(t, 0.7, bus.drum); }
  // 低音（慢半拍：越拖越慢）
  if (pos % 2 === 0) { const lag = wild.bass.on ? Math.min(0.35, wildFor('bass', now) * 0.05) : 0;
    tone('triangle', mtof(BASS[bar]), t + lag, 0.35, 0.5 * en, bus.bass); }
  // 木琴（瞌睡：聲部消失、打呼）
  if (pos % 2 === 0 && !wild.xylophone.on) { const n = MEL[bar * 4 + pos / 2]; tone('sine', mtof(n), t, 0.4, 0.28 * en, bus.xylophone); tone('sine', mtof(n + 12), t, 0.15, 0.08 * en, bus.xylophone); }
  if (wild.xylophone.on && pos === 0 && bar % 2 === 0) { const o = AC.createOscillator(), e = AC.createGain(), f = AC.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(80, t); o.frequency.linearRampToValueAtTime(60, t + 0.9); f.type = 'lowpass'; f.frequency.value = 400; o.connect(f); f.connect(e); e.connect(bus.xylophone); env(e, t, 0.3, 0.12, 0.8); o.start(t); o.stop(t + 1.3); }
  // 合成器（愛現：擅自獨奏）
  if (wild.synth.on) { const sc = [72, 74, 76, 79, 81, 84, 86, 88]; for (let k = 0; k < 2; k++) tone('square', mtof(sc[(Math.random() * sc.length) | 0]), t + k * STEP() / 2, 0.12, 0.13, bus.synth); }
  else if (pos === 0 || pos === 3 || pos === 6) CHORDS[bar].forEach(n => tone('sawtooth', mtof(n), t, 0.3, 0.05 * en, bus.synth));
  // 人聲（走音：音高偏掉＋顫音）
  if (pos === 0 || pos === 4) {
    if (wild.voice.on && detune.voice == null) detune.voice = (Math.random() < .5 ? -1 : 1) * (150 + Math.random() * 250);
    if (!wild.voice.on) detune.voice = null;
    const o = AC.createOscillator(), f = AC.createBiquadFilter(), e = AC.createGain(); o.type = 'sawtooth'; o.frequency.value = mtof(VOX[bar]); o.detune.value = detune.voice || 0;
    if (wild.voice.on) { const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = 7; lg.gain.value = 60; l.connect(lg); lg.connect(o.detune); l.start(t); l.stop(t + 0.9); }
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 3; o.connect(f); f.connect(e); e.connect(bus.voice); env(e, t, 0.05, 0.25 * en, 0.6); o.start(t); o.stop(t + 0.8);
  }
}
function scheduler() { if (!playing || !AC) return; while (nextStep < AC.currentTime + 0.12) { playStep(stepIdx, nextStep); nextStep += STEP(); stepIdx++; } }
function startMusic() { if (!AC || playing) return; if (AC.state === 'suspended') AC.resume(); playing = true; nextStep = AC.currentTime + 0.05; stepIdx = 0; }
function stopMusic(finale) {
  if (!playing) return; playing = false;
  if (finale && AC) { const t = AC.currentTime; [60, 64, 67, 72].forEach(n => tone('triangle', mtof(n), t, 1.8, 0.18, master)); }
}
function sfx(kind) {
  if (!AC) return; const t = AC.currentTime;
  if (kind === 'fix') [72, 76, 79].forEach((n, i) => tone('sine', mtof(n), t + i * 0.06, 0.25, 0.2, master));
  if (kind === 'bad') { tone('square', mtof(46), t, 0.2, 0.1, master); tone('square', mtof(47), t, 0.2, 0.1, master); }
}
// 介面事件 → 音樂
addEventListener('conductor:curtain-open', () => startMusic());
addEventListener('conductor:preview-finish', () => stopMusic(true));
addEventListener('conductor:experience-reset', () => stopMusic(false));
addEventListener('conductor:correction-complete', () => sfx('fix'));
addEventListener('conductor:wave-start', () => sfx('bad'));
// 教學二每完成一步也播成功音（教學 API 沒有發事件，從 DOM 判斷：class 剛出現時才播一次）
let wasCorrected = false;
new MutationObserver(() => { const now = stage.classList.contains('corrected-once'); if (now && !wasCorrected) sfx('fix'); wasCorrected = now; })
  .observe(stage, { attributes: true, attributeFilter: ['class'] });

// ------------------------------------------------------------
//  手繪角色圖（載入時自動去背），對應組員介面的精靈
// ------------------------------------------------------------
const ART_FILES = { // calm 待機、happy 演奏中、wild 失控（依時間逐級變誇張）
  drum: { calm: 'fire_calm.webp', happy: 'fire_happy.webp', wild: ['fire_angry1.webp', 'fire_angry2.jpg', 'fire_angry3.webp'] },
  bass: { calm: 'water_calm.webp', happy: 'water_happy.webp', wild: ['water_slow1.webp', 'water_slow2.webp', 'water_slow3.webp'] },
  xylophone: { calm: 'crystal_calm.webp', happy: 'crystal_happy.webp', wild: ['crystal_wild1.webp', 'crystal_wild2.webp', 'crystal_wild3.webp'] },
  synth: { calm: 'plant_calm.webp', wild: ['plant_wild1.webp', 'plant_wild2.webp', 'plant_wild3.webp', 'plant_wild4.webp'] },
  voice: { calm: 'soil_calm.webp', wild: ['soil_wild1.webp', 'soil_wild2.webp', 'soil_wild3.webp', 'soil_wild4.webp'] },
};
const WILD_TOTAL = 4.5; // 失控幾秒後到達最誇張的一張
const ART = {};
function cutout(src) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const S = 0.5; // 縮小一半，夠清楚又省記憶體
      const w = Math.round(img.width * S), h = Math.round(img.height * S);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h), p = d.data;
      const at = i => [p[i * 4], p[i * 4 + 1], p[i * 4 + 2]];
      const cs = [at(0), at(w - 1), at((h - 1) * w), at(h * w - 1)];
      const bg = [0, 1, 2].map(k => cs.reduce((s, v) => s + v[k], 0) / 4);
      const dist = i => {
        const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) < 14 && Math.min(r, g, b) > 175) return 0; // 白、淺灰、棋盤格
        return Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
      };
      const seen = new Uint8Array(w * h), st = [];
      for (let i = 0; i < w; i++) st.push(i, (h - 1) * w + i);
      for (let j = 0; j < h; j++) st.push(j * w, j * w + w - 1);
      while (st.length) {
        const i = st.pop(); if (seen[i]) continue; seen[i] = 1;
        const clear = p[i * 4 + 3] < 16, dd = clear ? 0 : dist(i); if (dd > 70) continue;
        p[i * 4 + 3] = Math.min(p[i * 4 + 3], dd < 35 ? 0 : Math.round(255 * (dd - 35) / 35));
        const xx = i % w; if (xx > 0) st.push(i - 1); if (xx < w - 1) st.push(i + 1); if (i >= w) st.push(i - w); if (i < w * (h - 1)) st.push(i + w);
      }
      let x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (p[(j * w + i) * 4 + 3] > 20) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
      x.putImageData(d, 0, 0);
      const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').drawImage(c, -x0, -y0);
      res({ url: o.toDataURL('image/png'), w: o.width, h: o.height });
    };
    img.onerror = () => res(null);
    img.src = 'assets/' + src;
  });
}
(async () => {
  for (const [role, files] of Object.entries(ART_FILES)) {
    const set = {};
    set.calm = await cutout(files.calm);
    set.happy = files.happy ? await cutout(files.happy) : set.calm;
    set.wild = [];
    for (const f of files.wild) { const c = await cutout(f); if (c) set.wild.push(c); }
    if (!set.calm) continue;
    const el = roleEl(role); if (!el) continue;
    const img = document.createElement('img'); img.className = 'art-img'; img.alt = '';
    el.querySelector('.spirit-art').appendChild(img); el.classList.add('has-art');
    ART[role] = { set, img, cur: null };
  }
})();
function updateArt(t) {
  for (const [role, A] of Object.entries(ART)) {
    const w = wild[role];
    let k = 'calm', im;
    if (w.on && A.set.wild.length) {
      const n = A.set.wild.length, lv = Math.min(n - 1, Math.floor((t - w.since) / (WILD_TOTAL / n)));
      k = 'wild' + (lv + 1); im = A.set.wild[lv];
    } else if (playing || stage.classList.contains('ending-demo')) { k = 'happy'; im = A.set.happy; } // 演奏中、謝幕時開心
    if (!im) { k = 'calm'; im = A.set.calm; }
    if (A.cur === k) continue;
    A.cur = k;
    A.img.src = im.url;
    // 以待機圖為基準：同一隻角色各張圖比例一致（水攤開會變寬），上限 2.2 倍
    A.img.style.width = Math.min(220, 125 * im.w / A.set.calm.w) + '%';
  }
}

// ------------------------------------------------------------
//  攝影機骨架追蹤（MediaPipe Pose，本機 lib/ 可離線）
// ------------------------------------------------------------
let pose = null, useCam = false, lastPoseAt = -99, lastVT = -1;
const video = $('camVideo'), camCv = $('camView'), cg = camCv.getContext('2d');
const P = { ok: false };
async function initCam() {
  const local = location.protocol.startsWith('http');
  const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const vision = await import(local ? './lib/vision_bundle.mjs' : CDN + '/vision_bundle.mjs');
  const fs = await vision.FilesetResolver.forVisionTasks(local ? new URL('./lib/wasm', location.href).href : CDN + '/wasm');
  pose = await vision.PoseLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: local ? './lib/pose_landmarker_lite.task' : 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', delegate: 'GPU' },
    runningMode: 'VIDEO', numPoses: 1 });
  video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
  await video.play(); useCam = true; camCv.classList.remove('hidden');
}
function readPose(ms) {
  if (!useCam || !pose || video.readyState < 2 || video.currentTime === lastVT) return;
  lastVT = video.currentTime;
  const r = pose.detectForVideo(video, ms), lm = r.landmarks && r.landmarks[0];
  cg.save(); cg.translate(camCv.width, 0); cg.scale(-1, 1); cg.drawImage(video, 0, 0, camCv.width, camCv.height); cg.restore();
  if (!lm || lm[11].visibility < 0.5 || lm[12].visibility < 0.5) { P.ok = false; return; }
  const pt = i => ({ x: 1 - lm[i].x, y: lm[i].y, v: lm[i].visibility }); // 鏡像：玩家左手在畫面左
  Object.assign(P, { nose: pt(0), ls: pt(12), rs: pt(11), le: pt(14), re: pt(13), lw: pt(16), rw: pt(15) });
  P.sw = Math.max(0.05, Math.hypot(P.ls.x - P.rs.x, P.ls.y - P.rs.y));
  P.ok = P.lw.v > 0.3 && P.rw.v > 0.3; lastPoseAt = ms / 1000;
  cg.strokeStyle = '#63e0a8'; cg.lineWidth = 3; const S = p => [p.x * camCv.width, p.y * camCv.height];
  for (const [a, b] of [[P.ls, P.rs], [P.ls, P.le], [P.le, P.lw], [P.rs, P.re], [P.re, P.rw]]) { cg.beginPath(); cg.moveTo(...S(a)); cg.lineTo(...S(b)); cg.stroke(); }
}

// ------------------------------------------------------------
//  手勢判定（以肩寬為單位，抵消身高與站距）
// ------------------------------------------------------------
const hist = [];
const G = { beats: 0, lastBeat: -99, dir: 0, ext: 0, dbg: {} };
function body() {
  const cx = (P.ls.x + P.rs.x) / 2, cy = (P.ls.y + P.rs.y) / 2, s = P.sw;
  const f = p => ({ x: (p.x - cx) / s, y: (p.y - cy) / s });
  return { L: f(P.lw), R: f(P.rw), N: f(P.nose) };
}
function gestures(t) {
  const o = { down: false, shake: false, up: false, cross: false, tpose: false, raise: false };
  if (!P.ok) return o;
  const b = body(), spread = Math.abs(b.L.x - b.R.x), ay = (b.L.y + b.R.y) / 2;
  hist.push({ t, ay }); while (hist.length && t - hist[0].t > 2.2) hist.shift();
  // 基本指揮：雙手水平距離「開→合」的轉折
  if (ay > -1.6 && ay < 2.2) {
    if (G.dir >= 0) { if (spread > G.ext) G.ext = spread; else if (G.ext - spread > 0.45) { G.dir = -1; G.ext = spread; G.beats++; G.lastBeat = t; } }
    else { if (spread < G.ext) G.ext = spread; else if (spread - G.ext > 0.45) { G.dir = 1; G.ext = spread; G.beats++; G.lastBeat = t; } }
  }
  // 1 下壓：0.6 秒內雙手一起往下超過 0.9 肩寬
  const w = hist.filter(h => t - h.t < 0.6);
  if (w.length > 3) o.down = ay - Math.min(...w.map(h => h.ay)) > 0.9 && Math.abs(b.L.y - b.R.y) < 0.6;
  // 2 上下揮：2 秒內垂直轉折 ≥ 6 次
  { let rev = 0, d = 0, ext = hist[0]?.ay ?? 0;
    for (const h of hist) { if (d >= 0) { if (h.ay > ext) ext = h.ay; else if (ext - h.ay > 0.35) { d = -1; ext = h.ay; rev++; } } else { if (h.ay < ext) ext = h.ay; else if (h.ay - ext > 0.35) { d = 1; ext = h.ay; rev++; } } }
    o.shake = rev >= 6; G.dbg.rev = rev; }
  // 3 舉高：兩手腕都高於鼻子
  o.up = b.L.y < b.N.y - 0.2 && b.R.y < b.N.y - 0.2;
  // 4 頭頂交叉：兩手腕高於鼻子且左右交錯
  o.cross = b.L.y < b.N.y && b.R.y < b.N.y && (b.L.x - b.R.x) > 0.05 && Math.abs(b.L.x) < 1.2;
  // 5 水平張開：雙手距離 > 2.6 肩寬，手腕約在肩膀高度
  o.tpose = spread > 2.6 && Math.abs(b.L.y) < 0.6 && Math.abs(b.R.y) < 0.6;
  // 開場：任一手舉高過頭
  o.raise = b.L.y < b.N.y - 0.3 || b.R.y < b.N.y - 0.3;
  G.dbg.spread = spread.toFixed(2); G.dbg.ay = ay.toFixed(2);
  return o;
}
const GKEY = { '1': 'down', '2': 'shake', '3': 'up', '4': 'cross', '5': 'tpose' };

// ------------------------------------------------------------
//  把偵測結果送進組員的介面 API
// ------------------------------------------------------------
const D = { raiseFor: 0, armed: true, cycleBeats: 0, beatSeen: 0, lostFor: 0, lastInvalid: 0, stableFor: 0, stableKey: null, holdMs: 0, ready: null, conducting: null };
function stableHit(key, on, dt) { // 舉手、交叉需維持一下下才算；同一個動作做一次只算一次
  if (key !== D.stableKey) { D.stableKey = key; D.stableFor = 0; D.latched = false; }
  D.stableFor = on ? D.stableFor + dt : 0;
  if (!on) { D.latched = false; return false; }
  if (D.latched || D.stableFor < ((key === '3' || key === '4') ? CFG.STABLE : 0)) return false;
  D.latched = true; return true;
}
function drive(t, dt, g) {
  const tut = window.getTutorialStage ? window.getTutorialStage() : null;
  const gp = window.gamePreview ? window.gamePreview.getState() : null;
  const present = P.ok && t - lastPoseAt < 0.5;
  const newBeats = G.beats - D.beatSeen; D.beatSeen = G.beats;

  // 有人離開太久：回到招募畫面
  if (tut !== 'idle') { D.lostFor = present ? 0 : D.lostFor + dt; if (D.lostFor > CFG.LOST_RESET && window.resetTutorial) { D.lostFor = 0; window.resetTutorial(); return; } }

  if (tut === 'idle') {
    if (D.ready !== present) { D.ready = present; window.setConductorTrackingReady?.(present); }
    if (!g.raise) D.armed = true; // 上一位放下手之後才重新接受舉手
    D.raiseFor = (present && g.raise && D.armed) ? D.raiseFor + dt : 0;
    if (D.raiseFor >= CFG.RAISE_HOLD) { D.raiseFor = 0; D.armed = false; window.startConductorRecruitment?.(); }
    return;
  }
  if (tut === 'basic') {
    if (!present) { if (t - D.lastInvalid > 2) { D.lastInvalid = t; window.reportConductFeedback?.('not_visible'); } return; }
    D.cycleBeats += newBeats;
    while (D.cycleBeats >= CFG.BEATS_PER_CYCLE) { D.cycleBeats -= CFG.BEATS_PER_CYCLE; window.registerConductCycle?.(); }
    return;
  }
  if (tut === 'correction') {
    const c = window.getCurrentCorrection?.(); if (!c) return;
    if (!present) { if (t - D.lastInvalid > 2) { D.lastInvalid = t; window.reportCorrectionAttempt?.(c.key, false, 'not_visible'); } return; }
    const on = g[GKEY[c.key]];
    if (c.hold) {
      if (on) { D.holdMs += dt * 1000; window.updateCorrectionHold(D.holdMs, true); }
      else if (D.holdMs > 300) { D.holdMs = 0; window.updateCorrectionHold(0, false); }
      else D.holdMs = 0;
    } else if (stableHit(c.key, on, dt)) window.registerCorrection(c.key);
    return;
  }
  D.cycleBeats = 0;
  if (gp && gp.mode === 'playing') {
    const conducting = present && t - G.lastBeat < CFG.CONDUCT_ALIVE;
    if (conducting !== D.conducting) { D.conducting = conducting; window.gamePreview.setConducting(conducting); }
    const k = gp.active; if (!k || !present) { D.holdMs = 0; return; }
    const on = g[GKEY[k]];
    if (k === '5') {
      if (on) { D.holdMs += dt * 1000; window.gamePreview.updateHold(D.holdMs, true); }
      else if (D.holdMs > 300) { D.holdMs = 0; window.gamePreview.updateHold(0, false); }
      else D.holdMs = 0;
    } else if (stableHit(k, on, dt)) window.gamePreview.correct(k);
  } else { D.conducting = null; D.holdMs = 0; }
}

// ------------------------------------------------------------
//  主迴圈（用 setInterval：視窗被遮住時邏輯仍持續）
// ------------------------------------------------------------
let prevT = performance.now() / 1000, debug = false;
const dbgEl = $('engineDebug');
setInterval(() => {
  const ms = performance.now(), t = ms / 1000, dt = Math.min(0.5, t - prevT); prevT = t;
  readPose(ms);
  pollWild(t);
  const g = useCam ? gestures(t) : null;
  if (g) drive(t, dt, g);
  // 音量：停止指揮（breaking）或布幕關上時變小
  const target = stage.classList.contains('breaking') ? 0.35 : stage.classList.contains('curtains-closed') ? 0.45 : 1;
  energy += (target - energy) * Math.min(1, dt * 3);
  if (master) master.gain.value = 0.25 + 0.6 * energy;
  scheduler();
  updateArt(t);
  if (debug) dbgEl.textContent = JSON.stringify({ cam: useCam, ok: P.ok, tut: window.getTutorialStage?.(), game: window.gamePreview?.getState?.(), ...G.dbg, beats: G.beats, g }, null, 0).replace(/,"/g, ',\n"');
}, 16);

addEventListener('keydown', e => {
  if (e.key === 'd' || e.key === 'D') { debug = !debug; dbgEl.textContent = ''; }
  if (e.key === 'c' || e.key === 'C') camCv.classList.toggle('hidden');
});

// ------------------------------------------------------------
//  開始畫面：開攝影機 or 鍵盤測試（也順便解鎖瀏覽器的聲音）
// ------------------------------------------------------------
const startEl = $('camStart');
$('btnCam').onclick = async () => {
  initAudio(); startEl.innerHTML = '<p>載入骨架模型中……</p>';
  try { await initCam(); startEl.remove(); }
  catch (e) { console.error(e); startEl.innerHTML = '<p>攝影機或模型載入失敗：' + e.message + '</p><p>改用鍵盤模式（Enter 開始）</p>'; setTimeout(() => startEl.remove(), 2500); }
};
$('btnKey').onclick = () => { initAudio(); startEl.remove(); };

window.__engine = { wild, ART, P, G, D, get playing() { return playing; },
  // 測試用：不用真的攝影機，直接餵入假的骨架位置（座標為 0~1，已鏡像）
  fakePose(pts) { Object.assign(P, pts, { ok: true }); P.sw = Math.max(0.05, Math.hypot(P.ls.x - P.rs.x, P.ls.y - P.rs.y)); lastPoseAt = performance.now() / 1000; useCam = true; },
}; // 除錯用
