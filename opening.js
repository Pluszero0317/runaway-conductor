// ------------------------------------------------------------
//  開場動畫「精靈開演」（約 6.8 秒，任意鍵或點擊可跳過）
//  聚光燈打下 → 五隻精靈蹦蹦跳跳進場排好 → 指揮棒舉起、落拍
//  → 精靈把標題字一個個「演奏」彈上去 → 精靈突然失控四散，撞得招牌晃來晃去
//  → 星星、音符、英文字浮出 → 標題縮到開始畫面的位置，接上「舉手開啟音樂會」
// ------------------------------------------------------------
(() => {
  const stage = document.getElementById('stage'), ov = document.getElementById('opening');
  if (!stage || !ov) return;
  const wrap = ov.querySelector('.op-wrap'), svg = ov.querySelector('.op-logo');
  const $$ = s => [...svg.querySelectorAll(s)];
  const chars = $$('.op-ch'), baton = svg.querySelector('.op-baton'), stars = $$('.op-star'),
    note = svg.querySelector('.op-note'), letters = $$('.op-l'), ring = svg.querySelector('.op-ring'),
    sheen = svg.querySelector('.op-sheen-bar'), glow = ov.querySelector('.op-glow'), bg = ov.querySelector('.op-bg');
  const sfx = (k, n) => window.__sfx?.(k, n);
  const rnd = (a, b) => a + Math.random() * (b - a);
  let anims = [], timers = [], playing = false;
  const A = (el, kf, opt) => { const a = el.animate(kf, { fill: 'forwards', ...opt }); anims.push(a); return a; };
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));

  // 聚光燈、地上的光圈、五隻精靈（動畫自己建立，不動組員的版面）
  const css = document.createElement('style');
  css.textContent = `
.op-spot{position:absolute;left:50%;top:-4%;width:78%;height:104%;transform:translateX(-50%);pointer-events:none;opacity:0;
  clip-path:polygon(43% 0,57% 0,100% 100%,0 100%);
  background:linear-gradient(to bottom,rgba(255,236,190,.30),rgba(255,214,150,.10) 70%,rgba(255,214,150,.04));}
.op-pool{position:absolute;left:50%;top:80%;width:86%;height:16%;transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;opacity:0;
  background:radial-gradient(ellipse,rgba(255,226,170,.42),rgba(255,200,120,.12) 55%,transparent 72%);}
.op-sp{position:absolute;pointer-events:none;will-change:transform;}
.op-sp img{display:block;width:100%;height:auto;transform-origin:50% 100%;}
.op-logo{transform-origin:50% -8%;}`;
  document.head.appendChild(css);
  const spot = document.createElement('div'); spot.className = 'op-spot';
  const pool = document.createElement('div'); pool.className = 'op-pool';
  ov.insertBefore(pool, wrap); ov.insertBefore(spot, pool);
  const KINDS = ['fire', 'water', 'crystal', 'plant', 'soil'];
  const ART = { // 沒有 happy 圖的就用 calm
    fire: ['calm', 'happy', 'wild1'], water: ['calm', 'happy', 'wild1'], crystal: ['calm', 'happy', 'wild1'],
    plant: ['calm', 'calm', 'wild1'], soil: ['calm', 'calm', 'wild1'] };
  const src = (k, m) => `assets/${k}_${ART[k][m]}.webp`;
  const spirits = KINDS.map(k => {
    const d = document.createElement('div'); d.className = 'op-sp';
    const im = new Image(); im.alt = ''; im.decoding = 'async'; im.src = src(k, 0);
    ART[k].forEach((_, m) => { new Image().src = src(k, m); }); // 預先載入三種表情
    d.appendChild(im); ov.insertBefore(d, wrap); d.style.opacity = 0;
    return { k, d, im };
  });
  const face = (s, m) => { s.im.src = src(s.k, m); };

  // 蹦蹦跳跳的路徑：從 (x0, y0) 跳 n 下到原位，每下高 h
  function hops(x0, y0, n, h, extra = '') {
    const kf = [];
    for (let j = 0; j <= n * 2; j++) {
      const f = j / (n * 2), x = x0 * (1 - f), y = j % 2 ? y0 * (1 - f) - h : y0 * (1 - f);
      kf.push({ transform: `translate(${x}px, ${y}px)${extra}`, offset: f, easing: j % 2 ? 'cubic-bezier(.5,0,1,.6)' : 'cubic-bezier(0,.4,.5,1)' });
    }
    return kf;
  }
  const squash = (s, amt = 0.78) => A(s.im, [{ transform: 'none' }, { transform: `scale(1.14, ${amt})`, offset: .3 }, { transform: 'scale(.96,1.06)', offset: .65 }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });

  function finish() {
    if (!playing) return;
    playing = false; window.openingPlaying = false;
    timers.forEach(clearTimeout); timers = [];
    stage.classList.remove('opening-play');
    const fade = ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards' });
    let done = false;
    const close = () => { if (done || playing) return; done = true; ov.hidden = true; fade.cancel(); anims.forEach(a => a.cancel()); anims = []; };
    fade.onfinish = close;
    setTimeout(close, 450); // 保險：瀏覽器在背景時動畫可能不會播完，遮罩不能留著蓋住遊戲
    window.dispatchEvent(new CustomEvent('conductor:opening-done'));
  }

  function play() {
    if (playing) return;
    if (window.getTutorialStage?.() !== 'idle') return; // 只在開始畫面播
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    anims.forEach(a => a.cancel()); anims = [];
    playing = true; window.openingPlaying = true;
    ov.hidden = false; ov.getAnimations().forEach(a => a.cancel());
    stage.classList.add('opening-play');

    // 標題最後要落在開始畫面標準字的位置：wrap 用那個位置與大小，開始時放大移到畫面上半部
    const sr = stage.getBoundingClientRect(), tr = document.querySelector('.recruit-ui .brand-logo').getBoundingClientRect();
    Object.assign(wrap.style, { left: (tr.left - sr.left) + 'px', top: (tr.top - sr.top) + 'px', width: tr.width + 'px', height: tr.height + 'px' });
    const S = Math.min(sr.width * 0.7 / tr.width, sr.height * 0.38 / tr.height);
    const dx = sr.width / 2 - (tr.left - sr.left + tr.width / 2), dy = sr.height * 0.36 - (tr.top - sr.top + tr.height / 2);
    const big = `translate(${dx}px, ${dy}px) scale(${S})`;
    wrap.style.transform = big;

    // 精靈站位：舞台下方一排，水晶在正中間
    const W = sr.width, H = sr.height, sw = Math.min(W * 0.11, H * 0.2), floorY = H * 0.86;
    spirits.forEach((s, i) => {
      face(s, 0);
      Object.assign(s.d.style, { width: sw + 'px', left: (W / 2 + (i - 2) * W * 0.155 - sw / 2) + 'px', top: (floorY - sw * 1.1) + 'px', opacity: 0 });
    });

    // 初始狀態：全部藏起來
    for (const el of [baton, note, ...stars, ...letters, ...chars]) el.style.opacity = 0;
    A(bg, [{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
    A(glow, [{ opacity: 0 }], { duration: 1 });

    // 1) 聚光燈「咚」一聲打下來（閃兩下才亮穩）
    at(250, () => {
      sfx('opThud');
      const flick = [{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: .25, offset: .22 }, { opacity: 1, offset: .34 }, { opacity: .7, offset: .42 }, { opacity: 1 }];
      A(spot, flick, { duration: 650 }); A(pool, flick, { duration: 650 });
    });

    // 2) 精靈們從兩側蹦蹦跳跳進場，水晶從燈光裡掉下來；每落地一下一個音
    const order = [2, 1, 3, 0, 4], hopsN = [1, 2, 2, 3, 3];
    order.forEach((i, n) => at(700 + n * 170, () => {
      const s = spirits[i], side = i < 2 ? -1 : i > 2 ? 1 : 0;
      s.d.style.opacity = 1;
      const dur = 380 + hopsN[n] * 170;
      if (side === 0) A(s.d, [{ transform: `translateY(${-H * 0.9}px)`, easing: 'cubic-bezier(.5,0,1,.5)' }, { transform: 'none' }], { duration: 480 });
      else A(s.d, hops(side * (W * 0.32 + Math.abs(i - 2) * W * 0.08), 0, hopsN[n], H * 0.09), { duration: dur });
      const land = side === 0 ? [480] : Array.from({ length: hopsN[n] }, (_, k) => dur * (k + 1) / hopsN[n]);
      land.forEach((ms, k) => at(700 + n * 170 + ms, () => { squash(s); if (k === land.length - 1) sfx('opHop', n + 1); }));
    }));

    // 3) 指揮棒舉起來，精靈們抬頭等拍子
    at(2050, () => {
      baton.style.opacity = 1; sfx('opSwish');
      A(baton, [{ transform: 'translateY(160px) rotate(30deg)', opacity: 0 }, { transform: 'rotate(-12deg)', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1)' });
      spirits.forEach((s, i) => { face(s, 1); A(s.im, [{ transform: 'none' }, { transform: 'scale(.97,1.07) translateY(-2%)' }], { duration: 300, delay: i * 30, easing: 'ease-out' }); });
    });

    // 4) 落拍！精靈一起跳，把標題字一個個彈上去
    const svgK = () => svg.getBoundingClientRect().width / 2139.31; // 螢幕像素 / SVG 單位
    at(2650, () => {
      sfx('opChord');
      A(baton, [{ transform: 'rotate(-12deg)' }, { transform: 'rotate(8deg)', offset: .45 }, { transform: 'none' }], { duration: 360, easing: 'ease-out' });
      A(ring, [{ opacity: .95, r: 6, strokeWidth: 14 }, { opacity: 0, r: 230, strokeWidth: 2 }], { duration: 650, easing: 'ease-out' });
      spirits.forEach((s, i) => A(s.d, [{ transform: 'none' }, { transform: `translateY(${-H * 0.07}px)`, offset: .4, easing: 'cubic-bezier(.5,0,1,.6)' }, { transform: 'none' }], { duration: 380, delay: i * 40, easing: 'cubic-bezier(0,.4,.5,1)' }));
      const k = svgK(), from = [0, 1, 2, 2, 3, 4];
      chars.forEach((el, i) => at(i * 110, () => {
        const sp = spirits[from[i]].d.getBoundingClientRect(), cr = el.getBoundingClientRect();
        const fx = (sp.left + sp.width / 2 - (cr.left + cr.width / 2)) / k, fy = (sp.top + sp.height * 0.3 - (cr.top + cr.height / 2)) / k;
        el.style.opacity = 1; sfx('opHop', i + 3);
        A(el, [
          { transform: `translate(${fx}px, ${fy}px) scale(.15) rotate(${rnd(-90, 90)}deg)`, opacity: 0 },
          { opacity: 1, offset: .2 },
          { transform: `translate(${fx * 0.3}px, -130px) scale(1.2) rotate(${rnd(-12, 12)}deg)`, offset: .62, easing: 'cubic-bezier(.5,0,1,.7)' },
          { transform: 'translate(0, 14px) scale(1.12, .84)', offset: .84 },
          { transform: 'none', opacity: 1 }], { duration: 620, easing: 'cubic-bezier(.2,.7,.4,1)' });
      }));
    });

    // 5) 失控！精靈們抓狂四散，撞得招牌晃來晃去
    at(3550, () => spirits.forEach(s => { face(s, 2); A(s.im, [{ transform: 'rotate(-7deg) scale(1.05)' }, { transform: 'rotate(7deg) scale(.95,1.08)' }], { duration: 90, iterations: 4, direction: 'alternate' }); }));
    spirits.forEach((s, i) => at(3900 + i * 60, () => {
      sfx('opChaos');
      const dir = i === 2 ? (Math.random() < .5 ? -1 : 1) : i < 2 ? -1 : 1;
      A(s.d, [{ transform: 'none' }, { transform: `translate(${dir * W * 0.25}px, ${-H * rnd(.12, .3)}px) rotate(${dir * 200}deg)`, offset: .45 },
        { transform: `translate(${dir * W * 0.75}px, ${H * 0.15}px) rotate(${dir * 420}deg)` }], { duration: 650, easing: 'cubic-bezier(.3,0,.8,.6)' });
    }));
    at(3950, () => {
      sfx('opBoing');
      A(svg, [{ transform: 'rotate(0)' }, { transform: 'rotate(7deg)', offset: .14 }, { transform: 'rotate(-5deg)', offset: .34 }, { transform: 'rotate(3deg)', offset: .54 },
        { transform: 'rotate(-1.4deg)', offset: .74 }, { transform: 'rotate(.5deg)', offset: .88 }, { transform: 'none' }], { duration: 1300, easing: 'ease-in-out' });
    });

    // 6) 星星、音符跳出來，英文像聲波一樣浮上來
    stars.forEach((el, i) => at(4250 + i * 150, () => {
      el.style.opacity = 1; sfx('opTwinkle');
      A(el, [{ transform: 'scale(0) rotate(-120deg)' }, { transform: 'scale(1.45) rotate(15deg)', offset: .65 }, { transform: 'none' }], { duration: 500, easing: 'ease-out' });
    }));
    at(4400, () => {
      note.style.opacity = 1;
      A(note, [{ transform: 'translateY(-60px) rotate(-25deg)', opacity: 0 }, { transform: 'translateY(8px) rotate(8deg)', opacity: 1, offset: .6 }, { transform: 'none', opacity: 1 }], { duration: 540, easing: 'ease-out' });
    });
    at(4450, () => sfx('opShimmer'));
    letters.forEach((el, i) => at(4450 + i * 32, () => {
      el.style.opacity = 1;
      const amp = 30 + 26 * Math.sin(i * 0.8);
      A(el, [{ transform: `translateY(${amp}px) scaleY(.4)`, opacity: 0 }, { transform: `translateY(${-amp * 0.45}px) scaleY(1.15)`, opacity: 1, offset: .55 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'ease-out' });
    }));

    // 7) 一道光掃過標題
    at(5000, () => A(sheen, [{ transform: 'translateX(-700px) skewX(-20deg)' }, { transform: 'translateX(2600px) skewX(-20deg)' }], { duration: 800, easing: 'ease-in-out' }));

    // 8) 燈光收掉，標題縮到開始畫面的位置，開始畫面接手
    at(5800, () => {
      A(wrap, [{ transform: big }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.6,0,.2,1)' });
      A(bg, [{ opacity: 1 }, { opacity: 0 }], { duration: 900 });
      A(spot, [{ opacity: 1 }, { opacity: 0 }], { duration: 600 });
      A(pool, [{ opacity: 1 }, { opacity: 0 }], { duration: 600 });
    });
    at(6500, () => stage.classList.remove('opening-play')); // 開始畫面淡入（標準字與動畫的字重疊在同一個位置）
    at(7100, finish);
  }

  const skip = e => {
    if (!playing) return;
    if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation(); finish();
  };
  window.addEventListener('keydown', skip, true);
  ov.addEventListener('pointerdown', skip);
  window.playOpening = play;
  // 每位玩家的結算播完、回到開始畫面時，再為下一位播一次
  window.addEventListener('conductor:ending-complete', () => setTimeout(play, 300));
})();
