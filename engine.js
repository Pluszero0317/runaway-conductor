// ============================================================
//  失控的指揮家 — 互動引擎
//  介面、流程、排行榜：組員的 index.html
//  這個檔案負責：攝影機骨架追蹤 → 手勢判定 → 呼叫介面的 API
//               音樂（指揮速度控制節奏）、計分、特效、手繪角色圖切換
//  介面狀態一律從 DOM / API 讀取，所以鍵盤模式（組員內建）也有音樂與角色圖。
// ============================================================
const $ = id => document.getElementById(id);
const stage = $('stage');
const spiritEls = [...document.querySelectorAll('.spirit')];
const roleEl = role => spiritEls.find(el => el.dataset.role === role);
const ROLE_OF = { '1': 'drum', '2': 'bass', '3': 'xylophone', '4': 'synth', '5': 'voice' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gp = () => window.gamePreview ? window.gamePreview.getState() : null;
const tutStage = () => window.getTutorialStage ? window.getTutorialStage() : null;

const CFG = {
  BPM: 108,               // 基準速度
  BPM_MIN: 78, BPM_MAX: 152,
  TURN_REF: 60 / 108,     // 每一次「開」或「合」＝一拍：每 0.56 秒一次 = 基準速度
  RAISE_HOLD: 1.0,        // 舉手開場需維持秒數
  BEATS_PER_CYCLE: 2,     // 「開、合」= 兩次轉折算一次指揮
  CONDUCT_ALIVE: 1.0,     // 最後一次轉折後幾秒內算「正在指揮」
  STABLE: 0.25,           // 舉手／交叉需穩定幾秒才算（避免誤觸）
  LOST_RESET: 15,         // 玩家離開多久回到招募畫面
  ATTRACT_AFTER: 20,      // 沒人多久開始待機表演
  FIRST_TEACH_GRACE: 2.5, // 新口令第一次出現：前幾秒不算反應時間
};
let easy = false;         // 簡易模式（小孩、單手也能玩）：E 鍵切換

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
//  指揮速度：每次轉折的間隔 → 音樂速度；手張開的幅度 → 音量；間隔穩不穩 → 穩定度
// ------------------------------------------------------------
const TEMPO = { bpm: CFG.BPM, target: CFG.BPM, mul: 1, amp: 1, steady: 0.85, ivs: [], lastTurn: -99 };
function onTurn(t, amp) {
  const iv = t - TEMPO.lastTurn; TEMPO.lastTurn = t;
  G.beats++; G.lastBeat = t;
  if (iv > 0.25 && iv < 2.2) {
    TEMPO.ivs.push(iv); if (TEMPO.ivs.length > 6) TEMPO.ivs.shift();
    const sorted = [...TEMPO.ivs].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
    TEMPO.target = clamp(CFG.BPM * CFG.TURN_REF / med, CFG.BPM_MIN, CFG.BPM_MAX);
    if (TEMPO.ivs.length >= 3) {
      const m = TEMPO.ivs.reduce((s, v) => s + v, 0) / TEMPO.ivs.length;
      const sd = Math.sqrt(TEMPO.ivs.reduce((s, v) => s + (v - m) ** 2, 0) / TEMPO.ivs.length);
      TEMPO.steady += (clamp(1 - (sd / m) * 2.5, 0, 1) - TEMPO.steady) * 0.35;
    }
  }
  if (amp != null) TEMPO.amp += (clamp(0.7 + amp * 0.2, 0.75, 1.25) - TEMPO.amp) * 0.4;
  FX.beat(t);
}
function resetTempo() { Object.assign(TEMPO, { bpm: CFG.BPM, target: CFG.BPM, mul: 1, amp: 1, steady: 0.85, ivs: [], lastTurn: -99 }); }

// ------------------------------------------------------------
//  音樂：有分軌音檔就用音檔（assets/music/music.json），否則即時合成
// ------------------------------------------------------------
let AC = null, master, comp, revIn, bus = {}, noiseBuf, playing = false, nextStep = 0, stepIdx = 0, energy = 1, climax = false;
const STEMS = { ok: false, base: CFG.BPM, buf: {}, src: [], gain: {} };
function initAudio() {
  if (AC) return;
  AC = new (window.AudioContext || window.webkitAudioContext)();
  master = AC.createGain(); master.gain.value = 0.8;
  comp = AC.createDynamicsCompressor(); master.connect(comp); comp.connect(AC.destination);
  // 簡單殘響：讓合成音樂有音樂廳的空間感
  const conv = AC.createConvolver(), len = AC.sampleRate * 2.2, ir = AC.createBuffer(2, len, AC.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
  conv.buffer = ir; revIn = AC.createGain(); revIn.gain.value = 0.22; const revOut = AC.createGain(); revOut.gain.value = 0.5;
  revIn.connect(conv); conv.connect(revOut); revOut.connect(master);
  for (const r of ['drum', 'bass', 'xylophone', 'synth', 'voice']) { const b = AC.createGain(); b.connect(master); if (r !== 'drum' && r !== 'bass') b.connect(revIn); bus[r] = b; }
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.5, AC.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  loadStems();
}
async function loadStems() {
  if (!location.protocol.startsWith('http')) return;
  try {
    const r = await fetch('assets/music/music.json'); if (!r.ok) return;
    const m = await r.json(); STEMS.base = m.bpm || CFG.BPM;
    for (const role of Object.keys(bus)) for (const v of ['', '_wild']) {
      const f = m.files && m.files[role + v]; if (!f) continue;
      const ab = await (await fetch('assets/music/' + f)).arrayBuffer();
      STEMS.buf[role + v] = await AC.decodeAudioData(ab);
    }
    STEMS.ok = Object.keys(bus).every(r => STEMS.buf[r]);
    if (STEMS.ok) console.info('使用分軌音樂', Object.keys(STEMS.buf));
  } catch (e) { console.info('沒有分軌音樂，使用即時合成', e.message); }
}
function startStems() {
  const t = AC.currentTime + 0.05;
  for (const key of Object.keys(STEMS.buf)) {
    const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = STEMS.buf[key]; s.loop = true;
    g.gain.value = key.endsWith('_wild') ? 0 : 1; s.connect(g); g.connect(bus[key.replace('_wild', '')]); s.start(t);
    STEMS.src.push(s); STEMS.gain[key] = g;
  }
}
function updateStems(dt) {
  const rate = TEMPO.bpm * TEMPO.mul / STEMS.base;
  for (const s of STEMS.src) s.playbackRate.value = rate;
  for (const role of Object.keys(bus)) {
    const w = wild[role].on, gw = STEMS.gain[role + '_wild'], gn = STEMS.gain[role]; if (!gn) continue;
    const k = Math.min(1, dt * 6);
    if (gw) { gw.gain.value += ((w ? 1 : 0) - gw.gain.value) * k; gn.gain.value += ((w ? 0 : 1) - gn.gain.value) * k; }
    else gn.gain.value += ((w && role === 'xylophone' ? 0.15 : 1) - gn.gain.value) * k; // 沒有失控版：瞌睡精靈變小聲
  }
}
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
function env(n, t, a, peak, dec) { n.gain.setValueAtTime(0.0001, t); n.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); n.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
function tone(type, f, t, dur, vol, dest, det = 0) { const o = AC.createOscillator(), e = AC.createGain(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(e); e.connect(dest); env(e, t, 0.005, vol, dur); o.start(t); o.stop(t + dur + 0.05); }
function kick(t, vol, dest) { const o = AC.createOscillator(), e = AC.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); o.connect(e); e.connect(dest); env(e, t, 0.002, vol, 0.25); o.start(t); o.stop(t + 0.3); }
function noiseHit(t, vol, dest, hp, dur) { const s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; const e = AC.createGain(); s.connect(f); f.connect(e); e.connect(dest); env(e, t, 0.002, vol, dur); s.start(t); s.stop(t + dur + 0.05); }
function pluck(f, t, vol, dest) { // 木琴：兩個泛音＋快速衰減
  tone('sine', f, t, 0.5, vol, dest); tone('sine', f * 4.01, t, 0.08, vol * 0.25, dest); tone('triangle', f * 2, t, 0.18, vol * 0.2, dest);
}

const CHORDS = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]];
const BASS = [36, 33, 29, 31];
const MEL = [72, 74, 76, 79, 76, 74, 72, 74, 69, 72, 74, 76, 74, 72, 71, 67];
const VOX = [67, 64, 65, 62];
const STEP = () => 60 / (TEMPO.bpm * TEMPO.mul) / 2;
const detune = {};

