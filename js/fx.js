"use strict";

/* ============================================================
 * 【戰鬥特效與轉場層（fx.js）】
 *   1. 主題色與基礎座標輔助（衝擊波、光束）
 *   2. 能量球齊射、閃電、血滴與錯誤抖動
 *   3. 牌組畫面特效（熔合光環、勝利彩帶）
 *   4. 雙閘／電梯／CRT 畫面轉場（pixelTransition）
 *   5. 回合／戰鬥開始／Boss 橫幅與連鎖計數
 *   6. 打擊感（火花、受擊白閃、震動、頓幀、受擊分級）
 *   7. 合成層生命週期、棋盤漂浮提示與特效清場
 * ============================================================ */
// 各機制卡的主題色（rgb 片段）
const FX_COLORS = {
  berserk: "214,37,61",     // 狂暴：紅
  boost: "47,136,196",      // 增幅：藍
  chain: "47,136,196",      // 連鎖：藍
  peak: "47,136,196",       // 頂尖：藍
  corrode: "214,37,61",     // 侵蝕：暗紅
  rowboost: "47,136,196",  // 戰列強化：藍
  colossus: "214,37,61",   // 巨像：紅
  bolt: "47,136,196",      // 雷擊：淡藍
  sacrifice: "214,37,61",   // 獻祭：血紅
  parity: "214,37,61",     // 奇偶共鳴：紅
  crosshair: "47,136,196",  // 十字狙擊：藍
  lone_wolf: "47,136,196",  // 孤狼：藍
  devourer: "214,37,61",    // 吞噬者：暗紅
  overclock: "214,37,61",   // 過載：紅
  altar: "47,136,196",      // 聖光祭壇：藍
  railgun: "47,136,196",    // 軌道砲：藍
  synergy_bridge: "47,136,196", // 雙生連結：藍
  cornerstone: "255,194,204", // 角岩王座：金（v1.3.0 幾何卡）
  fullhouse: "47,136,196",  // 滿員戰鼓：藍
  diagonal: "47,136,196",   // 斜光稜鏡：藍
};

function fxText(text) {
  return typeof I18N !== "undefined" && I18N ? I18N.t(text) : text;
}

function fxColor(mech) {
  return FX_COLORS[mech] || "214,37,61";
}

function fxBoard() {
  return document.getElementById("board");
}

// 元素中心點（棋盤格子是 #board 的子元素，offsetLeft/Top 即棋盤內座標）
function fxCenter(el) {
  const w = (el && el.offsetWidth) || 40;
  const h = (el && el.offsetHeight) || 40;
  return { x: (el.offsetLeft || 0) + w / 2, y: (el.offsetTop || 0) + h / 2 };
}

// 方形的像素衝擊波（從機制卡中心往外擴散）
function shockwave(el, mech, size) {
  const host = fxBoard();
  if (!host || !host.appendChild || !el) return;
  const c = fxCenter(el);
  const rgb = fxColor(mech);
  const wave = document.createElement("div");
  wave.className = "fx-wave";
  wave.style.left = c.x + "px";
  wave.style.top = c.y + "px";
  wave.style.setProperty("--wave-color", `rgba(${rgb},.9)`);
  wave.style.setProperty("--wave-fill", `rgba(${rgb},.16)`);
  wave.style.setProperty("--wave-size", (size || 170) + "px");
  host.appendChild(wave);
  fxAnimLayer(wave, 520);
  setTimeout(() => { if (wave.remove) wave.remove(); }, 520);
}

// 貫穿光束：橫向（整列）／縱向（整行）
// 位置取格子中心（+0.5 格），以前貼在格線上一整條會偏半格
function beam(r, c, dir, mech) {
  const host = fxBoard();
  if (!host || !host.appendChild) return;
  const b = document.createElement("div");
  b.className = dir === "col" ? "fx-beam-v" : "fx-beam-h";
  b.style.setProperty("--beam-color", `rgba(${fxColor(mech)},.9)`);
  if (dir === "col") {
    b.style.left = ((c + 0.5) * 100 / CONFIG.gridSize) + "%";
  } else {
    b.style.top = ((r + 0.5) * 100 / CONFIG.gridSize) + "%";
  }
  host.appendChild(b);
  setTimeout(() => { if (b.remove) b.remove(); }, 560);
}

/* ============================================================
 * 【能量球齊射】多顆球同時出發、依序落地
 *   shots: [{ el, label, large }]
 *   opts:  { duration, stagger, speed, onLand(i) }
 *   回傳 Promise：最後一顆落地後 resolve
 *   舊版是一顆一顆 await（每顆 300ms），六張卡就要 2.6 秒 → 現在並行、錯開 55ms
 * ============================================================ */
function orbBarrage(shots, targetEl, opts) {
  const o = opts || {};
  // 保留原始索引（v1.4.2 時序硬化）：無效格子（el 不存在／已被重建）直接跳過，
  // 但 onLand 回呼拿到的還是呼叫端陣列的原始 index——跳過格不會讓後面的傷害標籤錯位
  const list = (shots || [])
    .map((shot, idx) => ({ shot, idx }))
    .filter(x => x.shot && x.shot.el && typeof x.shot.el.getBoundingClientRect === "function");
  if (!list.length || !targetEl || typeof targetEl.getBoundingClientRect !== "function") {
    return Promise.resolve(0);
  }
  if (!document.body || !document.body.appendChild) return Promise.resolve(0);
  const tb = targetEl.getBoundingClientRect();
  if (!tb || (!tb.width && !tb.height)) return Promise.resolve(0);

  const speed = o.speed == null ? 1 : o.speed;
  const dur = Math.max(1, Math.round((o.duration || 300) * speed));
  const gap = Math.max(0, Math.round((o.stagger == null ? 55 : o.stagger) * speed));
  const ex = tb.left + tb.width / 2, ey = tb.top + tb.height / 2;

  // v1.7.23：先一次讀完所有起點 rect（純讀 pass），再統一建節點／寫 style（純寫 pass）——
  //   原本「讀 rect → appendChild → 寫 style」交替，每顆光球都會觸發一次強制重排（一波最多 25 次）。
  const marks = [];
  list.forEach((x, i) => {
    const a = x.shot.el.getBoundingClientRect();
    if (!a || (!a.width && !a.height)) return;
    marks.push({ shot: x.shot, idx: x.idx, slot: i, sx: a.left + a.width / 2, sy: a.top + a.height / 2 });
  });

  return new Promise(resolve => {
    let pending = 0, landed = 0, done = false;
    const finish = () => { if (done) return; done = true; resolve(landed); };
    marks.forEach(m => {
      const s = m.shot;
      const sx = m.sx, sy = m.sy;
      const orb = document.createElement("div");
      orb.className = "energy-orb" + (s.large ? " large" : "");
      if (s.label != null) {
        const num = document.createElement("span");
        num.className = "orb-num";
        num.textContent = (typeof formatBoardNumber === "function" && typeof s.label === "number")
          ? formatBoardNumber(s.label)
          : s.label;
        orb.appendChild(num);
      }
      orb.style.left = sx + "px";
      orb.style.top = sy + "px";
      orb.style.transitionDuration = dur + "ms, " + dur + "ms";
      document.body.appendChild(orb);
      pending++;
      const startAt = 8 + m.slot * gap;
      setTimeout(() => {
        orb.style.transform = `translate(calc(-50% + ${ex - sx}px), calc(-50% + ${ey - sy}px)) scale(1.6)`;
        orb.style.opacity = "0.15";
      }, startAt);
      setTimeout(() => {
        if (orb.remove) orb.remove();
        landed++;
        pending--;
        if (o.onLand) { try { o.onLand(m.idx); } catch (e) { /* 特效不影響結算 */ } }
        if (pending <= 0) finish();
      }, startAt + dur);
    });
    if (pending === 0) finish();
    // 保險：計時器被瀏覽器節流時也要收尾，不能卡住結算
    setTimeout(finish, 40 + marks.length * gap + dur + 500);
  });
}

// 命中爆點：怪物頭像上炸開一圈像素方框（齊射只在最後一顆或大顆時觸發）
function fxImpact(el, mech) {
  if (!el || !document.body || !document.body.appendChild) return;
  if (typeof el.getBoundingClientRect !== "function") return;
  const a = el.getBoundingClientRect();
  if (!a || (!a.width && !a.height)) return;
  const ring = document.createElement("div");
  ring.className = "fx-impact";
  ring.style.left = (a.left + a.width / 2) + "px";
  ring.style.top = (a.top + a.height / 2) + "px";
  ring.style.setProperty("--hit-color", `rgba(${fxColor(mech || "berserk")},.9)`);
  document.body.appendChild(ring);
  fxAnimLayer(ring, 340);
  setTimeout(() => { if (ring.remove) ring.remove(); }, 340);
}

