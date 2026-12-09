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
  lift:    { type: "triangle", freq: 240, to: 420, dur: 0.09, gain: 0.045 },
  ui:      { type: "square",   freq: 520, to: 660, dur: 0.05, gain: 0.035 },
  error:   { arp: [190, 145], step: 0.055, dur: 0.07, type: "sawtooth", gain: 0.05 },
  tech:    { arp: [440, 554, 659, 880], step: 0.045, dur: 0.08, type: "square", gain: 0.05 },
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
  depart:  "assets/audio/depart.wav",   // 電梯出征／啟動上升
  ui:      "assets/audio/ui.wav",       // UI 按鈕／選單提示音
  lift:    "assets/audio/lift.wav",     // 放下／拿起棋盤金屬門鎖
  close:   "assets/audio/close.wav",    // 關閉彈窗（物理關門鍵音）
  forge:   "assets/audio/forge.wav",    // 鍛造／升級電弧敲擊
  bell:    "assets/audio/bell.wav",     // 首領鐘聲／重大確認
};

const AMBIENCE_FILES = {
  gear:  "assets/audio/ambience_gear.wav",
  neon:  "assets/audio/ambience_neon.wav",
  core:  "assets/audio/ambience_core.wav",
  creek: "assets/audio/ambience_creek.wav",
};

const SFX_STORAGE_KEY = "pixel-dungeon-muted";