function playStep(s, t) {
  const bar = Math.floor(s / 8) % 4, pos = s % 8, en = energy * TEMPO.amp * (climax ? 1.12 : 1);
  // 鼓（暴衝：音量暴增）
  { const loud = wild.drum.on ? 3.2 : 1, v = 0.6 * loud * en;
    if (pos === 0 || pos === 4) kick(t, Math.min(1, v), bus.drum);
    if (pos === 2 || pos === 6) noiseHit(t, 0.25 * loud * en, bus.drum, 1500, 0.12);
    noiseHit(t, 0.05 * loud * en, bus.drum, 7000, 0.03);
    if (climax) noiseHit(t + STEP() / 2, 0.035 * en, bus.drum, 8000, 0.02);
    if (wild.drum.on && pos % 2 === 1) kick(t, 0.7, bus.drum); }
  // 低音（慢半拍：越拖越慢）
  if (pos % 2 === 0) { const lag = wild.bass.on ? Math.min(0.35, wildFor('bass', performance.now() / 1000) * 0.05) : 0;
    tone('triangle', mtof(BASS[bar]), t + lag, 0.35, 0.5 * en, bus.bass);
    if (climax) tone('triangle', mtof(BASS[bar] + 12), t + lag, 0.2, 0.18 * en, bus.bass); }
  // 木琴（瞌睡：聲部消失、打呼）
  if (pos % 2 === 0 && !wild.xylophone.on) pluck(mtof(MEL[bar * 4 + pos / 2]), t, 0.26 * en, bus.xylophone);
  if (wild.xylophone.on && pos === 0 && bar % 2 === 0) { const o = AC.createOscillator(), e = AC.createGain(), f = AC.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(80, t); o.frequency.linearRampToValueAtTime(60, t + 0.9); f.type = 'lowpass'; f.frequency.value = 400; o.connect(f); f.connect(e); e.connect(bus.xylophone); env(e, t, 0.3, 0.12, 0.8); o.start(t); o.stop(t + 1.3); }
  // 合成器（愛現：擅自獨奏）
  if (wild.synth.on) { const sc = [72, 74, 76, 79, 81, 84, 86, 88]; for (let k = 0; k < 2; k++) tone('square', mtof(sc[(Math.random() * sc.length) | 0]), t + k * STEP() / 2, 0.12, 0.13, bus.synth); }
  else if (pos === 0 || pos === 3 || pos === 6) CHORDS[bar].forEach((n, i) => tone('sawtooth', mtof(n), t, 0.32, 0.04 * en, bus.synth, i % 2 ? 6 : -6));
  // 人聲（走音：音高偏掉＋顫音）
  if (pos === 0 || pos === 4) {
    if (wild.voice.on && detune.voice == null) detune.voice = (Math.random() < .5 ? -1 : 1) * (150 + Math.random() * 250);
    if (!wild.voice.on) detune.voice = null;
    const o = AC.createOscillator(), f = AC.createBiquadFilter(), e = AC.createGain(); o.type = 'sawtooth'; o.frequency.value = mtof(VOX[bar] + (climax && pos === 4 ? 12 : 0)); o.detune.value = detune.voice || 0;
    const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = wild.voice.on ? 7 : 5; lg.gain.value = wild.voice.on ? 60 : 12; l.connect(lg); lg.connect(o.detune); l.start(t); l.stop(t + 0.9);
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 3; o.connect(f); f.connect(e); e.connect(bus.voice); env(e, t, 0.05, 0.25 * en, 0.6); o.start(t); o.stop(t + 0.8);
  }
}
function scheduler() { if (!playing || !AC || STEMS.ok) return; while (nextStep < AC.currentTime + 0.12) { playStep(stepIdx, nextStep); nextStep += STEP(); stepIdx++; } }
function startMusic() {
  if (!AC || playing) return; if (AC.state === 'suspended') AC.resume(); playing = true;
  if (STEMS.ok) startStems(); else { nextStep = AC.currentTime + 0.05; stepIdx = 0; }
}
function stopMusic(finale) {
  if (!playing) return; playing = false;
  STEMS.src.forEach(s => { try { s.stop(); } catch { } }); STEMS.src = []; STEMS.gain = {};
  if (finale && AC) { const t = AC.currentTime; [48, 60, 64, 67, 72].forEach((n, i) => tone('triangle', mtof(n), t + i * 0.03, 2.2, 0.16, master)); }
}
function sfx(kind, combo = 1) {
  if (!AC) return; const t = AC.currentTime, up = Math.min(combo - 1, 5) * 2; // 連擊越多，成功音越高
  if (kind === 'fix') [72, 76, 79, 84].forEach((n, i) => tone('sine', mtof(n + up), t + i * 0.05, 0.3, 0.18, master));
  if (kind === 'bad') { tone('square', mtof(46), t, 0.2, 0.1, master); tone('square', mtof(47), t, 0.2, 0.1, master); }
  if (kind === 'tick') tone('triangle', mtof(79), t, 0.08, 0.08, master);
  if (kind === 'pick') [67, 74].forEach((n, i) => tone('sine', mtof(n), t + i * 0.06, 0.25, 0.14, master));
  // 開場動畫音效
  if (kind === 'opChaos') tone('triangle', mtof(55 + ((Math.random() * 24) | 0)), t, 0.3, 0.09, master, (Math.random() - 0.5) * 160);
  if (kind === 'opSwish') { const o = AC.createOscillator(), e = AC.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(1500, t + 0.28); o.connect(e); e.connect(master); env(e, t, 0.02, 0.07, 0.3); o.start(t); o.stop(t + 0.4); }
  if (kind === 'opTap') { tone('square', mtof(88), t, 0.03, 0.06, master); tone('sine', mtof(76), t, 0.06, 0.12, master); }
  if (kind === 'opChord') [48, 60, 64, 67, 72, 76].forEach((n, i) => tone(i ? 'sine' : 'triangle', mtof(n), t + i * 0.035, 1.6, i ? 0.08 : 0.12, master));
  if (kind === 'opTwinkle') [96, 100].forEach((n, i) => tone('sine', mtof(n), t + i * 0.07, 0.25, 0.05, master));
  if (kind === 'opShimmer') [79, 83, 86, 91].forEach((n, i) => tone('sine', mtof(n), t + i * 0.06, 0.4, 0.04, master));
  if (kind === 'opThud') { noiseHit(t, 0.22, master, 120, 0.25); const o = AC.createOscillator(), e = AC.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.3); o.connect(e); e.connect(master); env(e, t, 0.005, 0.2, 0.35); o.start(t); o.stop(t + 0.45); }
  if (kind === 'opHop') { const n = [60, 64, 67, 71, 74, 76, 79, 83][(combo - 1) % 8]; tone('triangle', mtof(n), t, 0.18, 0.1, master); tone('sine', mtof(n + 12), t + 0.02, 0.12, 0.04, master); }
  if (kind === 'opBoing') { const o = AC.createOscillator(), e = AC.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.12); o.frequency.exponentialRampToValueAtTime(140, t + 0.4); o.connect(e); e.connect(master); env(e, t, 0.01, 0.1, 0.45); o.start(t); o.stop(t + 0.5); }
  if (kind === 'climax') [55, 59, 62, 67].forEach((n, i) => tone('sawtooth', mtof(n), t + i * 0.08, 0.5, 0.06, master));
}

