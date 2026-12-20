// 骨架辨識背景執行緒：MediaPipe 在這裡跑，完全不佔用遊戲畫面的執行緒
// 主程式每收到一張攝影機畫面就傳 ImageBitmap 過來，這裡回傳 33 個骨架點與花費時間
let vision = null, fileset = null, pose = null, kind = null, base = '';

async function load(k) {
  const path = base + 'lib/pose_landmarker_' + k + '.task';
  let lastErr;
  for (const delegate of ['GPU', 'CPU']) {
    try {
      const p = await vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: path, delegate }, runningMode: 'VIDEO', numPoses: 1,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.6,
      });
      return { p, delegate };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'init' || m.type === 'model') {
      if (!vision) {
        base = m.base;
        vision = await import(base + 'lib/vision_bundle.mjs'); // 一般 worker 支援動態 import，且保有 importScripts 給 wasm 載入器用
        fileset = await vision.FilesetResolver.forVisionTasks(base + 'lib/wasm');
      }
      const { p, delegate } = await load(m.model);
      pose?.close?.(); pose = p; kind = m.model;
      self.postMessage({ type: 'ready', model: kind, delegate });
    } else if (m.type === 'frame') {
      if (!pose) { m.bitmap.close(); self.postMessage({ type: 'result', lm: null, ms: 0 }); return; }
      const t0 = performance.now();
      const r = pose.detectForVideo(m.bitmap, m.ts);
      m.bitmap.close();
      const lm = r.landmarks && r.landmarks[0];
      // 只回傳需要的點，減少傳輸
      self.postMessage({ type: 'result', ts: m.ts, ms: performance.now() - t0,
        lm: lm ? lm.map(p => [p.x, p.y, p.visibility ?? 1]) : null });
    }
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e && e.message || e), during: m.type });
  }
};