const sfx = {
  ctx: null,
  master: null,
  muted: false,
  _last: {},
  _lastAnyAt: 0,
  _pool: {},   // Audio 元素池：同一音效重播不再每次 new Audio（減少 GC 與重複解碼的卡頓）
  _ambience: { key: null, desired: null, channels: {} },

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
    if (!this.muted && this._ambience && this._ambience.desired) {
      this.setAmbience(this._ambience.desired);
    }
  },

  setAmbience(key) {
    const state = this._ambience;
    state.desired = key || null;
    if (typeof Audio !== "function") return;
    if (this.muted || !key || !AMBIENCE_FILES[key]) {
      Object.values(state.channels).forEach(a => {
        try { a.pause(); } catch (_) {}
      });
      state.key = null;
      return;
    }
    if (state.key === key && state.channels[key] && !state.channels[key].paused) return;
    Object.entries(state.channels).forEach(([k, a]) => {
      if (k !== key) {
        try { a.pause(); } catch (_) {}
      }
    });
    let audio = state.channels[key];
    if (!audio) {
      try {
        audio = new Audio(AMBIENCE_FILES[key]);
        audio.loop = true;
        audio.volume = 0.22;
        state.channels[key] = audio;
      } catch (_) {
        return;
      }
    }
    state.key = key;
    try {
      const p = audio.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch (_) {}
  },

  syncAmbience(screenName, scene) {
    if (screenName === "title") {
      this.setAmbience(null);
      return;
    }
    if (screenName === "rest") {
      this.setAmbience("creek");
      return;
    }
    const bgScene = scene || (typeof document !== "undefined" && document.getElementById("bg-lift")
      ? document.getElementById("bg-lift").getAttribute("data-scene")
      : "gear");
    if (bgScene === "neon") this.setAmbience("neon");
    else if (bgScene === "core" || bgScene === "atrium") this.setAmbience("core");
    else this.setAmbience("gear");
  },

  // rate：播放速率倍率（>1 升調、<1 降調）。齊射連鎖時每顆落地音調遞升，連鎖越高音越尖
  play(key, rate) {
    if (this.muted) return;
    const r = (typeof rate === "number" && isFinite(rate) && rate > 0) ? rate : 1;
    // 依鍵與音高倍率分開節流（24ms），防止同幀爆音同時避免高頻連擊升調被吞音
    const throttleKey = r !== 1 ? `${key}:${r.toFixed(2)}` : key;
    const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    if (this._last[throttleKey] && now - this._last[throttleKey] < 24) return;
    this._last[throttleKey] = now;
    this._lastAnyAt = now;

    if (SFX_FILES[key]) {
      try {
        const a = this._getAudio(key);
        a.volume = 0.6;
        if (a.playbackRate != null) a.playbackRate = Math.min(2.5, Math.max(0.5, r));
        a.currentTime = 0;   // 重播池元素時倒帶
        const p = a.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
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

  /**
   * 深淵戒律升降級音效：升階時播半音階三連音＋低頻鼓點，降級／清空時播柔和下行解決和弦。
   */
  playEscalation(depth, isHigher, tierChanged) {
    if (this.muted) return;
    this._lastAnyAt = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || typeof ctx.createOscillator !== "function") return;
    try {
      const now = ctx.currentTime;
      const playStep = (freq, type, start, dur, vol, slideTo) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
        gain.gain.setValueAtTime(vol, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
        osc.connect(gain);
        gain.connect(this.master || ctx.destination);
        osc.start(start);
        osc.stop(start + dur);
      };
      if (isHigher && depth > 0) {
        const baseFreq = 250 + depth * 18;
        playStep(baseFreq, "sawtooth", now, 0.08, 0.065);
        playStep(baseFreq * 1.19, "square", now + 0.055, 0.09, 0.07);
        playStep(baseFreq * 1.414, "sawtooth", now + 0.11, 0.16, 0.085);
        playStep(depth >= 25 ? 68 : 94, "triangle", now, 0.24, 0.12, 42);
        if (tierChanged) {
          playStep(baseFreq * 1.68, "sawtooth", now + 0.17, 0.09, 0.085);
          playStep(baseFreq * 2.0, "square", now + 0.24, 0.2, 0.095);
        }
      } else {
        const playSoothing = (freq, start, dur, vol) => {
          const osc = ctx.createOscillator();
          const sub = ctx.createOscillator();
          const filter = typeof ctx.createBiquadFilter === "function" ? ctx.createBiquadFilter() : null;
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, start);
          sub.type = "sine";
          sub.frequency.setValueAtTime(freq * 0.5, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.linearRampToValueAtTime(vol, start + 0.06);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
          if (filter) {
            filter.type = "lowpass";
            filter.frequency.setValueAtTime(520, start);
            osc.connect(filter);
            sub.connect(filter);
            filter.connect(gain);
          } else {
            osc.connect(gain);
            sub.connect(gain);
          }
          gain.connect(this.master || ctx.destination);
          osc.start(start);
          sub.start(start);
          osc.stop(start + dur + 0.03);
          sub.stop(start + dur + 0.03);
        };
        playSoothing(349.23, now, 0.42, 0.11);
        playSoothing(329.63, now + 0.11, 0.46, 0.11);
        playSoothing(261.63, now + 0.22, 0.56, 0.13);
        playSoothing(196.00, now + 0.32, 0.68, 0.12);
      }
    } catch (e) { /* 忽略音訊合成失敗 */ }
  },

  toggle() {
    this.muted = !this.muted;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(SFX_STORAGE_KEY, this.muted ? "1" : "0");
      }
    } catch (e) { /* 忽略 */ }
    this.renderButton();
    if (this.muted) {
      this.setAmbience(this._ambience ? this._ambience.desired : null);
    } else {
      this.unlock();
      this.play("place");   // 開啟時給個確認音
    }
  },

  renderButton() {
    const btn = (typeof document !== "undefined") ? document.getElementById("sfx-btn") : null;
    if (!btn) return;
    const label = this.muted ? "音效：關（點擊開啟）" : "音效：開（點擊靜音）";
    btn.innerHTML = pxInlineIcon(this.muted ? "speaker_mute" : "speaker");
    btn.setAttribute("title", label);
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", String(this.muted));
    if (btn.classList && btn.classList.toggle) btn.classList.toggle("muted", this.muted);
  },

  _handleGlobalButtonClick(event) {
    if (this.muted || !event || !event.target || typeof event.target.closest !== "function") return;
    const btn = event.target.closest("button, [role='button'], [role='tab']");
    if (!btn || btn.disabled || btn.getAttribute("aria-disabled") === "true") return;
    if (btn.id === "sfx-btn") return;
    const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    if (this._lastAnyAt && now - this._lastAnyAt < 30) return;   // 該按鈕已播過專屬音效，不重複補播
    const id = btn.id || "";
    const isClose = btn.hasAttribute("data-meta-close") ||
      id.endsWith("-close") || id.endsWith("-close-btn") || id.endsWith("-cancel-btn") || id === "confirm-no";
    this.play(isClose ? "close" : "ui");
  },
};

// 首次互動時解鎖音訊（瀏覽器自動播放政策）＋ 全域按鈕點擊音效兜底
(function () {
  if (typeof document === "undefined" || !document.addEventListener) return;
  const unlock = () => { sfx.unlock(); };
  document.addEventListener("pointerdown", unlock, { once: true });
  document.addEventListener("keydown", unlock, { once: true });
  document.addEventListener("click", (event) => sfx._handleGlobalButtonClick(event));
})();