// ------------------------------------------------------------
//  手繪角色圖（載入時自動去背），對應組員介面的精靈
// ------------------------------------------------------------
const ART_FILES = { // calm 待機、happy 演奏中、wild 失控（依時間逐級變誇張）
  drum: { calm: 'fire_calm.webp', happy: 'fire_happy.webp', wild: ['fire_wild1.webp', 'fire_wild2.webp', 'fire_wild3.webp'] },
  bass: { calm: 'water_calm.webp', happy: 'water_happy.webp', wild: ['water_wild1.webp', 'water_wild2.webp', 'water_wild3.webp'] },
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
  const ending = stage.classList.contains('ending-demo');
  for (const [role, A] of Object.entries(ART)) {
    const w = wild[role];
    let k = 'calm', im;
    if (ending && SC.mood === 'chaos') { k = 'wild2'; im = A.set.wild[Math.min(1, A.set.wild.length - 1)]; } // 全場大亂的謝幕
    else if (ending && SC.mood === 'ok') { k = 'calm'; im = A.set.calm; }
    else if (w.on && A.set.wild.length) {
      const n = A.set.wild.length, lv = Math.min(n - 1, Math.floor((t - w.since) / (WILD_TOTAL / n)));
      k = 'wild' + (lv + 1); im = A.set.wild[lv];
    } else if (playing || ending) { k = 'happy'; im = A.set.happy; } // 演奏中、謝幕時開心
    if (!im) { k = 'calm'; im = A.set.calm; }
    if (A.cur === k) continue;
    A.cur = k;
    A.img.src = im.url;
    // 以待機圖為基準：同一隻角色各張圖比例一致（水攤開會變寬），上限 2.2 倍
    A.img.style.width = Math.min(220, 125 * im.w / A.set.calm.w) + '%';
  }
}

// 每隻精靈頭上的口令標籤（失控時出現，遠處也看得懂要做什麼）
const CUE_TEXT = { drum: '⬇ 雙手下壓', bass: '↕ 上下揮手', xylophone: '⬆ 雙手舉高', synth: '✕ 頭頂交叉', voice: '⟷ 水平張開 3 秒' };
for (const el of spiritEls) { const c = document.createElement('span'); c.className = 'spirit-cue'; c.textContent = CUE_TEXT[el.dataset.role]; el.appendChild(c); }

// ------------------------------------------------------------
//  攝影機骨架追蹤（MediaPipe Pose，本機 lib/ 可離線）
//  ‧ 骨架辨識在背景執行緒（pose-worker.js）跑，遊戲畫面完全不會被它拖慢
//  ‧ 預設用「完整版」模型（較準）；電腦太慢（每張超過 45ms）時自動改用輕量版；F 鍵手動切換
//  ‧ 只追蹤 1 人；站太偏邊的人不理會
//  ‧ 骨架點用 One Euro 濾波去抖動：手不動時很穩，手快速移動時幾乎不延遲
//  ‧ 背景執行緒不能用時（例如直接雙擊 index.html），退回在主執行緒跑輕量版
// ------------------------------------------------------------
let useCam = false, lastPoseAt = -99, lastVT = -1, busy = false, model = 'full';
let worker = null, workerReady = false, mainPose = null;
const video = $('camVideo'), camCv = $('camView'), cg = camCv.getContext('2d');
const P = { ok: false };
let autoModelChecked = false;
const PERF = { poseMs: 0, camFps: 0, camN: 0, camT: 0, renderFps: 0, rN: 0, rT: 0, frames: 0, where: '-' };

function startWorker(kind) {
  return new Promise((res, rej) => {
    let w;
    try { w = new Worker('pose-worker.js'); } catch (e) { rej(e); return; }
    const to = setTimeout(() => { try { w.terminate(); } catch { } rej(new Error('worker 逾時')); }, 30000); // 逾時就關掉，免得舊的還在背景載模型
    w.onmessage = ({ data: m }) => {
      if (m.type === 'ready') { clearTimeout(to); workerReady = true; model = m.model; PERF.where = 'worker/' + m.delegate; PERF.frames = 0; PERF.poseMs = 0; res(w); }
      else if (m.type === 'result') onResult(m.lm, m.ms);
      else if (m.type === 'error') { console.warn('骨架 worker：', m.message); if (m.during !== 'frame') { clearTimeout(to); rej(new Error(m.message)); } else busy = false; }
    };
    w.onerror = e => { clearTimeout(to); rej(e); };
    w.postMessage({ type: 'init', model: kind, base: new URL('./', location.href).href });
  });
}
async function startMainThread() { // 備案：主執行緒輕量版
  const local = location.protocol.startsWith('http');
  const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const vision = await import(local ? './lib/vision_bundle.mjs' : CDN + '/vision_bundle.mjs');
  const fs = await vision.FilesetResolver.forVisionTasks(local ? new URL('./lib/wasm', location.href).href : CDN + '/wasm');
  const path = local ? './lib/pose_landmarker_lite.task' : 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
  for (const delegate of ['GPU', 'CPU']) {
    try { mainPose = await vision.PoseLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: path, delegate }, runningMode: 'VIDEO', numPoses: 1 }); model = 'lite'; PERF.where = 'main/' + delegate; return; }
    catch (e) { console.warn(e); }
  }
  throw new Error('骨架模型載入失敗');
}
let preWorker = null; // 一打開網頁就先在背景載入骨架模型，按下按鈕時通常已經好了
async function initCam(step = () => {}) {
  const camP = navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } });
  camP.then(() => step('cam'), () => {});
  try {
    if (!location.protocol.startsWith('http')) throw new Error('file:// 不能用 worker');
    worker = await (preWorker || startWorker('full'));
    if (!worker) worker = await startWorker('full');
  } catch (e) { console.warn('改用主執行緒辨識：', e.message || e); worker = null; await startMainThread(); }
  step('model');
  video.srcObject = await camP;
  await video.play(); step('video'); useCam = true; camCv.classList.remove('hidden');
  if (video.requestVideoFrameCallback) { const loop = () => { onCamFrame(); video.requestVideoFrameCallback(loop); }; video.requestVideoFrameCallback(loop); }
  else setInterval(onCamFrame, 15);
}
async function switchModel(to) {
  if (!worker) { showToast('目前只能用輕量模型'); return; }
  const next = to || (model === 'lite' ? 'full' : 'lite');
  showToast(next === 'full' ? '切換到精準模型……' : '切換到輕量模型……');
  workerReady = false;
  const ok = await new Promise(res => {
    const h = ({ data: m }) => { if (m.type === 'ready' || (m.type === 'error' && m.during === 'model')) { worker.removeEventListener('message', h); res(m.type === 'ready'); } };
    worker.addEventListener('message', h); worker.postMessage({ type: 'model', model: next });
  });
  workerReady = true; busy = false;
  if (ok) { model = next; PERF.frames = 0; PERF.poseMs = 0; showToast(next === 'full' ? '精準模型：較準' : '輕量模型：較快'); }
  else showToast('切換失敗，維持原本的模型');
}
function onCamFrame() {
  if (!useCam || video.readyState < 2 || video.currentTime === lastVT) return;
  lastVT = video.currentTime;
  const ms = performance.now(), t = ms / 1000;
  PERF.camN++; if (t - PERF.camT >= 1) { PERF.camFps = PERF.camN / (t - PERF.camT); PERF.camN = 0; PERF.camT = t; }
  const camVisible = !camCv.classList.contains('hidden');
  if (camVisible) { cg.save(); cg.translate(camCv.width, 0); cg.scale(-1, 1); cg.drawImage(video, 0, 0, camCv.width, camCv.height); cg.restore(); drawSkeleton(); }
  if (busy) return; // 上一張還沒算完就略過這張（永遠處理最新的一張，不會越積越慢）
  if (worker && workerReady) {
    busy = true;
    createImageBitmap(video).then(bm => worker.postMessage({ type: 'frame', bitmap: bm, ts: ms }, [bm])).catch(() => { busy = false; });
  } else if (mainPose) {
    busy = true;
    let r; try { r = mainPose.detectForVideo(video, ms); } catch (e) { busy = false; return; }
    const lm = r.landmarks && r.landmarks[0];
    onResult(lm ? lm.map(p => [p.x, p.y, p.visibility ?? 1]) : null, performance.now() - ms);
  }
}
// One Euro 濾波：慢動作時強力去抖，快動作時放鬆以免延遲
class OneEuro {
  constructor(minCut = 1.2, beta = 8, dCut = 1) { Object.assign(this, { minCut, beta, dCut, x: null, dx: 0, t: 0 }); }
  f(x, t) {
    if (this.x == null || t - this.t > 0.5) { this.x = x; this.dx = 0; this.t = t; return x; }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const a = c => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += a(this.dCut) * ((x - this.x) / dt - this.dx);
    this.x += a(this.minCut + this.beta * Math.abs(this.dx)) * (x - this.x);
    return this.x;
  }
}
// 鏡像：玩家左側用 MediaPipe 的右側點。手的位置用「手腕＋食指根＋小指根」平均，比單看手腕穩
const LM = { nose: [0], ls: [12], rs: [11], le: [14], re: [13], lw: [16, 18, 20], rw: [15, 17, 19] };
const filt = Object.fromEntries(Object.keys(LM).map(k => [k, { x: new OneEuro(), y: new OneEuro() }]));
function onResult(lm, ms) {
  busy = false;
  PERF.poseMs += (ms - PERF.poseMs) * (PERF.frames < 10 ? 0.5 : 0.08); PERF.frames++;
  // 完整模型太慢就自動換輕量版（只在一開始判斷一次）
  if (worker && !autoModelChecked && PERF.frames === 60) { autoModelChecked = true; if (model === 'full' && PERF.poseMs > 45) switchModel('lite'); } // 工作人員按 F 換回精準版後不再自動改
  const t = performance.now() / 1000;
  if (!lm || lm[11][2] < 0.5 || lm[12][2] < 0.5) { P.ok = false; return; }
  const cx = 1 - (lm[11][0] + lm[12][0]) / 2;
  if (Math.abs(cx - 0.5) > 0.35) { P.ok = false; return; } // 太偏邊：多半是路過或排隊的人
  for (const [k, ids] of Object.entries(LM)) {
    const vis = lm[ids[0]][2];
    // 手腕看不清楚（被擋住或出畫面）時沿用上一個位置，不讓骨架亂跳
    if (vis < 0.3 && P[k]) { P[k] = { ...P[k], v: vis }; continue; }
    let x = 0, y = 0; for (const i of ids) { x += lm[i][0]; y += lm[i][1]; } x /= ids.length; y /= ids.length;
    P[k] = { x: filt[k].x.f(1 - x, t), y: filt[k].y.f(y, t), v: vis };
  }
  P.sw = Math.max(0.05, Math.hypot(P.ls.x - P.rs.x, P.ls.y - P.rs.y));
  P.ok = easy ? (P.lw.v > 0.3 || P.rw.v > 0.3) : (P.lw.v > 0.3 && P.rw.v > 0.3); lastPoseAt = t;
}
function drawSkeleton() {
  if (!P.ok || performance.now() / 1000 - lastPoseAt > 0.5) return;
  cg.strokeStyle = '#63e0a8'; cg.lineWidth = 3; const S = p => [p.x * camCv.width, p.y * camCv.height];
  for (const [a, b] of [[P.ls, P.rs], [P.ls, P.le], [P.le, P.lw], [P.rs, P.re], [P.re, P.rw]]) { cg.beginPath(); cg.moveTo(...S(a)); cg.lineTo(...S(b)); cg.stroke(); }
  cg.fillStyle = '#ffd36b'; for (const p of [P.lw, P.rw]) { cg.beginPath(); cg.arc(...S(p), 5, 0, 7); cg.fill(); }
}
let toastTimer = 0;
function showToast(msg) {
  let el = $('engineToast'); if (!el) { el = document.createElement('div'); el.id = 'engineToast'; el.className = 'mode-badge'; el.style.cssText = 'left:50%;transform:translateX(-50%);top:14px;background:#3b2a12ee'; document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.hidden = true, 2600);
}

