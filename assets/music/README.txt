分軌音樂放這裡（可選）。沒有音檔時，遊戲會自動用即時合成的音樂。

1. 準備同一首曲子的 5 個分軌，長度一樣、可以無縫循環（建議 8 或 16 小節）：
   drum.mp3  bass.mp3  xylophone.mp3  synth.mp3  voice.mp3
2. （可選）每一軌再做一個「失控版」，長度相同：
   drum_wild.mp3（爆音、亂打）  bass_wild.mp3（拖拍）  xylophone_wild.mp3（打呼）
   synth_wild.mp3（亂獨奏）  voice_wild.mp3（走音）
3. 修改 music.json，bpm 填曲子原本的速度：
   {
     "bpm": 108,
     "files": {
       "drum": "drum.mp3", "drum_wild": "drum_wild.mp3",
       "bass": "bass.mp3", "bass_wild": "bass_wild.mp3",
       "xylophone": "xylophone.mp3", "xylophone_wild": "xylophone_wild.mp3",
       "synth": "synth.mp3", "synth_wild": "synth_wild.mp3",
       "voice": "voice.mp3", "voice_wild": "voice_wild.mp3"
     }
   }
指揮速度會改變播放速度（揮快音樂就快）。注意：分軌音樂只有用「開始遊戲」啟動（本機伺服器）或網址版才會載入，直接雙擊 index.html 時會用合成音樂。
