// ------------------------------------------------------------
//  開場動畫（約 6 秒，任意鍵或點擊可跳過）
//  標題字失控亂飛 → 指揮棒揮進來點兩下 → 字瞬間歸位 → 星星、音符、英文字出現
//  → 一道光掃過 → 標題縮到開始畫面的位置，接上「舉手開啟音樂會」
// ------------------------------------------------------------
(() => {
  const stage = document.getElementById('stage'), ov = document.getElementById('opening');
  if (!stage || !ov) return;
  const wrap = ov.querySelector('.op-wrap'), svg = ov.querySelector('.op-logo');
  const $$ = s => [...svg.querySelectorAll(s)];
  const chars = $$('.op-ch'), baton = svg.querySelector('.op-baton'), stars = $$('.op-star'),
    note = svg.querySelector('.op-note'), letters = $$('.op-l'), ring = svg.querySelector('.op-ring'),
    sheen = svg.querySelector('.op-sheen-bar'), glow = ov.querySelector('.op-glow'), bg = ov.querySelector('.op-bg');
  const sfx = k => window.__sfx?.(k);
  const rnd = (a, b) => a + Math.random() * (b - a);
  let anims = [], timers = [], playing = false;
  const A = (el, kf, opt) => { const a = el.animate(kf, { fill: 'forwards', ...opt }); anims.push(a); return a; };
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));

  function finish() {
    if (!playing) return;
    playing = false; window.openingPlaying = false;
    timers.forEach(clearTimeout); timers = [];
    stage.classList.remove('opening-play');
    ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards' }).onfinish = () => {
      ov.hidden = true; anims.forEach(a => a.cancel()); anims = [];
    };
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

    // 標題最後要落在開始畫面標準字的位置：wrap 直接用那個位置與大小，開始時再放大移到正中央
    const sr = stage.getBoundingClientRect(), tr = document.querySelector('.recruit-ui .brand-logo').getBoundingClientRect();
    Object.assign(wrap.style, { left: (tr.left - sr.left) + 'px', top: (tr.top - sr.top) + 'px', width: tr.width + 'px', height: tr.height + 'px' });
    const S = Math.min(sr.width * 0.74 / tr.width, sr.height * 0.42 / tr.height);
    const dx = sr.width / 2 - (tr.left - sr.left + tr.width / 2), dy = sr.height * 0.47 - (tr.top - sr.top + tr.height / 2);
    const big = `translate(${dx}px, ${dy}px) scale(${S})`;
    wrap.style.transform = big;

    // 初始狀態：全部藏起來
    for (const el of [baton, note, ...stars, ...letters, ...chars]) el.style.opacity = 0;
    A(bg, [{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
    A(glow, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.5)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 1100, easing: 'ease-out' });

    // 1) 字從四面八方亂飛進來（失控）
    const messy = chars.map((_, i) => ({ x: rnd(-120, 120), y: (i % 2 ? -1 : 1) * rnd(50, 140), r: (i % 2 ? 1 : -1) * rnd(14, 38), s: rnd(.8, 1.18) }));
    const entry = [], jitter = [];
    chars.forEach((el, i) => at(300 + i * 140, () => {
      const m = messy[i], ang = rnd(0, Math.PI * 2);
      const from = `translate(${Math.cos(ang) * 900}px, ${Math.sin(ang) * 600}px) rotate(${rnd(-160, 160)}deg) scale(.3)`;
      const to = `translate(${m.x}px, ${m.y}px) rotate(${m.r}deg) scale(${m.s})`;
      el.style.opacity = 1;
      entry[i] = A(el, [{ transform: from, opacity: 0 }, { transform: to, opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1.2)' });
      sfx('opChaos');
      entry[i].onfinish = () => { // 落地後繼續亂抖
        if (!playing) return;
        jitter[i] = A(el, [{ transform: 'translate(0,0) rotate(0)' }, { transform: `translate(${rnd(-24, 24)}px, ${rnd(-24, 24)}px) rotate(${rnd(-11, 11)}deg)` }],
          { duration: rnd(110, 190), iterations: Infinity, direction: 'alternate', composite: 'add', fill: 'none' });
      };
    }));
    at(1350, () => sfx('opChaos')); at(1650, () => sfx('opChaos'));

    // 2) 指揮棒揮進來，點兩下
    at(1700, () => {
      baton.style.opacity = 1; sfx('opSwish');
      A(baton, [{ transform: 'translate(520px,-260px) rotate(28deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: 'cubic-bezier(.2,.9,.3,1)' });
    });
    const tap = () => { sfx('opTap'); A(baton, [{ transform: 'rotate(0)' }, { transform: 'rotate(3.5deg)' }, { transform: 'rotate(0)' }], { duration: 200, easing: 'ease-out', composite: 'add' }); };
    at(2300, tap); at(2580, tap);

    // 3) 第三下：全部歸位
    at(2860, () => {
      tap(); sfx('opChord');
      A(ring, [{ opacity: .95, r: 6, strokeWidth: 14 }, { opacity: 0, r: 230, strokeWidth: 2 }], { duration: 700, easing: 'ease-out' });
      chars.forEach((el, i) => {
        jitter[i]?.cancel(); entry[i]?.cancel();
        const m = messy[i];
        A(el, [{ transform: `translate(${m.x}px, ${m.y}px) rotate(${m.r}deg) scale(${m.s})`, opacity: 1 }, { transform: 'none', opacity: 1 }],
          { duration: 560, delay: i * 25, easing: 'cubic-bezier(.34,1.6,.5,1)' });
      });
      A(glow, [{ filter: 'brightness(1)' }, { filter: 'brightness(1.8)' }, { filter: 'brightness(1)' }], { duration: 700, composite: 'replace', fill: 'none' });
    });
    stars.forEach((el, i) => at(3100 + i * 160, () => {
      el.style.opacity = 1; sfx('opTwinkle');
      A(el, [{ transform: 'scale(0) rotate(-120deg)' }, { transform: 'scale(1.45) rotate(15deg)', offset: .65 }, { transform: 'none' }], { duration: 520, easing: 'ease-out' });
    }));
    at(3350, () => {
      note.style.opacity = 1;
      A(note, [{ transform: 'translateY(-60px) rotate(-25deg)', opacity: 0 }, { transform: 'translateY(8px) rotate(8deg)', opacity: 1, offset: .6 }, { transform: 'none', opacity: 1 }], { duration: 560, easing: 'ease-out' });
    });

    // 4) 英文一個字一個字浮上來
    at(3500, () => sfx('opShimmer'));
    letters.forEach((el, i) => at(3500 + i * 38, () => {
      el.style.opacity = 1;
      A(el, [{ transform: 'translateY(36px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }));

    // 5) 一道光掃過標題
    at(4250, () => A(sheen, [{ transform: 'translateX(-700px) skewX(-20deg)' }, { transform: 'translateX(2600px) skewX(-20deg)' }], { duration: 850, easing: 'ease-in-out' }));

    // 6) 標題縮到開始畫面的位置，開始畫面接手
    at(5200, () => {
      A(wrap, [{ transform: big }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.6,0,.2,1)' });
      A(bg, [{ opacity: 1 }, { opacity: 0 }], { duration: 900 });
      A(glow, [{ opacity: 1 }, { opacity: 0 }], { duration: 700 });
    });
    at(5900, () => stage.classList.remove('opening-play')); // 開始畫面淡入（標準字與動畫的字重疊在同一個位置）
    at(6500, finish);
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
