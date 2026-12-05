"use strict";

/* ============================================================
 * 【音效】Web Audio 即時合成 8-bit 音效（可換成音檔）
 *   SFX_SYNTH：合成參數（type/freq/to/dur/gain；arp 為琶音）
 *   SFX_FILES：填入 { key: "assets/xxx.wav" } 就改用音檔，不用改其它程式
 *   對外：sfx.init() / sfx.unlock() / sfx.play(key) / sfx.toggle() / sfx.muted
 * ============================================================ */
const SFX_SYNTH = {
  place:   { type: "square",   freq: 300, to: 520, dur: 0.07, gain: 0.05 },
  hit:     { type: "square",   freq: 620, to: 180, dur: 0.11, gain: 0.06 },
  crit:    { type: "square",   freq: 900, to: 120, dur: 0.20, gain: 0.07 },
  hurt:    { type: "sawtooth", freq: 220, to: 90,  dur: 0.18, gain: 0.07 },
  block:   { type: "triangle", freq: 520,        dur: 0.12, gain: 0.06 },
  pickup:  { type: "square",   freq: 260, to: 660, dur: 0.16, gain: 0.05 },
  putdown: { type: "square",   freq: 660, to: 220, dur: 0.16, gain: 0.05 },
  round:   { arp: [330, 494], step: 0.05, dur: 0.06, type: "square", gain: 0.045 },
  slay:    { arp: [392, 294, 220, 147], step: 0.06, dur: 0.10, type: "square", gain: 0.06 },
  victory: { arp: [523, 659, 784, 1047], step: 0.09, dur: 0.09, type: "square",   gain: 0.06 },
  defeat:  { arp: [392, 330, 262, 196],  step: 0.14, dur: 0.14, type: "sawtooth", gain: 0.06 },
  thump:   { type: "sawtooth", freq: 95, to: 38, dur: 0.24, gain: 0.1 },   // v1.3.4 低頻重擊（>=40 傷害疊加；無音檔走合成）
  // v1.5.6 融合完成音：明亮上行琶音（C5-E5-G5-C6-E6），高音收尾像火花迸開
  fuse:    { arp: [523, 659, 784, 1047, 1319], step: 0.045, dur: 0.07, type: "square", gain: 0.055 },
};

// 之後要換成音檔：填這裡（例如 hit: "assets/hit.wav"），播放層會自動改用
// 音源包（assets/audio/<key>.wav）：想換別的聲音，直接覆蓋同名檔即可
const SFX_FILES = {
  place:   "assets/audio/place.wav",     // 放卡上棋盤（籌碼落地）
  hit:     "assets/audio/hit.wav",      // 卡命中怪物（8-bit 拳擊）
  crit:    "assets/audio/crit.wav",     // 爆擊（8-bit 爆炸）
  hurt:    "assets/audio/hurt.wav",     // 玩家受傷（8-bit 低鳴）
  block:   "assets/audio/block.wav",    // 護盾格擋（金屬鏗鏘）
  pickup:  "assets/audio/pickup.wav",   // 拿起卡（抽牌）
  putdown: "assets/audio/putdown.wav",  // 收回手牌（收牌扇形）
  round:   "assets/audio/round.wav",    // 新回合（時鐘滴答）
  slay:    "assets/audio/slay.wav",     // 擊殺怪物（骨裂）
  victory: "assets/audio/victory.wav",  // 戰鬥勝利（音樂盒）
  defeat:  "assets/audio/defeat.wav",   // 戰敗（鋼琴落幕）
  start:   "assets/audio/start.wav",    // 進入戰鬥（鋼琴開場）
  inn:     "assets/audio/inn.wav",      // 休息點（音樂盒客棧）
  mystery: "assets/audio/mystery.wav",  // 商店／開卡包（鋼琴懸疑）
};

const SFX_STORAGE_KEY = "pixel-dungeon-muted";

const sfx = {
  ctx: null,
  master: null,
  muted: false,
  _last: {},
  _pool: {},   // Audio 元素池：同一音效重播不再每次 new Audio（減少 GC 與重複解碼的卡頓）

  // 從池裡拿可用的 Audio 元素：播完／暫停中的優先，全在播就擴池（上限 8）
  _getAudio(key) {
    const pool = this._pool[key] || (this._pool[key] = []);
    for (const a of pool) {
      if (a.ended || a.paused) return a;
    }
    if (pool.length < 8) {
      const a = new Audio(SFX_FILES[key]);
      pool.push(a);
      return a;
    }
    return pool[0];   // 池滿：重播第一個（短音效重疊可接受）
  },

  init() {
    try {
      const saved = (typeof localStorage !== "undefined") ? localStorage.getItem(SFX_STORAGE_KEY) : null;
      this.muted = saved === "1";
    } catch (e) {
      this.muted = false;
    }
    this.renderButton();
  },

  // 瀏覽器要求使用者手勢後才能播聲音
  unlock() {
    if (typeof window === "undefined") return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.6;
        this.master.connect(this.ctx.destination);
      } catch (e) {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
  },

  // rate：播放速率倍率（>1 升調、<1 降調）。齊射連鎖時每顆落地音調遞升，連鎖越高音越尖
  play(key, rate) {
    if (this.muted) return;
    // 同一個音效 30ms 內不重複，避免多段命中時爆音
    const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    if (this._last[key] && now - this._last[key] < 30) return;
    this._last[key] = now;

    const r = (typeof rate === "number" && isFinite(rate) && rate > 0) ? rate : 1;
    if (SFX_FILES[key]) {
      try {
        const a = this._getAudio(key);
        a.volume = 0.6;
        if (a.playbackRate != null) a.playbackRate = Math.min(2.5, Math.max(0.5, r));
        a.currentTime = 0;   // 重播池元素時倒帶
        a.play();
      } catch (e) { /* 忽略播放失敗 */ }
      return;
    }
    const def = SFX_SYNTH[key];
    if (!def || !this.ctx) return;
    try { this._synth(def, r); } catch (e) { /* 忽略合成失敗 */ }
  },

  _synth(def, rate) {
    const t0 = this.ctx.currentTime;
    if (def.arp) {
      def.arp.forEach((f, i) => this._tone(f * (rate || 1), null, def.dur, def.gain, def.type, t0 + i * def.step));
      return;
    }
    this._tone(def.freq * (rate || 1), def.to ? def.to * (rate || 1) : null, def.dur, def.gain, def.type, t0);
  },

  _tone(freq, to, dur, gain, type, start) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  },

  toggle() {
    this.muted = !this.muted;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(SFX_STORAGE_KEY, this.muted ? "1" : "0");
      }
    } catch (e) { /* 忽略 */ }
    this.renderButton();
    if (!this.muted) {
      this.unlock();
      this.play("place");   // 開啟時給個確認音
    }
  },

  renderButton() {
    const btn = (typeof document !== "undefined") ? document.getElementById("sfx-btn") : null;
    if (!btn) return;
    btn.textContent = this.muted ? "🔇" : "🔊";
    btn.setAttribute("title", this.muted ? "音效：關（點擊開啟）" : "音效：開（點擊靜音）");
    if (btn.classList && btn.classList.toggle) btn.classList.toggle("muted", this.muted);
  },
};

// 首次互動時解鎖音訊（瀏覽器自動播放政策）
(function () {
  if (typeof document === "undefined" || !document.addEventListener) return;
  const unlock = () => { sfx.unlock(); };
  document.addEventListener("pointerdown", unlock, { once: true });
  document.addEventListener("keydown", unlock, { once: true });
})();