// ------------------------------------------------------------
//  手勢判定（以肩寬為單位，抵消身高與站距）
// ------------------------------------------------------------
const hist = [];
const G = { beats: 0, lastBeat: -99, dir: 0, ext: 0, peak: 0, trough: 0, dbg: {} };
function body() {
  const cx = (P.ls.x + P.rs.x) / 2, cy = (P.ls.y + P.rs.y) / 2, s = P.sw;
  const f = p => ({ x: (p.x - cx) / s, y: (p.y - cy) / s });
  return { L: f(P.lw), R: f(P.rw), N: f(P.nose) };
}
function gestures(t) {
  const o = { down: false, shake: false, up: false, cross: false, tpose: false, raise: false };
  if (!P.ok) return o;
  const b = body(), spread = Math.abs(b.L.x - b.R.x), ay = (b.L.y + b.R.y) / 2;
  hist.push({ t, ay, ly: b.L.y, ry: b.R.y }); while (hist.length && t - hist[0].t > 2.2) hist.shift();
  // 基本指揮：雙手水平距離「開→合」的轉折
  const turn = easy ? 0.3 : 0.45;
  if (ay > -1.6 && ay < 2.2) {
    if (G.dir >= 0) { if (spread > G.ext) G.ext = spread; else if (G.ext - spread > turn) { G.peak = G.ext; G.dir = -1; G.ext = spread; onTurn(t, G.peak - G.trough); } }
    else { if (spread < G.ext) G.ext = spread; else if (spread - G.ext > turn) { G.trough = G.ext; G.dir = 1; G.ext = spread; onTurn(t, G.peak - G.trough); } }
  }
  // 1 下壓：0.6 秒內「兩隻手各自」往下超過 0.8 肩寬（只動一隻手、或身體蹲下不算）
  const w = hist.filter(h => t - h.t < 0.6);
  if (w.length > 3) {
    const dl = b.L.y - Math.min(...w.map(h => h.ly)), dr = b.R.y - Math.min(...w.map(h => h.ry)), th = easy ? 0.6 : 0.8;
    o.down = easy ? Math.max(dl, dr) > th : (dl > th && dr > th && Math.abs(b.L.y - b.R.y) < 0.6);
  }
  // 2 上下揮：2 秒內垂直轉折 ≥ 6 次（簡易模式 4 次，單手也可以）
  { const series = easy ? (Math.abs(b.L.y - hist[0].ly) > Math.abs(b.R.y - hist[0].ry) ? 'ly' : 'ry') : 'ay';
    let rev = 0, d = 0, ext = hist[0]?.[series] ?? 0;
    for (const h of hist) { const v = h[series]; if (d >= 0) { if (v > ext) ext = v; else if (ext - v > 0.35) { d = -1; ext = v; rev++; } } else { if (v < ext) ext = v; else if (v - ext > 0.35) { d = 1; ext = v; rev++; } } }
    o.shake = rev >= (easy ? 4 : 6); G.dbg.rev = rev; }
  // 3 舉高：兩手腕都高於鼻子（簡易：一隻手即可）
  const hiL = b.L.y < b.N.y - 0.2, hiR = b.R.y < b.N.y - 0.2;
  o.up = easy ? (hiL || hiR) : (hiL && hiR);
  // 4 頭頂交叉：兩手腕高於鼻子且左右交錯（簡易：一隻手舉高並越過身體中線）
  o.cross = easy ? ((b.L.y < b.N.y && b.L.x > 0.05) || (b.R.y < b.N.y && b.R.x < -0.05))
                 : (b.L.y < b.N.y && b.R.y < b.N.y && (b.L.x - b.R.x) > 0.05 && Math.abs(b.L.x) < 1.2);
  // 5 水平張開：雙手距離 > 2.6 肩寬，手腕約在肩膀高度（簡易：單手側平舉即可）
  o.tpose = easy ? ((Math.abs(b.L.x) > 1.4 && Math.abs(b.L.y) < 0.7) || (Math.abs(b.R.x) > 1.4 && Math.abs(b.R.y) < 0.7))
                 : (spread > 2.6 && Math.abs(b.L.y) < 0.6 && Math.abs(b.R.y) < 0.6);
  // 開場：任一手舉高過頭
  o.raise = b.L.y < b.N.y - 0.3 || b.R.y < b.N.y - 0.3;
  G.dbg.spread = spread.toFixed(2); G.dbg.ay = ay.toFixed(2);
  G.body = b;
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
// 稱號選擇：在胸前左右揮手＝換一個（往右下一個、往左上一個）；舉手過頭停 1 秒＝確定這一列
const NM = { hist: [], cool: 0, last: null };
function nameDrive(t, dt, g, present) {
  const TPk = window.titlePicker; if (!TPk) return;
  if (!present || !G.body) { D.raiseFor = 0; TPk.hold(0); NM.hist.length = 0; return; }
  const b = G.body;
  if (!g.raise) D.armed = true; // 開場舉的那隻手要先放下，才開始算確定
  D.raiseFor = (g.raise && D.armed) ? D.raiseFor + dt : 0;
  TPk.hold(D.raiseFor / CFG.RAISE_HOLD);
  if (D.raiseFor >= CFG.RAISE_HOLD) { D.raiseFor = 0; D.armed = false; NM.hist.length = 0; TPk.confirm(); return; }
  // 揮手只看低於頭的手（舉過頭是「確定」），0.45 秒內水平移動超過 0.9 肩寬
  const hands = [['L', b.L], ['R', b.R]].filter(([, h]) => h.y > b.N.y && h.y < 2.6);
  NM.hist.push({ t, L: hands.find(h => h[0] === 'L')?.[1].x, R: hands.find(h => h[0] === 'R')?.[1].x });
  while (NM.hist.length && t - NM.hist[0].t > 0.45) NM.hist.shift();
  if (t < NM.cool || g.raise) return; // 有手舉高＝正在確定，不算揮手
  for (const k of ['L', 'R']) {
    const xs = NM.hist.map(h => h[k]).filter(v => v != null); if (xs.length < 4) continue;
    const now = xs[xs.length - 1], dRight = now - Math.min(...xs), dLeft = Math.max(...xs) - now;
    const dir = dRight > 0.9 ? 1 : dLeft > 0.9 ? -1 : 0;
    if (!dir) continue;
    // 同一隻手揮完收回來（反方向）不算，1.5 秒內只算同方向；要往回請換另一隻手或停一下
    if (NM.last && NM.last.k === k && NM.last.dir === -dir && t - NM.last.t < 1.5) { NM.hist.length = 0; NM.last.t = t; return; }
    TPk.shift(dir); NM.last = { k, dir, t }; NM.cool = t + 0.45; NM.hist.length = 0; return;
  }
}
function drive(t, dt, g) {
  if (window.openingPlaying) { D.raiseFor = 0; return; } // 開場動畫播放中不收舉手
  const tut = tutStage(), gs = gp();
  const present = P.ok && t - lastPoseAt < 0.5;
  const newBeats = G.beats - D.beatSeen; D.beatSeen = G.beats;

  // 有人離開太久：回到招募畫面
  if (tut !== 'idle' && tut !== 'finished') { D.lostFor = present ? 0 : D.lostFor + dt; if (D.lostFor > CFG.LOST_RESET && window.resetTutorial) { D.lostFor = 0; window.resetTutorial(); return; } }

  if (tut === 'idle') {
    if (D.ready !== present) { D.ready = present; window.setConductorTrackingReady?.(present); }
    if (!g.raise) D.armed = true; // 上一位放下手之後才重新接受舉手
    D.raiseFor = (present && g.raise && D.armed) ? D.raiseFor + dt : 0;
    if (D.raiseFor >= CFG.RAISE_HOLD) { D.raiseFor = 0; D.armed = false; window.startConductorRecruitment?.(); }
    return;
  }
  if (tut === 'naming') { nameDrive(t, dt, g, present); return; }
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
  if (gs && gs.mode === 'playing') {
    const conducting = present && t - G.lastBeat < CFG.CONDUCT_ALIVE;
    if (conducting !== D.conducting) { D.conducting = conducting; window.gamePreview.setConducting(conducting); }
    const k = gs.active; if (!k || !present) { D.holdMs = 0; return; }
    const on = g[GKEY[k]];
    if (k === '5') {
      if (on) { D.holdMs += dt * 1000; window.gamePreview.updateHold(D.holdMs, true); }
      else if (D.holdMs > 300) { D.holdMs = 0; window.gamePreview.updateHold(0, false); }
      else D.holdMs = 0;
    } else if (stableHit(k, on, dt)) window.gamePreview.correct(k);
  } else { D.conducting = null; D.holdMs = 0; }
}

// ------------------------------------------------------------
//  計分（0～100）：糾正反應速度＋連擊＋持續穩定地指揮
//   每次糾正最多 7 分（1.5 秒內），慢則遞減到 2 分；快速連續糾正有連擊加分
//   沒有精靈失控時，每秒指揮可得 0.8 分 × 穩定度
// ------------------------------------------------------------
const SC = { on: false, react: 0, combo: 0, maxCombo: 0, comboPts: 0, cond: 0, elig: 0, steadySum: 0, steadyN: 0,
  rts: [], bpmSum: 0, bpmN: 0, reqAt: {}, taught: new Set(), mood: 'perfect', photo: null, shown: -1 };
function scoreTotal() { return Math.round(clamp(SC.react + SC.comboPts + SC.cond, 0, 100)); }
window.engineScore = { final: scoreTotal, stats: () => ({ ...SC, total: scoreTotal() }) };
let spaceHeld = false;
function scoreTick(t, dt) {
  const gs = gp(); if (!SC.on || !gs || gs.mode !== 'playing') return;
  if (!gs.active && !gs.celebrating) {
    const conducting = useCam ? !!D.conducting : spaceHeld;
    SC.elig += dt;
    if (conducting) {
      const steady = useCam ? TEMPO.steady : 0.85;
      SC.cond += dt * 0.8 * (0.6 + 0.4 * steady);
      SC.steadySum += steady * dt; SC.steadyN += dt; SC.bpmSum += TEMPO.bpm * dt; SC.bpmN += dt;
    }
  }
  const s = scoreTotal();
  if (s !== SC.shown) { SC.shown = s; const el = $('score'); if (el) el.textContent = s; }
}
addEventListener('conductor:game-start', () => {
  Object.assign(SC, { on: true, react: 0, combo: 0, maxCombo: 0, comboPts: 0, cond: 0, elig: 0, steadySum: 0, steadyN: 0, rts: [], bpmSum: 0, bpmN: 0, reqAt: {}, taught: new Set(window.TUTORIAL_TAUGHT || []), photo: null, shown: -1 });
  resetTempo(); climax = false;
});
addEventListener('conductor:correction-required', e => {
  const gs = gp(); if (!gs || gs.mode !== 'playing') return;
  const k = String(e.detail.key), t = performance.now() / 1000;
  let grace = 0;
  if (!SC.taught.has(k)) { // 第一次出現的口令：放大教學、音樂放慢、不急著計時
    SC.taught.add(k); grace = CFG.FIRST_TEACH_GRACE;
    stage.classList.add('first-teach'); TEMPO.mul = 0.78;
  }
  SC.reqAt[k] = t + grace;
});
addEventListener('conductor:correction-complete', e => {
  const k = String(e.detail.key), t = performance.now() / 1000;
  stage.classList.remove('first-teach'); TEMPO.mul = 1;
  const rt = Math.max(0, t - (SC.reqAt[k] ?? t));
  SC.rts.push(rt);
  SC.react += clamp(7 - (rt - 1.5) * (5 / 6.5), 2, 7);
  SC.combo = rt <= 3 ? SC.combo + 1 : 0; SC.maxCombo = Math.max(SC.maxCombo, SC.combo);
  if (SC.combo >= 2) SC.comboPts += Math.min(3, SC.combo - 1);
  sfx('fix', SC.combo);
  FX.success(ROLE_OF[k], SC.combo);
  if (useCam) try { SC.photo = camCv.toDataURL('image/jpeg', 0.85); } catch { } // 糾正那一刻的定格照（只存在這台電腦的記憶體）
});
addEventListener('conductor:wave-start', e => {
  const gs = gp(); sfx('bad');
  if (gs && e.detail.index === gs.waves - 1) { // 最後一波：高潮
    climax = true; stage.classList.add('climax'); sfx('climax');
    const b = document.createElement('div'); b.className = 'climax-banner'; b.textContent = '最後高潮！全部穩住！'; stage.appendChild(b); setTimeout(() => b.remove(), 2300);
  }
});

// 結算：評級、稱號、三種謝幕
function gradeOf(s) { return s >= 88 ? 'S' : s >= 72 ? 'A' : s >= 55 ? 'B' : 'C'; }
window.engineEnding = data => {
  const s = data.score, grade = gradeOf(s), all = data.corrected >= data.total;
  const avgRt = SC.rts.length ? SC.rts.reduce((a, b) => a + b, 0) / SC.rts.length : 9;
  const steady = SC.steadyN ? SC.steadySum / SC.steadyN : 0, condFrac = SC.elig ? SC.bpmN / SC.elig : 0, avgBpm = SC.bpmN ? SC.bpmSum / SC.bpmN : CFG.BPM;
  SC.mood = (grade === 'C' || data.corrected < data.total / 2) ? 'chaos' : (all && (grade === 'S' || grade === 'A')) ? 'perfect' : 'ok';
  const badge = SC.mood === 'chaos' ? '全場大亂也要演完'
    : all && avgRt <= 2 ? '閃電指揮家'
    : SC.maxCombo >= 5 ? '精靈之友'
    : steady >= 0.75 && condFrac >= 0.8 ? '穩如泰山'
    : avgBpm >= 128 ? '火上加油'
    : avgBpm <= 92 ? '慢板大師'
    : grade === 'B' ? '漸入佳境' : '新星指揮家';
  $('endTitle').textContent = { perfect: '完美演出！', ok: '演出完成！', chaos: '全場大亂……\n但演出完成了！' }[SC.mood];
  $('endGrade').textContent = grade; $('endBadge').textContent = badge; $('endExtra').hidden = false;
  stage.classList.remove('end-perfect', 'end-ok', 'end-chaos'); stage.classList.add('end-' + SC.mood);
  const fig = $('endPhoto');
  if (SC.photo) { $('endPhotoImg').src = SC.photo; $('endPhotoCap').textContent = badge; fig.hidden = false; } else fig.hidden = true;
  if (SC.mood === 'perfect') FX.confetti();
};

// ------------------------------------------------------------
//  特效層：舞台上的手部光點（讓玩家知道系統有看到自己）、拍點光圈、成功粒子、連擊
// ------------------------------------------------------------
const fxCv = document.createElement('canvas'); fxCv.id = 'fxLayer'; stage.appendChild(fxCv);
const fx = fxCv.getContext('2d');
const FX = {
  parts: [], rings: [], trail: { L: [], R: [] }, flash: 0,
  size() { const r = stage.getBoundingClientRect(), dpr = 1; const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr); if (fxCv.width !== w || fxCv.height !== h) { fxCv.width = w; fxCv.height = h; } return r; },
  at(el) { const s = stage.getBoundingClientRect(), r = (el.querySelector('.spirit-art') || el).getBoundingClientRect(); return { x: (r.left + r.width / 2 - s.left) / s.width, y: (r.top + r.height / 2 - s.top) / s.height }; },
  burst(x, y, n, colors, speed = 1) { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = (0.15 + Math.random() * 0.5) * speed; this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.25 * speed, life: 1, size: 3 + Math.random() * 6, color: colors[i % colors.length], star: Math.random() < 0.4 }); } },
  success(role, combo) {
    const el = roleEl(role); if (!el) return;
    const p = this.at(el), col = getComputedStyle(el).getPropertyValue('--color').trim() || '#ffd36b';
    this.burst(p.x, p.y, 28 + combo * 6, [col, '#fff3c4', '#ffd36b']);
    this.rings.push({ x: p.x, y: p.y, r: 0, life: 1, color: '#fff1bf' });
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); setTimeout(() => el.classList.remove('pop'), 650);
    stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); setTimeout(() => stage.classList.remove('shake'), 350);
    if (combo >= 2) { const c = document.createElement('div'); c.className = 'combo'; c.style.left = p.x * 100 + '%'; c.style.top = (p.y * 100 - 12) + '%'; c.innerHTML = 'Combo ×' + combo + '<small>連續快速糾正！</small>'; stage.appendChild(c); setTimeout(() => c.remove(), 1350); }
  },
  confetti() { for (let k = 0; k < 5; k++) setTimeout(() => this.burst(0.2 + Math.random() * 0.6, 0.25, 40, ['#ffd36b', '#ff9a52', '#57a5f7', '#c488f4', '#61dbaa', '#fff'], 1.4), k * 250); },
  beat(t) { this.flash = 1; if (!G.body || !useCam) return; for (const h of ['L', 'R']) { const q = this.hand(h); if (q) this.rings.push({ x: q.x, y: q.y, r: 0, life: 0.7, color: '#ffe7a8' }); } },
  hand(h) { const b = G.body; if (!b) return null; const v = b[h]; return { x: clamp(0.5 + v.x * 0.085, 0.03, 0.97), y: clamp(0.8 + v.y * 0.12, 0.05, 0.98) }; },
  draw(dt, present) {
    const idle = !this.parts.length && !this.rings.length && !this.trail.L.length && !this.trail.R.length && !(present && useCam);
    if (idle) { if (this.dirty) { fx.clearRect(0, 0, fxCv.width, fxCv.height); this.dirty = false; } return; }
    this.dirty = true;
    const r = this.size(), W = fxCv.width, H = fxCv.height, k = W / Math.max(1, r.width);
    fx.clearRect(0, 0, W, H); fx.globalCompositeOperation = 'lighter';
    // 手部光點與軌跡
    for (const h of ['L', 'R']) {
      const tr = this.trail[h];
      if (present && useCam && G.body) { const q = this.hand(h); tr.push(q); if (tr.length > 12) tr.shift(); } else if (tr.length) tr.shift();
      tr.forEach((q, i) => { const a = (i + 1) / tr.length, rad = (3 + 6 * a) * k * (1 + this.flash * 0.7);
        const g = fx.createRadialGradient(q.x * W, q.y * H, 0, q.x * W, q.y * H, rad * 2.4);
        g.addColorStop(0, `rgba(255,240,200,${0.55 * a})`); g.addColorStop(0.35, `rgba(255,200,110,${0.32 * a})`); g.addColorStop(1, 'rgba(255,180,80,0)');
        fx.fillStyle = g; fx.beginPath(); fx.arc(q.x * W, q.y * H, rad * 2.4, 0, Math.PI * 2); fx.fill(); });
    }
    this.flash = Math.max(0, this.flash - dt * 4);
    // 光圈
    this.rings = this.rings.filter(o => (o.life -= dt * 1.6) > 0);
    for (const o of this.rings) { o.r += dt * 0.18; fx.strokeStyle = o.color; fx.globalAlpha = o.life; fx.lineWidth = 3 * k; fx.beginPath(); fx.arc(o.x * W, o.y * H, o.r * W, 0, Math.PI * 2); fx.stroke(); }
    fx.globalAlpha = 1;
    // 粒子
    this.parts = this.parts.filter(p => (p.life -= dt * 0.9) > 0);
    for (const p of this.parts) {
      p.vy += dt * 0.55; p.x += p.vx * dt * 0.5; p.y += p.vy * dt * 0.5;
      fx.globalAlpha = Math.min(1, p.life * 1.5); fx.fillStyle = p.color; const s = p.size * k, x = p.x * W, y = p.y * H;
      if (p.star) { fx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? s * 0.4 : s; fx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } fx.fill(); }
      else { fx.beginPath(); fx.arc(x, y, s * 0.6, 0, Math.PI * 2); fx.fill(); }
    }
    fx.globalAlpha = 1; fx.globalCompositeOperation = 'source-over';
  },
};
// 教學二成功時也有特效
let wasCorrected = false;
new MutationObserver(() => {
  const now = stage.classList.contains('corrected-once');
  if (now && !wasCorrected) { sfx('fix'); const el = spiritEls.find(e => e.classList.contains('just-corrected')); if (el) FX.success(el.dataset.role, 1); }
  wasCorrected = now;
}).observe(stage, { attributes: true, attributeFilter: ['class'] });