// 白屏閃爍（雷擊那類瞬發傷害）
function screenFlash() {
  if (!document.body || !document.body.appendChild) return;
  const f = document.createElement("div");
  f.className = "fx-flash";
  document.body.appendChild(f);
  setTimeout(() => { if (f.remove) f.remove(); }, 320);
}

// 鋸齒狀閃電：從棋盤格打到怪物頭像
function lightningStrike(fromEl, toEl, mech) {
  if (!fromEl || !toEl || !document.body || !document.body.appendChild) return;
  if (!fromEl.getBoundingClientRect || !toEl.getBoundingClientRect) return;
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  if (!a || !b || (!a.width && !b.width)) return;
  const x1 = a.left + a.width / 2, y1 = a.top + a.height / 2;
  const x2 = b.left + b.width / 2, y2 = b.top + b.height / 2;
  const seg = 6;
  let d = `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  for (let i = 1; i <= seg; i++) {
    const t = i / seg;
    const jx = i === seg ? 0 : (Math.random() - 0.5) * 38;
    const jy = i === seg ? 0 : (Math.random() - 0.5) * 22;
    d += ` L ${(x1 + (x2 - x1) * t + jx).toFixed(1)} ${(y1 + (y2 - y1) * t + jy).toFixed(1)}`;
  }
  const w = (typeof window !== "undefined" && window.innerWidth) || 1280;
  const h = (typeof window !== "undefined" && window.innerHeight) || 900;
  const rgb = fxColor(mech || "bolt");
  const wrap = document.createElement("div");
  wrap.className = "fx-lightning";
  wrap.innerHTML =
    `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">` +
    `<path d="${d}" stroke="rgba(${rgb},.85)" stroke-width="7" fill="none"/>` +
    `<path d="${d}" stroke="#ffffff" stroke-width="2" fill="none"/></svg>`;
  document.body.appendChild(wrap);
  screenFlash();
  setTimeout(() => { if (wrap.remove) wrap.remove(); }, 380);
}

