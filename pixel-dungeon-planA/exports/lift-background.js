/*
 * 巨塔電梯背景：原版的分層視差、換檔、到站／離站與玻璃光效。
 * 搭配 #bg-lift 的原版 HTML 結構及 lift-background.css；載入後自動開始。
 * 在腳本載入後可呼叫：LiftBackground.update({ floor: 4, cycle: 1, screen: "map" });
 * 這是獨立版，不要與原遊戲的 map.js 同時驅動同一個背景。
 */
(function () {
  "use strict";

  // 背景電梯：巨塔內部窗景（依輪次／樓層換主題；速度由 liftDrive 平滑換檔，換速不跳格）
  let liftLast = { scene: null, tone: null, stopped: null, floor: null };
  let liftShiftTimer = null;
  let liftDepartTimer = null;
  let liftBrakeTimer = null;
  let liftPulseTimer = null;

  // 1-3 齒輪鐘樓豎井、4-6 霓虹煉金導管、7-9 懸燈回廊中庭、10 層與 BOSS 熔爐動力核心
  function liftSceneFor(floor, boss) {
    if (boss || floor >= 10) return "core";
    if (floor >= 7) return "atrium";
    if (floor >= 4) return "neon";
    return "gear";
  }

  function setLiftPace(pace) {
    if (!Object.prototype.hasOwnProperty.call(LIFT_PACE_FALLBACK, pace)) return;
    const bg = document.getElementById("bg-lift");
    if (!bg || !bg.setAttribute) return;
    bg.setAttribute("data-pace", pace);
    liftDriveStart();
    if (liftDrive) liftDrive.target = liftReadPace(bg);
  }

  function settleLiftPace(boss = false) {
    setLiftPace(boss ? "boss" : "cruise");
  }

  // 系統「減少動態」只在啟動時量一次：liftDriveFrame 每幀都會問，
  // 若每幀重建 MediaQueryList（prefers-reduced-motion）會白白多出配置成本
  let liftReducedMotionCache = null;

  function liftPrefersReducedMotion() {
    if (liftReducedMotionCache !== null) return liftReducedMotionCache;
    liftReducedMotionCache = !!(typeof window !== "undefined" && window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    return liftReducedMotionCache;
  }

  let liftPaused = false;

  function liftMotionEnabled() {
    return !liftPaused && !liftPrefersReducedMotion();
  }

  function setLiftPaused(paused) {
    liftPaused = Boolean(paused);
    const bg = document.getElementById("bg-lift");
    if (bg) bg.classList.toggle("is-paused", liftPaused);
    if (liftPaused) liftDriveStop();
    else liftDriveStart();
  }

  /* ------------------------------------------------------------
   * 視差驅動：CSS 的 --pace 只是速度倍率，實際位移在這裡累積。
   * 換檔時速度平滑逼近目標，因此「低速巡航 → 推進衝刺 → 到站煞車 → 平穩巡航」
   * 不會像切換 animation-duration 那樣跳格。
   * ------------------------------------------------------------ */
  const LIFT_TILE_FALLBACK = { tower: 480, far: 400, mid: 640, near: 360, dust: 200 };
  const LIFT_BASE_SPEED = { tower: 15, far: 34, mid: 88, near: 168, dust: 50 };
  const LIFT_PACE_FALLBACK = { map: .55, cruise: 1, boost: 4.6, boss: 1.5 };
  let liftDrive = null;
  let liftDriveRaf = 0;

  function liftReadPace(bg) {
    if (bg && typeof getComputedStyle === "function") {
      try {
        const v = parseFloat(getComputedStyle(bg).getPropertyValue("--pace"));
        if (Number.isFinite(v) && v > 0) return v;
      } catch (err) { /* 測試沙箱：退回查表 */ }
    }
    const pace = bg && bg.getAttribute ? bg.getAttribute("data-pace") : "";
    const fallback = LIFT_PACE_FALLBACK[pace];
    return typeof fallback === "number" ? fallback : 1;
  }

  function liftReadTile(el, key) {
    if (el && typeof getComputedStyle === "function") {
      try {
        const v = parseFloat(getComputedStyle(el).getPropertyValue("--tile"));
        if (Number.isFinite(v) && v > 0) return v;
      } catch (err) { /* 測試沙箱：退回預設圖磚高度 */ }
    }
    return LIFT_TILE_FALLBACK[key] || 640;
  }

  function liftDriveStop() {
    if (liftDriveRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(liftDriveRaf);
    liftDriveRaf = 0;
    liftDrive = null;
  }

  function liftDriveFrame(now) {
    const d = liftDrive;
    if (!d || !d.bg) return;
    if (!liftMotionEnabled()) { liftDriveStop(); return; }
    if (!d.last) d.last = now;
    const dt = Math.min(Math.max((now - d.last) / 1000, 0), .05);
    d.last = now;
    let target = d.target;
    if (d.brakeT > 0) {
      d.brakeT -= dt;
      target = .12;
    } else if (d.rampT > 0) {
      // 節點進場停留：目標速度由 boost 一路往上爬（二次曲線＝越接近閘門升得越快）
      d.rampT = Math.max(0, d.rampT - dt);
      const p = d.rampSpan > 0 ? 1 - d.rampT / d.rampSpan : 1;
      target = d.rampFrom + (d.rampTo - d.rampFrom) * p * p;
      if (d.rampT <= 0) d.target = d.rampTo;   // 停在峰值，交給到站煞車收速
    }
    d.cur += (target - d.cur) * Math.min(1, dt * 3.6);
    const k = Math.max(0, d.cur);
    d.layers.forEach(layer => {
      layer.off = (layer.off + LIFT_BASE_SPEED[layer.key] * k * dt) % layer.tile;
      // v1.7.23：位移走 transform（瀏覽器自動提升合成層），不再每幀改 background-position
      // 觸發大面積重繪；圖層上下各留 700px、位移只在 0~tile 環繞，圖磚重複所以接回時無縫。
      layer.el.style.transform = "translate3d(0," + Math.round(layer.off) + "px,0)";
    });
    liftDriveRaf = requestAnimationFrame(liftDriveFrame);
  }

  function liftDriveStart() {
    if (liftDrive || !liftMotionEnabled()) return;
    if (typeof requestAnimationFrame !== "function") return;
    const bg = document.getElementById("bg-lift");
    if (!bg || typeof bg.querySelector !== "function") return;
    const layers = [];
    Object.keys(LIFT_TILE_FALLBACK).forEach(key => {
      const el = bg.querySelector(".lift-" + key);
      if (el && el.style) layers.push({ key: key, el: el, off: 0, tile: liftReadTile(el, key) });
    });
    if (!layers.length) return;
    liftDrive = { bg: bg, layers: layers, cur: 1, target: liftReadPace(bg), last: 0, brakeT: 0 };
    liftDriveRaf = requestAnimationFrame(liftDriveFrame);
  }

  // 到站微煞車：速度短暫掉到 0.12 倍再平滑回升（與 CSS .brake 的車廂回彈一起播）
  function liftDriveBrake(ms) {
    liftDriveStart();
    if (!liftDrive) return;
    liftDrive.brakeT = Math.max(120, ms || 480) / 1000;
  }

  function playLiftPulse(kind) {
    const bg = document.getElementById("bg-lift");
    if (!bg || !bg.setAttribute || !liftMotionEnabled() || typeof setTimeout !== "function") return;
    bg.setAttribute("data-pulse", kind);
    if (liftPulseTimer) clearTimeout(liftPulseTimer);
    liftPulseTimer = setTimeout(() => {
      const el = document.getElementById("bg-lift");
      if (el && el.removeAttribute) el.removeAttribute("data-pulse");
      liftPulseTimer = null;
    }, 220);
  }

  function playLiftBrake() {
    const bg = document.getElementById("bg-lift");
    if (!bg || !bg.classList || !liftMotionEnabled() || typeof setTimeout !== "function") return;
    bg.classList.remove("brake");
    void bg.offsetWidth;
    bg.classList.add("brake");
    if (liftBrakeTimer) clearTimeout(liftBrakeTimer);
    liftBrakeTimer = setTimeout(() => {
      const el = document.getElementById("bg-lift");
      if (el && el.classList) el.classList.remove("brake");
      liftBrakeTimer = null;
    }, 900);
  }

  function beginLiftTravel(boss = false) {
    setLiftPace(boss ? "boss" : "boost");
  }

  // 戰鬥／精英／Boss：停留期間電梯持續加速（二次曲線），雙閘閉合前達到峰值
  const LIFT_LAUNCH_PEAK = 8;

  function beginLiftLaunch(ms) {
    if (!liftMotionEnabled()) return;
    liftDriveStart();
    if (!liftDrive) return;
    const span = Math.max(200, ms || 1500) / 1000;
    liftDrive.rampSpan = span;
    liftDrive.rampT = span;
    liftDrive.rampFrom = liftDrive.target;
    liftDrive.rampTo = Math.max(liftDrive.rampFrom, LIFT_LAUNCH_PEAK);
  }

  // 換樓層的那一下：一道光掠過窗外
  function playLiftPass() {
    const bg = document.getElementById("bg-lift");
    if (!bg || !bg.classList || typeof bg.classList.add !== "function" || !liftMotionEnabled()) return;
    if (typeof setTimeout !== "function") return;
    bg.classList.add("shift");
    if (liftShiftTimer) clearTimeout(liftShiftTimer);
    liftShiftTimer = setTimeout(() => {
      const el = document.getElementById("bg-lift");
      if (el && el.classList && typeof el.classList.remove === "function") el.classList.remove("shift");
      liftShiftTimer = null;
    }, 720);
  }

  // 離站的那一下：車廂先往下沉再回正
  function playLiftDepart() {
    const bg = document.getElementById("bg-lift");
    const sc = bg && bg.querySelector ? bg.querySelector(".lift-scroll") : null;
    if (!sc || !sc.classList || typeof sc.classList.add !== "function" || !liftMotionEnabled()) return;
    if (typeof setTimeout !== "function") return;
    sc.classList.add("depart");
    if (liftDepartTimer) clearTimeout(liftDepartTimer);
    liftDepartTimer = setTimeout(() => {
      const el = document.querySelector ? document.querySelector("#bg-lift .lift-scroll") : null;
      if (el && el.classList && typeof el.classList.remove === "function") el.classList.remove("depart");
      liftDepartTimer = null;
    }, 620);
  }

  function updateLiftScene({ floor = 1, cycle = 1, screen = "map", boss = false } = {}) {
    const bg = document.getElementById("bg-lift");
    if (!bg) return;
    floor = Number.isFinite(floor) ? Math.max(1, Math.floor(floor)) : 1;
    const scene = liftSceneFor(floor, boss);
    const tone = Number.isFinite(cycle) ? Math.max(1, Math.min(3, Math.floor(cycle))) : 1;
    const stopped = screen === "battle";
    const arrived = liftLast.floor !== null && liftLast.floor !== floor;
    const leavingStation = liftLast.stopped === true && !stopped;
    const firstStop = stopped && liftLast.stopped !== true;
    bg.setAttribute("data-scene", scene);
    bg.setAttribute("data-tone", String(tone));
    bg.classList.toggle("stopped", stopped);
    setLiftPace(screen === "map" ? "map" :
      (boss && stopped ? "boss" : (arrived && stopped ? "boost" : "cruise")));
    if (stopped) {
      // 進站就不要再播起步動畫
      const sc = bg.querySelector ? bg.querySelector(".lift-scroll") : null;
      if (sc && sc.classList) sc.classList.remove("depart");
    }
    if (arrived) playLiftPass();
    // 切場到站：煞車回彈（每輪第一次進戰鬥，不論樓層是否變動都要頓一下）
    if (firstStop) {
      playLiftBrake();
      liftDriveBrake(520);
      if (boss) playLiftPulse("boss");
    }
    if (leavingStation) playLiftDepart();
    liftLast = { scene, tone, stopped, floor };
  }

  window.LiftBackground = Object.freeze({
    update: updateLiftScene,
    setPace: setLiftPace,
    travel: beginLiftTravel,
    launch: beginLiftLaunch,
    settle: settleLiftPace,
    pulse: playLiftPulse,
    pause: () => setLiftPaused(true),
    resume: () => setLiftPaused(false),
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", liftDriveStart, { once: true });
  } else {
    liftDriveStart();
  }
})();