// 舞台背景的小指揮家：有玩家時，手臂跟著玩家的手轉動（觀眾看得出是誰在指揮）
const ARM = { L: { el: document.querySelector('.hd-bg .conductor-arm-left'), base: Math.atan2(954 - 1012, 847 - 924), a: 0 },
              R: { el: document.querySelector('.hd-bg .conductor-arm-right'), base: Math.atan2(935 - 1012, 1072 - 996), a: 0 } };
let armLive = false;
function updateArms(present, dt) {
  const live = present && useCam && !!G.body;
  if (live !== armLive) { armLive = live; for (const h of 'LR') { const A = ARM[h]; if (!A.el) continue; A.el.style.animation = live ? 'none' : ''; if (!live) A.el.style.transform = ''; } }
  if (!live) return;
  for (const [h, sh, wr] of [['L', P.ls, P.lw], ['R', P.rs, P.rw]]) {
    const A = ARM[h]; if (!A.el) continue;
    const ang = Math.atan2(wr.y - sh.y, (wr.x - sh.x) * 4 / 3);
    let d = ang - A.base; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    A.a += (d - A.a) * Math.min(1, dt * 12);
    A.el.style.transform = `rotate(${A.a * 180 / Math.PI}deg)`;
  }
}

// ------------------------------------------------------------
//  速度／穩定度顯示
// ------------------------------------------------------------
const meter = document.createElement('div'); meter.className = 'tempo-meter'; meter.hidden = true;
meter.innerHTML = '速度 ♩<b id="bpmVal">108</b><span>穩定度</span><i id="steadyBar"></i>'; stage.appendChild(meter);
let meterAt = 0;
function updateMeter(t) {
  const gs = gp(), show = !!gs && gs.mode === 'playing';
  if (meter.hidden === show) meter.hidden = !show;
  if (!show || t - meterAt < 0.15) return; meterAt = t;
  $('bpmVal').textContent = Math.round(TEMPO.bpm * TEMPO.mul);
  $('steadyBar').style.setProperty('--steady', Math.round((useCam ? TEMPO.steady : 0.85) * 100) + '%');
}