// 吸血：怪物頭像飛回玩家頭像的血色光點
function bloodOrbs(fromEl, toEl, count) {
  if (!fromEl || !toEl || !document.body || !document.body.appendChild) return;
  if (!fromEl.getBoundingClientRect || !toEl.getBoundingClientRect) return;
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  if (!a || !b) return;
  const n = count || 4;
  const sx = a.left + a.width / 2, sy = a.top + a.height / 2;
  const tx = b.left + b.width / 2, ty = b.top + b.height / 2;
  for (let i = 0; i < n; i++) {
    const orb = document.createElement("div");
    orb.className = "blood-orb";
    orb.style.left = sx + "px";
    orb.style.top = sy + "px";
    orb.style.transition = "transform .46s ease-out, opacity .3s linear";
    document.body.appendChild(orb);
    const dx = tx - sx + (Math.random() - 0.5) * 46;
    const dy = ty - sy + (Math.random() - 0.5) * 34;
    setTimeout(() => {
      orb.style.transform = `translate(${(dx * 0.5).toFixed(1)}px, ${(dy * 0.3 - 28).toFixed(1)}px) scale(1.15)`;
    }, 10 + i * 20);
    setTimeout(() => {
      orb.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(.65)`;
      orb.style.opacity = "0";
    }, 150 + i * 30);
    setTimeout(() => { if (orb.remove) orb.remove(); }, 760);
  }
}

// 怪物被擊破：頭像位置炸出一圈像素碎片（掛 body、fixed，不受棋盤傾角影響）
function monsterDeathPixels(el, count) {
  if (!el || !document.body || !document.body.appendChild) return;
  if (typeof el.getBoundingClientRect !== "function") return;
  const a = el.getBoundingClientRect();
  if (!a || (!a.width && !a.height)) return;   // 舞台沒顯示（出牌鏡頭）就不噴碎片
  const n = count || 18;
  const colors = ["#d6253d", "#e0364f", "#0b4375", "#2f88c4", "#7db8e0", "#8fb6d6"];
  const cx = a.left + a.width / 2, cy = a.top + a.height / 2;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("div");
    p.className = "death-px";
    const sz = 4 + rand(5);
    p.style.width = sz + "px";
    p.style.height = sz + "px";
    p.style.background = colors[rand(colors.length)];
    p.style.left = cx + "px";
    p.style.top = cy + "px";
    p.style.opacity = "1";
    document.body.appendChild(p);
    const dx = (Math.random() - 0.5) * 150;
    const dy = -20 - Math.random() * 80;
    setTimeout(() => {
      p.style.transform = "translate(calc(-50% + " + dx.toFixed(0) + "px), calc(-50% + " +
        (dy + 60).toFixed(0) + "px)) rotate(" + (Math.random() * 180 - 90).toFixed(0) + "deg) scale(.6)";
      p.style.opacity = "0";
    }, 20 + Math.random() * 80);
    setTimeout(() => { if (p.remove) p.remove(); }, 900);
  }
}

// 放置失敗的紅色抖動
function errorShake(el) {
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("error");
  if (!el || !el.classList) return;
  el.classList.remove("shake-error");
  void el.offsetWidth;
  el.classList.add("shake-error");
  setTimeout(() => { if (el.classList) el.classList.remove("shake-error"); }, 460);
}

// 浮動數字的量級分級（v1.3.4 依規格調整）：<15 普通（白字）／15~49 重擊（金黃）／>=50 核爆（亮紅＋!!）
function damageTier(text) {
  const n = Math.abs(parseFloat(String(text).replace(/[^0-9.]/g, "")));
  if (!isFinite(n)) return "";
  if (n >= 50) return "big-blast";
  if (n >= 15) return "big-hit";
  return "";
}

/* ============================================================
 * 【牌組畫面特效】熔合光環、勝利彩帶（純 DOM 疊層）
 * ============================================================ */
// 熔合成功：在畫面中央炸開一圈金色光環（掛 body，fixed 置中，不受清單捲動影響）
function fxMergeBurst(host) {
  if (!document.body || !document.body.appendChild) return;
  const ring = document.createElement("div");
  ring.className = "fx-merge-ring";
  document.body.appendChild(ring);
  fxAnimLayer(ring, 620);
  setTimeout(() => { if (ring.remove) ring.remove(); }, 620);
}

// 共用提示框（#tipbox）：掛 body，不受 #app 縮放影響，跟隨滑鼠
(function ensureTipbox() {
  if (typeof document === "undefined" || !document.body || !document.body.appendChild) return;
  if (document.getElementById("tipbox")) return;
  const b = document.createElement("div");
  b.id = "tipbox";
  document.body.appendChild(b);
})();

// 滑鼠移動：rAF 節流更新 #tipbox 內容與 transform 位移（不改 left/top，避免高頻重排重繪）
if (typeof document !== "undefined" && document.addEventListener) {
  let tipTarget = null;
  let pendingTip = null;
  let tipRaf = 0;
  const renderTipGrid = (box, raw) => {
    try {
      const data = JSON.parse(raw);
      if (data && data.spec && Array.isArray(data.lines)) {
        box.innerHTML = "";
        box.className = "is-spec";
        const wrap = document.createElement("div");
        wrap.className = "tip-spec";
        const head = document.createElement("div");
        head.className = "tip-spec-head";
        const titleEl = document.createElement("span");
        titleEl.className = "tip-spec-title";
        titleEl.textContent = fxText(data.titleName || "") + (data.titleMeta || "");
        head.appendChild(titleEl);
        if (data.badgeVal) {
          const badgeEl = document.createElement("span");
          badgeEl.className = "tip-spec-now";
          badgeEl.textContent = (data.badgeKey ? fxText(data.badgeKey) + " " : "") + fxText(data.badgeVal);
          head.appendChild(badgeEl);
        }
        wrap.appendChild(head);
        const ul = document.createElement("ul");
        ul.className = "tip-spec-list";
        data.lines.forEach(line => {
          const li = document.createElement("li");
          if (line.k) {
            const kEl = document.createElement("span");
            kEl.className = "tip-spec-k";
            kEl.textContent = "▸ " + fxText(line.k) + "：";
            li.appendChild(kEl);
          } else {
            li.appendChild(document.createTextNode("▸ "));
          }
          const vEl = document.createElement("span");
          vEl.className = "tip-spec-v";
          vEl.textContent = fxText(line.v || "");
          li.appendChild(vEl);
          ul.appendChild(li);
        });
        wrap.appendChild(ul);
        box.appendChild(wrap);
        return true;
      }
      if (!data || !Array.isArray(data.cells) || !data.cells.length) return false;
      box.innerHTML = "";
      box.className = "is-grid" + (data.tone ? " " + data.tone : "");
      const grid = document.createElement("div");
      grid.className = "tip-grid";
      data.cells.slice(0, 4).forEach(item => {
        const q = document.createElement("div");
        q.className = "tip-q" + (item.hl ? " " + item.hl : "");
        const k = document.createElement("span");
        k.className = "tip-k";
        k.textContent = fxText(item.k || "");
        const v = document.createElement("span");
        v.className = "tip-v" + (item.cls ? " " + item.cls : "");
        if (item.vec && typeof vecBadgeGlyph === "function") {
          v.innerHTML = vecBadgeGlyph(item.vec);
          const vTxt = document.createElement("span");
          vTxt.textContent = fxText(item.v || "");
          v.appendChild(vTxt);
        } else {
          v.textContent = fxText(item.v || "");
        }
        q.appendChild(k);
        q.appendChild(v);
        grid.appendChild(q);
      });
      box.appendChild(grid);
      return true;
    } catch (e) {
      return false;
    }
  };
  const flushTip = () => {
    tipRaf = 0;
    const req = pendingTip;
    pendingTip = null;
    if (!req) return;
    const box = document.getElementById("tipbox");
    if (!box) return;
    const t = req.target && req.target.closest ? req.target.closest("[data-desc]") : null;
    if (t !== tipTarget) {
      tipTarget = t;
      const gridRaw = t && t.getAttribute ? t.getAttribute("data-tip-grid") : null;
      if (!gridRaw || !renderTipGrid(box, gridRaw)) {
        box.className = "";
        const desc = t && (typeof I18N !== "undefined"
          ? I18N.sourceAttribute(t, "data-desc") : t.getAttribute("data-desc"));
        box.textContent = desc || "";
      }
      if (box.classList) box.classList.toggle("is-modal-tip", !!t?.closest(".deck-drawer-popup, #options-modal"));
      box.style.opacity = t ? "1" : "0";
    }
    if (t) {
      const below = req.y < 140;   // 游標貼近視窗頂部 → 顯示在下方
      const ty = below ? (req.y + 18) : req.y;
      box.style.transform = below
        ? `translate3d(${req.x}px, ${ty}px, 0) translate(-50%, 0)`
        : `translate3d(${req.x}px, ${ty}px, 0) translate(-50%, calc(-100% - 14px))`;
    }
  };
  document.addEventListener("pointerdown", () => {
    // 點擊可能開啟彈窗；不要把上一張卡的提示留在新畫面上。
    tipTarget = null;
    pendingTip = null;
    const box = document.getElementById("tipbox");
    if (box) box.style.opacity = "0";
  }, { capture: true, passive: true });
  document.addEventListener("mousemove", (e) => {
    pendingTip = { target: e.target, x: e.clientX, y: e.clientY };
    if (typeof requestAnimationFrame !== "function") { flushTip(); return; }
    if (!tipRaf) tipRaf = requestAnimationFrame(flushTip);
  }, { passive: true });
}

// 勝利彩帶：獎勵畫面從天而降的像素方塊
function victoryConfetti(count) {
  if (!document.body || !document.body.appendChild) return;
  const n = count || 28;
  const colors = ["#d6253d", "#0b4375", "#2f88c4", "#7db8e0", "#e0364f", "#a9c6e2"];
  for (let i = 0; i < n; i++) {
    const p = document.createElement("div");
    p.className = "confetti";
    p.style.left = (Math.random() * 100) + "vw";
    p.style.background = colors[rand(colors.length)];
    p.style.animationDelay = (Math.random() * 0.6) + "s";
    p.style.animationDuration = (1.7 + Math.random() * 1.3) + "s";
    const sz = 6 + rand(6);
    p.style.width = sz + "px";
    p.style.height = sz + "px";
    document.body.appendChild(p);
    setTimeout(() => { if (p.remove) p.remove(); }, 4000);
  }
}

/* ============================================================
 * 【雙閘硬切咬合轉場】（v1.7.18；v1.7.20 改全視窗覆蓋；v1.7.21 開閘完成訊號）
 * v1.7.22：地圖 ⇄ 戰鬥雙向使用電梯急升（.tx-lift）；雙閘只留給非戰鬥畫面。
 *   上下兩道墨藍鋼閘 400ms 咬合，紅線延遲後同步完成 →
 *   「閉合到位」後才切換畫面 → 停留 500ms 讓新畫面完成 DOM 重繪 →
 *   開閘 300ms 露出新畫面。
 *   轉場層掛在 <body>：position:fixed + inset:0（100vw×100vh），不受 #app
 *   的 scale 影響，也蓋過一般畫面與特效層（z-index 見 CSS）。
 *   busy 期間整層 pointer-events:auto 攔截點擊（防連點／誤觸）；
 *   純 class 開關、結束即移除節點，不留遮罩；pxWipeGen 世代鎖確保舊轉場
 *   排的計時器不會再動到新轉場的節點。
 *   v1.7.21：對外提供開閘完成訊號——
 *     await transitionDone();   // 轉場中：等「閘完全掀開」才繼續；沒轉場：立即解析
 *     供畫面級動畫（發牌／結算開場／彩帶）延後到轉場收尾後再播。
 * ============================================================ */
let pxWipeBusy = false;
let pxWipeGen = 0;
// v1.7.21：進行中轉場的「開閘完成」Promise；沒有轉場時為 null
let pxWipeActive = null;
// 轉場中的開閘完成訊號（沒轉場 → 已解析，呼叫端可直接 await，不會卡住）
function transitionDone() {
  return pxWipeActive || Promise.resolve();
}
function transitionRunning() {
  return pxWipeBusy;
}

function coreStageMotion() {
  return typeof __test === "undefined" && screenTransitionEnabled();
}
const SHUTTER_CLOSE_MS = 400;    // 與 CSS 閘門閉合 transition 對齊
const SHUTTER_BEAM_DELAY_MS = 300;
const SHUTTER_BEAM_MS = 100;
const SHUTTER_SETTLE_MS = Math.max(SHUTTER_CLOSE_MS, SHUTTER_BEAM_DELAY_MS + SHUTTER_BEAM_MS);
const SHUTTER_HOLD_MS = 500;     // 咬合後停一拍，讓新畫面完成 DOM 重繪
const SHUTTER_OPEN_MS = 300;     // 與 CSS 開閘 transition 對齊
const LIFT_ENTER_MS = 400;
const LIFT_HOLD_MS = 700;
const LIFT_EXIT_MS = 400;
function _buildTransitionLayer(isLift, isCrt, status) {
  const layer = document.createElement("div");
  layer.className = isLift ? "tx-layer tx-lift busy" : isCrt ? "tx-layer tx-crt busy" : "tx-layer tx-shutter busy";
  let slab = null;
  let beam = null;
  if (isLift) {
    slab = document.createElement("div");
    slab.className = "lift-slab";
    const warning = document.createElement("div");
    warning.className = "lift-warn";
    warning.textContent = "▲ LIFT ASCENDING ▲";
    const floorNum = document.createElement("div");
    floorNum.className = "lift-floor-num";
    const floor = document.getElementById("hud-layer");
    floorNum.textContent = "FLOOR " + (floor && floor.textContent ? floor.textContent.trim() : "--");
    slab.appendChild(warning);
    slab.appendChild(floorNum);
    layer.appendChild(slab);
  } else if (isCrt) {
    slab = document.createElement("div");
    slab.className = "tx-crt-mask";
    beam = document.createElement("div");
    beam.className = "tx-crt-label";
    beam.textContent = status;
    beam.setAttribute("role", "status");
    layer.appendChild(slab);
    layer.appendChild(beam);
  } else {
    const top = document.createElement("div");
    top.className = "tx-shutter-top";
    const bot = document.createElement("div");
    bot.className = "tx-shutter-bot";
    beam = document.createElement("div");
    beam.className = "shutter-beam";
    layer.appendChild(top);
    layer.appendChild(bot);
    layer.appendChild(beam);
  }
  return { layer, slab, beam };
}

function pixelTransition(midAction, transitionType, status) {
  const body = (typeof document !== "undefined" && document) ? document.body : null;
  if (!body || !body.appendChild) { if (midAction) midAction(); return; }
  if (pxWipeBusy) { if (midAction) midAction(); return; }   // 播放中：直接切換，不重播
  pxWipeBusy = true;
  const gen = ++pxWipeGen;
  const alive = () => pxWipeGen === gen;
  let resolveDone = null;
  const myDone = new Promise(res => { resolveDone = res; });
  pxWipeActive = myDone;
  const finishDone = () => {
    if (!resolveDone) return;
    resolveDone();
    resolveDone = null;
    if (pxWipeActive === myDone) pxWipeActive = null;
  };
  const isLift = transitionType === "lift";
  const isCrt = transitionType === "crt";
  const { layer, slab, beam } = _buildTransitionLayer(isLift, isCrt, status);
  body.appendChild(layer);   // 掛 body 最外層：fixed 全視窗，不受 #app 縮放裁切
  const closeNow = () => {
    if (!alive()) return;
    if (isLift && slab && slab.classList) slab.classList.add("enter");
    else if (layer.classList) layer.classList.add("closed");
  };
  // 先讓初始位移被算進版面，下一幀再加 .closed，transition 才會真的跑
  const scheduleClose = (start) => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(start));
    else setTimeout(start, 24);
  };
  if (!isCrt) scheduleClose(closeNow);
  // 閘門與延遲紅線都完成後才切畫面；沒有事件時用時長保險。
  let switched = false;
  let openTimer = null;
  let doneTimer = null;
  const openShutter = () => {
    if (!alive() || !layer.classList) { finishDone(); return; }
    layer.classList.remove("closed");
    // v1.7.21：開閘動畫跑完（閘完全離場）才發「轉場結束」訊號
    doneTimer = setTimeout(finishDone, SHUTTER_OPEN_MS + 20);
  };
  const closeDone = () => {
    if (switched || !alive()) return;
    switched = true;
    // 切畫面／DOM 重繪一律排在「閘已完全閉合」之後：全部被遮住，不會看到撕裂或閃爍
    try { if (midAction) midAction(); } catch (e) { console.error("Screen transition action failed:", e); }
    openTimer = setTimeout(openShutter, SHUTTER_HOLD_MS);
  };
  const removeLayer = () => {
    if (!alive()) { finishDone(); return; }
    if (openTimer) clearTimeout(openTimer);
    if (doneTimer) clearTimeout(doneTimer);
    if (layer.remove) layer.remove();
    if (layer.classList) layer.classList.remove("busy");
    pxWipeBusy = false;
    finishDone();   // 收尾保險：任何情況都不讓 await transitionDone() 的呼叫端卡住
  };
  if (isCrt) {
    const crtHalfMs = 210; // 對齊 .tx-crt-mask 的 transform 時長
    const onMaskEnd = (event) => {
      if (event.target !== slab || event.propertyName !== "transform") return;
      if (switched) removeLayer();
      else switchAtCover();
    };
    const switchAtCover = () => {
      if (switched || !alive()) return;
      switched = true;
      clearTimeout(openTimer);
      try { if (midAction) midAction(); } catch (e) { console.error("Screen transition action failed:", e); }
      layer.classList.remove("closed");
      doneTimer = setTimeout(removeLayer, crtHalfMs + 25);
    };
    slab.addEventListener("transitionend", onMaskEnd);
    scheduleClose(() => {
      closeNow();
      openTimer = setTimeout(switchAtCover, crtHalfMs + 25);
    });
    return;
  }
  if (isLift) {
    const exitLift = () => {
      if (!alive() || !slab || !slab.classList) { finishDone(); return; }
      slab.classList.remove("enter");
      slab.classList.add("exit");
      doneTimer = setTimeout(finishDone, LIFT_EXIT_MS + 20);
    };
    const switchUnderLift = () => {
      if (switched || !alive()) return;
      switched = true;
      try { if (midAction) midAction(); } catch (e) { console.error("Screen transition action failed:", e); }
      openTimer = setTimeout(exitLift, LIFT_HOLD_MS);
    };
    setTimeout(switchUnderLift, LIFT_ENTER_MS + 20);
    setTimeout(removeLayer, LIFT_ENTER_MS + 20 + LIFT_HOLD_MS + LIFT_EXIT_MS + 120);
    return;
  }
  if (beam && beam.addEventListener) beam.addEventListener("transitionend", closeDone);
  setTimeout(closeDone, SHUTTER_SETTLE_MS + 50);   // 等紅線完成；transitionend 沒來也要往下走
  setTimeout(removeLayer, SHUTTER_SETTLE_MS + 50 + SHUTTER_HOLD_MS + SHUTTER_OPEN_MS + 120);
}

/* ============================================================
 * 【回合彈窗】每回合開始時中央彈出「回合 N」
 *   純視覺：pointer-events: none，900ms 後自動收起，不影響出牌
 *   重複呼叫會重播動畫（連續短回合也不會卡住）
 * ============================================================ */
function mountCoreStageEffect(kind) {
  const layer = document.createElement("div");
  layer.className = "core-stage-effect " + kind;
  layer.setAttribute("aria-hidden", "true");
  document.body.appendChild(layer);
  return layer;
}

function showBossEntrance(view, current, done) {
  const layer = mountCoreStageEffect("core-boss-warning");
  const banner = document.createElement("span");
  banner.textContent = "WARNING // FLOOR BOSS";
  layer.appendChild(banner);
  view.classList.add("core-boss-arrive");
  sfx.play("start");
  setTimeout(() => {
    layer.remove();
    if (!current()) return;
    view.classList.remove("core-boss-arrive");
    done();
  }, 550);
}

const ROUND_BANNER_MS = 900;   // 與 CSS 的 rbFade 長度一致
let roundBannerEl = null;
let roundBannerNumEl = null;
let roundBannerTimer = null;

function ensureRoundBanner() {
  if (roundBannerEl) {
    // 自我修復：節點若曾被清場或畫面重建拔掉，先掛回 body，否則 show 只是加在幽靈節點上
    const attached = !!(roundBannerEl.parentNode || roundBannerEl.parent);
    if (!attached && document.body && document.body.appendChild) {
      roundBannerEl.className = "round-banner";
      document.body.appendChild(roundBannerEl);
    }
    return roundBannerEl;
  }
  if (!document.body || !document.body.appendChild) return null;
  // 已有節點就沿用（重開一局也不會累積），沒有才建
  let wrap = document.getElementById ? document.getElementById("round-banner") : null;
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "round-banner";
  }
  wrap.className = "round-banner";
  document.body.appendChild(wrap);
  const box = document.createElement("div");
  box.className = "rb-box";
  const cap = document.createElement("p");
  cap.className = "rb-cap";
  cap.textContent = "ROUND";
  const main = document.createElement("p");
  main.className = "rb-main";
  const unit = document.createElement("span");
  unit.className = "rb-unit";
  unit.textContent = fxText("回合");
  const num = document.createElement("span");
  num.className = "rb-num";
  num.textContent = "1";
  main.appendChild(num);
  main.appendChild(unit);
  box.appendChild(cap);
  box.appendChild(main);
  wrap.appendChild(box);
  roundBannerEl = wrap;
  roundBannerNumEl = num;
  return wrap;
}

function showRoundBanner(n, done, ms) {
  const wrap = ensureRoundBanner();
  if (!wrap || !wrap.classList) {
    if (typeof done === "function") done();
    return;
  }
  const round = Math.max(1, Math.round(Number(n) || 1));
  if (roundBannerNumEl) roundBannerNumEl.textContent = String(round);
  if (wrap.setAttribute) {
    wrap.setAttribute("role", "status");
    wrap.setAttribute("aria-label", fxText("第 " + round + " 回合"));
  }
  if (roundBannerTimer) clearTimeout(roundBannerTimer);
  roundBannerTimer = null;
  const duration = ms == null ? ROUND_BANNER_MS : Math.max(0, Number(ms) || 0);
  if (duration === 0) {
    wrap.classList.remove("show");
    if (typeof done === "function") done();
    return;
  }
  // 重播：先收掉再強制 reflow，第二次以後才會有動畫
  wrap.classList.remove("show");
  if (typeof wrap.offsetWidth === "number") void wrap.offsetWidth;
  wrap.classList.add("show");
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("round");
  roundBannerTimer = setTimeout(() => {
    roundBannerTimer = null;
    if (wrap.classList) wrap.classList.remove("show");
    if (typeof done === "function") done();
  }, duration);
}

/* ============================================================
 * 【戰鬥開始彈窗】進戰鬥後先彈「戰鬥開始」，等它收掉才彈第一回合
 *   沿用回合彈窗的白底硬邊面板（.round-banner.battle-start），停留更久
 *   測試環境不排 1.6 秒延遲：直接接回合彈窗，讓既有斷言不受時間影響
 * ============================================================ */
const BATTLE_START_MS = 1600;   // 與 CSS 的 .battle-start.show 動畫長度一致
let battleStartEl = null;
let battleStartTimer = null;

function ensureBattleStartBanner() {
  if (battleStartEl) {
    // 自我修復：節點若被清場或畫面重建拔掉，先掛回 body
    const attached = !!(battleStartEl.parentNode || battleStartEl.parent);
    if (!attached && document.body && document.body.appendChild) {
      battleStartEl.className = "round-banner battle-start";
      document.body.appendChild(battleStartEl);
    }
    return battleStartEl;
  }
  if (!document.body || !document.body.appendChild) return null;
  let wrap = document.getElementById ? document.getElementById("battle-start-banner") : null;
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "battle-start-banner";
  }
  wrap.className = "round-banner battle-start";
  document.body.appendChild(wrap);
  const box = document.createElement("div");
  box.className = "rb-box";
  const cap = document.createElement("p");
  cap.className = "rb-cap";
  cap.textContent = "BATTLE";
  const main = document.createElement("p");
  main.className = "rb-main";
  const title = document.createElement("span");
  title.className = "rb-title";
  title.textContent = fxText("戰鬥開始");
  main.appendChild(title);
  box.appendChild(cap);
  box.appendChild(main);
  wrap.appendChild(box);
  battleStartEl = wrap;
  return wrap;
}

// done：展示完（或測試環境立即）要接續的動作——通常是 showRoundBanner(1)
function showBattleStartBanner(done) {
  const wrap = ensureBattleStartBanner();
  if (!wrap || !wrap.classList) {
    if (typeof done === "function") done();
    return;
  }
  if (wrap.setAttribute) {
    wrap.setAttribute("role", "status");
    wrap.setAttribute("aria-label", fxText("戰鬥開始"));
  }
  wrap.classList.remove("show");
  if (typeof wrap.offsetWidth === "number") void wrap.offsetWidth;
  wrap.classList.add("show");
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("start");
  if (battleStartTimer) clearTimeout(battleStartTimer);
  const finish = () => {
    battleStartTimer = null;
    const el = document.getElementById ? document.getElementById("battle-start-banner") : wrap;
    if (el && el.classList) el.classList.remove("show");
    if (typeof done === "function") done();
  };
  if (typeof __test !== "undefined") { finish(); return; }
  battleStartTimer = setTimeout(finish, BATTLE_START_MS);
}

/* ============================================================
 * 【連鎖計數】齊射／引爆波每顆落地 +1：畫面上方彈出「連鎖 ×N」
 *   純視覺：pointer-events none，1200ms 沒有新落地就淡出
 *   （停留拉長：引爆波之間有波間停頓，計數要撐到下一波接手）
 *   big：這一擊是大傷（重擊音／引爆波）→ 字放大轉紅
 *   D3（v1.7.13）：節點掛在 #battle-view 內（absolute → 隨戰鬥容器縮放），
 *   容器不存在時才退回 body，避免與上方狀態列重疊
 * ============================================================ */
let chainEl = null;
let chainTimer = null;

function chainStep(n, big) {
  if (typeof document === "undefined" || !document.body || !document.body.appendChild) return;
  if (!(n >= 2)) return;   // 只有一發不叫連鎖
  if (!chainEl) {
    chainEl = document.createElement("div");
    chainEl.id = "chain-counter";
    const host = document.getElementById("battle-view") || document.body;
    host.appendChild(chainEl);
  }
  delete chainEl.__zh;
  chainEl.textContent = fxText("連鎖 ×" + n);
  if (chainEl.classList) {
    chainEl.classList.toggle("chain-big", !!big || n >= 6);
    chainEl.classList.add("show");
  }
  if (typeof chainEl.animate === "function") {
    // WAAPI：不走 class 重播法（那要強制 reflow），動畫交給合成器
    try {
      chainEl.animate(
        [
          { transform: "translate(-50%, -50%) scale(1.45)" },
          { transform: "translate(-50%, -50%) scale(.94)" },
          { transform: "translate(-50%, -50%) scale(1)" },
        ],
        { duration: 190, easing: "ease-out" });
    } catch (e) { /* 動畫失敗就只靠淡入淡出 */ }
  } else if (chainEl.classList) {
    chainEl.classList.remove("chain-pop");
    if (typeof chainEl.offsetWidth === "number") void chainEl.offsetWidth;
    chainEl.classList.add("chain-pop");
  }
  if (chainTimer) clearTimeout(chainTimer);
  chainTimer = setTimeout(() => {
    chainTimer = null;
    if (chainEl && chainEl.classList) chainEl.classList.remove("show");
  }, 1200);
}

function chainReset() {
  if (chainTimer) { clearTimeout(chainTimer); chainTimer = null; }
  if (chainEl && chainEl.classList) chainEl.classList.remove("show");
}

/* ============================================================
 * 【v1.3.4 打擊感（Juice）】以下為戰鬥結算的視聽回饋層
 * ============================================================ */
// 像素火花：核爆傷害（>=50）跳字瞬間，從怪物身上炸開的紅金碎片
function hitSparks(el) {
  if (!el || !el.appendChild || typeof document === "undefined") return;
  const N = 8;
  for (let i = 0; i < N; i++) {
    const p = document.createElement("span");
    p.className = "hit-spark" + (i % 2 ? " alt" : "");
    el.appendChild(p);
    const drop = () => { if (p && p.remove) p.remove(); };
    if (typeof p.animate !== "function") { setTimeout(drop, 520); continue; }
    const ang = (Math.PI * 2 * i) / N + Math.random() * 0.6;
    const dist = 26 + Math.random() * 30;
    const dx = Math.cos(ang) * dist;
    const dy = Math.sin(ang) * dist - 10;
    try {
      const a = p.animate(
        [
          { transform: "translate(-50%,-50%)", opacity: 1 },
          { transform: "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy + "px))", opacity: 0 },
        ],
        { duration: 380 + Math.random() * 180, easing: "cubic-bezier(.2,.7,.3,1)" }
      );
      a.onfinish = drop;
      a.oncancel = drop;
    } catch (e) { setTimeout(drop, 520); }
  }
}

// 怪物受擊反饋：命中瞬間純白閃 33ms → 紅閃 → 復原，並朝受擊方向擠壓回彈
function monsterHitReact(mEl, srcEl, dmg) {
  if (!mEl) return;
  let dx = 1;   // 受擊方向：預設被往右打
  try {
    if (srcEl && typeof srcEl.getBoundingClientRect === "function" && typeof mEl.getBoundingClientRect === "function") {
      const s = srcEl.getBoundingClientRect();
      const m = mEl.getBoundingClientRect();
      const sx = s.left + s.width / 2;
      const mx = m.left + m.width / 2;
      dx = mx > sx ? 1 : (mx < sx ? -1 : 0);
    }
  } catch (e) { /* 取不到座標就往右彈 */ }
  const kick = Math.min(16, 4 + (dmg || 0) * 0.12);
  if (typeof mEl.animate === "function") {
    try {
      mEl.animate(
        [
          { filter: "brightness(10) saturate(0)", offset: 0 },
          { filter: "brightness(10) saturate(0)", offset: 0.08 },  // 約 33ms 純白
          { filter: "brightness(1.6) saturate(1.7) hue-rotate(-18deg)", offset: 0.35 },
          { filter: "brightness(1) saturate(1) hue-rotate(0deg)", offset: 1 },
        ],
        { duration: 400, easing: "ease-out", composite: "add" }
      );
      mEl.animate(
        [
          { transform: "translate(0px,0px) scale(1,1)" },
          { transform: "translate(" + dx * kick + "px," + (-Math.abs(kick) * 0.5) + "px) scale(1.15,.85)" },
          { transform: "translate(" + -dx * kick * 0.35 + "px,2px) scale(.94,1.08)" },
          { transform: "translate(0px,0px) scale(1,1)" },
        ],
        { duration: 320, easing: "ease-out", composite: "add" }
      );
      return;
    } catch (e) { /* 動畫失敗退回 class 抖動 */ }
  }
  if (mEl.classList) {
    mEl.classList.remove("hit-react");
    if (typeof mEl.offsetWidth === "number") void mEl.offsetWidth;
    mEl.classList.add("hit-react");
    setTimeout(() => { if (mEl.classList) mEl.classList.remove("hit-react"); }, 340);
  }
}

// 方向性畫面震動：依傷害計算震幅，容器先朝受擊方向偏移再彈性復位
function directionalShake(dmg, srcEl) {
  const view = document.getElementById("battle-view");
  if (!view || typeof view.animate !== "function") return;
  const intensity = Math.min(15, (dmg || 0) * 0.15);
  if (!(intensity > 0.5)) return;
  let dx = 1;   // 力的方向：卡牌在左下 → 畫面往右上撞
  try {
    if (srcEl && typeof srcEl.getBoundingClientRect === "function" && typeof view.getBoundingClientRect === "function") {
      const s = srcEl.getBoundingClientRect();
      const v = view.getBoundingClientRect();
      const sx = s.left + s.width / 2;
      const vx = v.left + v.width / 2;
      dx = vx > sx ? 1 : -1;
    }
  } catch (e) { /* 預設向右上 */ }
  try {
    view.animate(
      [
        { transform: "translate(0px,0px)" },
        { transform: "translate(" + dx * intensity + "px," + -intensity * 0.4 + "px)" },
        { transform: "translate(" + -dx * intensity * 0.35 + "px," + intensity * 0.2 + "px)" },
        { transform: "translate(0px,0px)" },
      ],
      { duration: 240, easing: "cubic-bezier(.2,.7,.3,1)", composite: "add" }
    );
  } catch (e) { /* 無動畫環境略過 */ }
}

// 微頓幀（Hitstop）：重擊瞬間凍結主畫面的 CSS 動畫 70ms，製造凝滯感
// （v1.3.6 起結算不再有總時長上限，battle-flow 不需要再補償截止時間）
let hitstopTimer = null;
function hitstop(ms) {
  const view = document.getElementById("battle-view");
  if (!view || !view.classList) return;
  const d = Math.max(0, Number(ms) || 0);
  if (d <= 0) return;
  view.classList.add("hitstop");
  if (hitstopTimer) clearTimeout(hitstopTimer);
  hitstopTimer = setTimeout(() => {
    hitstopTimer = null;
    if (view.classList) view.classList.remove("hitstop");
  }, d);
}

/* ============================================================
 * 【受擊力道分級】（v1.8.x 高潮回饋包）
 *   普通輕擊：微幅位移 150ms
 *   連熔真傷：金框橫震 240ms
 *   真傷斬殺／高倍率爆發：反白頓幀＋紅框邊緣衝擊 340ms
 *   純演出，不動任何傷害數值；無元素／無 animate 環境安全略過。
 * ============================================================ */
const HIT_FORCE_MS = { light: 150, "true": 240, lethal: 340 };

function forceTier(amount, opts) {
  const o = opts || {};
  const dmg = Number(amount) || 0;
  if (dmg <= 0) return "light";
  const maxHp = Number(o.maxHp) || 0;
  const ratio = maxHp > 0 ? dmg / maxHp : 0;
  const mult = Number(o.mult) || 1;
  if (o.lethal === true || ratio >= 0.34 || mult >= 3) return "lethal";
  if (o.trueDamage === true) return "true";
  return "light";
}

/* 受擊三段動畫（與 style.css 的 forceLight/forceTrue/forceLethal keyframes 同步）：
 * 有 WAAPI 時走可取消的 transform/filter 動畫，不再用 void offsetWidth 強制重排重播 */
const HIT_FORCE_ANIM = {
  light: {
    duration: 150, easing: "steps(2, end)",
    frames: [
      { transform: "translate(0, 0)" },
      { transform: "translate(-3px, 1px)", offset: 0.35 },
      { transform: "translate(2px, -1px)", offset: 0.7 },
      { transform: "translate(0, 0)" }
    ]
  },
  true: {
    duration: 240, easing: "steps(2, end)",
    frames: [
      { transform: "translate(0, 0)", boxShadow: "0 0 0 3px #ffd166, inset 0 0 0 3px #ffd166" },
      { transform: "translate(-6px, 0)", offset: 0.2 },
      { transform: "translate(6px, 0)", offset: 0.4 },
      { transform: "translate(-4px, 0)", offset: 0.6 },
      { transform: "translate(3px, 0)", offset: 0.8 },
      { transform: "translate(0, 0)", boxShadow: "none" }
    ]
  },
  lethal: {
    duration: 340, easing: "steps(1, end)",
    frames: [
      { filter: "invert(1)", transform: "translate(0, 0)", boxShadow: "0 0 0 4px #d6253d, inset 0 0 0 4px #d6253d" },
      { filter: "none", transform: "translate(-10px, 0)", offset: 0.16 },
      { transform: "translate(10px, 0)", offset: 0.38 },
      { transform: "translate(-6px, 0)", offset: 0.62 },
      { transform: "translate(4px, 0)", offset: 0.84 },
      { filter: "none", transform: "translate(0, 0)", boxShadow: "none" }
    ]
  }
};

function applyHitForce(tier, el) {
  if (!el || !el.classList) return false;
  const key = (tier === "true" || tier === "lethal") ? tier : "light";
  const cls = "force-" + key;
  ["force-light", "force-true", "force-lethal"].forEach(c => el.classList.remove(c));
  const spec = HIT_FORCE_ANIM[key];
  if (spec && typeof el.animate === "function") {
    if (el.__forceAnim) el.__forceAnim.cancel();   // 連續受擊：取消前一擊直接重播，不碰 offsetWidth
    el.__forceAnim = el.animate(spec.frames, { duration: spec.duration, easing: spec.easing });
  } else {
    if (typeof el.offsetWidth === "number") void el.offsetWidth;   // 舊瀏覽器後備：維持原 reflow 重播
    el.classList.add(cls);
  }
  const seq = (el.__forceSeq || 0) + 1;
  el.__forceSeq = seq;
  setTimeout(() => {
    if (el.__forceSeq !== seq) return;   // 已重播新的一擊：讓新計時器收
    if (el.__forceAnim) { el.__forceAnim.cancel(); el.__forceAnim = null; }
    if (el.classList) el.classList.remove(cls);
  }, HIT_FORCE_MS[key]);
  if (key === "lethal" && typeof hitstop === "function") hitstop(120);   // 反白頓幀
  return true;
}

/* 合體撞擊瞬間：目標格爆出紅金方形像素衝擊波（與 fx-merge-ring 併存，硬邊零圓角） */
function fuseShockwave(hostEl) {
  if (!hostEl || !hostEl.appendChild || typeof document === "undefined" || !document) return null;
  const wave = document.createElement("div");
  wave.className = "fuse-shockwave";
  hostEl.appendChild(wave);
  fxAnimLayer(wave, 360);
  setTimeout(() => { if (wave && wave.remove) wave.remove(); }, 360);
  return wave;
}

const activeEnemyCrystalShatters = new Set();

function waitForEnemyCrystalShatters() {
  return Promise.all(Array.from(activeEnemyCrystalShatters, effect => effect.done));
}

// 真傷尾刀：從立繪位置裂成四片，快速模式用短版；降低動態時不播。
function playEnemyCrystalShatter(piece) {
  if (typeof __test !== "undefined" || typeof document === "undefined") return false;
  if ((typeof OPTIONS !== "undefined" && OPTIONS.reducedMotion === true) ||
      (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches)) return false;
  const duration = typeof settleSpeedFactor === "function" && settleSpeedFactor() < 1 ? 210 : 580;
  const board = document.getElementById("board");
  const cell = board?.children[piece.r * CONFIG.gridSize + piece.c];
  const art = cell?.querySelector?.(".ep-fig > svg");
  const artRect = art?.getBoundingClientRect?.();
  const visibleArt = artRect && artRect.width > 0 && artRect.height > 0;
  const rect = visibleArt ? artRect : cell?.getBoundingClientRect?.();
  const sprite = art?.outerHTML || pxSvg(piece.icon || "monster");
  if (!rect || !(rect.width > 0 && rect.height > 0) || !sprite || !document.body) return false;

  const size = visibleArt ? 1 : 0.8;
  const width = rect.width * size, height = rect.height * size;
  const layer = document.createElement("div");
  layer.className = "enemy-crystal-shatter";
  layer.setAttribute("aria-hidden", "true");
  layer.style.setProperty("--crystal-duration", `${duration}ms`);
  Object.assign(layer.style, {
    left: rect.left + rect.width / 2 + "px",
    top: rect.top + rect.height / 2 + "px",
    width: width + "px", height: height + "px",
  });
  const fragments = Array.from({ length: 4 }, () => `<span class="enemy-crystal-fragment">${sprite}</span>`).join("");
  const dust = [[-.85, -.42], [.88, -.46], [.64, .61], [-.71, .65], [-.08, -.78], [.16, .76], [-.93, .08], [.92, .04]];
  layer.innerHTML = fragments +
    '<svg class="enemy-crystal-crack" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true"><path d="M53 0L49 30L55 47L48 72L58 100M0 55L55 47L100 44"/></svg>' +
    dust.map(([x, y], i) => `<i class="enemy-crystal-dust" style="--crystal-x:${x * width}px;--crystal-y:${y * height}px;--crystal-delay:${Math.round(duration * (0.06 + i % 4 * 0.02))}ms"></i>`).join("");
  document.body.appendChild(layer);
  cell.classList.add("enemy-crystal-cleared");
  const effect = {};
  effect.done = new Promise(resolve => {
    effect.finish = () => {
      clearTimeout(timer);
      activeEnemyCrystalShatters.delete(effect);
      layer.remove();
      resolve();
    };
    const timer = setTimeout(effect.finish, duration + 30);
  });
  activeEnemyCrystalShatters.add(effect);
  return true;
}

/* ============================================================
 * 【合成層生命週期】v1.8.x 流暢度：
 *   動畫期間才掛 will-change（transform, opacity），animationend 或安全超時立刻收回，
 *   避免長駐合成層佔用顯存；__test／無動畫環境直接 no-op，測試零阻塞。
 * ============================================================ */
function fxAnimLayer(el, ms) {
  if (typeof __test !== "undefined") return false;
  if (!el || !el.style) return false;
  el.style.willChange = "transform, opacity";
  const off = () => { if (el.style) el.style.willChange = ""; };
  if (typeof el.addEventListener === "function") {
    try { el.addEventListener("animationend", off, { once: true }); } catch (e) { /* 舊瀏覽器 */ }
  }
  setTimeout(off, Math.max(0, Number(ms) || 0) + 160);
  return true;
}

/* ============================================================
 * 【棋盤漂浮提示】（v1.4.4）結算時在格子內飄出「這一格發生了什麼」：
 *   ＋5（加法階段）、×2（乘法階段）、🕳／🛡60%／❄（特殊階段）…
 *   半透明小標籤，掛在 .cell（position:relative）內上浮淡出；
 *   純顯示，不動棋盤資料；clearBattleFx 會把殘留的 .cell-float 一併掃掉。
 * ============================================================ */
function floatBoardBadge(r, c, text, kind) {
  if (typeof document === "undefined" || !document || !text) return;
  const boardEl = document.getElementById("board");
  if (!boardEl || !boardEl.children) return;
  const size = (typeof CONFIG !== "undefined" && CONFIG.gridSize) || 5;
  const idx = r * size + c;
  if (!(idx >= 0) || idx >= boardEl.children.length) return;
  const cell = boardEl.children[idx];
  if (!cell || !cell.appendChild) return;
  const span = document.createElement("span");
  // v1.7.13（D4）：列 0 用格內短浮變體，避免跳字竄出棋盤上緣／疊到上方橫幅
  span.className = "cell-float " + (kind || "add") + (r === 0 ? " float-row0" : "");
  span.textContent = String(text);
  cell.appendChild(span);
  setTimeout(() => {
    if (span && typeof span.remove === "function") span.remove();
  }, 900);
}

/* ============================================================
 * 【特效清場】（v1.4.3）回合結算收尾／切回佈陣鏡頭時呼叫：
 *   把還飄在畫面上的彈道光球、傷害跳字、火花、衝擊波、殘影高亮
 *   全部移除，避免上一回合的特效節點卡進新回合的棋盤。
 *   連鎖計數器（#chain-counter）是長駐節點，fx.js 內部快取指著它——只隱藏不刪。
 * ============================================================ */
const FX_TRANSIENT_CLASSES = [
  "energy-orb", "blood-orb", "orb-num", "float-num", "hit-spark", "death-px", "enemy-crystal-shatter",
  "drag-ghost", "fx-wave", "fx-beam-v", "fx-beam-h", "fx-impact", "fx-flash",
  "fx-lightning", "fx-merge-ring", "confetti", "fx-px-wipe", "fx-px-sq",
  "cell-float", "fuse-ghost", "fuse-slider", "fuse-track", "fuse-settle-ring", "fuse-shockwave",
  "wipe-card-ghost", "wipe-fx-anchor", "wipe-flash-layer", "wipe-pillar", "wipe-cross", "wipe-ember",
  // 注意：不要放 round-banner。它是長駐節點（只切 .show），被刪掉的話
  // fx.js 的快取會指到脫離 DOM 的節點，之後每回合的彈窗都不會再出現。
];

function clearBattleFx(opts) {
  const resetFlip = !!(opts && opts.resetFlip);
  if (typeof document === "undefined" || !document) return;
  for (const effect of activeEnemyCrystalShatters) effect.finish();
  const hosts = [];
  if (document.body) hosts.push(document.body);
  ["battle-view", "board", "monster-avatar", "player-avatar"].forEach(id => {
    const el = document.getElementById ? document.getElementById(id) : null;
    if (el) hosts.push(el);
  });
  hosts.forEach(host => {
    if (!host.children || !host.children.length) return;
    const kids = Array.prototype.slice.call(host.children);
    kids.forEach(kid => {
      const cn = " " + String(kid.className || "") + " ";
      if (FX_TRANSIENT_CLASSES.some(cls => cn.indexOf(" " + cls + " ") >= 0)) {
        if (typeof kid.remove === "function") kid.remove();
        else if (host.removeChild) host.removeChild(kid);
      }
    });
  });
  // 棋盤漂浮提示（.cell-float）掛在 .cell 裡面、不是 #board 的直接子節點 → 另外掃一層
  const boardHost = document.getElementById ? document.getElementById("board") : null;
  if (boardHost && boardHost.children) {
    Array.prototype.slice.call(boardHost.children).forEach(cell => {
      // v1.4.8 戰地熔合產物落點標記：金框 class 摘掉（徽章節點在下面一起掃）
      // v1.6.x 撞擊融合：.fuse-impact 彈起 class 同步摘掉（動畫未跑完就被清場時不殘留）
      // v1.7.14：結算階段的階段色框（stage-special 紅框／stage-add／stage-mult）與
      //   mech-active／num-affected／value-up 一起收掉——中斷的步驟不會把紅框留到下一回合
      if (cell && cell.classList) {
        cell.classList.remove("fuse-land", "fuse-impact", "fuse-flash", "fuse-charge",
          "fuse-lifting", "anim-wipe-up", "wipe-retain-pulse",
          "stage-add", "stage-mult", "stage-special",
          "mech-active", "num-affected", "value-up");
        if (resetFlip) cell.classList.remove("mech-flipped");
      }
      if (!cell || !cell.children || !cell.children.length) return;
      Array.prototype.slice.call(cell.children).forEach(kid => {
        const cn = " " + String(kid.className || "") + " ";
        if (cn.indexOf(" cell-float ") < 0 && cn.indexOf(" fuse-ghost ") < 0 &&
            cn.indexOf(" fuse-slider ") < 0 &&
            cn.indexOf(" fuse-track ") < 0 &&
            cn.indexOf(" fuse-settle-ring ") < 0 &&
            cn.indexOf(" fuse-hold ") < 0 &&
            cn.indexOf(" fuse-land-tag ") < 0 &&
            cn.indexOf(" fuse-land-pin ") < 0 &&
            cn.indexOf(" fuse-float-txt ") < 0 &&
            cn.indexOf(" wipe-card-ghost ") < 0 &&
            cn.indexOf(" wipe-fx-anchor ") < 0 &&
            cn.indexOf(" wipe-flash-layer ") < 0 &&
            cn.indexOf(" wipe-pillar ") < 0 &&
            cn.indexOf(" wipe-cross ") < 0 &&
            cn.indexOf(" wipe-ember ") < 0) return;
        if (typeof kid.remove === "function") kid.remove();
        else if (cell.removeChild) cell.removeChild(kid);
      });
    });
  }
  // 連鎖計數器：常駐節點只收折
  const chainEl = document.getElementById ? document.getElementById("chain-counter") : null;
  if (chainEl && chainEl.classList) chainEl.classList.remove("show", "chain-pop");
  // 回合橫幅同樣是常駐節點（每回合都要重播）：只收掉 .show，絕對不能刪
  const rbEl = document.getElementById ? document.getElementById("round-banner") : null;
  if (rbEl && rbEl.classList) rbEl.classList.remove("show");
  // 戰鬥開始橫幅同樣是常駐節點：只收 .show，不刪節點（下一場還要再用）
  const sbEl = document.getElementById ? document.getElementById("battle-start-banner") : null;
  if (sbEl && sbEl.classList) sbEl.classList.remove("show");
  // 怪物受擊白閃／數字結算殘影屬於暫態 class，一併摘掉防止跨回合殘留
  ["monster-avatar", "player-avatar"].forEach(id => {
    const el = document.getElementById ? document.getElementById(id) : null;
    if (el && el.classList) el.classList.remove("hit-react", "num-affected");
  });
  // 微頓幀若還掛著（異常中斷的結算）也一併解除
  // v1.7.15：同時讓融合演出世代過期——舊演出的收尾計時器（撞擊彈起、光暈環）
  //   見到世代不符就停手，不會回頭改已重建的棋盤或新一輪的演出。
  // v1.7.16：融合期間不再有壓暗／暗角狀態，這裡只留 hitstop。
  const view = document.getElementById ? document.getElementById("battle-view") : null;
  if (view && view.classList) view.classList.remove("hitstop");
  if (typeof battle !== "undefined" && battle) battle.fuseFxGen = (battle.fuseFxGen || 0) + 1;
}

/* ============================================================
 * 【提案 03：亮閃抽離（Wipe-Up Ascension）】
 *   攻擊結算後 → 回合 N 彈窗前：棋盤與非保留手牌原地迸出
 *   白金十字星芒、垂直光柱與上飄方形像素餘燼並昇華離場。
 * ============================================================ */
function wipeUpCardRgb(card) {
  if (!card) return "75,163,227";
  if (card.type === "number") return "75,163,227";
  if (card.type === "curse") return "161,20,42";
  if (card.type === "func") return "168,216,255";
  if (card.type === "mech" && typeof GREEN_MECHS !== "undefined" && Array.isArray(GREEN_MECHS) && GREEN_MECHS.includes(card.mech)) {
    return "47,158,68";
  }
  return "255,94,120";
}

function spawnWipeUpFx(cardEl, rgb, opts) {
  const o = opts || {};
  const mountTarget = (o.host && o.host.appendChild && o.rect) ? null : cardEl;
  if (typeof document === "undefined" || !document) return [];
  const created = [];
  const color = rgb || "75,163,227";

  let fxRoot = mountTarget;
  let cleanupRoot = null;
  if (o.host && o.host.appendChild && o.rect) {
    fxRoot = document.createElement("div");
    fxRoot.className = "wipe-fx-anchor";
    if (fxRoot.style) {
      fxRoot.style.left = o.rect.left + "px";
      fxRoot.style.top = o.rect.top + "px";
      fxRoot.style.width = o.rect.width + "px";
      fxRoot.style.height = o.rect.height + "px";
    }
    o.host.appendChild(fxRoot);
    cleanupRoot = fxRoot;
  }
  if (!fxRoot || !fxRoot.appendChild) return [];

  const flash = document.createElement("span");
  flash.className = "wipe-flash-layer";
  fxRoot.appendChild(flash);
  fxAnimLayer(flash, 380);
  created.push(flash);

  const pillar = document.createElement("span");
  pillar.className = "wipe-pillar";
  if (pillar.style && typeof pillar.style.setProperty === "function") {
    pillar.style.setProperty("--wipe-rgb", color);
  }
  fxRoot.appendChild(pillar);
  fxAnimLayer(pillar, 420);
  created.push(pillar);

  const cross = document.createElement("span");
  cross.className = "wipe-cross";
  const crossH = document.createElement("span");
  crossH.className = "wipe-cross-h";
  const crossV = document.createElement("span");
  crossV.className = "wipe-cross-v";
  cross.appendChild(crossH);
  cross.appendChild(crossV);
  fxRoot.appendChild(cross);
  fxAnimLayer(cross, 340);
  created.push(cross);

  const offsets = [-16, -9, -3, 4, 10, 17];
  for (let i = 0; i < offsets.length; i++) {
    const ember = document.createElement("span");
    ember.className = "wipe-ember" + (i % 2 === 0 ? " is-gold" : "");
    if (ember.style && typeof ember.style.setProperty === "function") {
      ember.style.setProperty("--wipe-rgb", color);
      ember.style.setProperty("--ex", offsets[i] + "px");
      ember.style.setProperty("--ed", (i * 28) + "ms");
    }
    fxRoot.appendChild(ember);
    fxAnimLayer(ember, 460);
    created.push(ember);
  }

  setTimeout(() => {
    if (cleanupRoot && typeof cleanupRoot.remove === "function") {
      cleanupRoot.remove();
      return;
    }
    created.forEach(node => {
      if (node && typeof node.remove === "function") node.remove();
    });
  }, 520);
  return created;
}

function _spawnWipeUpCardGhost(item) {
  if (!item || !item.ghostHost || !item.ghostHost.appendChild || !item.rect || typeof document === "undefined" || !document) {
    return null;
  }
  const ghost = document.createElement("div");
  ghost.className = "wipe-card-ghost anim-wipe-up";
  if (ghost.style) {
    ghost.style.left = item.rect.left + "px";
    ghost.style.top = item.rect.top + "px";
    ghost.style.width = item.rect.width + "px";
    ghost.style.height = item.rect.height + "px";
  }
  if (item.snap) {
    ghost.innerHTML = item.snap.html != null ? item.snap.html : "";
    if (ghost.style) {
      if (item.snap.background && item.snap.background !== "rgba(0, 0, 0, 0)" && item.snap.background !== "transparent") {
        ghost.style.background = item.snap.background;
      }
      if (item.snap.border) ghost.style.borderColor = item.snap.border;
      if (item.snap.color) ghost.style.color = item.snap.color;
    }
  }
  item.ghostHost.appendChild(ghost);
  fxAnimLayer(ghost, 440);
  setTimeout(() => {
    if (ghost && typeof ghost.remove === "function") ghost.remove();
  }, 520);
  return ghost;
}

async function playRoundRecallWipeUp(targets, opts) {
  const list = Array.isArray(targets) ? targets : [];
  const o = opts || {};
  const isStale = typeof o.isStale === "function" ? o.isStale : (() => false);
  const off = (typeof __test !== "undefined") ||
    (typeof screenTransitionEnabled === "function" && !screenTransitionEnabled()) ||
    (typeof feedbackMotionOff === "function" && feedbackMotionOff());
  if (!list.length || off) {
    list.forEach(t => { if (t && typeof t.onGone === "function") t.onGone(); });
    if (typeof o.onAllDone === "function") o.onAllDone();
    return;
  }
  const quick = typeof OPTIONS !== "undefined" && OPTIONS && OPTIONS.settlement === "quick";
  const stepMs = quick ? 16 : 42;
  const boardGapMs = quick ? 24 : 70;
  const holdMs = quick ? 180 : 340;
  let lastKind = null;
  for (let i = 0; i < list.length; i++) {
    if (isStale()) return;
    const item = list[i];
    if (lastKind && item && item.kind !== lastKind) {
      await new Promise(res => setTimeout(res, boardGapMs));
      if (isStale()) return;
    }
    lastKind = item ? item.kind : lastKind;
    if (item && item.ghostHost && item.rect) {
      // 棋盤格先恢復為完整空方格，再由獨立幽靈卡面與特效錨點昇華（不在棋盤上挖洞）
      [item.el].concat(item.extraEls || []).forEach(cEl => {
        if (!cEl) return;
        cEl.className = "cell";
        cEl.innerHTML = "";
        if (cEl.removeAttribute) cEl.removeAttribute("data-desc");
      });
      _spawnWipeUpCardGhost(item);
      spawnWipeUpFx(item.el, wipeUpCardRgb(item.card), { host: item.ghostHost, rect: item.rect });
    } else if (item && item.el) {
      if (item.el.classList) item.el.classList.add("anim-wipe-up");
      spawnWipeUpFx(item.el, wipeUpCardRgb(item.card));
    }
    if (item && typeof item.onGone === "function") item.onGone();
    if (i < list.length - 1) {
      await new Promise(res => setTimeout(res, stepMs));
    }
  }
  if (!isStale()) {
    await new Promise(res => setTimeout(res, holdMs));
    if (!isStale() && typeof o.onAllDone === "function") o.onAllDone();
  }
}
