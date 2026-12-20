# 失控的指揮家（The Runaway Conductor）

用雙手指揮五隻失控的小精靈樂團。網頁版原型：攝影機骨架追蹤（MediaPipe Pose）＋ Web Audio 即時合成。

- 線上玩：開啟 GitHub Pages 連結，按「開啟攝影機開始」並允許攝影機
- 離線玩：下載後雙擊 `Start-Windows.bat`（Windows）或 `Start-Mac.command`（Mac）
- 鍵盤測試：空白鍵＝指揮，1～5＝五種糾正手勢，Enter＝開始，D＝除錯資訊

## 2026-12 版：完整體驗介面

- `index.html`：組員做的完整展演介面（開場、兩段教學、70 秒演奏、謝幕、今日排行榜）
- `engine.js`：攝影機骨架判定、即時合成音樂、手繪角色圖，透過介面提供的 API 驅動流程
- `v1.html`：舊版單頁遊戲（保留備用）
- 開始畫面可選「開啟攝影機」或「鍵盤測試」（Enter 開始、Space 指揮、1–5 糾正，5 要按住 3 秒）
- 遊戲中按 D 顯示判定數值、按 C 隱藏／顯示右下角攝影機小畫面