// ------------------------------------------------------------
//  沒人時的待機表演：拉開布幕、精靈自己亂演奏，吸引路人
// ------------------------------------------------------------
const AT = { on: false, idle: 0, next: 0, timers: [] };
function enterAttract(t) {
  AT.on = true; AT.next = t + 1;
  stage.classList.add('attract'); stage.classList.remove('curtains-closed', 'intro-phase');
  startMusic();
}
function exitAttract() {
  if (!AT.on) return; AT.on = false; AT.idle = 0;
  AT.timers.forEach(clearTimeout); AT.timers = [];
  spiritEls.forEach(el => el.classList.remove('abnormal'));
  stage.classList.remove('attract'); stage.classList.add('curtains-closed', 'intro-phase');
  stopMusic(false);
}
function attractTick(t, dt, present) {
  const idle = tutStage() === 'idle' && AC && !$('camStart') && !window.openingPlaying;
  if (!idle) { exitAttract(); AT.idle = 0; return; }
  if (present) { exitAttract(); return; }
  AT.idle += dt;
  if (!AT.on && AT.idle > CFG.ATTRACT_AFTER) enterAttract(t);
  if (AT.on && t > AT.next) { // 隨機讓一隻精靈失控幾秒
    AT.next = t + 3 + Math.random() * 2;
    const el = spiritEls[(Math.random() * spiritEls.length) | 0]; el.classList.add('abnormal');
    AT.timers.push(setTimeout(() => el.classList.remove('abnormal'), 2600));
  }
}
addEventListener('pointerdown', () => { AT.idle = 0; exitAttract(); }, true);
addEventListener('conductor:start', () => exitAttract());

// ------------------------------------------------------------
//  事件 → 音樂、狀態清理
// ------------------------------------------------------------
addEventListener('conductor:curtain-open', () => startMusic());
addEventListener('conductor:preview-finish', () => { stopMusic(true); SC.on = false; climax = false; TEMPO.mul = 1; stage.classList.remove('climax', 'first-teach'); });
addEventListener('conductor:experience-reset', () => {
  D.ready = null; D.lostFor = 0; // 介面把「已就位」文字重設了，下一格要重新回報
  stopMusic(false); SC.on = false; SC.photo = null; SC.mood = 'perfect'; climax = false; resetTempo();
  stage.classList.remove('climax', 'first-teach', 'end-perfect', 'end-ok', 'end-chaos');
  const ex = $('endExtra'); if (ex) ex.hidden = true; const ph = $('endPhoto'); if (ph) ph.hidden = true;
});

// ------------------------------------------------------------
//  主迴圈（用 setInterval：視窗被遮住時邏輯仍持續）
// ------------------------------------------------------------
let prevT = performance.now() / 1000, debug = false;
const dbgEl = $('engineDebug');
setInterval(() => {
  const ms = performance.now(), t = ms / 1000, dt = Math.min(0.5, t - prevT); prevT = t;
  pollWild(t);
  const g = useCam ? gestures(t) : null;
  const present = useCam && P.ok && t - lastPoseAt < 0.5;
  if (g) drive(t, dt, g);
  // 速度：跟著指揮慢慢靠近目標（停止指揮太久就慢慢回到基準）
  if (t - TEMPO.lastTurn > 3) TEMPO.target += (CFG.BPM - TEMPO.target) * Math.min(1, dt * 0.5);
  TEMPO.bpm += (TEMPO.target - TEMPO.bpm) * Math.min(1, dt * 2);
  // 音量：停止指揮（breaking）或布幕關上時變小
  const target = stage.classList.contains('breaking') ? 0.35 : stage.classList.contains('curtains-closed') ? 0.45 : 1;
  energy += (target - energy) * Math.min(1, dt * 3);
  if (master) master.gain.value = (0.25 + 0.6 * energy) * (STEMS.ok ? TEMPO.amp : 1);
  if (STEMS.ok && playing) updateStems(dt);
  scheduler();
  scoreTick(t, dt);
  attractTick(t, dt, present);
  updateArt(t);
  updateArms(present, dt);
  updateMeter(t);
  FX.draw(dt, present);
  PERF.rN++; if (t - PERF.rT >= 1) { PERF.renderFps = PERF.rN / (t - PERF.rT); PERF.rN = 0; PERF.rT = t; }
  if (debug) dbgEl.textContent = JSON.stringify({ model, where: PERF.where, poseMs: PERF.poseMs.toFixed(1), camFps: PERF.camFps.toFixed(0), loopFps: PERF.renderFps.toFixed(0), pageFps: (PERF.pageFps || 0).toFixed(0), lite: stage.classList.contains('lite'), cam: useCam, ok: P.ok, easy, tut: tutStage(), game: gp(), bpm: TEMPO.bpm.toFixed(0), steady: TEMPO.steady.toFixed(2), score: SC.on ? scoreTotal() : null, ...G.dbg, beats: G.beats, g }, null, 0).replace(/,"/g, ',\n"');
}, 16);

// ------------------------------------------------------------
//  畫質：電腦跑不動（每秒不到 50 張）時自動切到省效能畫質；Q 鍵手動切換
// ------------------------------------------------------------
let liteManual = false;
// 省效能畫質：把背景（牆、地板、聚光燈、布簾）拍成一張靜態圖，手繪濾鏡只算一次；指揮家小人保持即時
const hdBg = $('hdBg');
let staticBgReady = null;
function buildStaticBg() {
  if (staticBgReady) return staticBgReady;
  staticBgReady = (async () => {
    const svg = hdBg.querySelector('svg'); if (!svg) return;
    const clone = svg.cloneNode(true);
    clone.querySelector('#layer-conductor')?.remove();
    const wrap = document.createElementNS('http://www.w3.org/2000/svg', 'g'); wrap.setAttribute('class', 'hd-bg');
    [...clone.childNodes].forEach(n => { if (n.nodeName !== 'defs') wrap.appendChild(n); }); clone.appendChild(wrap);
    let css = '*{animation:none!important;transition:none!important}';
    for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) if (r.cssText.includes('.hd-bg') && !r.cssText.includes('.stage')) css += r.cssText.replace(/\.hd-bg\s*\{/g, '.hd-bg, :root {'); } catch { } }
    const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = css; clone.insertBefore(st, clone.firstChild);
    clone.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
    const img = new Image(); img.className = 'bg-static'; img.alt = ''; img.src = url;
    await img.decode().catch(() => { });
    hdBg.insertBefore(img, svg);
  })();
  return staticBgReady;
}
async function applyLite(on) {
  if (on) { await buildStaticBg(); }
  if (on !== stage.classList.contains('lite')) { stage.classList.toggle('lite', on); hdBg.classList.toggle('static-bg', on && !!hdBg.querySelector('.bg-static')); }
}
function setLite(on, manual) {
  if (manual) { liteManual = true; try { localStorage.setItem('runaway-conductor:gfx', on ? 'lite' : 'full'); } catch { } }
  applyLite(on);
  if (manual) showToast(on ? '省效能畫質' : '完整畫質');
}
// 預設就用省效能畫質（看起來幾乎一樣，只是背景布簾不擺動）；只有工作人員按 Q 選過「完整畫質」才用完整版
let wantFull = false; try { wantFull = localStorage.getItem('runaway-conductor:gfx') === 'full'; } catch { }
if (!wantFull) applyLite(true); else liteManual = true;
(function watchFps() {
  let n = 0, t0 = 0, slow = 0;
  const f = t => {
    if (!t0) t0 = t; n++;
    if (t - t0 >= 2000) {
      const fps = n * 1000 / (t - t0); n = 0; t0 = t; PERF.pageFps = fps;
      slow = fps < 50 && !document.hidden ? slow + 1 : 0;
      if (slow >= 2 && !liteManual && !stage.classList.contains('lite')) { setLite(true, false); showToast('偵測到電腦較吃力，已切換省效能畫質（Q 可切回）'); }
    }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
})();

// ------------------------------------------------------------
//  鍵盤：測試用與工作人員快捷鍵
// ------------------------------------------------------------
const help = document.createElement('div'); help.className = 'staff-help'; help.hidden = true;
help.textContent = '工作人員快捷鍵\n\nH　顯示／隱藏這個說明\nG　跳過教學，直接進正式演出\nE　簡易模式（單手、小朋友也能玩）\nF　切換骨架模型（精準／輕量）\nQ　切換畫質（省效能／完整）\nO　重播開場動畫\nEsc　重置回開場\nC　顯示／隱藏攝影機小畫面\nD　除錯資訊\n\n鍵盤測試：Enter 開始（選稱號：←→ 換、Enter 確定）、空白鍵＝指揮（連按可控制速度）、1～5＝糾正';
document.body.appendChild(help);
const badge = document.createElement('div'); badge.className = 'mode-badge'; badge.textContent = '簡易模式'; badge.hidden = true; document.body.appendChild(badge);
addEventListener('keydown', e => {
  AT.idle = 0; if (AT.on && e.key !== 'Enter') exitAttract();
  const k = e.key.toLowerCase();
  if (e.code === 'Space' && !e.repeat) { spaceHeld = true; if (!useCam) onTurn(performance.now() / 1000, null); } // 鍵盤：連按空白鍵的間隔＝指揮速度
  if (e.repeat) return;
  if (k === 'd') { debug = !debug; dbgEl.textContent = ''; }
  if (k === 'c') camCv.classList.toggle('hidden');
  if (k === 'h') help.hidden = !help.hidden;
  if (k === 'e') { easy = !easy; badge.hidden = !easy; }
  if (k === 'g' && !$('camStart')) window.skipToGame?.();
  if (k === 'o') window.playOpening?.();
  if (k === 'f') switchModel();
  if (k === 'q') setLite(!stage.classList.contains('lite'), true);
});
addEventListener('keyup', e => { if (e.code === 'Space') spaceHeld = false; });
addEventListener('blur', () => { spaceHeld = false; });

// ------------------------------------------------------------
//  開始畫面：開攝影機 or 鍵盤測試（也順便解鎖瀏覽器的聲音）
// ------------------------------------------------------------
const startEl = $('camStart');
if (location.protocol.startsWith('http')) preWorker = startWorker('full').catch(err => { console.warn('預載骨架模型失敗：', err.message || err); return null; });

// 準備畫面：精靈輪流「準備中」＋進度條（不顯示技術字眼）
function showLoader() {
  const kinds = ['fire', 'water', 'crystal', 'plant', 'soil'];
  const lines = ['火焰精靈正在熱身……', '水滴精靈正在潤喉……', '水晶精靈正在把自己擦亮……', '植物精靈正在伸懶腰……', '泥土精靈正在開嗓……', '精靈們正在找自己的位置……', '樂譜發下去了，大家在翻頁……'];
  startEl.style.background = 'radial-gradient(ellipse at 50% 45%,#1d0d16,#05060d 70%)';
  startEl.innerHTML = '<div class="ld"><div class="ld-sp">' + kinds.map(k => '<img src="assets/' + k + '_calm.webp" alt="">').join('') +
    '</div><p class="ld-msg">精靈們正在準備……</p><div class="ld-bar"><i></i></div><p class="ld-pct">0%</p><p class="ld-tip">瀏覽器若詢問攝影機權限，請按「允許」</p></div>';
  const imgs = [...startEl.querySelectorAll('.ld-sp img')], msg = startEl.querySelector('.ld-msg'), bar = startEl.querySelector('.ld-bar i'), pct = startEl.querySelector('.ld-pct');
  const CAP = { start: 34, cam: 55, model: 90, video: 97, done: 100 };
  let cap = CAP.start, p = 0, li = 0, last = performance.now(), alive = true, done = null;
  const turn = () => { imgs.forEach((im, i) => im.classList.toggle('on', i === li % 5)); msg.textContent = lines[li % lines.length]; li++; };
  turn(); const iv = setInterval(turn, 1500);
  (function tick(now) {
    if (!alive) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    p += (cap - p) * Math.min(1, dt * (cap === 100 ? 9 : 0.9)); // 慢慢逼近目前階段的上限，不會停住
    bar.style.width = p.toFixed(1) + '%'; pct.textContent = Math.floor(p) + '%';
    if (cap === 100 && p > 99.4) { bar.style.width = '100%'; pct.textContent = '100%'; alive = false; clearInterval(iv); done?.(); return; }
    requestAnimationFrame(tick);
  })(last);
  return {
    step(s) { cap = Math.max(cap, CAP[s] ?? cap); if (s === 'model' && cap < 90) cap = 90; },
    finish() { cap = 100; msg.textContent = '精靈們準備好了！'; imgs.forEach(im => im.classList.add('on')); return new Promise(r => { done = () => setTimeout(r, 350); }); },
    stop() { alive = false; clearInterval(iv); }
  };
}
$('btnCam').onclick = async () => {
  initAudio(); const L = showLoader();
  try { await initCam(L.step); await L.finish(); startEl.remove(); window.playOpening?.(); }
  catch (e) { console.error(e); L.stop(); startEl.innerHTML = '<p>精靈們找不到攝影機……（' + e.message + '）</p><p>改用鍵盤模式（Enter 開始）</p>'; setTimeout(() => { startEl.remove(); window.playOpening?.(); }, 2500); }
};
$('btnKey').onclick = () => { initAudio(); applyKeyboardHints(); startEl.remove(); window.playOpening?.(); };
// 鍵盤測試模式：畫面上的手勢說明都補上對應按鍵，工作人員不用背
function applyKeyboardHints() {
  window.kbMode = true;
  const KEY = { drum: '1', bass: '2', xylophone: '3', synth: '4', voice: '按住 5' };
  for (const el of spiritEls) { const c = el.querySelector('.spirit-cue'); if (c) c.textContent = CUE_TEXT[el.dataset.role] + '〔' + KEY[el.dataset.role] + '〕'; }
  const ph = $('positionHint'); if (ph) ph.textContent = '鍵盤測試：按 Enter 開始';
  const nh = $('nameHint'); if (nh) nh.innerHTML = '按 <strong>← →</strong> 換稱號　・　按 <strong>Enter</strong> 確定';
  const cc = $('conductCue'); if (cc) cc.textContent = '按住空白鍵指揮';
}

window.__engine = { wild, ART, P, G, D, SC, TEMPO, AT, FX, get playing() { return playing; }, get easy() { return easy; },
  // 測試用：不用真的攝影機，直接餵入假的骨架位置（座標為 0~1，已鏡像）
  fakePose(pts) { Object.assign(P, pts, { ok: true }); P.sw = Math.max(0.05, Math.hypot(P.ls.x - P.rs.x, P.ls.y - P.rs.y)); lastPoseAt = performance.now() / 1000; useCam = true; },
}; // 除錯用

window.addEventListener('conductor:title-change', () => sfx('tick'));
window.__sfx = sfx;
window.addEventListener('conductor:title-confirm', () => sfx('pick'));
