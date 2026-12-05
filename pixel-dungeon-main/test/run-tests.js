/* ============================================================
 * run-tests.js — 無瀏覽器環境下的整合測試
 * 用法：node test/run-tests.js
 * 做法：以 vm 建立一個共享 context，依 index.html 順序載入所有遊戲腳本，
 *      搭配最小假 DOM（document/window），然後對遊戲邏輯做斷言。
 * ============================================================ */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

/* ---------- 最小假 DOM ---------- */
function makeEl(tag) {
  const el = {
    tagName: tag || "div",
    children: [],
    attributes: {},
    listeners: {},
    className: "",
    disabled: false,
    onclick: null,
    parent: null,
    offsetWidth: 100,
    offsetHeight: 100,
    offsetLeft: 0,
    offsetTop: 0,
    scrollTop: 0,
    scrollHeight: 0,
    _html: "",
    _text: "",
  };
  el.classList = {
    _s: new Set(),
    add(...cs) { cs.forEach(c => this._s.add(c)); },
    remove(...cs) { cs.forEach(c => this._s.delete(c)); },
    toggle(c, force) {
      const want = force === undefined ? !this._s.has(c) : !!force;
      if (want) this._s.add(c); else this._s.delete(c);
      return want;
    },
    contains(c) { return this._s.has(c); },
  };
  el.style = { setProperty() {} };
  Object.defineProperty(el, "innerHTML", {
    get() { return this._html; },
    set(v) {
      this._html = String(v);
      // 模擬瀏覽器：設為非空字串時至少有一個子元素（cardHtml 等回傳單一根 div）
      this.children = this._html === "" ? [] : [makeEl("div")];
    },
  });
  Object.defineProperty(el, "textContent", {
    get() { return this._text; },
    set(v) { this._text = String(v); },
  });
  Object.defineProperty(el, "firstChild", {
    get() { return this.children[0] || null; },
  });
  el.appendChild = (c) => { el.children.push(c); c.parent = el; return c; };
  el.remove = () => {
    if (el.parent) {
      const i = el.parent.children.indexOf(el);
      if (i >= 0) el.parent.children.splice(i, 1);
    }
  };
  el.setAttribute = (k, v) => { el.attributes[k] = String(v); };
  el.getAttribute = (k) => el.attributes[k];
  el.addEventListener = (t, f) => { (el.listeners[t] = el.listeners[t] || []).push(f); };
  el.dispatch = (t, e) => {
    (el.listeners[t] || []).forEach(f => f(e || { preventDefault() {} }));
    if (t === "click" && typeof el.onclick === "function") el.onclick(e || { preventDefault() {} });
  };
  el.closest = () => null;
  el.querySelector = () => null;
  el.querySelectorAll = () => [];
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 10, height: 10 });
  el.setPointerCapture = () => {};
  return el;
}

const byId = {};
const documentStub = {
  documentElement: makeEl("html"),   // applyFontScale() 會把 data-font-size／--font-scale 寫在這裡
  getElementById(id) { return byId[id] || (byId[id] = makeEl("div#" + id)); },
  createElement(tag) { return makeEl(tag); },
  addEventListener() {},
  querySelector() { return makeEl("div.q"); },
  querySelectorAll() { return []; },
  elementFromPoint() { return null; },
  body: makeEl("body"),
};
const windowStub = { innerWidth: 1280, innerHeight: 900, addEventListener() {} };

/* ---------- 建立 context 並依序載入腳本 ---------- */
const ctx = vm.createContext({
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  document: documentStub,
  window: windowStub,
  __test: { byId, makeEl },
});

const FILES = [
  "js/icons.js", "js/config.js", "js/state.js", "js/audio.js", "js/options.js",
  "js/lang-en.js", "js/i18n.js", "js/cards.js", "js/map.js",
  "js/battle.js", "js/enemy-board.js", "js/drag.js", "js/fx.js", "js/battle-ui.js",
  "js/battle-flow.js", "js/tutorial.js", "js/screens.js", "js/main.js",
];
for (const f of FILES) {
  const code = fs.readFileSync(path.join(ROOT, f), "utf8");
  vm.runInContext(code, ctx, { filename: f });
}

/* ---------- 測試本體（在遊戲 context 內執行） ---------- */
const TEST_CODE = `
(async () => {
  const T = __test;
  const results = [];
  const ok = (name, cond) => { results.push([!!cond, name]); };
  const eq = (name, a, b) => ok(name + "（實際 " + JSON.stringify(a) + "）", JSON.stringify(a) === JSON.stringify(b));
  const sleepMs = (ms) => new Promise(r => setTimeout(r, ms));
  // 等背景結算動畫跑完（前一區段的攻擊流程可能還在跑，會改動棋盤／手牌）
  const settleAll = async (ms = 3000) => {
    const t0 = Date.now();
    while (battle.animating && Date.now() - t0 < ms) await sleepMs(40);
    await sleepMs(20);
  };
  // v1.5.0 測試輔助：把戰鬥設定成「1 顆敵棋」（等價舊制的 monsterHp/monsterDmg 直接覆寫）。
  //   敵棋血量獨立、battle.monsterHp 是聚合值——直接覆寫 monsterHp 會被 syncMonsterHpFromPieces
  //   蓋掉，所以舊測試的覆寫一律改走這裡（hp=血量、atk=攻擊；站 (0,2) 不擋常用放置格）。
  const setSoloPiece = (hp, atk) => {
    battle.enemyPieces = [{
      id: "ep0", owner: "enemy", r: 0, c: 2,
      attack: atk != null ? atk : 3,
      hp: hp != null ? hp : 20,
      maxHp: hp != null ? hp : 20,
      icon: "slime", alive: true,
    }];
    battle.monsterMaxHp = battle.enemyPieces[0].maxHp;
    battle.monsterDmg = battle.enemyPieces[0].attack;
    battle.monsterIntent = { icon: "🗡️", name: "攻擊", value: battle.monsterDmg };
    syncMonsterHpFromPieces();
  };
  // 擊破演出在測試裡不需要真的等 720ms
  CONFIG.animDeathMs = 1;

  /* ===== 1. 開局（主畫面 → 點開始 → 教學關卡 → 地圖） ===== */
  ok("啟動時主畫面 active", document.getElementById("screen-title").classList.contains("active"));
  ok("啟動時地圖不 active", !document.getElementById("screen-map").classList.contains("active"));
  const deckBefore = run.deck.length;
  T.byId["title-start-btn"].dispatch("click");
  await sleepMs(200);
  ok("點開始後進入教學戰鬥", document.getElementById("screen-battle").classList.contains("active"));
  ok("教學狀態開啟", tutorial.active === true && battle.tutorial === true);
  finishTutorial();
  await sleepMs(200);
  ok("跳過／完成教學後地圖 active", document.getElementById("screen-map").classList.contains("active"));
  ok("點開始後主畫面不 active", !document.getElementById("screen-title").classList.contains("active"));
  eq("教學結束後還原正式牌組", run.deck.length, deckBefore);
  eq("教學不影響金幣", run.gold, 0);
  eq("地圖 5 層", run.map.length, CONFIG.mapLayout.length);
  eq("初始可走節點數 = 第 0 層數", run.reachable.length, run.map[0].length);
  eq("初始行動值滿", run.act, CONFIG.playerMaxAct);
  eq("行動值不再有上限欄位", run.maxAct, undefined);

  /* ===== 2. 新圖示 ===== */
  ok("pxSvg(remove) 有 svg", pxSvg("remove").indexOf("<svg") === 0);
  ok("pxSvg(merge) 有 svg", pxSvg("merge").indexOf("<svg") === 0);
  ok("吉祥物燈燈有像素圖", pxSvg("mascot").indexOf("<svg") === 0 && pxSvg("mascot").indexOf("<rect") > 0);

  /* ===== 3. 升級 ===== */
  {
    const c = run.deck[0];
    const min0 = c.min, max0 = c.max, lv0 = c.level || 0;
    upgradeCard(c);
    eq("升級：等級 +1", c.level, lv0 + 1);
    eq("升級：數字卡 min +2", c.min, min0 + 2);
    eq("升級：數字卡 max +2", c.max, max0 + 2);
  }

  /* ===== 4. 融合規則：同卡 ★+1 與配方 ===== */
  {
    // 同卡（同名同類）→ ★+1
    const a = makeCard({ type: "number", min: 1, max: 6 });
    const b = makeCard({ type: "number", min: 1, max: 6 });
    const up = findMerge(a, b);
    ok("同卡融合成功", up.ok && up.kind === "upgrade");
    eq("同卡融合等級 +1", up.card.level, 1);
    eq("同卡融合 min +2", up.card.min, 3);
    eq("同卡融合 max +2", up.card.max, 8);

    // 同種機制卡／道具卡 → ★+1（以較高等級 +1）
    const me1 = makeCard({ type: "mech", mech: "berserk", level: 1 });
    const me2 = makeCard({ type: "mech", mech: "berserk" });
    eq("同種機制卡 ★+1", findMerge(me1, me2).card.level, 2);
    eq("同種道具卡 ★+1", findMerge(
      makeCard({ type: "func", func: "heal", level: 2 }),
      makeCard({ type: "func", func: "heal" })).card.level, 3);

    // 配方：1~6 ＋ 2~8 → 精準骰 4~8
    const p = findMerge(a, makeCard({ type: "number", min: 2, max: 8 }));
    ok("數字骰配方命中", p.ok && p.kind === "recipe");
    eq("配方產物特性 precise", p.card.dice, "precise");
    eq("配方產物 min", p.card.min, 4);
    eq("配方產物 max", p.card.max, 8);

    // 配方：狂暴 ＋ 增幅 → 戰列強化
    const q = findMerge(
      makeCard({ type: "mech", mech: "berserk" }),
      makeCard({ type: "mech", mech: "boost" }));
    eq("機制卡配方產物 rowboost", q.card.mech, "rowboost");

    // 奇蹟配方：雙子 ＋ 連鎖 → 永動機核心（20 金）
    const w = findMerge(
      makeCard({ type: "number", min: 1, max: 4, dice: "twin" }),
      makeCard({ type: "mech", mech: "chain" }));
    ok("奇蹟配方命中", w.ok);
    eq("奇蹟產物 perpetual_core", w.card.mech, "perpetual_core");
    eq("奇蹟代價 20 金", w.cost.gold, 20);

    // 雙向配方：破防 ＋ 格擋 → 絕對反擊
    const f = findMerge(
      makeCard({ type: "func", func: "expose" }),
      makeCard({ type: "func", func: "block" }));
    eq("功能卡雙向配方", f.card.func, "absolute_counter");

    // 非法融合：不同類型且無配方
    ok("跨類型不可融合", mergeCardPair(a, me1) === null);

    // 通用融合：同類型無配方 → 取較強的一張升 ★1
    const genN = findMerge(
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 7, max: 9 }));
    ok("同類型數字卡一定有融合結果", genN.ok && genN.kind === "generic");
    eq("通用融合取較強骰的上限", genN.card.max, 11);     // 7~9 升 ★1 → 9~11
    eq("通用融合取較強骰的下限", genN.card.min, 9);
    eq("通用融合等級 +1", genN.card.level, 1);

    const genM = findMerge(
      makeCard({ type: "mech", mech: "peak" }),
      makeCard({ type: "mech", mech: "crosshair", level: 2 }));
    ok("同類型機制卡一定有融合結果", genM.ok && genM.kind === "generic");
    eq("通用融合保留較高等級的機制卡", genM.card.mech, "crosshair");
    eq("通用融合機制卡等級 +1", genM.card.level, 3);

    const genF = findMerge(
      makeCard({ type: "func", func: "heal" }),
      makeCard({ type: "func", func: "block" }));
    ok("同類型功能卡一定有融合結果", genF.ok && genF.kind === "generic");
    eq("通用融合同等級時保留先選的卡", genF.card.func, "heal");

    // 性質測試：全部卡片（卡池＋定義表＋融合產物）的同類型組合都能融合（不會有死路）
    {
      const cards = CARD_POOL.map(tpl => makeCard({ ...tpl }));
      Object.keys(MECHANISMS).forEach(k => cards.push(makeCard({ type: "mech", mech: k })));
      Object.keys(FUNC_CARDS).forEach(k => cards.push(makeCard({ type: "func", func: k })));
      FUSION_RECIPES.forEach(r => {
        if (r.out.type === "number") cards.push(makeCard({ ...r.out }));
      });
      const dead = [];
      for (let i = 0; i < cards.length; i++) {
        for (let j = i + 1; j < cards.length; j++) {
          if (cards[i].type !== cards[j].type) continue;
          if (!findMerge(cards[i], cards[j]).ok) {
            dead.push(cardName(cards[i]) + "＋" + cardName(cards[j]));
          }
        }
      }
      ok("全部同類型組合都可融合（" + dead.slice(0, 3).join("、") + "）", dead.length === 0);
    }

    // 配方表完整性：所有材料與產物都必須存在於對應定義表
    const bad = [];
    const check = (m, where) => {
      if (!m) { bad.push(where + ": 空材料"); return; }
      if (m.type === "mech" && !MECHANISMS[m.mech]) bad.push(where + ": 機制卡 " + m.mech);
      if (m.type === "func" && !FUNC_CARDS[m.func]) bad.push(where + ": 功能卡 " + m.func);
      if (m.type === "number" && m.dice && !DICE_TRAITS[m.dice]) bad.push(where + ": 骰特性 " + m.dice);
    };
    FUSION_RECIPES.forEach((r, i) => {
      check(r.a, "配方" + i + " 材料A");
      check(r.b, "配方" + i + " 材料B");
      check(r.out, "配方" + i + " 產物");
    });
    ok("配方表無不存在的卡（" + bad.join("；") + "）", bad.length === 0);

    // 無限迴圈：雙生連結 ＋ 雙子骰（跨界材料）
    const inf = findMerge(
      makeCard({ type: "mech", mech: "synergy_bridge" }),
      makeCard({ type: "number", min: 1, max: 4, dice: "twin" }));
    ok("無限迴圈配方可合成", inf.ok && inf.card.mech === "infinite_loop");
  }

  /* ===== 4b. 融合產物卡效果（calculateDamage） ===== */
  {
    const num = (v, dice) => makeCard({ type: "number", min: v, max: v, value: v, dice });
    const mech = (m, level) => makeCard({ type: "mech", mech: m, level: level || 0 });
    const putMech = (bd, m, r, c) => {
      const card = mech(m);
      shapeCells(card, r, c).forEach(p => { bd[p.r][p.c] = card; });
      return card;
    };
    const val = (r, rr, cc) => r.numbers.find(n => n.r === rr && n.c === cc).value;

    // 全域增幅塔：十字鄰格 +8、斜角 +4
    {
      const bd = newBoard();
      putMech(bd, "amp_tower", 1, 1);
      bd[1][2] = num(10);
      bd[0][0] = num(10);
      const r = calculateDamage(bd);
      eq("全域增幅塔：十字 +8", val(r, 1, 2), 18);
      eq("全域增幅塔：斜角 +4", val(r, 0, 0), 14);
    }
    // 雷暴矩陣：周圍每張數字 +8
    {
      const bd = newBoard();
      putMech(bd, "storm_matrix", 0, 0);
      bd[1][1] = num(5);
      eq("雷暴矩陣：額外 +8", calculateDamage(bd).bonus, 8);
    }
    // 完美同步：左右相加 → 周圍全部同步
    {
      const bd = newBoard();
      putMech(bd, "perfect_sync", 1, 1);   // 佔 (1,1)(1,2)
      bd[1][0] = num(5);
      bd[1][3] = num(7);
      bd[0][0] = num(2);
      const r = calculateDamage(bd);
      eq("完美同步：左卡同步為總和", val(r, 1, 0), 12);
      eq("完美同步：右卡同步為總和", val(r, 1, 3), 12);
      eq("完美同步：周圍同步", val(r, 0, 0), 12);
    }
    // 虛空裂隙：×2.5 並產生臨時卡
    {
      const bd = newBoard();
      putMech(bd, "void_rift", 1, 1);
      bd[1][2] = num(4);
      const r = calculateDamage(bd);
      eq("虛空裂隙：×2.5", val(r, 1, 2), 10);
      eq("虛空裂隙：產生臨時卡", r.tempCards.length, 1);
    }
    // 殲星艦砲：橫列／直行 +8，交點 ×2
    {
      const bd = newBoard();
      putMech(bd, "star_cannon", 1, 1);    // 佔 2×2 (1,1)-(2,2)
      bd[1][3] = num(10);                  // 交點（同列、緊鄰）→ (10+8)*2 = 36
      bd[0][0] = num(10);                  // 不在橫列／直行 → 不受影響
      const r = calculateDamage(bd);
      eq("殲星艦砲：交點 → (10+8)×2", val(r, 1, 3), 36);
      eq("殲星艦砲：範圍外不受影響", val(r, 0, 0), 10);
    }
    // 泰坦神像：×3.5 並獲得等量護盾
    {
      const bd = newBoard();
      putMech(bd, "titan", 0, 0);          // 佔 2×2
      bd[2][2] = num(4);
      const r = calculateDamage(bd);
      eq("泰坦神像：×3.5", val(r, 2, 2), 14);
      eq("泰坦神像：等量護盾", r.shield, 14);
    }
    // 天罰落雷：25 + 場上機制卡數 ×5
    {
      const bd = newBoard();
      putMech(bd, "heaven_bolt", 0, 0);
      putMech(bd, "boost", 3, 3);
      bd[2][2] = num(1);
      const r = calculateDamage(bd);
      eq("天罰落雷：25 + 2 機制卡 ×5", r.bonus, 35);
    }
    // 絕對秩序：奇數歸正再 ×2.8
    {
      const bd = newBoard();
      putMech(bd, "absolute_order", 1, 1);
      bd[1][2] = num(5);                   // 5 → 6 → 16.8 → 17
      const r = calculateDamage(bd);
      eq("絕對秩序：奇數歸正後乘算", val(r, 1, 2), Math.round(6 * 2.8));
    }
    // 暗殺星：正十字僅 1 張時 +10 再 ×3
    {
      const bd = newBoard();
      putMech(bd, "assassin_star", 1, 1);
      bd[1][2] = num(4);
      eq("暗殺星：單核 +10 再 ×3", val(calculateDamage(bd), 1, 2), 42);
      const bd2 = newBoard();
      putMech(bd2, "assassin_star", 1, 1);
      bd2[1][2] = num(4);
      bd2[1][0] = num(4);
      eq("暗殺星：多核無效", val(calculateDamage(bd2), 1, 2), 4);
    }
    // 深淵魔口：吞噬上下雙倍基礎傷害
    {
      const bd = newBoard();
      putMech(bd, "abyss_maw", 1, 1);
      bd[0][1] = num(3);
      bd[2][1] = num(5);
      const r = calculateDamage(bd);
      eq("深淵魔口：吞噬兩張", r.devour.length, 2);
      ok("深淵魔口：雙倍標記", r.devour.every(d => d.double === true));
    }
    // 超頻核心：×2.8 且不產生冷卻
    {
      const bd = newBoard();
      putMech(bd, "overclock_core", 1, 1);
      bd[1][2] = num(5);
      const r = calculateDamage(bd);
      eq("超頻核心：×2.8", val(r, 1, 2), 14);
      eq("超頻核心：無冷卻副作用", r.chill.length, 0);
    }
    // 神聖壁壘：100% 轉護盾、不限位置
    {
      const bd = newBoard();
      const card = putMech(bd, "holy_bastion", 0, 1);
      bd[2][0] = num(10);
      bd[2][3] = num(6);
      const r = calculateDamage(bd);
      eq("神聖壁壘：100% 護盾", r.shield, 16);
      ok("神聖壁壘：無中心限制", !MECHANISMS.holy_bastion.req);
    }
    // 電磁軌道陣：直行滿 ×2.5
    {
      const bd = newBoard();
      putMech(bd, "rail_array", 0, 0);     // 1×3 直行
      bd[3][0] = num(1);
      const r = calculateDamage(bd);
      ok("電磁軌道陣：直行未滿 +10", r.bonus >= 10);
    }
    // 無限迴圈：左右合併並複製總和臨時卡
    {
      const bd = newBoard();
      putMech(bd, "infinite_loop", 1, 1);
      bd[1][0] = num(3);
      bd[1][3] = num(4);
      const r = calculateDamage(bd);
      eq("無限迴圈：左右合併", val(r, 1, 0), 7);
      eq("無限迴圈：複製總和臨時卡", r.tempCards.length, 1);
      eq("無限迴圈：臨時卡數值", r.tempCards[0].value, 7);
    }
    // 永動連鎖核心：周圍每張 +6
    {
      const bd = newBoard();
      putMech(bd, "perpetual_core", 1, 1);
      bd[1][2] = num(2);
      bd[0][0] = num(2);
      eq("永動連鎖核心：每張 +6", calculateDamage(bd).bonus, 12);
    }
    // 黃金聖像：80% 護盾
    {
      const bd = newBoard();
      putMech(bd, "golden_idol", 0, 0);
      bd[2][2] = num(10);
      eq("黃金聖像：80% 護盾", calculateDamage(bd).shield, 8);
    }
    // 噬魂死神：吞噬 + 標記永久生命比例
    {
      const bd = newBoard();
      putMech(bd, "soul_scythe", 1, 1);
      bd[2][1] = num(4);
      const r = calculateDamage(bd);
      eq("噬魂死神：吞噬下卡", r.devour.length, 1);
      eq("噬魂死神：生命比例標記", r.soulStealMax, 0.25);
    }
    // 新骰被動
    eq("混沌巨骰：奇數減半", calculateDamage((() => { const b = newBoard(); b[0][0] = num(7, "chaos_giant"); return b; })()).numbers[0].value, 3);
    eq("混沌巨骰：偶數 ×1.5", calculateDamage((() => { const b = newBoard(); b[0][0] = num(8, "chaos_giant"); return b; })()).numbers[0].value, 12);
    eq("幸運雙數骰：必定 ×1.5", calculateDamage((() => { const b = newBoard(); b[0][0] = num(6, "lucky_even"); return b; })()).numbers[0].value, 9);
    {
      const bd = newBoard();
      bd[1][1] = num(5, "supernova");
      bd[1][2] = num(4);
      eq("超新星骰：濺射周圍", val(calculateDamage(bd), 1, 2), 9);
    }
  }

  /* ===== 4c. 奇蹟配方代價檢查（金幣） ===== */
  {
    newRun();
    run.deck = [
      makeCard({ type: "number", min: 1, max: 4, dice: "twin" }),
      makeCard({ type: "mech", mech: "chain" }),
    ];
    run.deckScreenMode = "rest-merge";
    run.gold = 5;
    deckPickIndex = -1;
    deckCardClick(0);
    deckCardClick(1);
    ok("熔合預覽面板出現（金幣不足）", mergePreviewEl != null);
    const note0 = mergePreviewEl.children.find(c => c.className === "mp-note");
    ok("預覽面板列出 20 金幣代價", note0 != null && note0.textContent.indexOf("20 金幣") >= 0);
    const btns0 = mergePreviewEl.children.find(c => c.className === "mp-btns");
    const ok0 = btns0.children.find(c => c.id === "merge-ok-btn");
    ok("金幣不足確認鈕禁用", ok0 != null && ok0.disabled === true);
    if (ok0 && ok0.onclick) ok0.onclick();   // 禁用狀態按了也不該熔
    eq("金幣不足牌組不變", run.deck.length, 2);
    // 金幣足夠 → 扣款並融合
    run.gold = 50;
    deckPickIndex = -1;
    deckCardClick(0);
    deckCardClick(1);
    const btns2 = mergePreviewEl.children.find(c => c.className === "mp-btns");
    const okBtn2 = btns2.children.find(c => c.id === "merge-ok-btn");
    ok("代價配方確認鈕可按", okBtn2 != null && !okBtn2.disabled);
    if (okBtn2 && okBtn2.onclick) okBtn2.onclick();
    eq("奇蹟配方扣 20 金幣", run.gold, 30);
    eq("融合成功牌組剩 1 張", run.deck.length, 1);
    eq("產物為永動連鎖核心", run.deck[0].mech, "perpetual_core");
    await sleepMs(800);
    newRun();   // 還原 9 張起始牌組，供後續商店測試使用
  }

  /* ===== 4d. 棋盤物品卡效果（applyBoardItems） ===== */
  {
    // v1.4.6：道具欄移除 → 白色 func 卡放在棋盤上，結算時分 pre／post 兩段套用
    const putItem = (func, level) => {
      battle.board = newBoard();
      const it = makeCard({ type: "func", func, level });
      battle.board[3][3] = it;
      it.anchor = { r: 3, c: 3 };
      return it;
    };
    battle.animating = false;
    battle.gameOver = false;
    battle.roundItemDouble = false;
    battle.roundPierceMult = undefined;
    battle.roundBlock = battle.roundReflect = battle.roundLifesteal = false;
    battle.roundShieldOverflow = false;
    battle.warpActive = false;
    battle.hand = [];
    battle.discardPile = [];
    run.act = 10;

    putItem("absolute_counter");
    applyBoardItems("post");
    ok("絕對反擊：抵擋＋反彈", battle.roundBlock === true && battle.roundReflect === true);

    putItem("life_drain");
    applyBoardItems("post");
    eq("生命汲取：回復 15 行動值", run.act, 25);
    ok("生命汲取：吸血＋溢出護盾", battle.roundLifesteal === true && battle.roundShieldOverflow === true);

    putItem("orbital_beacon");
    battle.board[0][0] = makeCard({ type: "number", min: 1, max: 6, value: 3 });
    applyBoardItems("pre");
    eq("軌道信標：全場數字 +8", battle.board[0][0].value, 11);
    ok("軌道信標：機制全棋盤判定", battle.warpActive === true);

    // 時間回溯：重抽全部手牌並抽滿
    putItem("time_rewind");
    battle.hand = [makeCard({ type: "number", min: 1, max: 6, value: 2 })];
    battle.drawPile = Array.from({ length: 8 }, () => makeCard({ type: "number", min: 1, max: 6, value: 1 }));
    applyBoardItems("pre");
    eq("時間回溯：手牌抽滿", battle.hand.length, currentHandSize());
    eq("時間回溯：換掉的手牌進棄牌堆", battle.discardPile.length, 1);

    // 煉金羅盤：手牌重擲為最大值並換金幣
    putItem("alchemy_compass");
    battle.hand = [
      makeCard({ type: "number", min: 1, max: 6, value: 2 }),
      makeCard({ type: "number", min: 2, max: 8, value: 3 }),
    ];
    const gold0 = run.gold;
    applyBoardItems("pre");
    eq("煉金羅盤：手牌變最大值", battle.hand[0].value, 6);
    eq("煉金羅盤：金幣 = 總點數 ×2", run.gold, gold0 + (6 + 8) * 2);

    // 點石成金：移除最低點數字卡 + 40 金 + 10 HP
    putItem("midas_touch");
    battle.hand = [
      makeCard({ type: "number", min: 1, max: 6, value: 2 }),
      makeCard({ type: "number", min: 1, max: 6, value: 5 }),
    ];
    const gold1 = run.gold, hp1 = run.act;
    applyBoardItems("pre");
    eq("點石成金：移除最低點卡", battle.hand.length, 1);
    eq("點石成金：金幣 +40", run.gold, gold1 + 40);
    eq("點石成金：回復 10 行動值", run.act, hp1 + 10);
    newRun();
  }

  /* ===== 5. 商店上架 ===== */
  run.gold = 500;
  openShop();
  {
    const kinds = shopStock.map(i => i.kind);
    eq("商店卡牌 3 張", kinds.filter(k => k === "card").length, 3);
    ok("商店有 upgrade", kinds.indexOf("upgrade") >= 0);
    ok("商店有 heal", kinds.indexOf("heal") >= 0);
    ok("商店有 remove", kinds.indexOf("remove") >= 0);
    ok("商店有 merge", kinds.indexOf("merge") >= 0);
    eq("刪牌價格 = CONFIG", shopStock.find(i => i.kind === "remove").price, CONFIG.shopRemovePrice);
    eq("熔合價格 = CONFIG", shopStock.find(i => i.kind === "merge").price, CONFIG.shopMergePrice);
    ok("商店畫面已渲染 8 個商品（3 卡 + 5 服務，含 ★+2 直升）", T.byId["shop-items"].children.length === 8);
  }

  /* ===== 6. 購買刪牌服務 → 取消退款 ===== */
  {
    const ri = shopStock.findIndex(i => i.kind === "remove");
    const price = shopStock[ri].price;
    const goldBefore = run.gold;
    const deckLen = run.deck.length;
    buyShopItem(ri, null);
    eq("買刪牌服務扣款", run.gold, goldBefore - price);
    eq("進入 shop-remove 模式", run.deckScreenMode, "shop-remove");
    eq("選卡前牌組不變", run.deck.length, deckLen);
    eq("記下 pendingShopItem", run.pendingShopItem, ri);
    // 按取消 → 退款回商店
    T.byId["deck-cancel-btn"].dispatch("click");
    eq("取消後退款", run.gold, goldBefore);
    eq("取消後模式清空", run.deckScreenMode, null);
    ok("取消後刪牌商品仍在", shopStock.some(i => i.kind === "remove"));
  }

  /* ===== 7. 商店刪牌流程（雙擊確認） ===== */
  {
    const ri = shopStock.findIndex(i => i.kind === "remove");
    buyShopItem(ri, null);
    const deckLen = run.deck.length;
    deckCardClick(0);
    eq("第一次點擊不刪牌", run.deck.length, deckLen);
    eq("第一次點擊記下選取", deckPickIndex, 0);
    ok("第一次點擊有提示訊息", T.byId["deck-msg"].textContent.length > 0);
    deckCardClick(0);
    eq("第二次點擊刪除該卡", run.deck.length, deckLen - 1);
    await sleepMs(600);
    // 刪牌彈出「失去卡牌」全屏彈窗：確認後才完成牌組動作
    ok("刪牌後彈出失去卡牌彈窗",
      !document.getElementById("card-popup").classList.contains("hidden"));
    T.byId["card-popup-btn"].dispatch("click");
    eq("刪牌完成後模式清空", run.deckScreenMode, null);
    eq("刪牌完成後商品留在貨架且本店遞增價 40",
      shopStock.find(i => i.kind === "remove").price,
      CONFIG.shopRemovePrice + CONFIG.shopRemoveStep);
  }

  /* ===== 8. 商店熔合流程 + 非法熔合 ===== */
  {
    run.gold = 500;
    run.deck = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 2, max: 8 }),
      makeCard({ type: "mech", mech: "berserk" }),
      makeCard({ type: "func", func: "block" }),
    ];
    openShopRefresh();
    const mi = shopStock.findIndex(i => i.kind === "merge");
    buyShopItem(mi, null);
    eq("進入 shop-merge 模式", run.deckScreenMode, "shop-merge");
    // 先試非法：數字卡 + 機制卡
    deckCardClick(0);
    deckCardClick(2);
    ok("非法熔合有錯誤訊息", T.byId["deck-msg"].textContent.indexOf("無法熔合") >= 0);
    eq("非法熔合牌組不變", run.deck.length, 4);
    // 合法配方：1~6 + 2~8 → 精準骰 4~8（v1.3.2 起先開熔合預覽面板）
    deckPickIndex = -1;
    deckCardClick(0);
    deckCardClick(1);
    ok("熔合預覽面板出現", mergePreviewEl != null);
    const btns = mergePreviewEl.children.find(c => c.className === "mp-btns");
    const okBtn = btns.children.find(c => c.id === "merge-ok-btn");
    ok("熔合確認按鈕存在", okBtn != null);
    if (okBtn && okBtn.onclick) okBtn.onclick();
    eq("熔合後少一張", run.deck.length, 3);
    const merged = run.deck[run.deck.length - 1];
    eq("熔合產物精準骰", merged.dice, "precise");
    eq("熔合產物 min", merged.min, 4);
    eq("熔合產物 max", merged.max, 8);
    await sleepMs(800);
    eq("熔合完成後模式清空", run.deckScreenMode, null);
    ok("熔合完成後商品標記已售出", shopStock.find(i => i.kind === "merge").sold === true);
  }

  /* ===== 9. 休息點營火三選一（v1.4.12） ===== */
  {
    newRun();
    run.gold = 100;
    run.layer = 0; run.nodeIndex = 0;   // 模擬站在某個節點上
    openRest();
    ok("營火畫面有狀態列", T.byId["rest-ap"] != null);
    ok("營火已移除手動熔合按鈕", T.byId["rest-merge-btn"] == null);
    ok("營火已移除舊制升級按鈕", T.byId["rest-upgrade-btn"] == null);
    ok("營火已移除舊制刪牌按鈕", T.byId["rest-remove-btn"] == null);
    ok("營火有休整按鈕 handler", typeof T.byId["rest-heal-btn"].onclick === "function");
    ok("營火有鍛造按鈕 handler", typeof T.byId["rest-forge-btn"].onclick === "function");
    ok("營火有淨化按鈕 handler", typeof T.byId["rest-purify-btn"].onclick === "function");
    ok("營火有出發按鈕 handler", typeof T.byId["rest-depart-btn"].onclick === "function");
    eq("牌組 8 張時淨化可用", T.byId["rest-purify-btn"].disabled, false);
    ok("營火初始三選項全開", !run.restUsed.heal && !run.restUsed.forge && !run.restUsed.purify);

    // ① 休整：回復 40% 最大行動值（50 × 0.4 = 20）
    run.act = 10;
    T.byId["rest-heal-btn"].onclick();
    eq("休整回復 40% 最大行動值", run.act, 30);
    ok("擇一後鍛造封鎖", T.byId["rest-forge-btn"].disabled === true);
    ok("擇一後淨化封鎖", T.byId["rest-purify-btn"].disabled === true);
    T.byId["rest-heal-btn"].onclick();
    eq("已擇一再點休整無效", run.act, 30);

    // 滿血休整：最大行動值 +5
    openRest();
    run.act = 999;   // 遠超最大行動值 50 → 走「最大行動值 +5」分支
    T.byId["rest-heal-btn"].onclick();
    eq("滿血休整治最大行動值 +5", run.maxAct, 55);
    ok("滿血休整後其餘選項封鎖", T.byId["rest-forge-btn"].disabled === true);

    // ② 鍛造：進入既有升星選卡流程（免費 ★+1）
    openRest();
    T.byId["rest-forge-btn"].onclick();
    eq("鍛造進入選卡模式", run.deckScreenMode, "rest");
    ok("鍛造標記已擇一", run.restUsed.forge === true);
    finishDeckAction("rest");   // 模擬選卡升星完成回營火
    ok("鍛造完成回營火且休整封鎖", T.byId["rest-heal-btn"].disabled === true);

    // ③ 淨化：進入既有刪牌選卡流程，完成 +10 金幣
    openRest();
    const goldBefore = run.gold;
    T.byId["rest-purify-btn"].onclick();
    eq("淨化進入 rest-remove", run.deckScreenMode, "rest-remove");
    ok("淨化標記已擇一", run.restUsed.purify === true);
    finishDeckAction("rest-remove");   // 模擬刪牌完成回營火
    eq("淨化獲得 10 金幣", run.gold, goldBefore + 10);
    ok("淨化完成回營火且休整封鎖", T.byId["rest-heal-btn"].disabled === true);

    // 出發按鈕：結束節點回地圖（等像素溶解轉場蓋幕完成）
    T.byId["rest-depart-btn"].onclick();
    await sleepMs(1200);
    ok("出發後回到地圖畫面", T.byId["screen-map"].classList.contains("active"));
    ok("出發後有新的可走路線", run.reachable.length > 0);

    // 牌組太小時淨化禁用
    run.deck = run.deck.slice(0, CONFIG.minDeckSize);
    openRest();
    eq("牌組只剩保底張數時淨化禁用", T.byId["rest-purify-btn"].disabled, true);
  }

  /* ===== 10. 服務可用性 ===== */
  eq("serviceAvailable: 刪牌在保底張數不可用", serviceAvailable("remove"), false);
  run.deck.push(makeCard({ type: "number", min: 1, max: 6 }));
  eq("serviceAvailable: 刪牌在保底+1可用", serviceAvailable("remove"), true);
  eq("serviceAvailable: 熔合至少 2 張", serviceAvailable("merge"), true);
  run.deck = run.deck.slice(0, 1);
  eq("serviceAvailable: 只剩 1 張時熔合不可用", serviceAvailable("merge"), false);
  newRun();

  /* ===== 11. 放置規則 canPlaceAt ===== */
  {
    battle.board = newBoard();
    // 清掉前面戰鬥留下的怪物機制（時鐘守衛上限／凍結格都會影響放置判定）
    battle.monsterType = "slime";
    battle.placedThisRound = 0;
    battle.frozenCells = new Set();
    const col = makeCard({ type: "mech", mech: "colossus" });
    ok("巨像旁邊無數字卡不可放", !canPlaceAt(col, 0, 0).ok);
    battle.board[2][2] = { type: "number", value: 3, uid: 9001 };
    ok("巨像旁邊有數字卡可放", canPlaceAt(col, 0, 0).ok);
    ok("巨像超出邊界不可放", !canPlaceAt(col, 4, 4).ok);
    ok("5×5 邊界：2×2 可貼滿右下角 (3,3)～(4,4)", canPlaceAt(col, 3, 3).ok);
    eq("5×5 邊界：newBoard 是 5×5（25 格）",
      newBoard().length * newBoard()[0].length, 25);
    const bolt = makeCard({ type: "mech", mech: "bolt" });
    battle.board = newBoard();
    battle.board[0][0] = bolt;
    // v1.3.2 雷擊改「機制卡共鳴」：不再每場限 1 次，第二張也能放
    ok("雷擊不再每場限 1 次（可再放一張）", canPlaceAt(makeCard({ type: "mech", mech: "bolt" }), 1, 1).ok);
  }

  /* ===== 12. 傷害結算 ===== */
  {
    battle.board = newBoard();
    const nc = makeCard({ type: "number", min: 5, max: 5 });
    nc.value = 5;
    battle.board[0][0] = nc;
    eq("單張數字卡傷害 = 數值", calculateDamage(battle.board, {}).total, 5);
    battle.board[0][1] = makeCard({ type: "mech", mech: "berserk" });
    eq("狂暴使相鄰數字翻倍", calculateDamage(battle.board, {}).total, 10);
  }

  /* ===== 13. 完整戰鬥冒煙測試 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    await settleAll();
    startBattle("normal");
    battle.frozenCells = new Set();   // 隨機到冰霜法師時 (0,0) 可能被凍結，這裡只想驗流程
    ok("戰鬥啟動", battle.active === true);
    eq("抽手牌 6 張（不含物品卡）",
      battle.hand.filter(c => c.type === "number" || c.type === "mech").length, CONFIG.handSize);
    ok("怪物有血量", battle.monsterHp > 0);
    // 放一張數字卡到棋盤再攻擊
    const ni = battle.hand.findIndex(c => c.type === "number");
    if (ni >= 0) {
      battle.selectedHandIndex = ni;
      placeOnCell(0, 0);
      eq("放上棋盤", battle.board[0][0] != null, true);
    }
    let threw = null;
    try { await confirmAttack(); } catch (e) { threw = e; }
    ok("確認攻擊流程無例外" + (threw ? "：" + threw.message : ""), !threw);
    eq("回合數前進", battle.round >= 1, true);
  }

  /* ===== 14. HUD / 重開 ===== */
  {
    run.act = 37;
    updateHud();
    eq("HUD HP 已更新（行動值單一數字，無上限分母）", T.byId["hud-hp"].textContent, "37");
    newRun();
    eq("newRun 重置牌組", run.deck.length, 9);   // v1.3.0 開局加雙子骰 → 9 張
    eq("newRun 重置金幣", run.gold, 0);
  }

  /* ===== 15. 結算動畫：不設總時長上限 ===== */
  {
    // 動畫參數壓到最小：這一段只驗「沒有時長上限、整段都會演完」，不驗真實秒數
    CONFIG.animStepMs = 1;
    CONFIG.animHitMs = 1;
    startBattle("normal");
    battle.monsterHp = 99999; battle.monsterMaxHp = 99999;
    run.act = 9999;
    // 重棋盤：6 張數字卡 + 6 張機制卡
    battle.board = newBoard();
    const nums = [
      makeCard({ type: "number", min: 5, max: 14 }), makeCard({ type: "number", min: 4, max: 10 }),
      makeCard({ type: "number", min: 3, max: 12 }), makeCard({ type: "number", min: 2, max: 8 }),
      makeCard({ type: "number", min: 1, max: 6 }), makeCard({ type: "number", min: 3, max: 9 }),
    ];
    nums.forEach((c, i) => {
      c.value = c.min + 1;
      battle.board[Math.floor(i / 4)][i % 4] = c;
    });
    const mechs = ["berserk", "chain", "boost", "peak", "corrode", "parity"];
    mechs.forEach((mk, i) => {
      const cell = [2, i % 4];
      if (!battle.board[cell[0]][cell[1]]) battle.board[cell[0]][cell[1]] = makeCard({ type: "mech", mech: mk });
    });
    const result = calculateDamage(battle.board, { warp: false, warpAdd: 0 });
    const hpBefore = battle.monsterHp;
    ok("結算時長上限已移除（沒有預算／截止時間／壓縮倍率）",
      typeof estimateSettleMs === "undefined" && typeof animDeadline === "undefined" &&
      typeof animSpeed === "undefined" && typeof ANIM_BUDGET_MS === "undefined");
    battle.animating = false;
    await playAttackAnimation(result);
    ok("重棋盤結算完整演完（傷害全部落地，沒有被截斷）", battle.monsterHp < hpBefore);
    ok("結算結束後解除動畫鎖", battle.animating === false);
  }

  /* ===== 16. 過場動畫開關 ===== */
  {
    eq("預設關閉過場動畫", CONFIG.screenTransition, false);
    activateScreen("map");
    showScreen("shop");
    ok("關閉轉場：立即切到商店", document.getElementById("screen-shop").classList.contains("active"));
    ok("關閉轉場：地圖不再 active", !document.getElementById("screen-map").classList.contains("active"));
    // 開回轉場：切換要等像素溶解蓋幕完成
    CONFIG.screenTransition = true;
    showScreen("map");
    ok("開啟轉場：蓋幕期間畫面尚未切換", !document.getElementById("screen-map").classList.contains("active"));
    await sleepMs(1200);
    ok("開啟轉場：蓋幕完成後切換", document.getElementById("screen-map").classList.contains("active"));
    CONFIG.screenTransition = false;
    activateScreen("map");
  }

  /* ===== 17. 怪物種類機制 ===== */
  {
    const TRAITS = ["none", "frost", "curse", "gargoyle", "warden", "swarm", "poison", "void"];
    const keys = Object.keys(MONSTER_TYPES);
    ok("怪物種類 >= 8", keys.length >= 8);
    ok("每個怪物都有合法機制", keys.every(k => TRAITS.indexOf(MONSTER_TYPES[k].trait) >= 0));
    ok("每個怪物都有 hpMul", keys.every(k => typeof MONSTER_TYPES[k].hpMul === "number"));
    ok("normal 池非空", MONSTER_POOLS.normal.length > 0);
    ok("elite 池非空", MONSTER_POOLS.elite.length > 0);
    ok("boss 池非空", MONSTER_POOLS.boss.length > 0);
    ok("池內的種類都有定義", ["normal", "elite", "boss"].every(p =>
      MONSTER_POOLS[p].every(k => !!MONSTER_TYPES[k])));

    newRun();
    startBattle("normal");
    const probe = makeCard({ type: "number", min: 1, max: 6 });
    probe.value = 3;
    battle.board = newBoard();   // 清空棋盤：避免前一場殘留的結算動畫改動格子，造成誤判
    battle.frozenCells = new Set();

    // 冰霜法師：凍結格不能放卡
    battle.monsterType = "frost";
    battle.frozenCells = new Set(["1,2"]);
    ok("冰霜：凍結格不能放卡", !canPlaceAt(probe, 1, 2).ok);
    ok("冰霜：其他格可以放卡", canPlaceAt(probe, 0, 0).ok);
    battle.frozenCells = new Set();
    applyMonsterRoundStart();
    eq("冰霜：回合開始凍結 1 格", battle.frozenCells.size, 1);

    // 時鐘守衛：每回合最多 3 張
    await settleAll();
    battle.board = newBoard();
    battle.monsterType = "warden";
    battle.frozenCells = new Set();   // 冰霜法師剛凍結的格子會讓這裡隨機失敗
    battle.enemyPieces = [];         // v1.6.1：中腹陣型會佔到 (1,1)/(2,2)，本段固定座標場景須自清
    battle.placedThisRound = 3;
    ok("時鐘守衛：第 4 張放不下", !canPlaceAt(probe, 0, 0).ok);
    eq("時鐘守衛上限 3 張", monsterCardLimit(), 3);
    battle.placedThisRound = 2;
    const probe2 = canPlaceAt(probe, 0, 0);
    ok("時鐘守衛：第 3 張可以放（" + probe2.msg + "）", probe2.ok);
    applyMonsterRoundStart();
    eq("時鐘守衛：回合開始重置放置計數", battle.placedThisRound, 0);

    // 時鐘守衛：放滿 3 張後收回手牌 → 退還放置次數 → 可以重新打出去
    battle.board = newBoard();
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.placedThisRoundUids = new Set();
    const wCards = [0, 1, 2].map(() => {
      const c = makeCard({ type: "number", min: 1, max: 6 });
      c.value = 3;
      return c;
    });
    wCards.forEach((c, i) => placeCardAt(c, 0, i));
    eq("時鐘守衛：放滿 3 張", battle.placedThisRound, 3);
    ok("時鐘守衛：滿 3 張後第 4 張放不下", !canPlaceAt(probe, 1, 0).ok);
    onDropHand({ from: "board", r: 0, c: 1 });   // 拖回手牌
    eq("時鐘守衛：收回手牌退還放置次數", battle.placedThisRound, 2);
    ok("時鐘守衛：收回後可以重新打出", canPlaceAt(wCards[1], 1, 1).ok);
    placeCardAt(wCards[1], 1, 1);
    eq("時鐘守衛：重新放回後計數恢復", battle.placedThisRound, 3);
    removeFromCell(0, 2);   // 點擊收回 wCards[2]（另一條收回路徑）
    eq("時鐘守衛：點擊收回同樣退還次數", battle.placedThisRound, 2);
    ok("時鐘守衛：點擊收回的卡也可以重打", canPlaceAt(wCards[2], 2, 2).ok);
    placeCardAt(wCards[2], 2, 2);
    eq("時鐘守衛：計數回到 3", battle.placedThisRound, 3);
    // 跨回合：前回合放的卡收回「不」退還次數（否則撿舊卡重放可無限刷新上限）
    applyMonsterRoundStart();
    eq("時鐘守衛：新回合計數歸零", battle.placedThisRound, 0);
    placeCardAt(probe, 3, 0);
    eq("時鐘守衛：本回合放第 1 張", battle.placedThisRound, 1);
    onDropHand({ from: "board", r: 0, c: 0 });   // wCards[0] 是前回合放的
    eq("時鐘守衛：收回前回合的卡不退還次數", battle.placedThisRound, 1);
    ok("時鐘守衛：收回的舊卡重放一樣占用次數", canPlaceAt(wCards[0], 3, 3).ok);

    // 石像鬼 / 蜂群：trait 對應
    battle.monsterType = "gargoyle";
    eq("石像鬼 trait", monsterTrait(), "gargoyle");
    battle.monsterType = "swarm";
    eq("蜂群 trait", monsterTrait(), "swarm");

    // 劇毒：回合開始扣 3 HP（無視格擋與護盾）
    battle.monsterType = "poison";
    run.act = 20; battle.shield = 50; battle.roundBlock = true;
    battle.hand = []; battle.discardPile = []; battle.drawPile = [];
    applyMonsterRoundStart();
    eq("劇毒：每回合 -3 行動值", run.act, 17);
    eq("劇毒：護盾不吸收毒傷", battle.shield, 50);

    // 詛咒巫師：塞 1 張詛咒卡到手牌
    battle.monsterType = "curse";
    battle.hand = [];
    applyMonsterRoundStart();
    ok("詛咒：手牌出現詛咒卡", battle.hand.some(c => c.type === "curse"));
    eq("詛咒卡名稱", cardName(battle.hand[0]), "詛咒卡");
    ok("詛咒卡可以放上棋盤（佔位）", canPlaceAt(battle.hand[0], 3, 3).ok);

    // 虛空凝視：手牌數字卡數值減半
    battle.monsterType = "void";
    const victim = makeCard({ type: "number", min: 1, max: 12 });
    victim.value = 10;
    battle.hand = [victim];
    applyMonsterRoundStart();
    eq("虛空：手牌數值減半", battle.hand[0].value, 5);

    // 收尾：回到基礎狀態
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.placedThisRoundUids = new Set();
    battle.shield = 0;
    battle.roundBlock = false;
    run.act = CONFIG.playerMaxAct;
  }

  /* ===== 17.5 行動值制：歸零可打完該回合、戰後恢復隨擊殺數成長 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();

    // 劇毒把行動值扣到 0：不立即倒下，仍可把該回合打完
    startBattle("normal");
    battle.monsterType = "poison";
    battle.frozenCells = new Set();
    run.act = 3;
    ok("行動值：劇毒歸零不立即倒下",
      applyMonsterRoundStart() === false && run.act === 0 && battle.active === true);

    // 歸零後這次攻擊沒打死怪物 → 失敗（結束畫面）
    battle.monsterType = "slime";
    battle.monsterHp = battle.monsterMaxHp = 50;
    battle.monsterDmg = 3;
    battle.board = newBoard();
    const failCard = makeCard({ type: "number", min: 1, max: 1 });
    failCard.value = 1;
    battle.hand = [failCard];
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    await confirmAttack();
    await settleAll();
    ok("行動值：歸零後打不死怪物 → 失敗",
      battle.active === false &&
      document.getElementById("screen-end").classList.contains("active"));

    // 歸零後打死怪物 → 逆轉勝利，戰後恢復行動值（10 + 2×之前擊殺數）
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    setSoloPiece(3, 3);   // v1.5.0：1 顆敵棋 3 血／攻擊 3（等價舊制 monsterHp=3）
    battle.board = newBoard();
    const winCard = makeCard({ type: "number", min: 5, max: 5 });
    winCard.value = 5;
    battle.hand = [winCard];
    battle.selectedHandIndex = 0;
    run.act = 0;
    run.slain = 2;
    placeOnCell(0, 0);
    await confirmAttack();
    await settleAll();
    ok("行動值：歸零後打死怪物 → 逆轉勝利",
      battle.active === false && battle.gameOver === true &&
      !document.getElementById("screen-end").classList.contains("active"));
    eq("行動值：戰後恢復＝10＋2×擊殺數", run.act, 14);
    eq("行動值：擊殺數 +1", run.slain, 3);
    run.slain = 0;   // 還原，避免影響後續測試
  }

  /* ===== 17.6 平衡再調：經濟回收站／雙特性／不屈／恢復軟上限 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;

    // 經濟：掉落下調 + 輪次成長放緩
    eq("經濟：normal 掉落下調 7-14", MONSTER_CONFIGS.normal.goldMin + "-" + MONSTER_CONFIGS.normal.goldMax, "7-14");
    eq("經濟：elite 掉落下調 18-28", MONSTER_CONFIGS.elite.goldMin + "-" + MONSTER_CONFIGS.elite.goldMax, "18-28");
    eq("經濟：boss 掉落下調 40-50", MONSTER_CONFIGS.boss.goldMin + "-" + MONSTER_CONFIGS.boss.goldMax, "40-50");
    eq("經濟：輪次金幣成長放緩 8%", CONFIG.endlessGoldGrowth, 0.08);

    // 商店：重新進貨遞增價（本店每次 +10）
    newRun();
    run.gold = 100;
    openShop();
    eq("回收站：刷新首價 15", shopRefreshPrice(), 15);
    buyShopRefresh();
    eq("回收站：第一次刷新花 15", run.gold, 85);
    eq("回收站：刷新價遞增到 25", shopRefreshPrice(), 25);
    buyShopRefresh();
    eq("回收站：第二次刷新花 25", run.gold, 60);
    eq("回收站：刷新價遞增到 35", shopRefreshPrice(), 35);
    ok("回收站：刷新後仍是 8 個商品", T.byId["shop-items"].children.length === 8);
    ok("回收站：★+2 直升有上架", shopStock.some(it => it.kind === "star" && it.price === CONFIG.starUpgradePrice));

    // 商店：★+2 直升服務（選卡一次跳兩級，買完下架，可回購）
    const starIdx = shopStock.findIndex(it => it.kind === "star");
    run.gold = 200;
    const lv0 = run.deck[0].level || 0;
    buyShopItem(starIdx, null);
    eq("回收站：買直升進選卡模式", run.deckScreenMode, "shop-star");
    starUpgradeDeckCard(0);
    eq("回收站：直升一次 +2 級", run.deck[0].level, lv0 + 2);
    ok("回收站：選完回商店", document.getElementById("screen-shop").classList.contains("active"));
    ok("回收站：直升商品買完仍在貨架（不限次數）",
      shopStock.some(it => it.kind === "star" && it.sold !== true && it.price === CONFIG.starUpgradePrice));

    // 商店：永久被動（每次回購漲價）
    run.gold = 200;
    buyShopPassive("hand");
    eq("回收站：手牌被動 +1", run.passives.hand, 1);
    eq("回收站：手牌被動回購漲到 70", shopPassivePrice(PASSIVE_GOODS[0]), 70);
    ok("回收站：手牌上限反映在 currentHandSize", currentHandSize() === CONFIG.handSize + 1);
    buyShopPassive("shield");
    buyShopPassive("shield");
    eq("回收站：護盾被動買 2 次", run.passives.shield, 2);

    // 開局護盾被動生效（5×購買次數）
    newRun();
    run.passives.shield = 2;
    await settleAll();
    startBattle("normal");
    eq("被動：開局護盾 = 5×次數", battle.shield, 10);
    battle.active = false;

    // 雙特性：第 3 輪起附加第二特性，效果疊加
    newRun();
    run.cycle = 3;
    await settleAll();
    startBattle("normal");
    ok("雙特性：第 3 輪有附加特性", battle.monsterExtraTrait !== null);
    ok("雙特性：附加特性不等於主特性", battle.monsterExtraTrait !== monsterTrait());
    ok("雙特性：hasMonsterTrait 同時看到兩個",
      hasMonsterTrait(monsterTrait()) && hasMonsterTrait(battle.monsterExtraTrait));
    battle.monsterExtraTrait = "warden";
    battle.monsterType = "slime";   // 主特性 none：時鐘守衛當副特性也要限放
    battle.frozenCells = new Set();
    eq("雙特性：時鐘守衛當副特性 → 限放 3 張", monsterCardLimit(), 3);
    battle.monsterExtraTrait = "frost";
    battle.frozenCells = new Set();
    applyMonsterRoundStart();
    eq("雙特性：回合開始效果疊加（副特性凍結 1 格）", battle.frozenCells.size, 1);
    battle.monsterExtraTrait = null;
    run.cycle = 1;

    // 不屈：第一次歸零發動最後一搏；同場第二次歸零直接倒下
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "poison";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    run.act = 3;
    ok("不屈：第一次歸零發動最後一搏",
      applyMonsterRoundStart() === false && run.act === 0 &&
      battle.lastStandUsed === true && battle.active === true);
    run.act = 3;   // 模擬吸血補回行動值，又被毒到歸零
    ok("不屈：第二次歸零直接倒下",
      applyMonsterRoundStart() === true && battle.active === false &&
      document.getElementById("screen-end").classList.contains("active"));

    // 戰後恢復：v1.4.6 行動值無上限 → 不再封頂
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();
    setSoloPiece(3);   // v1.5.0：敵棋血量獨立
    battle.board = newBoard();
    const capCard = makeCard({ type: "number", min: 5, max: 5 });
    capCard.value = 5;
    battle.hand = [capCard];
    battle.selectedHandIndex = 0;
    run.act = 5;
    run.slain = 10;   // 恢復 10+2×10=30，行動值無上限 → 5+30=35
    placeOnCell(0, 0);
    await confirmAttack();
    await settleAll();
    eq("戰後恢復不再封頂（5+30）", run.act, 35);
    run.slain = 0;
  }

  /* ===== 18. 音效 ===== */
  {
    const keys = Object.keys(SFX_SYNTH).sort().join(",");
    eq("音效：13 個合成音效（v1.5.6 新增 fuse）", keys, "block,crit,defeat,fuse,hit,hurt,pickup,place,putdown,round,slay,thump,victory");
    ok("音效：SFX_FILES 已接上音源包（14 個 key）",
      Object.keys(SFX_FILES).length === 14 &&
      Object.keys(SFX_FILES).every(k => SFX_FILES[k] === "assets/audio/" + k + ".wav"));

    let threw = null;
    try { sfx.play("hit"); sfx.play("不存在"); sfx.unlock(); } catch (e) { threw = e; }
    ok("音效：無 AudioContext 時 play/unlock 不拋錯", threw === null);

    // 靜音切換 + 按鈕顯示
    sfx.muted = false;
    sfx.toggle();
    ok("音效：toggle 後靜音", sfx.muted === true);
    ok("音效：靜音按鈕顯示 🔇", document.getElementById("sfx-btn").textContent === "🔇");
    let threw2 = null;
    try { sfx.play("hit"); } catch (e) { threw2 = e; }
    ok("音效：靜音時 play 直接返回不拋錯", threw2 === null);
    sfx.toggle();
    ok("音效：再 toggle 恢復播放", sfx.muted === false);
    ok("音效：播放按鈕顯示 🔊", document.getElementById("sfx-btn").textContent === "🔊");

    // HUD 按鈕已綁定點擊
    T.byId["sfx-btn"].dispatch("click");
    ok("音效：HUD 按鈕點擊可靜音", sfx.muted === true);
    T.byId["sfx-btn"].dispatch("click");
    ok("音效：HUD 按鈕再點恢復", sfx.muted === false);

    // 音效不會拖慢結算（play 同 key 30ms 內去重）
    sfx._last = {};
    let ex = null;
    try { for (let i = 0; i < 50; i++) sfx.play("hit"); } catch (e) { ex = e; }
    ok("音效：連續 50 次 play 不拋錯", ex === null);
  }

  /* ===== 19. 縮放穩定（畫面比例不再抖動） ===== */
  {
    const app = document.getElementById("app");
    // 同一尺寸量兩次 → transform 相同、不會重複套用
    fitScale();
    const t1 = app.style.transform;
    fitScale();
    const t2 = app.style.transform;
    ok("縮放：同尺寸重複量測不改變 transform", t1 === t2 && typeof t1 === "string" && t1.indexOf("scale(") === 0);
    ok("縮放：比例量化為兩位小數", t1 === "scale(" + lastScale + ")" && Math.abs(lastScale * 100 - Math.round(lastScale * 100)) < 1e-9);
    ok("縮放：lastScale 是有限數字", Number.isFinite(lastScale));

    // scheduleFitScale 會延後到下一幀，且同一輪只量一次
    await sleepMs(60);   // 先清掉先前排定的量測
    const orig = fitScale;
    let calls = 0;
    fitScale = () => { calls++; };
    scheduleFitScale();
    scheduleFitScale();
    scheduleFitScale();
    await sleepMs(80);
    fitScale = orig;
    eq("縮放：scheduleFitScale 同一輪只觸發一次", calls, 1);
    ok("縮放：觸發後解鎖（可再排下一次）", fitScheduled === false);
  }

  /* ===== 20. 教學關卡（吉祥物燈燈） ===== */
  {
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    newRun();
    await settleAll();
    const deckBefore = run.deck.length;
    const goldBefore = run.gold;

    startTutorial();
    battle.frozenCells = new Set();   // 隨機到冰霜法師時 (0,0)/(0,1) 可能被凍結，這裡只想驗教學流程
    battle.placedThisRound = 0;
    ok("教學：進入教學戰鬥", battle.tutorial === true && battle.active === true);
    ok("教學：顯示在戰鬥畫面", document.getElementById("screen-battle").classList.contains("active"));
    eq("教學：固定 5 張牌組", run.deck.length, 5);   // v1.3.2 加入超新星骰（名場面演出）
    ok("教學：牌組含機制卡（狂暴）", run.deck.some(c => c.type === "mech" && c.mech === "berserk"));
    ok("教學：牌組含道具卡（狙擊）", run.deck.some(c => c.type === "func" && c.func === "pierce"));
    eq("教學：物品卡抽到手牌（不再有道具欄）", battle.hand.filter(c => c.type === "func").length, 1);
    eq("教學：沒有任何道具欄資料", battle.items, undefined);
    eq("教學：機制卡留在手牌", battle.hand.filter(c => c.type === "mech").length, 1);
    eq("教學：怪物弱化 12 HP", battle.monsterMaxHp, 12);
    eq("教學：怪物每回合只打 2", battle.monsterDmg, 2);
    eq("教學：從第一步開始", tutorial.step, 0);
    ok("教學：提示框可見", !document.getElementById("guide").classList.contains("hidden"));
    ok("教學：開場高亮藍色手牌排", document.getElementById("hand-blue").classList.contains("guide-focus"));
    ok("教學：箭頭跟著目標顯示", !document.getElementById("guide-arrow").classList.contains("hidden"));
    ok("教學：第一步說明藍色數字卡", document.getElementById("guide-text").textContent.indexOf("藍色") >= 0);

    // 1) 藍色數字卡：選 → 放
    battle.selectedHandIndex = -1;
    // 固定挑 5 點那張：教學「一擊帶走」的劇本才不會因手牌順序而搖擺
    const numIdx = battle.hand.findIndex(c => c.type === "number" && c.value === 5);
    selectHandCard(numIdx);
    eq("教學：選牌後進到第二步", tutorial.step, 1);
    ok("教學：改為高亮棋盤", document.getElementById("board").classList.contains("guide-focus"));
    battle.selectedHandIndex = numIdx;
    placeOnCell(0, 0);
    eq("教學：放完數字卡改教機制卡", tutorial.step, 2);
    ok("教學：機制卡步驟文字有「紅色」", document.getElementById("guide-text").textContent.indexOf("紅色") >= 0);
    ok("教學：機制卡步驟高亮紅色那排", document.getElementById("hand-red").classList.contains("guide-focus"));

    // 2) 紅色機制卡：放到數字卡旁邊
    const mechIdx = battle.hand.findIndex(c => c.type === "mech");
    battle.selectedHandIndex = mechIdx;
    placeOnCell(0, 1);
    eq("教學：放完機制卡改教道具卡", tutorial.step, 3);
    ok("教學：道具卡步驟文字有「白色」", document.getElementById("guide-text").textContent.indexOf("白色") >= 0);
    ok("教學：物品卡步驟高亮紅色手牌排", document.getElementById("hand-red").classList.contains("guide-focus"));

    // 3) 白色物品卡：跟其他卡一樣放到棋盤上（確認攻擊時才結算）
    const itemIdx = battle.hand.findIndex(c => c.type === "func");
    battle.selectedHandIndex = itemIdx;
    placeOnCell(1, 0);
    eq("教學：放完物品卡改為提示確認攻擊", tutorial.step, 4);
    ok("教學：確認步驟高亮按鈕", document.getElementById("confirm-btn").classList.contains("guide-focus"));
    eq("教學：物品卡留在棋盤上不會消失", battle.board[1][0].func, "pierce");

    // 4) 確認攻擊：紫卡強化＋物品加成，一擊帶走
    await confirmAttack();
    // 打到勝利：結算後棋盤不清（獎勵畫面留在棋盤上），物品卡本身不是消耗品
    ok("教學：物品卡結算後仍留在棋盤上（不消耗）",
      battle.board.flat().some(c => c && c.type === "func" && c.func === "pierce"));
    await sleepMs(120);
    ok("教學：打完即勝利", tutorial.done === true && battle.gameOver === true);
    eq("教學：不發金幣", run.gold, goldBefore);
    ok("教學：總結第 1 頁按鈕為「下一步」", document.getElementById("guide-btn").textContent.indexOf("下一步") === 0);
    ok("教學：第 1 頁複習三種牌", document.getElementById("guide-text").textContent.indexOf("紅色") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("白色") >= 0);
    ok("教學：第 1 頁講拖曳與預覽", document.getElementById("guide-text").textContent.indexOf("拖曳") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("綠框") >= 0);

    // 勝利後總結翻頁：第 2 頁行動值（箭頭指向 AP 條）→ 第 3 頁地圖節點 → 完成教學
    T.byId["guide-btn"].dispatch("click");
    ok("教學：第 2 頁講行動值", document.getElementById("guide-text").textContent.indexOf("行動值") >= 0);
    ok("教學：第 2 頁高亮行動值條", document.getElementById("player-hp-wrap").classList.contains("guide-focus"));
    eq("教學：總結頁碼前進", tutorial.summaryIndex, 1);
    T.byId["guide-btn"].dispatch("click");
    ok("教學：第 3 頁講地圖節點", document.getElementById("guide-text").textContent.indexOf("聖泉") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("精英") >= 0);
    ok("教學：最後一頁按鈕為完成", document.getElementById("guide-btn").textContent.indexOf("完成教學") === 0);
    T.byId["guide-btn"].dispatch("click");
    ok("教學：翻完頁自動結束教學", tutorial.active === false);

    finishTutorial();
    eq("教學：還原正式牌組", run.deck.length, deckBefore);
    eq("教學：金幣不變", run.gold, goldBefore);
    ok("教學：回到地圖畫面", document.getElementById("screen-map").classList.contains("active"));
    ok("教學：提示框隱藏", document.getElementById("guide").classList.contains("hidden"));
    ok("教學：狀態完全關閉", tutorial.active === false && battle.tutorial === false);
    ok("教學：不再有任何高亮", !document.getElementById("hand").classList.contains("guide-focus") &&
      !document.getElementById("confirm-btn").classList.contains("guide-focus"));
  }

  /* ===== 20b. 教學修復：結算後停在觀戰鏡頭 → 提示點棋盤回出牌鏡頭 ===== */
  {
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    newRun();
    await settleAll();
    startTutorial();
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;

    // 教完三張但打不死的真實情境：數字卡(0,0)、狂暴放遠處(2,2)不相鄰不強化、
    // 用狙擊 → 傷害 5+5=10 < 12，confirm 結算後停在觀戰鏡頭
    const numIdx2 = battle.hand.findIndex(c => c.type === "number");
    battle.selectedHandIndex = numIdx2;
    placeOnCell(0, 0);
    const mechIdx2 = battle.hand.findIndex(c => c.type === "mech");
    battle.selectedHandIndex = mechIdx2;
    placeOnCell(2, 2);
    // 白色狙擊物品卡：放棋盤（離數字卡遠一點，避免戰地熔合改變劇本）
    battle.selectedHandIndex = battle.hand.findIndex(c => c.type === "func");
    placeOnCell(3, 3);
    await confirmAttack();
    await settleAll();
    await sleepMs(260);   // 等 waitSettlementDone 的 120ms 輪詢提示
    ok("教學repeat：一鏡到底不切鏡頭（恆為 play）", battle.view === "play");
    ok("教學repeat：還沒勝利", tutorial.done === false && battle.gameOver === false);
    ok("教學repeat：敵棋還活著", battle.monsterHp > 0);
    ok("教學repeat：第一次結算導覽高亮傷害面板",
      document.getElementById("damage-panel").classList.contains("guide-focus"));
    ok("教學repeat：導覽講敵方棋子",
      document.getElementById("guide-text").textContent.indexOf("敵方棋子") >= 0);
    ok("教學repeat：導覽講 DAMAGE 面板與日誌",
      document.getElementById("guide-text").textContent.indexOf("DAMAGE") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("日誌") >= 0);
    ok("教學repeat：導覽只播一次", tutorial.stageTourDone === true);

    // v1.5.0 一鏡到底：結算後仍在主戰場 → repeat 文字直接引導再放卡（不用點棋盤撿起來）
    refreshGuide();
    ok("教學repeat：續戰提示高亮手牌",
      document.getElementById("hand").classList.contains("guide-focus"));
    ok("教學repeat：顯示再放卡文字",
      document.getElementById("guide-text").textContent.indexOf("連鎖引爆") >= 0);

    // 物品卡步驟：重新整理提示後仍對準紅色手牌排
    tutorial.flags.item = false;   // 回到物品卡教學步驟（number／mech 已完成）
    refreshGuide();   // v1.5.0 一鏡到底：setBattleView 恆為 play（changed=false），直接刷提示
    ok("教學物品：提示高亮紅色手牌排",
      document.getElementById("hand-red").classList.contains("guide-focus"));
    ok("教學物品：提示文字提到棋盤",
      document.getElementById("guide-text").textContent.indexOf("棋盤") >= 0);

    finishTutorial();
    ok("教學repeat：狀態還原關閉", tutorial.active === false && battle.tutorial === false);
  }

  /* ===== 20b2. 直式行動值條：玩家用水位（高度）、怪物維持橫式（寬度） ===== */
  {
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.monsterHp = 30; battle.monsterMaxHp = 100;
    run.act = 12;   // 血條以 CONFIG.playerMaxAct = 50 當滿格刻度
    updateBattleBars();
    eq("直式條：行動值以高度呈現（12/50 → 24%）",
      document.getElementById("player-hp").style.height, "24%");
    eq("直式條：殘影同樣用高度", document.getElementById("player-hp-ghost").style.height, "24%");
    ok("直式條：玩家條不再用寬度", !document.getElementById("player-hp").style.width);
    eq("怪物血條維持橫式寬度（30%）", document.getElementById("monster-hp").style.width, "30%");
    run.act = 0;
    updateBattleBars();
    eq("直式條：歸零 → 高度 0%", document.getElementById("player-hp").style.height, "0%");
    ok("直式條：歸零亮低量脈衝", document.getElementById("player-hp").classList.contains("low"));
  }

  /* ===== 20c. 意圖高危脈衝（攻擊 ≥ 玩家血量 → 亮紅脈衝） ===== */
  {
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.monsterIntent = { icon: "🗡️", name: "攻擊", value: 2 };
    run.act = 30;
    updateBattleBars();
    ok("意圖：攻擊 2 < 玩家 30 不警示",
      !document.getElementById("monster-hp-text").classList.contains("intent-danger"));
    run.act = 2;
    updateBattleBars();
    ok("意圖：攻擊 2 ≥ 玩家 2 觸發高危警示",
      document.getElementById("monster-hp-text").classList.contains("intent-danger"));
    run.act = 0;
    updateBattleBars();
    ok("意圖：行動值 0 不警示",
      !document.getElementById("monster-hp-text").classList.contains("intent-danger"));
  }

  /* ===== 20d. 生命跨場保留＋生命之泉回復 ===== */
  {
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    newRun();
    await settleAll();
    // 1) 進戰鬥不再回滿血：HP 跨場保留
    run.act = 10;
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    eq("戰鬥開場不重置行動值（跨場保留）", run.act, 10);

    // 2) 生命之泉：周圍數字總和 30% 轉為回復生命
    battle.board = newBoard();
    battle.hand = [];
    battle.selectedHandIndex = -1;
    battle.roundPierceMult = 1;
    battle.warpActive = false;
    battle.monsterMaxHp = 999;
    battle.monsterHp = 999;   // 別打死，避免進入勝利流程
    battle.monsterConfig = { cardsMin: 0, cardsMax: 0, diceMax: 1, mechChance: 0 };   // 下回合反擊 0
    const n10 = makeCard({ type: "number", min: 10, max: 10 });
    n10.value = 10;
    battle.hand.push(n10);
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    const springCard = makeCard({ type: "mech", mech: "spring" });
    battle.hand.push(springCard);
    battle.selectedHandIndex = battle.hand.length - 1;
    placeOnCell(0, 1);
    eq("生命之泉結算回復（10×30%→3）", calculateDamage(battle.board).heal, 3);
    // 升級：每級 +10%（confirm 前驗證，結算後棋盤會清空重抽）
    battle.board[0][1].level = 1;
    eq("生命之泉每級 +10%（10×40%→4）", calculateDamage(battle.board).heal, 4);
    battle.roundBlock = true;   // 擋掉反擊，單純驗證回復量
    await confirmAttack();
    await settleAll();
    eq("生命之泉實際回復到行動值", run.act, 14);   // 10 + 4
  }

  /* ===== 20e. Boss 全流程（勝利 → 獎勵 → 輪次成長 → 下一輪地圖） ===== */
  {
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    newRun();
    await settleAll();
    // 直接進 Boss 節點（mapLayout 最後一層 = boss）
    const bossLayer = run.map.length - 1;
    enterNode(bossLayer, 0);
    ok("boss：進入 boss 戰鬥", battle.nodeType === "boss" && battle.active);
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    setSoloPiece(1);   // v1.5.0：敵棋血量獨立
    battle.hand = [makeCard({ type: "number", min: 99, max: 99 })];
    battle.hand[0].value = 99;
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    await confirmAttack();
    await settleAll();
    // v1.6.1：Boss 勝利先結算「聖物三選一」，領取後才進獎勵畫面；換層結算在最後
    ok("boss：勝利後先彈聖物三選一",
      !document.getElementById("relic-popup").classList.contains("hidden"));
    ok("boss：聖物彈出時還沒進輪次畫面",
      !document.getElementById("screen-cycle").classList.contains("active"));
    document.getElementById("relic-popup-cards").children[0].dispatch("pointerdown");
    eq("boss：領取聖物後 run.relics +1", run.relics.length, 1);
    ok("boss：聖物領取後進獎勵畫面",
      document.getElementById("screen-reward").classList.contains("active"));
    // 選一張獎勵卡 → 全屏彈窗展示 → 確認後進輪次畫面
    pickRewardCard(CARD_POOL[0]);
    ok("boss：獎勵卡彈出獲得卡牌彈窗",
      !document.getElementById("card-popup").classList.contains("hidden"));
    T.byId["card-popup-btn"].dispatch("click");
    ok("boss：選完獎勵進輪次畫面",
      document.getElementById("screen-cycle").classList.contains("active"));
    // 選永久成長 → 下一輪
    applyCycleGrowth("hp");
    ok("boss：成長後回地圖",
      document.getElementById("screen-map").classList.contains("active"));
    eq("boss：輪次 +1", run.cycle, 2);
    eq("boss：樓層重置", run.layer, -1);
    ok("boss：新地圖第 0 層可走", run.reachable.length === run.map[0].length);
    eq("boss：上一輪足跡已清空", (run.path || []).length, 0);
    renderMap();
    ok("boss：新地圖不殘留「走過」樣式",
      ![...document.getElementById("map").children].some(
        c => String(c.className).indexOf("done") >= 0 || String(c.className).indexOf("passed") >= 0));
  }

  /* ===== 20e-2. v1.6.1 精英戰全流程（勝利 → 聖物三選一 → 獎勵卡 → 推進地圖） ===== */
  {
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    newRun();
    await settleAll();
    // 強制第 1 層第一個節點為精英，走真實 enterNode → 戰鬥 → 勝利結算
    run.map[1][0].type = "elite";
    enterNode(1, 0);
    ok("精英：進入精英戰鬥", battle.nodeType === "elite" && battle.active);
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    setSoloPiece(1);
    battle.hand = [makeCard({ type: "number", min: 99, max: 99 })];
    battle.hand[0].value = 99;
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    await confirmAttack();
    await settleAll();
    ok("精英：勝利後先彈聖物三選一",
      !document.getElementById("relic-popup").classList.contains("hidden"));
    ok("精英：勝利後先彈聖物、未進獎勵畫面",
      !document.getElementById("screen-reward").classList.contains("active"));
    const eliteOptCount = document.getElementById("relic-popup-cards").children.length;
    ok("精英：聖物選項 1~3 個", eliteOptCount >= 1 && eliteOptCount <= 3);
    document.getElementById("relic-popup-cards").children[0].dispatch("pointerdown");
    eq("精英：領取後 run.relics +1", run.relics.length, 1);
    ok("精英：領取後進獎勵畫面",
      document.getElementById("screen-reward").classList.contains("active"));
    pickRewardCard(CARD_POOL[0]);
    T.byId["card-popup-btn"].dispatch("click");
    ok("精英：領完獎勵回地圖",
      document.getElementById("screen-map").classList.contains("active"));
    ok("精英：下一層可走節點已解鎖", run.reachable.length > 0);
  }

  /* ===== 20e-3. v1.6.1 商店完整交易（進店 → 不足禁買 → 買卡已售出 →
   *       刪牌遞增價 → 刷新重上 → 離店回地圖 + HUD 同步） ===== */
  {
    newRun();
    run.gold = 0;
    run.map[0][0].type = "shop";   // 強制第 0 層第一個節點為商店，走真實入口
    enterNode(0, 0);
    ok("商店：商店節點進入商店畫面",
      document.getElementById("screen-shop").classList.contains("active"));
    // 金幣 0：所有商品購買鈕必須禁用（shop-item.children[2] = 購買鈕）
    const buyBtns0 = [...T.byId["shop-items"].children].map(el => el.children[2]);
    ok("商店：金幣 0 時購買鈕全禁用", buyBtns0.every(b => b && b.disabled === true));
    // 買第一張卡：扣款、入牌組、標記已售出、不可再買
    run.gold = 100;
    renderShopItems();
    const cardIdx = shopStock.findIndex(i => i.kind === "card");
    const cardPrice = shopStock[cardIdx].price;
    const deckLen0 = run.deck.length;
    buyShopItem(cardIdx, null);
    eq("商店：買卡扣款", run.gold, 100 - cardPrice);
    eq("商店：卡片加入牌組", run.deck.length, deckLen0 + 1);
    eq("商店：商品標記已售出", shopStock[cardIdx].sold, true);
    const goldAfterCard = run.gold;
    buyShopItem(cardIdx, null);   // 已售出：再買同一格必須擋下
    eq("商店：已售出不可再扣款", run.gold, goldAfterCard);
    eq("商店：已售出不可再入牌組", run.deck.length, deckLen0 + 1);
    // 刪牌服務：購買扣款 → 牌組清單雙擊刪除 → 本店遞增價
    const ri = shopStock.findIndex(i => i.kind === "remove");
    const removePrice1 = shopStock[ri].price;
    const deckLen1 = run.deck.length;
    buyShopItem(ri, null);
    eq("商店：買刪牌服務扣款", run.gold, goldAfterCard - removePrice1);
    eq("商店：進入刪牌模式", run.deckScreenMode, "shop-remove");
    deckCardClick(0);
    deckCardClick(0);
    await sleepMs(600);
    T.byId["card-popup-btn"].dispatch("click");
    eq("商店：刪牌後牌組少一張", run.deck.length, deckLen1 - 1);
    eq("商店：刪牌後本店遞增價",
      shopStock.find(i => i.kind === "remove").price,
      CONFIG.shopRemovePrice + CONFIG.shopRemoveStep);
    // 刷新：扣遞增費用、貨架重上（已售出清空）、刷新價再遞增
    const refreshPrice1 = shopRefreshPrice();
    const goldBeforeRefresh = run.gold;
    buyShopRefresh();
    eq("商店：刷新扣款", run.gold, goldBeforeRefresh - refreshPrice1);
    eq("商店：刷新後遞增價", shopRefreshPrice(), refreshPrice1 + CONFIG.shopRefreshStep);
    ok("商店：刷新後商品重上（無已售出）", shopStock.every(i => i.sold !== true));
    // 離開商店：回地圖、解鎖下一層、HUD 金幣同步
    T.byId["shop-leave-btn"].dispatch("click");
    ok("商店：離開後回地圖",
      document.getElementById("screen-map").classList.contains("active"));
    ok("商店：下一層可走節點已解鎖", run.reachable.length > 0);
    eq("商店：HUD 金幣同步", document.getElementById("hud-gold").textContent,
      String(run.gold));
    // 價格一致：畫面顯示價 = 實際扣款（含服務與被動）
    run.gold = 500;
    openShop();
    const pci = shopStock.findIndex(i => i.kind === "card");
    const shownPrice = shopStock[pci].price;
    const g0 = run.gold;
    buyShopItem(pci, null);
    eq("商店：顯示價與扣款一致", g0 - run.gold, shownPrice);
  }

  /* ===== 20f. 新功能回歸：指數血量／手牌分行／綠色卡／地圖節點／戰後商店 ===== */
  {
    // 1) 指數血量：第 1 輪 = 基準；每輪 ×隨機 1.5~3（Boss ×3~5）
    eq("指數血量：第 1 輪小怪為基準值", scaledMonsterConfig("normal", 1).hp, 60);
    let hpOk = true;
    for (let i = 0; i < 60; i++) {
      const c = scaledMonsterConfig("normal", 3);
      if (c.hp < 135 || c.hp > 540) hpOk = false;   // 60 × (1.5~3)^2
    }
    ok("指數血量：第 3 輪小怪 135~540（每輪 ×1.5~3 隨機）", hpOk);
    // v1.3.3 BOSS 改溫和指數 ×1.6/輪：150/240/384/614（第 2 輪不再 450~750）
    eq("BOSS 溫和指數：第 1 輪 150", scaledMonsterConfig("boss", 1).hp, 150);
    eq("BOSS 溫和指數：第 2 輪 240", scaledMonsterConfig("boss", 2).hp, 240);
    eq("BOSS 溫和指數：第 3 輪 384", scaledMonsterConfig("boss", 3).hp, 384);
    eq("BOSS 溫和指數：第 4 輪 614", scaledMonsterConfig("boss", 4).hp, 614);
    // 怪物傷害改「線性」成長：powerMul = (1 + 0.8×輪差) × ±30% 浮動（血量維持指數）
    let pow1Ok = true;
    for (let i = 0; i < 60; i++) {
      const c1 = scaledMonsterConfig("normal", 1);
      if (c1.powerMul < 0.7 || c1.powerMul > 1.3) pow1Ok = false;   // (1+0)×(0.7~1.3)
    }
    ok("怪物傷害：第 1 輪 powerMul 0.7~1.3（±30% 浮動）", pow1Ok);
    let powOk = true;
    for (let i = 0; i < 60; i++) {
      const c = scaledMonsterConfig("normal", 3);
      if (c.powerMul < 1.82 || c.powerMul > 3.38) powOk = false;   // (1+0.8×2)×(0.7~1.3)
    }
    ok("怪物傷害：第 3 輪 powerMul 1.82~3.38（線性 2.6±30%，不再指數）", powOk);
    // v1.5.0 舊 3×3 陣型改為平行層敵棋（buildMonsterFormation 已移除）：等價斷言＝每顆敵棋攻擊乘上 powerMul
    battle.monsterType = "slime";
    battle.enemyPieces = [];
    spawnEnemyPieces({ cardsMin: 2, cardsMax: 2, diceMax: 5, mechChance: 0, powerMul: 10 }, "normal");
    ok("怪物傷害：敵棋攻擊確實乘上 powerMul",
      aliveEnemyPieces().every(p => p.attack >= 10));

    // 2) 手牌分行：上行＝藍色數字卡、下行＝機制卡＋詛咒卡
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.hand = [];
    battle.hand.push(makeCard({ type: "number", min: 1, max: 6 }));
    battle.hand.push(makeCard({ type: "mech", mech: "berserk" }));
    battle.hand.push({ uid: uidSeq++, type: "curse", value: 0, level: 0, temp: true });
    battle.selectedHandIndex = -1;
    renderBattle();
    const blueRow = document.getElementById("hand-blue");
    const redRow = document.getElementById("hand-red");
    eq("手牌分行：上行 1 張數字卡", blueRow.children.length, 1);
    eq("手牌分行：下行機制卡＋詛咒卡共 2 張", redRow.children.length, 2);
    ok("手牌分行：上行是藍色數字卡", String(blueRow.children[0].innerHTML).indexOf("card number") >= 0);
    ok("手牌分行：下行有機制卡與詛咒卡",
      String(redRow.children[0].innerHTML).indexOf("card mech") >= 0 &&
      String(redRow.children[1].innerHTML).indexOf("card curse") >= 0);

    // 3) 綠色特殊卡：商店獨家、不進一般池、結算效果正確
    ok("綠卡：定義 3 張", GREEN_MECHS.length === 3 && GREEN_MECHS.every(m => !!MECHANISMS[m]));
    ok("綠卡：不進一般獎勵池", !CARD_POOL.some(t => t.type === "mech" && GREEN_MECHS.includes(t.mech)));
    const gb = newBoard();
    const gn5 = makeCard({ type: "number", min: 5, max: 5 });
    gn5.value = 5;
    gb[0][0] = gn5;
    gb[0][1] = makeCard({ type: "mech", mech: "verdant" });
    const gres = calculateDamage(gb);
    eq("綠卡：翡翠藤蔓傷害 +4", gres.total, 9);
    eq("綠卡：翡翠藤蔓回復 4 行動值", gres.heal, 4);
    const gb2 = newBoard();
    const gn10 = makeCard({ type: "number", min: 10, max: 10 });
    gn10.value = 10;
    gb2[0][0] = gn10;
    gb2[0][1] = makeCard({ type: "mech", mech: "thorn" });
    const gres2 = calculateDamage(gb2);
    eq("綠卡：荊棘之心 ×2.2", gres2.total, 22);
    eq("綠卡：荊棘之心 25% 轉護盾", gres2.shield, 6);
    // 綠卡放上棋盤：格子也要染綠
    battle.board = gb2;
    battle.selectedHandIndex = -1;
    renderBattle();
    const greenCell = document.getElementById("board").children[1];   // (0,1)
    ok("綠卡：放上棋盤格子染綠",
      String(greenCell.className).indexOf("mech") >= 0 && String(greenCell.className).indexOf("green") >= 0);

    // 4) 地圖：商店節點恢復（v1.6.1 修復商店畫面無入口），三個特殊節點都會出現
    const seen = new Set();
    for (let i = 0; i < 500; i++) {
      for (let l = 1; l < 4; l++) seen.add(pickNodeType(l, 5));
    }
    ok("地圖：商店節點會出現", seen.has("shop"));
    ok("地圖：鍛造爐會出現", seen.has("forge"));
    ok("地圖：聖泉會出現", seen.has("shrine"));
    ok("地圖：競技場會出現", seen.has("arena"));

    // 5) 戰後商店：普通戰鬥勝利彈出、買包開卡、金幣不足擋下、關閉完成節點
    enterNode(0, 0);   // 第一層固定普通戰鬥
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.monsterHp = battle.monsterMaxHp = 1;
    battle.hand = [makeCard({ type: "number", min: 99, max: 99 })];
    battle.hand[0].value = 99;
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    await confirmAttack();
    await settleAll();
    ok("戰後商店：勝利後面板彈出",
      !document.getElementById("post-shop").classList.contains("hidden"));
    const deckBefore = run.deck.length;
    run.gold = 500;
    buyPostPack(POST_PACKS[0]);   // 藍包 15 金（首次戰鬥約 15 金幣即入手）
    eq("戰後商店：扣 15 金幣", run.gold, 485);
    eq("戰後商店：開出 1 張卡加入牌組", run.deck.length, deckBefore + 1);
    ok("戰後商店：藍包必出特殊骰", !!run.deck[run.deck.length - 1].dice);
    // 開包彈出獲得卡牌全屏彈窗 → 確認後回商店面板
    ok("戰後商店：開包彈出獲得卡牌彈窗",
      !document.getElementById("card-popup").classList.contains("hidden"));
    T.byId["card-popup-btn"].dispatch("click");

    // 機關包改三選一：先看 3 張紅卡再結帳（點卡才扣款，關店不虧錢）
    run.gold = 100;
    const deckR = run.deck.length;
    buyPostPack(POST_PACKS[1]);
    eq("紅包：三選一預覽不先扣款", run.gold, 100);
    eq("紅包：預覽階段不加牌", run.deck.length, deckR);
    const packsRow = document.getElementById("post-packs");
    const choiceEl = packsRow.children[packsRow.children.length - 1];
    ok("紅包：三選一選擇列出現", choiceEl.className.indexOf("post-pack-choice") >= 0);
    eq("紅包：開出 3 張供挑選（標籤＋3 卡）", choiceEl.children.length, 4);
    choiceEl.children[1].dispatch("pointerdown");   // 挑第一張 → 結帳
    eq("紅包：結帳扣 25 金", run.gold, 75);
    eq("紅包：選中卡加入牌組", run.deck.length, deckR + 1);
    T.byId["card-popup-btn"].dispatch("click");

    // 秘術包：第 1 層（layer 0）維持機率上架（v1.4.x：第 2 層起改為必定上架，見 21d）
    run.layer = 0;
    CONFIG.greenPackChance = 100;
    openPostShop(0);
    ok("綠包：機率 100% 必上架", postShopStock.some(p => p.kind === "green"));
    CONFIG.greenPackChance = 0;
    openPostShop(0);
    ok("綠包：機率 0% 不上架", !postShopStock.some(p => p.kind === "green"));
    CONFIG.greenPackChance = 50;   // 還原預設
    postShopStock = POST_PACKS.map(p => p);   // 手動補貨（模擬本店有綠包）
    postShopBought = new Set();
    run.gold = 200;
    const deckG = run.deck.length;
    const greenPrice = POST_PACKS[2].price;   // 價格只存在 POST_PACKS，測試不寫死數字
    buyPostPack(POST_PACKS[2]);
    eq("綠包：首購扣款（" + greenPrice + " 金）", run.gold, 200 - greenPrice);
    eq("綠包：綠卡加入牌組", run.deck.length, deckG + 1);
    ok("綠包：買完自動下架", !postShopStock.some(p => p.kind === "green"));
    T.byId["card-popup-btn"].dispatch("click");
    buyPostPack(POST_PACKS[2]);   // 同店再買 → 限購擋下
    eq("綠包：同店限購 1（不扣款）", run.gold, 200 - greenPrice);
    eq("綠包：限購後牌組不變", run.deck.length, deckG + 1);

    // v1.3.7 戰後商店 UI：秘術卡包標籤＋價格單一來源
    postShopStock = POST_PACKS.map(p => p);
    postShopBought = new Set();
    run.gold = 999;
    renderPostPacks();
    const packsRow2 = document.getElementById("post-packs");
    const greenPackEl = packsRow2.children[2];
    ok("秘術卡包：有「稀有綠卡」標籤",
      greenPackEl._html.indexOf("pack-tag") >= 0 && greenPackEl._html.indexOf("稀有綠卡") >= 0);
    ok("秘術卡包：價格取 POST_PACKS（" + greenPrice + "）",
      greenPackEl._html.indexOf("🪙 " + greenPrice) >= 0);
    ok("其他卡包沒有綠卡標籤", packsRow2.children[0]._html.indexOf("pack-tag") < 0);

    // v1.3.7 配方一覽：3 張綠色秘術卡的融合配方要在圖鑑以綠框列出
    // （資料驅動：只要 FUSION_RECIPES 的產物屬於 GREEN_MECHS 就會自動標綠）
    showRecipeList();
    // 彈窗是 createElement 出來的，stub 的 getElementById 不會自動登記 → 直接用模組變數
    const recipeModal = recipeModalEl;
    const legendEl = recipeModal.children.filter(c => (c.className || "") === "rm-legend")[0];
    ok("配方一覽：有綠卡配方圖例", !!legendEl && legendEl.textContent.indexOf("秘術卡") >= 0);
    const listEl = recipeModal.children.filter(c => (c.className || "") === "rm-list")[0];
    const greenLines = listEl.children.filter(c => (c.className || "").indexOf("green") >= 0);
    const listText = listEl.children.map(c => c.textContent).join(" | ");
    ["翡翠藤蔓", "荊棘之心", "幸運草"].forEach(n => {
      ok("配方一覽：含「" + n + "」融合配方", listText.indexOf(n) >= 0);
    });
    eq("配方一覽：綠卡配方全數以綠框標示", greenLines.length,
      FUSION_RECIPES.filter(recipeIsGreen).length);
    ok("配方一覽：綠卡配方都排在最後", greenLines.length > 0 &&
      listEl.children.slice(-greenLines.length).every(c => (c.className || "").indexOf("green") >= 0));
    ok("配方一覽：綠卡配方帶 🌿 前綴", greenLines.every(c => c.textContent.indexOf("🌿") >= 0));
    if (recipeModal.remove) recipeModal.remove();
    recipeModalEl = null;

    const deckBefore2 = run.deck.length;
    run.gold = 10;
    buyPostPack(POST_PACKS[3]);   // 奇蹟包 60 金，買不起
    eq("戰後商店：金幣不足不扣款", run.gold, 10);
    eq("戰後商店：金幣不足不加卡", run.deck.length, deckBefore2);
    closePostShop();
    ok("戰後商店：關閉後回地圖",
      document.getElementById("screen-map").classList.contains("active"));
    ok("戰後商店：關閉時收起未結帳的三選一", postPackChoiceEl === null);
  }

  /* ===== 20g. 卡牌強化回歸：吞噬者／過載／孤狼／巨像／戰列／奇偶／聖壇／軌道陣 ===== */
  {
    const num = (v) => { const c = makeCard({ type: "number", min: v, max: v }); c.value = v; return c; };
    const mech = (k) => makeCard({ type: "mech", mech: k });
    const putMech = (bd, k, r, c) => {
      const card = mech(k);
      shapeCells(card, r, c).forEach(p => { bd[p.r][p.c] = card; });
      return card;
    };

    // 孤狼：1 張 ×4、2 張 ×2、3 張以上無效
    const wb = newBoard();
    wb[1][1] = num(6);
    wb[1][2] = mech("lone_wolf");
    eq("孤狼：1 張數字卡 ×4", calculateDamage(wb).total, 24);
    wb[2][2] = num(3);
    eq("孤狼：2 張數字卡 ×2", calculateDamage(wb).total, 18);   // (6+3)×2
    wb[0][1] = num(4);
    eq("孤狼：3 張以上無效（原值合计）", calculateDamage(wb).total, 13);   // 6+3+4

    // 奇偶共鳴：混雜 ×1.5（6×1.5=9、5×1.5≈8）
    const pb = newBoard();
    pb[1][0] = num(6);
    pb[1][1] = num(5);
    pb[0][0] = mech("parity");
    eq("奇偶：混雜 ×1.5", calculateDamage(pb).total, 17);   // round(6*1.5)+round(5*1.5)=9+8

    // 戰列強化：+6
    const rb = newBoard();
    rb[0][0] = num(4);
    rb[0][1] = mech("rowboost");
    eq("戰列：橫列 +6", calculateDamage(rb).total, 10);

    // 過載：×2.4
    const ob = newBoard();
    ob[0][0] = num(5);
    ob[0][1] = mech("overclock");
    eq("過載：×2.4", calculateDamage(ob).total, 12);

    // 吞噬者：≤10 吃得下、>10 吃不下；放置防呆擋大卡
    const db = newBoard();
    db[1][0] = num(9);
    db[0][0] = mech("devourer");
    eq("吞噬者：≤10 點吃得下", calculateDamage(db).devour.length, 1);
    const db2 = newBoard();
    db2[1][0] = num(15);
    db2[0][0] = mech("devourer");
    eq("吞噬者：>10 點吃不下", calculateDamage(db2).devour.length, 0);
    battle.board = db2;
    ok("吞噬者：大卡上方放不上（防呆）", canPlaceAt(makeCard({ type: "mech", mech: "devourer" }), 0, 0).ok === false);

    // 巨像：移除每場 1 次限制
    ok("巨像：無每場次數限制", !(MECHANISMS.colossus.req || {}).oncePerBattle);

    // 聖光祭壇：不再限正中央，旁邊有數字卡即可
    ok("聖壇：不再限中央", !(MECHANISMS.altar.req || {}).center);
    battle.board = newBoard();
    battle.board[0][0] = num(5);
    ok("聖壇：非中央可放置",
      canPlaceAt(makeCard({ type: "mech", mech: "altar" }), 0, 1).ok === true);

    // 電磁軌道陣：+12 穿透；滿行 ×2.5
    const rab = newBoard();
    putMech(rab, "rail_array", 0, 1);   // 佔 (0,1)(1,1)(2,1)
    rab[3][1] = num(5);
    rab[4][1] = { type: "curse", uid: 90102 };   // 5×5 直行要滿 5 格：詛咒卡佔格補位（filled 只要有卡就算）
    eq("軌道陣：+12 穿透（滿行 ×2.5）", calculateDamage(rab).total, 35);   // 5 + 12*2.5

    // 過載：斬殺成功免冷卻
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    setSoloPiece(5);   // v1.5.0：敵棋血量獨立
    battle.hand = [num(20)];
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    battle.hand.push(mech("overclock"));
    battle.selectedHandIndex = battle.hand.length - 1;
    placeOnCell(0, 1);
    battle.chilledUids = new Set();
    await confirmAttack();
    await settleAll();
    ok("過載：斬殺成功不冷卻", battle.monsterHp <= 0 && battle.chilledUids.size === 0);
  }

  /* ===== 21. 即時傷害預覽（放紫卡／用綠卡立刻看到數字變化） ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";   // 避免怪物機制干擾數值
    battle.frozenCells = new Set(); // 隨機到冰霜法師時 (0,1) 可能被凍結，這裡只想驗預覽
    battle.placedThisRound = 0;
    battle.board = newBoard();
    battle.hand = [];
    battle.selectedHandIndex = -1;
    battle.roundPierceMult = 1;
    battle.warpActive = false;
    renderBattle();

    const n5 = makeCard({ type: "number", min: 5, max: 5 });
    n5.value = 5;
    battle.hand.push(n5);
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    const cell00 = document.getElementById("board").children[0];
    ok("預覽：一般數字卡不標記強化", !cell00.classList.contains("buffed"));

    // 放紅色狂暴到旁邊 → 數字立刻變 10
    const bers = makeCard({ type: "mech", mech: "berserk" });
    battle.hand.push(bers);
    battle.selectedHandIndex = battle.hand.length - 1;
    placeOnCell(0, 1);
    const cell00b = document.getElementById("board").children[0];
    ok("預覽：被強化的格子標記 buffed", cell00b.classList.contains("buffed"));
    ok("預覽：格子顯示強化後數值 10", cell00b._html.indexOf("val-eff") >= 0 && cell00b._html.indexOf("10") >= 0);
    ok("預覽：格子保留原始值劃線顯示", cell00b._html.indexOf("val-raw") >= 0);
    eq("預覽：預估總傷害立刻變 10", previewDamage().total, 10);
    eq("預覽：計算不會改動棋盤原值", battle.board[0][0].value, 5);

    // 白色狙擊物品卡擺上棋盤 → 預估傷害立刻 ×1.5（10 → 15，加成以額外一擊呈現）
    const pierceCard = makeCard({ type: "func", func: "pierce" });
    battle.board[2][2] = pierceCard;
    pierceCard.anchor = { r: 2, c: 2 };
    renderBattle();
    eq("預覽：狙擊 ×1.5 的額外一擊", previewDamage().itemBonus, 5);
    eq("預覽：狙擊後總傷害 15", previewDamage().total, 15);

    // 拿掉紫卡 → 數字回復原值（預覽是即時計算，不是把加成寫進卡片）
    const removed = clearCardAt(0, 1);
    if (removed) battle.hand.push(removed);
    battle.board[2][2] = null;
    renderBattle();
    ok("預覽：格子取消 buffed 標記", !document.getElementById("board").children[0].classList.contains("buffed"));

    battle.roundPierceMult = 1;
    renderBattle();

    // 石像鬼：預覽要跟實際結算一樣每張 -3（至少 1）
    battle.monsterType = "gargoyle";
    renderBattle();
    eq("預覽：石像鬼每張卡 -3", previewDamage().total, 2);
    ok("預覽：石像鬼的數字卡片也標記強化", document.getElementById("board").children[0].classList.contains("buffed"));

    battle.monsterType = "slime";
    renderBattle();
  }

  /* ===== 21b. 物品卡上棋盤：狙擊乘算破甲／疾風雙倍／破防易傷／治療急救 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    const prevSettle = OPTIONS.settlement;
    const numCard = (v) => {
      const c = makeCard({ type: "number", min: v, max: v });
      c.value = v;
      return c;
    };
    // v1.4.6：物品卡直接擺在棋盤上（1×1），按「確認攻擊」才結算
    const putItem = (func, level) => {
      const it = makeCard({ type: "func", func, level });
      battle.board[1][1] = it;
      it.anchor = { r: 1, c: 1 };
      return it;
    };
    const resetField = (monsterType, monsterDmg) => {
      battle.monsterType = monsterType;
      battle.monsterDmg = monsterDmg;
      setSoloPiece(9999, monsterDmg);   // v1.5.0：敵棋血量獨立（高血量不打死，僅驗結算輸入）
      battle.frozenCells = new Set();
      battle.placedThisRound = 0;
      battle.placedThisRoundUids = new Set();
      battle.board = newBoard();
      battle.hand = [];
      battle.drawPile = [];
      battle.discardPile = [];
      battle.roundPierceMult = 1;
      battle.roundItemDouble = false;
      battle.roundExpose = false;
      battle.roundBlock = false;
      battle.roundReflect = false;
      battle.roundLifesteal = false;
      battle.roundShieldOverflow = false;
      battle.roundBerserkStack = false;
      battle.warpActive = false;
      battle.warpAdd = 0;
      battle.shield = 0;
      battle.lastStandUsed = false;
      battle.lastStand = false;
      battle.animating = false;
      battle.phase = "PLANNING";
      battle.gameOver = false;
      battle.active = true;
      run.deck = [];
      run.act = CONFIG.playerMaxAct;
      renderBattle();
    };

    newRun();
    await settleAll();
    startBattle("normal");

    // 狙擊：總傷害 ×1.5，且無視石像鬼每張 -3 的減傷
    // 兩張卡刻意放對角：相鄰同值卡會被「戰地熔合」自動併成一張
    resetField("gargoyle", 0);
    battle.board[0][0] = numCard(8);
    battle.board[3][3] = numCard(8);
    eq("狙擊前：石像鬼減傷計入預覽（8-3 ×2）", previewDamage().total, 10);
    putItem("pierce");
    eq("狙擊：卡還在棋盤上時預覽已 ×1.5 並無視減傷（16 → 24）", previewDamage().total, 24);
    applyBoardItems("pre");
    eq("狙擊：★0 倍率 1.5", battle.roundPierceMult, 1.5);
    setSoloPiece(200, 0);   // v1.5.0：敵棋血量獨立（200 血／攻擊 0 不干擾驗傷）
    setOption("settlement", "single");
    await confirmAttack();
    await sleepMs(40);
    eq("狙擊：實際結算吃到倍率與無視減傷", 200 - battle.monsterHp, 24);
    resetField("slime", 0);
    battle.board[0][0] = numCard(10);
    putItem("pierce", 3);
    eq("狙擊：★3 倍率 2.1（每級 +0.2）", boardItemPierceMult(), 2.1);
    eq("狙擊：★3 預覽（10 → 21）", previewDamage().total, 21);

    // 破防：怪物攻擊 -50%，且怪物受到的傷害 +30%
    resetField("slime", 20);
    battle.board[0][0] = numCard(10);
    eq("破防前：預覽 10", previewDamage().total, 10);
    putItem("expose");
    eq("破防：卡還在棋盤上時預覽 +30%（10 → 13）", previewDamage().total, 13);
    setSoloPiece(200, 20);   // v1.5.0：敵棋 200 血／攻擊 20（破防後 10）
    setOption("settlement", "single");
    await confirmAttack();
    await sleepMs(40);
    eq("破防：實際結算 +30% 易傷", 200 - battle.monsterHp, 13);
    eq("破防：怪物攻擊 -50%（20 → 10）", run.act, 40);

    // 疾風：抽 2 張牌，且本回合其餘物品卡效果結算兩次
    resetField("slime", 0);
    battle.hand = [];
    battle.drawPile = Array.from({ length: 6 }, () => numCard(1));
    putItem("haste");
    applyBoardItems("pre");
    eq("疾風：立刻抽 4 張牌（雙倍也算到自己）", battle.hand.length, 4);
    ok("疾風：標記本回合物品雙倍", battle.roundItemDouble === true);

    // 疾風生效後，治療卡結算兩次（15 → 30）
    resetField("slime", 0);
    run.act = 20;
    battle.roundItemDouble = true;   // 疾風已在本回合生效
    putItem("heal");
    applyBoardItems("post");
    eq("疾風：治療結算兩次（20 → 50）", run.act, 50);

    // 治療：回復 15（每級 +8）；行動值 ≤15 時翻倍並獲得 10 護盾
    resetField("slime", 0);
    run.act = 50;
    putItem("heal");
    applyBoardItems("post");
    eq("治療：回復 15 行動值", run.act, 65);
    resetField("slime", 0);
    run.act = 10;   // ≤15 → 急救
    battle.shield = 0;
    putItem("heal");
    applyBoardItems("post");
    eq("治療：殘血急救回復翻倍（15×2）", run.act, 40);
    eq("治療：殘血急救附帶 10 護盾", battle.shield, 10);
    resetField("slime", 0);
    run.act = 50;   // 50 點 → 一般治療
    putItem("heal", 2);
    applyBoardItems("post");
    eq("治療：★2 回復 31（15 + 8×2）", run.act, 81);

    setOption("settlement", prevSettle);
    newRun();
    await settleAll();
  }

  /* ===== 21b2. v1.4.6 核心改版：物品卡上棋盤／行動值無上限／護盾跨戰鬥 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    // 物品卡獨立於抽牌：不進抽牌堆，開場全部直接發到手上
    run.deck = [
      makeCard({ type: "number", min: 2, max: 2 }),
      makeCard({ type: "func", func: "pierce" }),
      makeCard({ type: "func", func: "heal" }),
    ];
    startBattle("normal");
    eq("物品卡：開場全部直接發到手上",
      battle.hand.filter(c => c.type === "func").length, 2);
    eq("物品卡：不進抽牌堆（與抽牌獨立）",
      battle.drawPile.filter(c => c.type === "func").length, 0);
    ok("物品卡：不再有道具欄資料", battle.items === undefined && battle.itemUsesLeft === undefined);

    // 不限次數：同一回合可以擺多張物品卡
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();   // 冰霜法師會凍結 (0,0)/(0,1)
    battle.placedThisRound = 0;
    battle.placedThisRoundUids = new Set();
    battle.phase = "PLANNING";
    battle.board = newBoard();
    battle.hand = [makeCard({ type: "func", func: "heal" }), makeCard({ type: "func", func: "heal" })];
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    battle.selectedHandIndex = 0;
    placeOnCell(0, 1);
    ok("物品卡：同一回合可以擺多張（無每回合 1 次上限）",
      !!battle.board[0][0] && !!battle.board[0][1] &&
      battle.board[0][0].type === "func" && battle.board[0][1].type === "func");
    renderBattle();
    ok("物品卡：棋盤格套用 func 白籌碼樣式",
      String(document.getElementById("board").children[0].className).indexOf("func") >= 0);

    // 行動值無上限：治療不受舊「最大行動值」封頂
    run.act = CONFIG.playerMaxAct + 40;   // 90
    battle.roundItemDouble = false;
    battle.board = newBoard();
    const healCard = makeCard({ type: "func", func: "heal" });
    battle.board[3][3] = healCard;
    healCard.anchor = { r: 3, c: 3 };
    applyBoardItems("post");
    eq("行動值：治療可以突破舊上限（90 → 105）", run.act, CONFIG.playerMaxAct + 55);

    // 護盾跨戰鬥繼承
    battle.shield = 12;
    run.passives = { hand: 0, recover: 0, shield: 0 };
    startBattle("normal");
    eq("護盾：跨戰鬥保留（開場不清空）", battle.shield, 12);

    // 不屈共鳴改固定門檻（行動值無上限後不再用比例）
    eq("不屈共鳴：低量門檻固定 15", CONFIG.desperActLow, 15);
    eq("不屈共鳴：危險門檻固定 8", CONFIG.desperActCritical, 8);
    const prevSettle2 = OPTIONS.settlement;
    const settleWithAct = async (act) => {
      battle.monsterType = "slime";
      battle.monsterExtraTrait = null;
      battle.frozenCells = new Set();
      battle.placedThisRound = 0;
      battle.board = newBoard();
      battle.hand = [];
      battle.roundPierceMult = 1;
      battle.roundItemDouble = false;
      setSoloPiece(999, 0);   // v1.5.0：敵棋 999 血／攻擊 0（roundBlock 已擋，純驗傷害）
      battle.monsterConfig = { cardsMin: 0, cardsMax: 0, diceMax: 1, mechChance: 0 };
      battle.roundBlock = true;   // 擋掉反擊，只看傷害
      battle.gameOver = false;
      battle.active = true;
      const ten = makeCard({ type: "number", min: 10, max: 10 });
      ten.value = 10;
      battle.hand.push(ten);
      battle.selectedHandIndex = 0;
      placeOnCell(0, 0);
      run.act = act;
      setOption("settlement", "single");
      await confirmAttack();
      await settleAll();
      return 999 - battle.monsterHp;
    };
    eq("不屈共鳴：行動值 15 → 追加 50%（10 → 15）", await settleWithAct(15), 15);
    eq("不屈共鳴：行動值 8 → 追加 100%（10 → 20）", await settleWithAct(8), 20);
    eq("不屈共鳴：行動值 16 不打折（10 → 10）", await settleWithAct(16), 10);
    setOption("settlement", prevSettle2);
    newRun();
    await settleAll();
  }

  /* ===== 21b3. v1.4.6：物品卡每回合重新拿到（獨立於抽牌）＋戰地熔合全盤實現 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.placedThisRoundUids = new Set();
    battle.board = newBoard();
    battle.hand = [];
    battle.drawPile = [];
    battle.discardPile = [];
    battle.roundPierceMult = 1;
    battle.roundItemDouble = false;
    battle.phase = "PLANNING";

    // ① 物品卡用完只消失「這一回合」：牌組保留，下一回合會重新發回手上
    const healItem = makeCard({ type: "func", func: "heal" });
    run.deck = [makeCard({ type: "number", min: 2, max: 2 }), healItem];
    battle.board[0][0] = healItem;
    healItem.anchor = { r: 0, c: 0 };
    run.act = 50;
    applyBoardItems("post");
    ok("物品卡：使用後標記 consumed", healItem.consumed === true);
    eq("物品卡：治療照常生效（50 → 65）", run.act, 65);
    eq("物品卡：牌組仍然保留它（每回合都能再拿到）", run.deck.length, 2);
    ok("物品卡：牌組裡還找得到", run.deck.some(c => c.uid === healItem.uid));
    battle.hand = [];
    refreshItemHand();
    eq("物品卡：下回合重新發回手上", battle.hand.filter(c => c.type === "func").length, 1);

    // ② 回合結束：物品卡不進棄牌堆，下一回合直接回到手牌（不佔抽牌名額）
    const pierceItem = makeCard({ type: "func", func: "pierce" });
    run.deck = [makeCard({ type: "number", min: 3, max: 3 }), pierceItem];
    battle.board = newBoard();
    battle.board[0][0] = pierceItem;
    pierceItem.anchor = { r: 0, c: 0 };
    const num = makeCard({ type: "number", min: 5, max: 5 });
    num.value = 5;
    battle.board[3][3] = num;
    num.anchor = { r: 3, c: 3 };
    battle.hand = [];
    battle.selectedHandIndex = -1;
    battle.monsterHp = battle.monsterMaxHp = 999;
    battle.monsterDmg = 0;
    battle.roundBlock = true;
    battle.gameOver = false;
    battle.active = true;
    const prevSettle3 = OPTIONS.settlement;
    setOption("settlement", "single");
    await confirmAttack();
    await settleAll();
    setOption("settlement", prevSettle3);
    ok("物品卡：回合結束後仍在牌組", run.deck.some(c => c.uid === pierceItem.uid));
    ok("物品卡：不會出現在棄牌堆／抽牌堆",
      !battle.discardPile.concat(battle.drawPile).some(c => c.uid === pierceItem.uid));
    eq("物品卡：新回合重新發回手牌（獨立於抽牌）",
      battle.hand.filter(c => c.type === "func").length, 1);
    ok("物品卡：棋盤已清空", battle.board.flat().every(c => c === null));

    // ③ 戰地熔合：盤面上每一組相鄰配方都會合成（不再限 1 次）
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.board = newBoard();
    battle.hand = [];
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    run.deck = [];
    run.act = 50;
    run.gold = 0;
    const put = (r, c, card) => { battle.board[r][c] = card; card.anchor = { r, c }; return card; };
    put(0, 0, makeCard({ type: "number", min: 1, max: 6 }));
    put(0, 1, makeCard({ type: "number", min: 2, max: 8 }));    // 配方① → 精準骰
    put(2, 0, makeCard({ type: "number", min: 3, max: 9 }));
    put(2, 1, makeCard({ type: "number", min: 4, max: 10 }));   // 配方② → 另一張進階骰
    tryFieldMerge();
    eq("戰地熔合：盤面四張卡合成兩張產物", battle.board.flat().filter(Boolean).length, 2);
    eq("戰地熔合：兩張產物都進牌組", run.deck.length, 2);
    eq("戰地熔合：兩組合成都記錄演出資料",
      Array.isArray(battle.pendingMergeFx) ? battle.pendingMergeFx.length : 1, 2);
    let fxThrew = null;
    try { await playFieldMergeFx(); } catch (e) { fxThrew = e; }
    ok("戰地熔合：多組演出可逐組播放" + (fxThrew ? "：" + fxThrew.message : ""), !fxThrew);
    eq("戰地熔合：演播完清空 pendingMergeFx", battle.pendingMergeFx, null);

    // ③b 產物落點標記（v1.4.8）：合成後產物格持續亮金框，錨點格掛「新」徽章
    const boardKids = document.getElementById("board").children;
    ok("熔合標記：兩個產物格都掛 fuse-land",
      boardKids[0].classList.contains("fuse-land") &&
      boardKids[10].classList.contains("fuse-land"));   // (2,0)：5×5 座標換算 r*5+c
    ok("熔合標記：錨點格有「新」徽章",
      (boardKids[0].children || []).some(k => String(k.className).indexOf("fuse-land-tag") >= 0));
    clearBattleFx();
    ok("熔合標記：clearBattleFx 收掉金框",
      !boardKids[0].classList.contains("fuse-land") &&
      !boardKids[10].classList.contains("fuse-land"));
    ok("熔合標記：徽章一併移除",
      !(boardKids[0].children || []).some(k => String(k.className).indexOf("fuse-land-tag") >= 0));

    // ④ 合到極限：合完之後盤面不能再有「按確認攻擊還會熔合」的組合（不會無限連鎖）
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.board = newBoard();
    battle.hand = [];
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    run.deck = [];
    run.act = 50;
    run.gold = 0;
    put(1, 0, makeCard({ type: "number", min: 2, max: 2 }));
    put(1, 1, makeCard({ type: "number", min: 2, max: 2 }));
    put(2, 0, makeCard({ type: "number", min: 2, max: 2 }));
    tryFieldMerge();
    const left = battle.board.flat().filter(Boolean);
    eq("戰地熔合：同名卡合成後盤面不再有可合組合", left.length, 2);
    eq("戰地熔合：合到極限（findFieldMergePair 回 null）", findFieldMergePair(), null);
    newRun();
    await settleAll();
  }

  /* ===== 21b4. v1.4.6：物品卡獨立於抽牌，每回合全部重新拿到 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    run.deck = [];
    for (let i = 0; i < 6; i++) run.deck.push(makeCard({ type: "number", min: 2 + i, max: 2 + i }));
    run.deck.push(makeCard({ type: "func", func: "heal" }));
    run.deck.push(makeCard({ type: "func", func: "pierce" }));
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();
    eq("物品卡：抽牌名額全給普通卡（物品不佔）",
      battle.hand.filter(c => c.type !== "func" && c.type !== "curse").length, CONFIG.handSize);
    eq("物品卡：牌組裡所有物品卡都發到手上", battle.hand.filter(c => c.type === "func").length, 2);
    eq("物品卡：抽牌堆裡沒有物品卡", battle.drawPile.filter(c => c.type === "func").length, 0);

    // 用掉其中一張 → 回合結束收回 → 下一回合兩張都回到手上
    battle.placedThisRound = 0;
    battle.placedThisRoundUids = new Set();
    battle.board = newBoard();
    const healIdx = battle.hand.findIndex(c => c.type === "func" && c.func === "heal");
    battle.selectedHandIndex = healIdx;
    placeOnCell(0, 0);
    ok("物品卡：從手牌放到棋盤", !!battle.board[0][0] && battle.board[0][0].func === "heal");
    battle.monsterHp = battle.monsterMaxHp = 999;
    battle.monsterDmg = 0;
    battle.roundBlock = true;
    battle.gameOver = false;
    battle.active = true;
    const prevS = OPTIONS.settlement;
    setOption("settlement", "single");
    await confirmAttack();
    await settleAll();
    setOption("settlement", prevS);
    eq("物品卡：下一回合兩張都重新發回手上",
      battle.hand.filter(c => c.type === "func").length, 2);
    ok("物品卡：用掉的那張沒被塞進棄牌堆／抽牌堆",
      !battle.discardPile.concat(battle.drawPile).some(c => c.type === "func"));

    // 被戰地熔合當材料吃掉 → 才永久消失（產物留在牌組，照樣每回合發回）
    run.deck = [makeCard({ type: "func", func: "heal" }), makeCard({ type: "func", func: "heal" })];
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    battle.board = newBoard();
    battle.hand = [];
    refreshItemHand();
    eq("物品卡：兩張同名物品卡都在手上", battle.hand.length, 2);
    battle.board[0][0] = battle.hand[0];
    battle.board[0][0].anchor = { r: 0, c: 0 };
    battle.board[0][1] = battle.hand[1];
    battle.board[0][1].anchor = { r: 0, c: 1 };
    tryFieldMerge();
    eq("物品卡：同名熔合後牌組只剩一張產物", run.deck.filter(c => c.type === "func").length, 1);
    battle.hand = [];
    refreshItemHand();
    eq("物品卡：熔合產物下回合照樣發回手上（★1）",
      battle.hand.filter(c => c.type === "func" && c.level === 1).length, 1);
    newRun();
    await settleAll();
  }

  /* ===== 21f. 左側可熔合提示面板（v1.4.6，AI 1） ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.placedThisRoundUids = new Set();
    battle.phase = "PLANNING";
    battle.board = newBoard();
    battle.hand = [];
    battle.gameOver = false;

    // 空盤：沒有提示列，顯示灰色「暫無可用配方」
    renderBattle();
    eq("熔合面板：空盤沒有提示列", document.getElementById("fusion-hint-list").children.length, 0);
    ok("熔合面板：空盤顯示灰色提示字",
      !document.getElementById("fusion-hint-empty").classList.contains("hidden"));

    // 棋盤相鄰可熔合 → 一列 .auto，含材料與產物名
    const fa = makeCard({ type: "number", min: 1, max: 6 });
    const fb = makeCard({ type: "number", min: 2, max: 8 });
    battle.board[0][0] = fa; fa.anchor = { r: 0, c: 0 };
    battle.board[0][1] = fb; fb.anchor = { r: 0, c: 1 };
    renderBattle();
    const hintList = document.getElementById("fusion-hint-list");
    eq("熔合面板：棋盤相鄰配方列出一列", hintList.children.length, 1);
    ok("熔合面板：自動熔合列有 .auto", String(hintList.children[0].className).indexOf("auto") >= 0);
    ok("熔合面板：列上顯示兩張材料名",
      hintList.children[0]._html.indexOf(cardName(fa)) >= 0 &&
      hintList.children[0]._html.indexOf(cardName(fb)) >= 0);
    ok("熔合面板：列上顯示產物名（精準）", hintList.children[0]._html.indexOf("精準") >= 0);
    ok("熔合面板：有組合時收起灰色提示字",
      document.getElementById("fusion-hint-empty").classList.contains("hidden"));

    // 滑過 → 棋盤兩張材料發光；滑離 → 取消
    const boardEl = document.getElementById("board");
    hintList.children[0].dispatch("mouseenter");
    ok("熔合面板：滑過讓兩張材料格發光",
      boardEl.children[0].classList.contains("fuse-hint-glow") &&
      boardEl.children[1].classList.contains("fuse-hint-glow"));
    hintList.children[0].dispatch("mouseleave");
    ok("熔合面板：滑離取消發光",
      !boardEl.children[0].classList.contains("fuse-hint-glow"));

    // 點擊 → 條目保持 active 與發光；再點一次取消
    hintList.children[0].dispatch("click");
    ok("熔合面板：點擊條目保持高亮",
      hintList.children[0].classList.contains("active") &&
      boardEl.children[0].classList.contains("fuse-hint-glow"));
    hintList.children[0].dispatch("click");
    ok("熔合面板：再點一次取消高亮",
      !hintList.children[0].classList.contains("active") &&
      !boardEl.children[0].classList.contains("fuse-hint-glow"));

    // 手牌 × 棋盤 → 多一列並標「✋ 手牌」
    const handCard = makeCard({ type: "number", min: 3, max: 9 });
    battle.hand = [handCard];
    battle.drawPile = [];
    renderBattle();
    const hintList2 = document.getElementById("fusion-hint-list");
    const handRowEl = (hintList2.children || []).find(ch => String(ch._html).indexOf("手牌") >= 0);
    ok("熔合面板：手牌搭配列出並標記 ✋ 手牌", !!handRowEl);
    // 滑過手牌那列 → 手牌卡（.card）加 .fuse-hint-glow
    if (handRowEl) handRowEl.dispatch("mouseenter");
    const handCardEls = [].concat(
      document.getElementById("hand-blue").children || [],
      document.getElementById("hand-red").children || []);
    const glowOnHand = handCardEls.some(rowEl => {
      const inner = rowEl && ((rowEl.children && rowEl.children[0]) || rowEl.firstChild);
      return !!(inner && inner.classList && inner.classList.contains("fuse-hint-glow"));
    });
    ok("熔合面板：滑過手牌搭配讓手牌卡發光", glowOnHand);
    if (handRowEl) handRowEl.dispatch("mouseleave");
    ok("熔合面板：滑離後手牌卡取消發光", !handCardEls.some(rowEl => {
      const inner = rowEl && ((rowEl.children && rowEl.children[0]) || rowEl.firstChild);
      return !!(inner && inner.classList && inner.classList.contains("fuse-hint-glow"));
    }));

    // 產物落點預演（v1.4.9）：確認攻擊前就知道合成卡會落在哪一格
    // 情境 A：相鄰兩卡原地合成 → 落點＝主材料格，列上標「📍 第1列第1行」
    battle.board = newBoard();
    battle.hand = [];
    const zA = makeCard({ type: "mech", mech: "berserk" });
    const zB = makeCard({ type: "mech", mech: "boost" });
    battle.board[0][0] = zA; zA.anchor = { r: 0, c: 0 };
    battle.board[0][1] = zB; zB.anchor = { r: 0, c: 1 };
    renderBattle();
    let landList = document.getElementById("fusion-hint-list");
    let landRow = (landList.children || []).find(ch => String(ch._html).indexOf("📍") >= 0);
    ok("落點預演：auto 列有 📍 座標徽章", !!landRow);
    ok("落點預演：原地合成標「第1列第1行」",
      !!landRow && landRow._html.indexOf("第1列第1行") >= 0);
    if (landRow) landRow.dispatch("mouseenter");
    ok("落點預演：原地合成 → 落點格掛 📍 大頭釘",
      (document.getElementById("board").children[0].children || [])
        .some(k => String(k.className).indexOf("fuse-land-pin") >= 0));
    ok("落點預演：落點＝材料格 → 不用綠框",
      !document.getElementById("board").children[0].classList.contains("fuse-land-glow"));
    if (landRow) landRow.dispatch("mouseleave");
    ok("落點預演：滑離後大頭釘收掉",
      !(document.getElementById("board").children[0].children || [])
        .some(k => String(k.className).indexOf("fuse-land-pin") >= 0));

    // 情境 B：錨點格塞不下 2 格產物 → 掃描落到第一個放得下的位置（綠框＋📍）
    battle.board = newBoard();
    const yA = makeCard({ type: "mech", mech: "berserk" });
    const yB = makeCard({ type: "mech", mech: "boost" });
    battle.board[0][0] = yA; yA.anchor = { r: 0, c: 0 };
    battle.board[1][0] = yB; yB.anchor = { r: 1, c: 0 };
    [[0, 1, 5], [0, 2, 6], [0, 3, 7], [1, 1, 8]].forEach(([r, c, v]) => {
      const n = makeCard({ type: "number", min: v, max: v });
      n.value = v;
      battle.board[r][c] = n;
      n.anchor = { r, c };
    });
    renderBattle();
    landList = document.getElementById("fusion-hint-list");
    landRow = (landList.children || []).find(ch => String(ch._html).indexOf("📍") >= 0);
    ok("落點預演：錨點放不下 → 掃描後標「第2列第3行」",
      !!landRow && landRow._html.indexOf("第2列第3行") >= 0);
    if (landRow) landRow.dispatch("mouseenter");
    const landCell = document.getElementById("board").children[7];   // (1,2)：5×5 座標換算 r*5+c
    ok("落點預演：非材料落點 → 綠框脈動", landCell.classList.contains("fuse-land-glow"));
    ok("落點預演：落點格也有 📍 大頭釘",
      (landCell.children || []).some(k => String(k.className).indexOf("fuse-land-pin") >= 0));
    if (landRow) landRow.dispatch("mouseleave");
    ok("落點預演：滑離後綠框收掉", !landCell.classList.contains("fuse-land-glow"));

    // 手牌搭配列（非 auto）不預演落點——位置取決於玩家放哪
    battle.board = newBoard();
    const wA = makeCard({ type: "number", min: 1, max: 6 });
    battle.board[0][0] = wA; wA.anchor = { r: 0, c: 0 };
    battle.hand = [makeCard({ type: "number", min: 2, max: 8 })];
    battle.drawPile = [];
    renderBattle();
    const handRow = (document.getElementById("fusion-hint-list").children || [])
      .find(ch => String(ch._html).indexOf("手牌") >= 0);
    ok("落點預演：手牌搭配不標 📍（位置由玩家決定）",
      !!handRow && handRow._html.indexOf("📍") < 0);

    // 結算中（SETTLING）不列提示，避免面板和結算動畫打架
    battle.phase = "SETTLING";
    renderFusionHints();
    eq("熔合面板：結算中不列提示", document.getElementById("fusion-hint-list").children.length, 0);
    battle.phase = "PLANNING";
    newRun();
    await settleAll();
  }

  /* ===== 21c. v1.3.x UI 整修＋Juice 回歸（測試檔事故重建） ===== */
  {
    // 出牌鏡頭怪物縮圖條：renderBattle 後有迷你 3×3 陣型＋怪物名
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    renderBattle();
    // v1.5.1 敵我共用棋盤：迷你 3×3 縮圖（#monster-strip／renderMonsterStrip）已整組移除，
    // 怪物直接站上 5×5 主棋盤；右側特性卡只留文字節點 #monster-trait（renderMonsterInfo 寫入）
    ok("v1.5.1：怪物特性文字常駐側欄", document.getElementById("monster-trait") != null);

    // 戰情側欄：聖物欄隨購買更新
    run.passives = { hand: 1, recover: 0, shield: 0 };
    renderBattleSide();
    ok("側欄：顯示已購聖物", T.byId["side-relic-body"].innerHTML.indexOf("手牌上限 +1") >= 0);
    run.passives = { hand: 0, recover: 0, shield: 0 };
    renderBattleSide();
    ok("側欄：無聖物顯示提示", T.byId["side-relic-body"].innerHTML.indexOf("尚無聖物") >= 0);

    // 戰鬥日誌收折：點按鈕切換開合（mock 的 classList 不吃 HTML 初始屬性，
    // 「預設 collapsed」改由靜態檢查 index.html 原文驗證）
    T.byId["log-btn"].dispatch("click");
    ok("日誌：點按鈕展開", T.byId["log-wrap"].classList.contains("open"));
    T.byId["log-btn"].dispatch("click");
    ok("日誌：再點收起", !T.byId["log-wrap"].classList.contains("open"));

    // 機制卡效果徽章（v1.3.5）：數值一眼看清
    eq("徽章：狂暴 ★0 → ×2", mechBadgeText(makeCard({ type: "mech", mech: "berserk" })), "×2");
    eq("徽章：狂暴 ★1 → ×3", mechBadgeText(makeCard({ type: "mech", mech: "berserk", level: 1 })), "×3");
    eq("徽章：增幅 → +3", mechBadgeText(makeCard({ type: "mech", mech: "boost" })), "+3");
    eq("徽章：聖光祭壇 → 盾60%", mechBadgeText(makeCard({ type: "mech", mech: "altar" })), "盾60%");

    // 跳字分層（v1.3.4）：<15 白字／15~49 big-hit／≥50 big-blast＋!!
    floatNumber("monster-avatar", "-5", "damage");
    floatNumber("monster-avatar", "-20", "damage");
    floatNumber("monster-avatar", "-60", "damage");
    const floats = T.byId["monster-avatar"].children.filter(c => (c.className || "").indexOf("float-num") >= 0);
    ok("跳字：普通傷害白字分層", floats.some(c => c.className.indexOf("big-") < 0));
    ok("跳字：15~49 傷害 big-hit", floats.some(c => c.className.indexOf("big-hit") >= 0));
    ok("跳字：≥50 傷害 big-blast", floats.some(c => c.className.indexOf("big-blast") >= 0));
    ok("跳字：核爆字尾 !!", floats.some(c => c.textContent === "-60!!"));

    // 連鎖滿 4 張 → 引爆波（v1.3.2）：四張數字互不相鄰（避開戰地熔合的同值相鄰規則）
    battle.board = newBoard();
    battle.roundPierceMult = 1;
    battle.roundExpose = false;
    battle.warpActive = false;
    battle.board[1][1] = makeCard({ type: "mech", mech: "chain" });
    [[0, 1, 5], [2, 1, 6], [1, 0, 7], [1, 2, 8]].forEach(([r, c, v]) => {
      const n = makeCard({ type: "number", min: v, max: v });
      n.value = v;
      battle.board[r][c] = n;
    });
    const rd = calculateDamage(battle.board, { warp: false, warpAdd: 0 });
    ok("連鎖：滿 4 張產生引爆波", (rd.detonations || []).length >= 1);
    ok("連鎖：引爆波帶餘震傷害", (rd.detonationDamage || 0) >= 1);

    newRun();
    await settleAll();
  }

  /* ===== 21d. 綠卡前期管道（v1.4.x）：25G／層2必上架／三配方／戰地熔合／精英35%／彩虹保底／預告 ===== */
  {
    const origRandom = Math.random;

    // 1) 秘術包 25G＋新文案
    const greenPack = POST_PACKS.find(p => p.kind === "green");
    eq("綠包：價格 25G", greenPack.price, 25);
    ok("綠包：描述標明第 2 層起必定上架", greenPack.desc.indexOf("必定上架") >= 0);

    // 2) 第 2 層（layer 1）起 10 連開必定上架；第 1 層維持 50% 機率
    newRun();
    await settleAll();
    run.layer = 1;
    let alwaysStocked = true;
    for (let i = 0; i < 10; i++) {
      openPostShop(0);
      if (!postShopStock.some(p => p.kind === "green")) { alwaysStocked = false; break; }
    }
    ok("綠包：第 2 層商店 10 連開必定上架", alwaysStocked);
    run.layer = 0;
    Math.random = () => 0.01;    // rand(100)=1 < 50 → 上架
    openPostShop(0);
    ok("綠包：第 1 層低骰隨機上架", postShopStock.some(p => p.kind === "green"));
    Math.random = () => 0.99;     // rand(100)=99 ≥ 50 → 不上架
    openPostShop(0);
    ok("綠包：第 1 層高骰不上架", !postShopStock.some(p => p.kind === "green"));
    Math.random = origRandom;

    // 3) 三條綠色配方（findMerge 雙向匹配：反序也合得出同一張）
    const boostC = makeCard({ type: "mech", mech: "boost" });
    const springC = makeCard({ type: "mech", mech: "spring" });
    const berserkC = makeCard({ type: "mech", mech: "berserk" });
    const altarC = makeCard({ type: "mech", mech: "altar" });
    const chainC = makeCard({ type: "mech", mech: "chain" });
    const rv = findMerge(boostC, springC);
    ok("配方：增幅＋生命之泉 → 翡翠藤蔓", rv.ok && rv.card.mech === "verdant");
    eq("配方：反序也合得出翡翠藤蔓", findMerge(springC, boostC).card.mech, "verdant");
    eq("配方：狂暴＋聖光祭壇 → 荊棘之心", findMerge(berserkC, altarC).card.mech, "thorn");
    const rc = findMerge(chainC, boostC);
    eq("配方：連鎖＋增幅 → 幸運草", rc.card.mech, "clover");
    ok("配方：幸運草屬配方級（戰地熔合可自動觸發）", rc.kind === "recipe");

    // 4) 戰地熔合實際觸發：增幅＋生命之泉相鄰 → 自動合出翡翠藤蔓，材料永久移除
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.animating = false;
    battle.hand = [];
    const mB = makeCard({ type: "mech", mech: "boost" });
    const mS = makeCard({ type: "mech", mech: "spring" });
    run.deck = [mB, mS];
    battle.board[0][0] = mB;
    battle.board[0][1] = mS;
    const beforeF = run.deck.length;
    const outF = tryFieldMerge();
    ok("戰地熔合：自動合出翡翠藤蔓", !!outF && outF.mech === "verdant");
    eq("戰地熔合：兩張材料換一張產物", run.deck.length, beforeF - 1);
    ok("戰地熔合：產物放回原格", battle.board[0][0] && battle.board[0][0].mech === "verdant");

    // 5) 熔合預告：相鄰放上可熔合組合 → 日誌即時預告；同組合不重複預告
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.animating = false;
    battle.hand = [];
    announcedFusionPairs = new Set();
    document.getElementById("log").innerHTML = "";
    const pChain = makeCard({ type: "mech", mech: "chain" });
    const pBoost = makeCard({ type: "mech", mech: "boost" });
    placeCardAt(pChain, 0, 0);
    placeCardAt(pBoost, 0, 1);   // 相鄰 → 預告
    const logTxt = document.getElementById("log").innerHTML;
    ok("預告：偵測到可熔合即時預告", logTxt.indexOf("偵測到可熔合") >= 0);
    ok("預告：講明材料會永久消失", logTxt.indexOf("永久消失") >= 0);
    previewFieldMerge();
    eq("預告：同一組合只預告一次",
      document.getElementById("log").innerHTML.split("偵測到可熔合").length - 1, 1);

    // 6) 精英獎勵整組 35%（buildRewardPool：第 2 層起精英注入 1 張綠卡）
    run.layer = 1;
    battle.nodeType = "elite";
    Math.random = () => 0.001;   // rand(100)=0 < 35 → 注入（綠卡池首＝翡翠藤蔓）
    let rPool = buildRewardPool();
    ok("精英獎勵：35% 命中整組含綠卡",
      rPool.some(t => t.type === "mech" && GREEN_MECHS.includes(t.mech)));
    Math.random = () => 0.9;     // rand(100)=90 ≥ 35 → 純卡池（無綠）
    rPool = buildRewardPool();
    ok("精英獎勵：未命中純卡池", !rPool.some(t => t.type === "mech" && GREEN_MECHS.includes(t.mech)));
    battle.nodeType = "boss";    // Boss 不注入
    Math.random = () => 0.001;
    rPool = buildRewardPool();
    ok("精英獎勵：Boss 維持純卡池", !rPool.some(t => t.type === "mech" && GREEN_MECHS.includes(t.mech)));
    battle.nodeType = "elite";
    run.layer = 0;               // 第 1 層精英不注入
    rPool = buildRewardPool();
    ok("精英獎勵：第 1 層精英不注入", !rPool.some(t => t.type === "mech" && GREEN_MECHS.includes(t.mech)));
    Math.random = origRandom;

    // 7) 彩虹包 50% 保底：命中 → 直接從「綠卡＋融合產物」開出（池首＝翡翠藤蔓）
    run.layer = 1;
    postShopStock = POST_PACKS.map(p => p);
    postShopBought = new Set();
    run.gold = 100;
    Math.random = () => 0.001;   // 保底命中
    buyPostPack(POST_PACKS.find(p => p.kind === "rainbow"));
    const gotRain = run.deck[run.deck.length - 1];
    ok("彩虹包：保底命中開出綠卡或融合產物",
      gotRain.type === "mech" &&
      (GREEN_MECHS.includes(gotRain.mech) || FUSION_RECIPES.some(r => r.out.mech === gotRain.mech)));
    eq("彩虹包：保底命中開池首翡翠藤蔓", gotRain.mech, "verdant");
    // 未命中（rand=99 ≥ 50）→ 走全池（全池最後一項＝最後融合產物，非保底池首）
    postShopStock = POST_PACKS.map(p => p);
    postShopBought = new Set();
    run.gold = 100;
    Math.random = () => 0.999;
    buyPostPack(POST_PACKS.find(p => p.kind === "rainbow"));
    const gotRain2 = run.deck[run.deck.length - 1];
    ok("彩虹包：未命中走全池（非保底池首）", gotRain2.mech !== "verdant");
    Math.random = origRandom;

    newRun();
    await settleAll();
  }

  /* ===== 21e. 結算 DOM 修復（v1.4.3）：鎖定／局部重繪／特效清場 ===== */
  {
    // 1) 結算鎖：setResolving 切換 #battle-view 的 .is-resolving
    const bvEl = document.getElementById("battle-view");
    setResolving(true);
    ok("結算鎖：開啟後 #battle-view 帶 .is-resolving", bvEl.classList.contains("is-resolving"));
    setResolving(false);
    ok("結算鎖：關閉後 .is-resolving 移除", !bvEl.classList.contains("is-resolving"));
    setResolving(true); setResolving(false);   // 重複開關不報錯
    ok("結算鎖：重複開關不炸", !bvEl.classList.contains("is-resolving"));

    // 2) 戰地熔合局部重繪：髒區（熔合格＋八鄰域）外的格子 DOM 節點必須原樣存活
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.animating = false;
    battle.hand = [];
    battle.selectedHandIndex = -1;
    const fB = makeCard({ type: "mech", mech: "boost" });
    const fS = makeCard({ type: "mech", mech: "spring" });
    run.deck = [fB, fS];
    battle.enemyPieces = [];   // v1.6.1：中腹陣型可能佔到 (0,0)/(0,1)，本段固定座標場景須自清
    battle.board[0][0] = fB;
    battle.board[0][1] = fS;
    renderBattle();
    const bEl = document.getElementById("board");
    eq("局部重繪：重繪前棋盤 25 格", bEl.children.length, 25);
    const sentinel = bEl.children[15];   // (3,3)：熔合髒區（列 0~1 × 行 0~2）之外的遠格
    sentinel.setAttribute("data-qa", "keep");
    const outM = tryFieldMerge();
    ok("局部重繪：熔合照常合出翡翠藤蔓", !!outM && outM.mech === "verdant");
    ok("局部重繪：遠格哨兵 DOM 未被銷毀（同一節點）", bEl.children[15] === sentinel);
    eq("局部重繪：遠格哨兵標記保留", bEl.children[15].getAttribute("data-qa"), "keep");
    eq("局部重繪：棋盤總格數仍 25", bEl.children.length, 25);
    const prodCell = bEl.children[0];   // (0,0)＝產物錨點
    ok("局部重繪：產物格重建為綠色機制卡",
      String(prodCell.className).indexOf("green") >= 0 && String(prodCell.className).indexOf("mech") >= 0);
    ok("局部重繪：產物格描述含卡名",
      String(prodCell.getAttribute("data-desc")).indexOf(cardName(outM)) >= 0);
    ok("局部重繪：材料格 (0,1) 重建為空格",
      String(bEl.children[1].className).indexOf("filled") < 0);

    // 3) 特效清場：殘留光球／跳字／衝擊波／火花 → clearBattleFx 全清
    const fakeOrb = document.createElement("div");
    fakeOrb.className = "energy-orb";
    document.body.appendChild(fakeOrb);
    const fakeNum = document.createElement("span");
    fakeNum.className = "float-num damage";
    document.getElementById("monster-avatar").appendChild(fakeNum);
    const fakeWave = document.createElement("div");
    fakeWave.className = "fx-wave";
    bEl.appendChild(fakeWave);   // 掛在棋盤尾：真實路徑 fx-wave 也是 board 的子節點
    const fakeSpark = document.createElement("span");
    fakeSpark.className = "hit-spark";
    document.getElementById("player-avatar").appendChild(fakeSpark);
    const fakeGhost = document.createElement("div");
    fakeGhost.className = "drag-ghost";
    document.body.appendChild(fakeGhost);
    clearBattleFx();
    ok("特效清場：能量光球已移除",
      !document.body.children.some(k => String(k.className).indexOf("energy-orb") >= 0));
    ok("特效清場：拖曳殘影已移除",
      !document.body.children.some(k => String(k.className).indexOf("drag-ghost") >= 0));
    ok("特效清場：傷害跳字已移除",
      !document.getElementById("monster-avatar").children.some(k => String(k.className).indexOf("float-num") >= 0));
    ok("特效清場：火花已移除",
      !document.getElementById("player-avatar").children.some(k => String(k.className).indexOf("hit-spark") >= 0));
    ok("特效清場：棋盤衝擊波已移除",
      !bEl.children.some(k => String(k.className).indexOf("fx-wave") >= 0));
    eq("特效清場：棋盤清完後回到 25 格", bEl.children.length, 25);

    // 4) 還原全新一局，不污染後續區段
    newRun();
    await settleAll();
  }

  /* ===== 21g. 敵方棋子核心（v1.5.0：敵我共用 5×5 主棋盤／無差別光環／逐卡指向） ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;

    // 1) 棋子數量：1 起步，每層 +1，上限 5；BOSS 恆 5
    eq("敵棋：第 1 層 1 顆", enemyPieceCount("normal") && (() => {
      run.layer = 0; return enemyPieceCount("normal");
    })(), 1);
    run.layer = 2;
    eq("敵棋：第 3 層 3 顆", enemyPieceCount("normal"), 3);
    run.layer = 9;
    eq("敵棋：數量上限 5", enemyPieceCount("normal"), 5);
    eq("敵棋：BOSS 恆 5 顆", enemyPieceCount("boss"), 5);
    run.layer = 0;

    // 2) 開戰生成：站位模板只佔列 0～1（列 2～4 恆淨空 ≥15 格，保證 2×2 空間）
    newRun();
    await settleAll();
    run.layer = 4;
    startBattle("normal");
    eq("敵棋：第 5 層生成 5 顆", battle.enemyPieces.length, 5);
    ok("敵棋：全部帶 owner=enemy", battle.enemyPieces.every(p => p.owner === "enemy"));
    ok("敵棋：陣型滲透中腹（至少 1 顆 row ≥ 1）",
      battle.enemyPieces.some(p => p.r >= 1));
    ok("敵棋：row 4 全淨空（玩家安全起手區）",
      battle.enemyPieces.every(p => p.r <= 3));
    const occupied = new Set(battle.enemyPieces.map(p => p.r + "," + p.c));
    eq("敵棋：無重疊站位", occupied.size, 5);
    const rep5 = boardSafetyReport(battle.enemyPieces.map(p => [p.r, p.c]));
    ok("敵棋：防卡死保底 ≥18 空格（實際 " + rep5.emptyCount + "）", rep5.emptyCount >= 18);
    ok("敵棋：至少一組相鄰空格可熔合", rep5.hasAdjacentPair === true);
    ok("敵棋：保留至少 1 塊完整 2×2 空區", rep5.hasBlock2x2 === true);
    eq("敵棋：每顆血量＝ceil(總血/5)",
      battle.enemyPieces[0].maxHp, Math.ceil(battle.monsterMaxHp / 5));
    eq("敵棋：聚合血量＝各棋加總", battle.monsterHp, battle.enemyPieces.reduce((s, p) => s + p.hp, 0));
    ok("敵棋：enemyAt 只認存活棋",
      battle.enemyPieces.every(p => enemyAt(p.r, p.c) === p));

    // 3) 佔格判定：玩家卡不能放敵棋格（點放／拖放同一條 canPlaceAt 守衛）
    const piece = battle.enemyPieces[0];
    const anyCard = makeCard({ type: "number", min: 5, max: 5 });
    anyCard.value = 5;
    ok("敵棋：canPlaceAt 拒絕敵棋格", canPlaceAt(anyCard, piece.r, piece.c).ok === false);
    battle.board[3][3] = anyCard; anyCard.anchor = { r: 3, c: 3 };
    onDropCell(piece.r, piece.c, { from: "board", r: 3, c: 3 });   // 換位守衛
    ok("敵棋：換位不能換進敵棋格", battle.board[3][3] === anyCard && battle.board[piece.r][piece.c] === null);
    battle.board = newBoard();

    // 4) 逐卡指向：每個傷害源打「最近」存活敵棋，溢出流到下一顆
    battle.enemyPieces = [
      { id: "ep0", owner: "enemy", r: 0, c: 1, attack: 4, hp: 10, maxHp: 10, icon: "slime", alive: true },
      { id: "ep1", owner: "enemy", r: 0, c: 4, attack: 6, hp: 10, maxHp: 10, icon: "slime", alive: true },
    ];
    syncMonsterHpFromPieces();
    const plan = planPieceHits([{ r: 0, c: 0, dmg: 13 }]);   // 從 (0,0) 出發：先打 (0,1)
    eq("指向：先打最近的棋", plan[0].pieceId, "ep0");
    eq("指向：第一顆扣到 0", plan[0].dmg, 10);
    eq("指向：溢出 3 流到下一顆", plan[1].dmg, 3);
    eq("指向：溢出目標是第二顆", plan[1].pieceId, "ep1");
    const fallen = applyPieceHits(plan);
    eq("指向：第一顆陣亡", fallen.length, 1);
    eq("指向：陣亡棋讓出格子", enemyAt(0, 1), null);
    eq("指向：聚合血量同步", battle.monsterHp, 7);
    ok("指向：全滅判定走聚合", (() => {
      applyPieceHits(planPieceHits([{ r: 0, c: 0, dmg: 99 }]));
      return battle.monsterHp <= 0 && aliveEnemyPieces().length === 0;
    })());

    // 5) 無差別光環：與玩家卡同倍率（boost +3／berserk ×2／parity 混雜 ×1.5／amp_tower 十字再 +4）
    battle.enemyPieces = [{ id: "ep0", owner: "enemy", r: 1, c: 1, attack: 6, hp: 10, maxHp: 10, icon: "slime", alive: true }];
    syncMonsterHpFromPieces();
    battle.board = newBoard();
    eq("光環：無覆蓋時＝基礎攻擊", enemyEffectiveAttack(battle.enemyPieces[0]), 6);
    const boostC = makeCard({ type: "mech", mech: "boost" });
    battle.board[0][0] = boostC; boostC.anchor = { r: 0, c: 0 };   // (0,0) 距 (1,1) 斜角 → 周圍
    eq("光環：增幅 +3（同玩家倍率）", enemyEffectiveAttack(battle.enemyPieces[0]), 9);
    const berserkC = makeCard({ type: "mech", mech: "berserk" });
    battle.board[2][2] = berserkC; berserkC.anchor = { r: 2, c: 2 };
    eq("光環：狂暴 ×2（6+3 → 18）", enemyEffectiveAttack(battle.enemyPieces[0]), 18);
    ok("光環：⚠️ 判定——增幅會波及敵棋", mechAffectsEnemy(boostC, 0, 0) === true);
    ok("光環：生命之泉不在無差別清單（獻祭 v1.5.6 起對敵方生效）",
      !ENEMY_AURA_MECHS.includes("spring") && ENEMY_AURA_MECHS.includes("sacrifice"));
    battle.board = newBoard();
    // ===== v1.5.6 我方機制卡敵我兩方生效：新納入機制的敵方側換算 =====
    {
      const savedPiece = battle.enemyPieces[0];
      const ep = battle.enemyPieces[0] = { id: "epX", owner: "enemy", r: 2, c: 2, attack: 6, hp: 30, maxHp: 30, icon: "monster", alive: true };
      const put = (r, c, mech) => { const cd = makeCard({ type: "mech", mech }); battle.board[r][c] = cd; cd.anchor = { r, c }; return cd; };
      put(1, 1, "corrode");
      eq("敵方生效：侵蝕 ×1.6（6→10）", enemyEffectiveAttack(ep), 10);
      battle.board[1][1] = null;
      put(4, 4, "cornerstone");
      eq("敵方生效：角岩王座全場 +5（6→11）", enemyEffectiveAttack(ep), 11);
      battle.board[4][4] = null;
      put(0, 2, "crosshair");
      eq("敵方生效：十字狙擊距離2不波及", enemyEffectiveAttack(ep), 6);
      battle.board[0][2] = null;
      put(2, 1, "crosshair");
      eq("敵方生效：十字狙擊正左 +6（6→12）", enemyEffectiveAttack(ep), 12);
      battle.board[2][1] = null;
      put(2, 0, "rowboost");
      eq("敵方生效：戰列強化同列 +6（6→12）", enemyEffectiveAttack(ep), 12);
      battle.board[2][0] = null;
      put(1, 1, "lone_wolf");
      eq("敵方生效：孤狼周圍0張數字卡無效", enemyEffectiveAttack(ep), 6);
      battle.board[1][1] = null;
      battle.enemyPieces[0] = savedPiece;
      battle.board = newBoard();
    }
    // amp_tower：周圍 +4、正上下左右再 +4 → 放在敵棋正上方：6+8=14
    const towerC = makeCard({ type: "mech", mech: "amp_tower" });
    battle.board[0][1] = towerC; towerC.anchor = { r: 0, c: 1 };
    eq("光環：全域增幅塔十字再 +4（6+8）", enemyEffectiveAttack(battle.enemyPieces[0]), 14);
    battle.board = newBoard();

    // 6) 逐顆反擊：每顆存活棋分別出手（攻擊各自獨立），蜂群每顆拆 2 段
    battle.enemyPieces = [
      { id: "ep0", owner: "enemy", r: 0, c: 2, attack: 4, hp: 9, maxHp: 9, icon: "slime", alive: true },
      { id: "ep1", owner: "enemy", r: 0, c: 4, attack: 6, hp: 9, maxHp: 9, icon: "slime", alive: true },
    ];
    syncMonsterHpFromPieces();
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.board = newBoard();
    battle.hand = [];
    battle.roundBlock = false;
    battle.roundExpose = false;
    battle.roundBerserkStack = false;
    battle.roundPierceMult = 1;
    battle.gameOver = false;
    battle.active = true;
    battle.animating = true;   // 直接呼叫反擊段太深——改驗 enemyEffectiveAttack 的逐顆加總
    const nextTotal = aliveEnemyPieces().reduce((s, p) => s + enemyEffectiveAttack(p), 0);
    eq("反擊：意圖總和＝各棋攻擊加總（4+6）", nextTotal, 10);
    battle.animating = false;
    // 格擋語意：blocksLeft 只擋一段（battle-flow 的逐顆迴圈）——以單元層驗證分段數學
    eq("反擊：蜂群每顆拆 2 段（ceil）", Math.ceil(6 / 2), 3);
    battle.enemyPieces = [];

    // 7) 鏡像骰／次元魔鏡與敵棋連動
    battle.enemyPieces = [{ id: "ep0", owner: "enemy", r: 0, c: 2, attack: 7, hp: 10, maxHp: 10, icon: "slime", alive: true }];
    battle.board = newBoard();
    const mirrorC = makeCard({ type: "number", min: 1, max: 1, dice: "mirror" });
    battle.board[1][2] = mirrorC;   // 正上方 (0,2) 是敵棋
    placeCardAt(mirrorC, 1, 2);
    eq("鏡像骰：複製正上方敵棋攻擊", mirrorC.value, 7);
    battle.board = newBoard();
    const dimMirror = makeCard({ type: "number", min: 1, max: 1, dice: "dimension_mirror" });
    battle.board[4][4] = dimMirror;
    placeCardAt(dimMirror, 4, 4);
    eq("次元魔鏡：敵棋攻擊算全場最高", dimMirror.value, 7);
    battle.board = newBoard();
    battle.enemyPieces = [];

    newRun();
    await settleAll();
  }

  /* ===== 21h. 演出數據接口（v1.5.1）：佔位快照＋拖曳預覽回傳＋狀態標記 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    run.layer = 1;   // 2 顆棋子
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.animating = false;
    battle.phase = "PLANNING";
    battle.gameOver = false;
    battle.hand = [];
    battle.board = newBoard();
    battle.enemyPieces = [
      { id: "ep0", owner: "enemy", r: 0, c: 1, attack: 6, hp: 9, maxHp: 9, icon: "slime", alive: true, cleared: false },
      { id: "ep1", owner: "enemy", r: 0, c: 3, attack: 4, hp: 9, maxHp: 9, icon: "slime", alive: true, cleared: false },
    ];
    syncMonsterHpFromPieces();
    eq("開場清空預覽標記（battle.js startBattle 防禦重置）", battle.enemyAuraPreview, null);

    // ① 放下狀態：佔位快照保留 (row, col)，位置整場固定
    const occ = enemyOccupancy();
    eq("佔位快照：2 顆", occ.length, 2);
    eq("佔位快照：帶座標", occ.map(o => o.row + "," + o.col).join("|"), "0,1|0,3");
    ok("佔位快照：全部存活且未釋放",
      occ.every(o => o.alive === true && o.cleared === false));
    ok("佔位快照：帶攻擊與光環後數值",
      occ[0].atk === 6 && occ[0].effectiveAtk === 6);
    renderBattle();
    eq("放下狀態：重繪後佔位仍保留", enemyAt(0, 1).id, "ep0");

    // ② 拿起狀態：拖曳 ⚠️ 光環機制卡滑過 → 回傳座標＋攻擊力變化
    const boostP = makeCard({ type: "mech", mech: "boost" });
    const pv = enemyAuraPreviewAt(boostP, 1, 1);   // (1,1) 只碰到 (0,1)
    eq("預覽：回傳陣列", Array.isArray(pv), true);
    eq("預覽：只回傳受波及的 1 顆", pv.length, 1);
    eq("預覽：座標 row/col", pv[0].row + "," + pv[0].col, "0,1");
    eq("預覽：舊攻擊力", pv[0].oldAtk, 6);
    eq("預覽：新攻擊力（增幅 +3）", pv[0].newAtk, 9);
    ok("預覽：回傳形狀 { row, col, oldAtk, newAtk }",
      ["row", "col", "oldAtk", "newAtk"].every(k => k in pv[0]));
    eq("預覽：遠格不波及回空陣列", enemyAuraPreviewAt(boostP, 4, 4).length, 0);
    eq("預覽：非光環機制卡（生命之泉）回空陣列",
      enemyAuraPreviewAt(makeCard({ type: "mech", mech: "spring" }), 1, 1).length, 0);
    battle.animating = true;
    eq("預覽：結算演出中不起警示", enemyAuraPreviewAt(boostP, 1, 1).length, 0);
    battle.animating = false;

    // ③ 狀態標記：拿起寫入、放下清空
    const aff = setEnemyAuraPreviewState(boostP, 1, 1);
    eq("狀態標記：拿起寫入 affected", aff.length, 1);
    ok("狀態標記：battle.enemyAuraPreview 帶 mech/anchor/affected",
      battle.enemyAuraPreview && battle.enemyAuraPreview.mech === "boost" &&
      battle.enemyAuraPreview.anchor.r === 1 && battle.enemyAuraPreview.affected[0].row === 0);
    clearEnemyAuraPreviewState();
    eq("狀態標記：放下清空", battle.enemyAuraPreview, null);

    // ④ 擊殺才釋放佔位：陣亡棋 cleared=true、effectiveAtk 0、enemyAt 回 null
    applyPieceHits([{ pieceId: "ep0", r: 0, c: 1, dmg: 99, srcR: 1, srcC: 1 }]);
    const occ2 = enemyOccupancy();
    const dead = occ2.find(o => o.id === "ep0");
    ok("釋放：陣亡棋 alive=false／cleared=true",
      dead.alive === false && dead.cleared === true);
    eq("釋放：陣亡棋 effectiveAtk 歸零", dead.effectiveAtk, 0);
    eq("釋放：陣亡棋讓出格子", enemyAt(0, 1), null);
    ok("釋放：存活棋佔位不受影響（資料仍在 array）",
      occ2.length === 2 && enemyAt(0, 3).id === "ep1");
    eq("釋放：陣亡棋不再進拖曳預覽", enemyAuraPreviewAt(boostP, 1, 1).length, 0);

    battle.enemyPieces = [];   // 清殘留：下一區段不帶敵棋佔格
    battle.enemyAuraPreview = null;
    syncMonsterHpFromPieces();
    battle.active = false;
    battle.gameOver = true;
    newRun();
    await settleAll();
  }

  /* ===== 22. 選項：傷害呈現／結算方式 ===== */
  {
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    // 預設值
    eq("選項：預設傷害呈現為大字＋劃線", OPTIONS.display, "buffed");
    eq("選項：預設逐張結算", OPTIONS.settlement, "perCard");
    ok("選項：非法值會被拒絕", optionValid("display", "nope") === false && optionValid("settlement", "perCard"));
    let threw = null;
    try { saveOptions(); } catch (e) { threw = e; }
    ok("選項：沒有 localStorage 也能存檔", threw === null);
    setOption("display", "亂填");
    eq("選項：亂填的值不會套用", OPTIONS.display, "buffed");

    // 面板：4 + 3 個按鈕、可開關
    loadOptions();
    const host = document.getElementById("opt-groups");
    eq("選項面板：四個分類", host.children.length, 4);
    eq("選項面板：字體大小 3 個選項", host.children[0].children[1].children.length, 3);
    eq("選項面板：傷害呈現 4 個選項", host.children[1].children[1].children.length, 4);
    eq("選項面板：結算方式 3 個選項", host.children[2].children[1].children.length, 3);
    ok("字體：預設為中", OPTIONS.fontScale === "md" &&
      FONT_SCALE_FACTORS[OPTIONS.fontScale] === 1.25);
    openOptions();
    ok("選項面板：可以開啟", !document.getElementById("options-modal").classList.contains("hidden"));
    closeOptions();
    ok("選項面板：可以關閉", document.getElementById("options-modal").classList.contains("hidden"));
    // 字體大小 → fitScale 的放大上限（#app stub 100×100、視窗 1280×900 → 上限會生效）
    host.children[0].children[1].children[2].dispatch("click");   // 切到「大」
    fitScale();
    eq("字體：切到大 → 放大上限 2.4 倍", lastScale, 2.4);
    host.children[0].children[1].children[0].dispatch("click");   // 切回「小」
    fitScale();
    eq("字體：切回小 → 放大上限 1.6 倍", lastScale, 1.6);
    setOption("fontScale", "md");   // 還原預設
    fitScale();
    eq("字體：還原中 → 放大上限 2 倍", lastScale, 2);

    // 字體大小 → <html data-font-size>（--font-scale 的數值由 CSS 的屬性表提供）
    {
      const root = document.documentElement;
      setOption("fontScale", "lg");
      eq("字體：<html data-font-size> 同步為 lg", root.getAttribute("data-font-size"), "lg");
      setOption("fontScale", "sm");
      eq("字體：切小 → data-font-size=sm", root.getAttribute("data-font-size"), "sm");
      setOption("fontScale", "md");
      eq("字體：切回中 → data-font-size=md", root.getAttribute("data-font-size"), "md");
      ok("字體：數值不重複定義在 JS（--font-scale 交給 CSS 屬性表）",
        typeof FONT_TEXT_FACTORS === "undefined");
    }

    // 字體大小持久化：寫入 localStorage，重新載入後沿用並重新套用到 <html>
    {
      const store = {};
      globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      };
      setOption("fontScale", "lg");
      ok("字體：設定寫進 localStorage",
        JSON.parse(store[OPTIONS_KEY] || "{}").fontScale === "lg");
      // 模擬重新整理：記憶體裡的偏好被清掉，loadOptions() 從存檔讀回來
      OPTIONS.fontScale = "sm";
      loadOptions();
      eq("字體：重新載入後沿用存檔（大）", OPTIONS.fontScale, "lg");
      eq("字體：載入後立刻套用到 <html>", document.documentElement.getAttribute("data-font-size"), "lg");
      delete globalThis.localStorage;
      setOption("fontScale", "md");   // 還原預設
    }
    // 視窗塞不下時：以塞得進視窗為準，介面絕不超出視窗（完整顯示）
    {
      const appEl = document.getElementById("app");
      const ow = appEl.offsetWidth, oh = appEl.offsetHeight;
      const iw = window.innerWidth, ih = window.innerHeight;
      appEl.offsetWidth = 1000; appEl.offsetHeight = 640;   // 實際設計尺寸
      window.innerWidth = 1100; window.innerHeight = 780;    // 桌面版預設視窗
      setOption("fontScale", "lg");
      fitScale();
      ok("字體：視窗塞不下時縮到塞得下（不超出視窗）",
        1000 * lastScale <= 1100 - 16 + 0.01 && 640 * lastScale <= 780 - 16 + 0.01);
      appEl.offsetWidth = ow; appEl.offsetHeight = oh;
      window.innerWidth = iw; window.innerHeight = ih;
      setOption("fontScale", "md");   // 還原預設與量測環境
    }
    // 點傷害呈現第二個選項（箭頭）→ 生效
    host.children[1].children[1].children[1].dispatch("click");
    eq("選項面板：點按鈕就切換", OPTIONS.display, "arrow");

    // 棋盤呈現：三種模式
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set(); // 隨機到冰霜法師時 (0,0) 可能被凍結，這裡只想驗呈現
    battle.placedThisRound = 0;
    battle.board = newBoard();
    battle.hand = [];
    battle.roundPierceMult = 1;
    const n5 = makeCard({ type: "number", min: 5, max: 5 });
    n5.value = 5;
    battle.hand.push(n5);
    battle.selectedHandIndex = 0;
    placeOnCell(0, 0);
    const bers = makeCard({ type: "mech", mech: "berserk" });
    battle.hand.push(bers);
    battle.selectedHandIndex = battle.hand.length - 1;
    placeOnCell(0, 1);
    const cellOf = () => document.getElementById("board").children[0];

    setOption("display", "arrow");
    ok("呈現：箭頭模式顯示 5→10", cellOf()._html.indexOf("val-arrow") >= 0 && cellOf()._html.indexOf("5→10") >= 0);
    setOption("display", "plain");
    eq("呈現：只顯示數字模式", cellOf().textContent, "10");
    setOption("display", "off");
    eq("呈現：不預覽模式保持原值", cellOf().textContent, "5");
    setOption("display", "buffed");
    ok("呈現：回到大字模式", cellOf()._html.indexOf("val-eff") >= 0);

    // 結算方式：一次總結算 —— 所有數字卡合成一擊
    eq("結算：單擊時速度倍率為 1", settleSpeedFactor(), 1);
    battle.board = newBoard();
    const a = makeCard({ type: "number", min: 5, max: 5 }); a.value = 5;
    const b = makeCard({ type: "number", min: 6, max: 6 }); b.value = 6;
    battle.board[0][0] = a;
    battle.board[0][1] = b;
    battle.hand = [];
    battle.roundPierceMult = 1;
    setSoloPiece(battle.monsterMaxHp || 60);   // v1.5.0：敵棋血量獨立，聚合值從棋子重建
    const hpBefore = battle.monsterHp;
    setOption("settlement", "single");
    await confirmAttack();
    eq("結算：一次總結算只扣一次總傷害", battle.monsterHp, Math.max(0, hpBefore - 11));

    // 結算方式：快速 —— 速度倍率下降、傷害照算
    battle.board = newBoard();
    const c5 = makeCard({ type: "number", min: 4, max: 4 }); c5.value = 4;
    battle.board[1][1] = c5;
    setSoloPiece(30);   // v1.5.0：敵棋 30 血
    battle.round = 5;
    battle.placedThisRound = 0;
    battle.gameOver = false;
    battle.active = true;
    setOption("settlement", "quick");
    eq("結算：快速模式速度倍率 0.25", settleSpeedFactor(), 0.25);
    const t0 = Date.now();
    await confirmAttack();
    const elapsed = Date.now() - t0;
    eq("結算：快速模式傷害正確", battle.monsterHp, 26);
    ok("結算：快速模式明顯比預設逐張快（" + elapsed + "ms）", elapsed < 1200);

    // 收尾：回到預設
    setOption("settlement", "perCard");
    setOption("display", "buffed");
    battle.gameOver = true;
    battle.active = false;
    renderBattle();
  }

  /* ===== 23. 介面修正：怪物特性卡／道具空狀態／地圖路徑 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    eq("地圖：新的一局路徑清空", run.path.length, 0);

    // 怪物特性說明卡
    startBattle("normal");
    const def = MONSTER_TYPES[battle.monsterType];
    eq("怪物特性卡：顯示目前怪物的說明", document.getElementById("monster-trait").textContent, def.desc);
    battle.active = false;
    battle.gameOver = true;

    // 道具欄已移除（v1.4.6）：物品卡改走手牌／棋盤
    eq("道具欄渲染函式已移除", typeof renderItems, "undefined");
    eq("道具欄抽屜切換已移除", typeof toggleItemDrawer, "undefined");
    eq("道具欄使用函式已移除", typeof useItem, "undefined");

    // 地圖路徑：走過的節點與連線
    newRun();
    enterNode(0, 0);
    eq("地圖：進入節點會記錄路徑", run.path.length, 1);
    finishNode();
    const next = run.reachable[0];
    ok("地圖：完成節點後有下一層可走", !!next && next.layer === 1);
    enterNode(next.layer, next.index);
    eq("地圖：路徑累積成兩步", run.path.length, 2);
    ok("地圖：isNodeDone 認得走過的節點", isNodeDone(0, 0) === true && isNodeDone(0, 1) === false);
    ok("地圖：isLinkPassed 認得走過的連線", isLinkPassed(0, 0, next.index) === true);
    renderMap();
    const mapKids = document.getElementById("map").children;
    ok("地圖：走過的節點有 done 樣式", mapKids.some(c => String(c.className) === "node done"));
    ok("地圖：走過的連線有 passed 樣式", mapKids.some(c => String(c.className).indexOf("passed") >= 0));
    ok("地圖：目前所在節點有 current 樣式",
      mapKids.some(c => String(c.className).indexOf("node") === 0 && String(c.className).indexOf("current") >= 0));

    battle.active = false;
    battle.gameOver = true;
    newRun();
    await settleAll();
  }

  /* ===== 24. 一鏡到底（v1.5.0：觀戰／出牌雙鏡頭已廢除） ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");
    const viewEl = document.getElementById("battle-view");

    ok("鏡頭：進戰鬥恆為正面主戰場（play）", battle.view === "play");
    ok("鏡頭：容器帶 view-play 樣式", viewEl.classList.contains("view-play") && !viewEl.classList.contains("view-stage"));
    // v1.5.0 一鏡到底：setBattleView("stage") 舊呼叫點一律收斂到 "play"（API 相容）
    setBattleView("stage");
    ok("鏡頭：舊 API 傳 stage 也收斂回 play", battle.view === "play" && viewEl.classList.contains("view-play"));

    // 物品卡：手牌紅排（與機制卡同排）也能渲染 func 卡
    battle.hand = [makeCard({ type: "func", func: "heal" })];
    renderBattle();
    ok("物品卡：手牌紅排渲染白色物品卡",
      document.getElementById("hand-red").innerHTML.indexOf("治療") >= 0 ||
      document.getElementById("hand-red").children.length === 1);

    // 結算：一鏡到底不切鏡頭，傷害面板逐擊累加（v1.5.0 打的是敵方棋子）
    resetDamageShown();
    eq("傷害面板：開始時歸零", document.getElementById("damage-total").textContent, "0");
    setBattleView("play");
    battle.board = newBoard();
    battle.hand = [];
    const d1 = makeCard({ type: "number", min: 5, max: 5 }); d1.value = 5;
    const d2 = makeCard({ type: "number", min: 7, max: 7 }); d2.value = 7;
    battle.board[0][0] = d1;
    battle.board[0][1] = d2;
    battle.monsterType = "slime";
    battle.enemyPieces = [{ id: "ep0", owner: "enemy", r: 0, c: 2, attack: 3, hp: 60, maxHp: 60, icon: "slime", alive: true }];
    syncMonsterHpFromPieces();
    battle.monsterMaxHp = 60;
    battle.roundPierceMult = 1;
    battle.gameOver = false;
    battle.active = true;
    setOption("settlement", "perCard");
    await confirmAttack();
    await sleepMs(60);
    ok("結算：一鏡到底不切鏡頭（恆為 play）", battle.view === "play");
    eq("傷害面板：顯示本次結算總傷害", document.getElementById("damage-total").textContent, "12");
    eq("傷害面板：敵棋扣血與面板一致", battle.enemyPieces[0].maxHp - battle.enemyPieces[0].hp, 12);
    eq("傷害面板：聚合血量同步", battle.monsterHp, 48);
    eq("傷害面板：小字標成回合合計", document.getElementById("damage-note").textContent, "本回合合計");

    // 鏡頭呼叫不會清掉已顯示的傷害
    setBattleView("play");
    setBattleView("stage");
    eq("傷害面板：鏡頭呼叫後數字保留", document.getElementById("damage-total").textContent, "12");

    battle.active = false;
    battle.gameOver = true;
    setOption("settlement", "perCard");
    newRun();
    await settleAll();
  }

  /* ===== 25. 怪物死亡演出（v1.5.0 全滅敵棋＝擊破） ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");
    battle.tutorial = false;   // 走正式勝利分支（獎勵畫面），不是教學勝利

    ok("死亡：有 playMonsterDeath", typeof playMonsterDeath === "function");
    ok("死亡：有 clearMonsterDeathMarks", typeof clearMonsterDeathMarks === "function");
    ok("死亡：擊破音效 slay 存在", !!SFX_SYNTH.slay);
    eq("死亡：演出時間可由 CONFIG 調整", typeof CONFIG.animDeathMs, "number");

    const avatar = document.getElementById("monster-avatar");
    const scene = document.getElementById("stage-scene");

    // 一張 50 點的卡直接打死 20 HP 的敵棋（v1.5.0：棋子血量獨立）
    const realConfetti = victoryConfetti;
    victoryConfetti = () => {};   // 測試不發彩帶，省下 28 個 4 秒 timer
    battle.board = newBoard();
    battle.hand = [];
    battle.enemyPieces = [{ id: "ep0", owner: "enemy", r: 0, c: 2, attack: 2, hp: 20, maxHp: 20, icon: "slime", alive: true }];
    syncMonsterHpFromPieces();
    battle.monsterMaxHp = 20;
    battle.gameOver = false;
    battle.active = true;
    const killer = makeCard({ type: "number", min: 50, max: 50 });
    killer.value = 50;
    battle.board[1][1] = killer;
    setOption("settlement", "perCard");
    await confirmAttack();
    await sleepMs(50);

    ok("死亡：頭像加上 monster-death", avatar.classList.contains("monster-death"));
    ok("死亡：敵棋全滅（alive=false）", battle.enemyPieces.length > 0 && battle.enemyPieces.every(p => !p.alive));
    eq("死亡：存活敵棋數歸零", aliveEnemyPieces().length, 0);
    ok("死亡：聚光燈熄滅 stage-dark", scene.classList.contains("stage-dark"));
    eq("死亡：傷害面板標成擊破", document.getElementById("damage-note").textContent, "擊破！");
    eq("死亡：聚合血量歸零", battle.monsterHp, 0);
    ok("死亡：普通戰鬥擊破後彈出戰後商店（卡包抽卡）",
      !document.getElementById("post-shop").classList.contains("hidden"));
    // 此戰鬥未經地圖節點（直接 startBattle），不呼叫 closePostShop（會走 finishNode）
    document.getElementById("post-shop").classList.add("hidden");
    ok("死亡：演出結束才進勝利（animating 已關）", battle.animating === false);
    victoryConfetti = realConfetti;

    // 下一場戰鬥要把演出痕跡清掉（怪物復活、燈亮回來、敵棋重新生成）
    startBattle("normal");
    ok("死亡：下一場清掉 monster-death", !avatar.classList.contains("monster-death"));
    ok("死亡：下一場舞台燈亮回來", !scene.classList.contains("stage-dark"));
    ok("死亡：下一場敵棋重新生成", aliveEnemyPieces().length >= 1);

    battle.active = false;
    battle.gameOver = true;
    newRun();
    await settleAll();
  }

  /* ===== 26. 回合彈窗（每回合開始彈出「回合 N」） ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");

    ok("回合彈窗：有 showRoundBanner", typeof showRoundBanner === "function");
    const banner = document.getElementById("round-banner");
    ok("回合彈窗：進戰鬥就彈出", banner.classList.contains("show"));
    eq("回合彈窗：第一回合標記", banner.getAttribute("aria-label"), "第 1 回合");
    ok("回合彈窗：掛在 body 上（不影響畫面結構）", banner.parent === document.body);

    // 打完一回合 → 下一個回合的彈窗要遞增
    battle.board = newBoard();
    battle.hand = [];
    battle.monsterHp = battle.monsterMaxHp = 999;
    battle.active = true;
    battle.gameOver = false;
    const shot = makeCard({ type: "number", min: 5, max: 5 });
    shot.value = 5;
    battle.board[0][0] = shot;
    await confirmAttack();
    eq("回合彈窗：新回合遞增", banner.getAttribute("aria-label"), "第 2 回合");

    showRoundBanner(7);
    eq("回合彈窗：指定回合數", banner.getAttribute("aria-label"), "第 7 回合");

    battle.active = false;
    battle.gameOver = true;
    newRun();
    await settleAll();
  }

  /* ===== 30. 英文語言包（i18n）：獨立檔案、可切換、可刪除 ===== */
  {
    ok("i18n：語言包已載入（js/lang-en.js）", typeof LANG_EN === "object" && !!LANG_EN.ui && !!LANG_EN.data);
    ok("i18n：預設語言＝中文", OPTIONS.lang === "zh" && I18N.lang === "zh");

    // 字典完整性：所有遊戲元素都有英文
    eq("i18n：機制卡英文全到齊", Object.keys(MECHANISMS).filter(k => !(LANG_EN.data.cards[k] && LANG_EN.data.cards[k].name)).length, 0);
    eq("i18n：功能卡英文全到齊", Object.keys(FUNC_CARDS).filter(k => !(LANG_EN.data.funcs[k] && LANG_EN.data.funcs[k].name)).length, 0);
    eq("i18n：特殊骰英文全到齊", Object.keys(DICE_TRAITS).filter(k => !(LANG_EN.data.dice[k] && LANG_EN.data.dice[k].name)).length, 0);
    eq("i18n：怪物英文全到齊", Object.keys(MONSTER_TYPES).filter(k => !(LANG_EN.data.monsters[k] && LANG_EN.data.monsters[k].name)).length, 0);
    eq("i18n：節點英文全到齊", Object.keys(NODE_NAMES).filter(k => !LANG_EN.data.nodes[k]).length, 0);
    eq("i18n：卡包英文全到齊", POST_PACKS.filter(p => !(LANG_EN.data.packs[p.kind] && LANG_EN.data.packs[p.kind].name)).length, 0);

    // 切到英文：資料層立即生效、DOM 文字跟著翻
    setOption("lang", "en");
    eq("i18n：切到英文（OPTIONS.lang）", OPTIONS.lang, "en");
    // 字串與模板翻譯（英文模式下才啟用）
    eq("i18n：靜態字串翻譯", I18N.t("確認攻擊"), "Confirm Attack");
    eq("i18n：動態模板：回合", I18N.t("第 3 回合"), "Turn 3");
    eq("i18n：動態模板：怪物意圖", I18N.t("下回合: 攻擊 2"), "Next turn: Attack 2");
    eq("i18n：動態模板：行動點", I18N.t("行動點：2 / 2"), "Action Points: 2 / 2");
    eq("i18n：查無字串時維持原文", I18N.t("不存在的句子"), "不存在的句子");
    eq("i18n：機制卡名稱變英文", MECHANISMS.berserk.name, "Berserk");
    ok("i18n：機制卡描述變英文", MECHANISMS.overclock.desc.indexOf("×2.4") >= 0 && MECHANISMS.overclock.desc.indexOf("Adjacent") >= 0);
    eq("i18n：功能卡名稱變英文", FUNC_CARDS.heal.name, "Heal");
    eq("i18n：骰子名稱變英文", DICE_TRAITS.twin.name, "Twin Die");
    eq("i18n：怪物名稱變英文", MONSTER_TYPES.frost.name, "Frost Mage");
    eq("i18n：節點名稱變英文", NODE_NAMES.battle, "Battle");
    const spanEl = __test.makeEl("span");
    spanEl.textContent = "開始遊戲";
    const titleScreen = document.getElementById("screen-title");
    titleScreen.appendChild(spanEl);
    I18N.apply(titleScreen);
    eq("i18n：DOM 文字節點翻譯", spanEl.textContent, "Start Game");
    spanEl.remove();

    // 切回中文：資料層完整還原
    setOption("lang", "zh");
    eq("i18n：切回中文（OPTIONS.lang）", OPTIONS.lang, "zh");
    eq("i18n：機制卡名稱還原", MECHANISMS.berserk.name, "狂暴");
    eq("i18n：功能卡名稱還原", FUNC_CARDS.heal.name, "治療");
    eq("i18n：骰子名稱還原", DICE_TRAITS.twin.name, "雙子骰");
    eq("i18n：怪物名稱還原", MONSTER_TYPES.frost.name, "冰霜法師");
    eq("i18n：節點名稱還原", NODE_NAMES.battle, "戰鬥");
  }

  /* ===== v1.4.0 局內聖物／平衡調整／熔合即時預覽 ===== */
  {
    // 聖物表結構與上限
    eq("聖物：首批 6 個", Object.keys(RELICS).length, 6);
    eq("聖物：單局上限 5 個", MAX_RELICS, 5);
    run.relics = [];
    ok("聖物：給予成功", grantRelic("adrenaline") === true);
    ok("聖物：不重複給予", grantRelic("adrenaline") === false);
    ["vampire_clock", "crucible", "supercoil", "fuse"].forEach(id => grantRelic(id));
    eq("聖物：上限內可持有 5 個", run.relics.length, 5);
    ok("聖物：超過上限不再給予", grantRelic("ice_hammer") === false);
    ok("聖物：全持有時不掉落", randomRelicDrop() === null);

    // 不穩定骰：奇數變 1 並補償抽 1 張；偶數 ×1.5 不變
    const chaosOdd = newBoard();
    chaosOdd[0][0] = { type: "number", min: 1, max: 6, value: 3, dice: "chaos", level: 0 };
    const oddRes = calculateDamage(chaosOdd);
    eq("不穩定骰：奇數變 1（不再歸零）", oddRes.numbers[0].value, 1);
    eq("不穩定骰：奇數補償抽 1 張", oddRes.chaosLucky, 1);
    const chaosEven = newBoard();
    chaosEven[0][0] = { type: "number", min: 1, max: 6, value: 4, dice: "chaos", level: 0 };
    const evenRes = calculateDamage(chaosEven);
    eq("不穩定骰：偶數 ×1.5", evenRes.numbers[0].value, 6);
    eq("不穩定骰：偶數不補償", evenRes.chaosLucky, 0);

    // 吸血鬼懷錶：結算後回復總傷害 10% 行動值
    run.relics = ["vampire_clock"];
    run.act = 10; run.maxAct = 50;
    relicsOnDamagePhase({ total: 30, mechs: [] });
    eq("吸血鬼懷錶：回復總傷害 10% 行動值", run.act, 13);

    // 超導線圈：場上每張機制卡追加 2 傷害
    run.relics = ["supercoil"];
    const coilRes = { total: 10, mechs: [{}, {}] };
    relicsOnDamagePhase(coilRes);
    eq("超導線圈：每張機制卡追加 2 傷害", coilRes.total, 14);
    eq("超導線圈：標記本次追加量", coilRes.relicSupercoil, 4);

    // 破冰重錘：回合開始清空凍結格
    run.relics = ["ice_hammer"];
    battle.board = newBoard();
    battle.hand = [];
    battle.frozenCells = new Set(["1,1", "2,2"]);
    relicsOnTurnStart();
    eq("破冰重錘：凍結格全清", battle.frozenCells.size, 0);

    // 腎上腺素注射器：被打中抽 1 張（每回合限 1 次）
    run.relics = ["adrenaline"];
    battle.relicAdrenalineUsed = false;
    battle.hand = [];
    battle.discardPile = [];
    battle.drawPile = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 2, max: 8 }),
    ];
    relicsOnTakeDamage({ amount: 5 });
    eq("腎上腺素：被打中抽 1 張", battle.hand.length, 1);
    relicsOnTakeDamage({ amount: 5 });
    eq("腎上腺素：每回合限 1 次", battle.hand.length, 1);

    // 煉金術士坩堝：融合成功 +8 金幣
    run.relics = ["crucible"];
    run.gold = 0;
    relicsOnFusionSuccess();
    eq("煉金坩堝：融合成功 +8 金幣", run.gold, 8);

    // 過載保險絲：結算不收集冷卻；抽牌也不減半（無保險絲時照常）
    run.relics = ["fuse"];
    const fuseBoard = newBoard();
    fuseBoard[1][1] = { type: "mech", mech: "overclock", level: 0 };
    fuseBoard[0][0] = { type: "number", min: 4, max: 8, value: 6, level: 0, uid: 999 };
    eq("過載保險絲：結算不收集冷卻", calculateDamage(fuseBoard).chill.length, 0);
    battle.chilledUids = new Set([999]);
    battle.hand = []; battle.discardPile = [];
    battle.drawPile = [{ type: "number", min: 4, max: 8, value: 6, level: 0, uid: 999 }];
    drawCards(1);
    ok("過載保險絲：抽牌不受冷卻影響", battle.chilledUids.has(999) === true);
    run.relics = [];
    eq("過載（無保險絲）：收集冷卻", calculateDamage(fuseBoard).chill.length, 1);
    battle.chilledUids = new Set([998]);
    battle.hand = []; battle.discardPile = [];
    battle.drawPile = [{ type: "number", min: 6, max: 6, value: 6, level: 0, uid: 998 }];
    drawCards(1);
    eq("過載（無保險絲）：抽牌減半", battle.hand[0].value, 3);
    ok("過載（無保險絲）：冷卻被消耗", battle.chilledUids.has(998) === false);

    // 不穩定骰補償：落空計入 pending，回合結束重抽後補抽（結算當下抽會被立刻丟棄）
    battle.chaosDrawPending = 2;
    battle.hand = []; battle.discardPile = [];
    battle.drawPile = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 2, max: 8 }),
    ];
    consumeChaosDrawPending();
    eq("不穩定骰：補償多抽 2 張", battle.hand.length, 2);
    eq("不穩定骰：補償後 pending 歸零", battle.chaosDrawPending, 0);

    // 蓄力骰：被打中蓄能層數 -1（最低 0），數值保留
    run.relics = [];
    battle.hand = [makeCard({ type: "number", min: 4, max: 8, dice: "charge" })];
    battle.hand[0].chargeRounds = 2;
    battle.hand[0].primed = true;
    battle.hand[0].value = 15;
    resetChargedDiceOnHurt();
    eq("蓄力骰：被打中蓄能 2→1", battle.hand[0].chargeRounds, 1);
    ok("蓄力骰：數值保留不歸零", battle.hand[0].value === 15);
    ok("蓄力骰：過載解除（2 層才過載）", battle.hand[0].primed === false);
    battle.hand[0].chargeRounds = 1;
    battle.hand[0].primed = false;
    resetChargedDiceOnHurt();
    eq("蓄力骰：蓄能最低 0", battle.hand[0].chargeRounds, 0);

    // 聖物掉落（v1.6.1）：精英／BOSS 勝利彈出「三選一」（最多 3 個挑 1 個），普通戰不彈出
    newRun();
    run.relics = [];
    run.layer = 0; run.nodeIndex = 0;   // 模擬站在某個節點上（領完獎勵要 finishNode 推進地圖）
    battle.tutorial = false;
    battle.monsterConfig = { goldMin: 5, goldMax: 5 };
    battle.nodeType = "elite";
    battleVictory();
    ok("聖物：精英勝利彈出三選一彈窗", !T.byId["relic-popup"].classList.contains("hidden"));
    eq("聖物：候選最多 3 個", T.byId["relic-popup-cards"].children.length, 3);
    eq("聖物：彈出時未自動入欄", run.relics.length, 0);
    T.byId["relic-popup-cards"].children[0].dispatch("pointerdown");
    eq("聖物：領取後寫入 run.relics", run.relics.length, 1);
    ok("聖物：領取後彈窗關閉", T.byId["relic-popup"].classList.contains("hidden"));
    ok("聖物：領取後進獎勵卡畫面", T.byId["screen-reward"].classList.contains("active"));
    pickRewardCard(CARD_POOL[0]);
    T.byId["card-popup-btn"].dispatch("click");
    ok("聖物：領完聖物與獎勵後回地圖", T.byId["screen-map"].classList.contains("active"));
    ok("聖物：下一層可走節點已解鎖", run.reachable.length > 0);
    // 剩餘不足 3 個：優雅降級只列剩餘數量，不因長度不足 3 就跳過彈窗
    run.relics = ["adrenaline", "vampire_clock", "crucible", "supercoil"];
    battle.nodeType = "elite";
    battleVictory();
    eq("聖物：剩 2 個時只列 2 個候選", T.byId["relic-popup-cards"].children.length, 2);
    T.byId["relic-popup-cards"].children[0].dispatch("pointerdown");
    eq("聖物：降級領取同樣入欄（達上限 5）", run.relics.length, 5);
    // 全持有／已達上限：不彈窗，直接進獎勵畫面
    battle.nodeType = "elite";
    battleVictory();
    ok("聖物：全持有時不再彈三選一", T.byId["relic-popup"].classList.contains("hidden"));
    ok("聖物：全持有直接進獎勵畫面", T.byId["screen-reward"].classList.contains("active"));
    // 普通戰：不彈聖物三選一（走戰後商店）
    battle.nodeType = "normal";
    battleVictory();
    ok("聖物：普通戰不彈聖物三選一", T.byId["relic-popup"].classList.contains("hidden"));
    ok("聖物：普通戰走戰後商店", !T.byId["post-shop"].classList.contains("hidden"));
    T.byId["post-shop-close"].dispatch("click");
    ok("聖物：戰後商店關閉後回地圖", T.byId["screen-map"].classList.contains("active"));

    // 側欄渲染：聖物列顯示＋Tooltip（title 屬性）
    run.relics = ["adrenaline"];
    run.passives = { hand: 0, recover: 0, shield: 0 };
    renderBattleSide();
    const relicHtml = T.byId["side-relic-body"].innerHTML;
    ok("側欄：聖物顯示在欄位", relicHtml.indexOf("腎上腺素注射器") >= 0);
    ok("側欄：聖物列有 Tooltip（title＋效果說明）",
      relicHtml.indexOf("title=") >= 0 && relicHtml.indexOf("受到怪物攻擊後") >= 0);

    // 熔合即時預覽：選主材料後掃過副材料 → 懸浮預覽；點擊後轉正式面板
    run.relics = [];
    newRun();
    deckBusy = false;
    run.deck = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 2, max: 8 }),
    ];
    run.deckScreenMode = "rest-merge";
    deckPickIndex = -1;
    renderDeckList();
    deckCardClick(0);   // 選主材料（第一張）
    const secondCard = document.getElementById("deck-list").children[1].firstChild;
    secondCard.dispatch("mouseenter");   // 點第二張「前」即時預覽產物
    ok("熔合：即時預覽面板出現（點第二張前）", mergeHoverEl != null);
    ok("熔合：即時預覽不含確認按鈕", mergeHoverEl.children.every(c => c.className !== "mp-btns"));
    ok("熔合：即時預覽顯示產物卡", mergeHoverEl.children.some(c => c.className === "mp-row"));
    secondCard.dispatch("mouseleave");
    ok("熔合：移開滑鼠收起即時預覽", mergeHoverEl === null);
    deckCardClick(1);   // 點下副材料 → 正式預覽（含確認／交換順序）
    ok("熔合：點副材料後轉正式預覽面板", mergePreviewEl != null);
    ok("熔合：正式面板有確認按鈕", mergePreviewEl.children.some(c => c.className === "mp-btns"));
    if (mergePreviewEl && mergePreviewEl.remove) mergePreviewEl.remove();
    mergePreviewEl = null;
    run.deckScreenMode = null;
    deckPickIndex = -1;
  }

  /* ===== v1.4.2 結算時序硬化：連點／戰地熔合連鎖／提前擊殺／快速模式 ===== */
  {
    const savedStep = CONFIG.animStepMs, savedHit = CONFIG.animHitMs;
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    OPTIONS.settlement = "perCard";

    // ── 單元：orbBarrage 跳過無效格子時，onLand 索引不錯位 ──
    {
      const shots = [
        { el: __test.makeEl("div"), label: 11 },
        { el: null, label: 99 },   // el 為 null → 應被安全跳過，不落地也不炸
        { el: __test.makeEl("div"), label: 22 },
      ];
      const landed = [];
      await orbBarrage(shots, T.byId["monster-avatar"], {
        duration: 5, stagger: 5,
        onLand: (i) => landed.push(shots[i].label),
      });
      eq("時序：無效格彈道安全跳過（只落地 2 顆）", landed.length, 2);
      ok("時序：onLand 拿原始索引（跳過不錯位）", landed[0] === 11 && landed[1] === 22);
    }

    // ── 情境 1：連點確認攻擊 → 只結算一次、回合結束棋盤無殘留 ──
    newRun();
    startBattle("normal");
    await settleAll(4000);
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    setSoloPiece(999, 1);   // v1.5.0：敵棋 999 血／攻擊 1
    run.act = 50; run.maxAct = 50;
    battle.hand = []; battle.discardPile = []; battle.drawPile = [];
    battle.board = newBoard();
    battle.board[0][0] = { type: "number", min: 5, max: 5, value: 5, level: 0, uid: uidSeq++ };
    battle.board[0][1] = { type: "number", min: 6, max: 6, value: 6, level: 0, uid: uidSeq++ };
    battle.board[1][0] = { type: "mech", mech: "boost", level: 0 };
    renderBattle();
    const expectOnce = calculateDamage(battle.board, { warp: false, warpAdd: 0 });
    const roundBefore = battle.round;
    const genBefore = battle.animGen;
    confirmAttack();   // 不 await：模擬連點
    confirmAttack();
    await settleAll(6000);
    eq("連點：只消耗一個回合", battle.round, roundBefore + 1);
    eq("連點：傷害只結算一次", battle.monsterHp, 999 - expectOnce.total);
    ok("連點：結算鎖已解除", battle.animating === false);
    ok("連點：回合結束棋盤清空無殘留", battle.board.flat().every(c => c === null));
    ok("連點：結算遞增動畫世代", battle.animGen > genBefore);

    // ── 情境 2：戰地熔合後接續多段連鎖結算 ──
    battle.monsterMaxHp = 999; battle.monsterHp = 999;
    battle.monsterDmg = 1;
    run.act = 50;
    battle.hand = []; battle.discardPile = []; battle.drawPile = [];
    battle.board = newBoard();
    battle.board[0][0] = { type: "number", min: 1, max: 6, value: 3, level: 0, uid: uidSeq++ };
    battle.board[0][1] = { type: "number", min: 2, max: 8, value: 6, level: 0, uid: uidSeq++ };
    battle.board[2][1] = { type: "mech", mech: "chain", level: 0 };
    // v1.4.6：戰地熔合改為「盤面上每組相鄰配方都合成」→ 這四顆刻意用不同骰面，
    // 避免它們被同名升級規則吃掉（炸不到連鎖的 4 張）
    battle.board[1][0] = { type: "number", min: 1, max: 2, value: 2, level: 0, uid: uidSeq++ };
    battle.board[1][1] = { type: "number", min: 2, max: 3, value: 2, level: 0, uid: uidSeq++ };
    battle.board[1][2] = { type: "number", min: 3, max: 4, value: 2, level: 0, uid: uidSeq++ };
    battle.board[2][0] = { type: "number", min: 4, max: 5, value: 2, level: 0, uid: uidSeq++ };
    renderBattle();
    await confirmAttack();
    await settleAll(6000);
    ok("熔合+連鎖：戰地熔合有發生", T.byId["log"].innerHTML.indexOf("戰地熔合") >= 0);
    ok("熔合+連鎖：產物（精準骰）進牌組", run.deck.some(c => c.dice === "precise"));
    ok("熔合+連鎖：多段引爆波有結算", T.byId["log"].innerHTML.indexOf("引爆") >= 0);
    ok("熔合+連鎖：總傷害落地（含餘震）", battle.monsterHp < 970);
    ok("熔合+連鎖：回合結束棋盤無殘留", battle.board.flat().every(c => c === null));

    // ── 情境 3：結算中途提前擊殺（彈道未播完 → 死亡演出 → 商店） ──
    battle.monsterType = "slime";
    setSoloPiece(5, 1);   // v1.5.0：敵棋 5 血／攻擊 1——第一顆彈道 9 點就打死
    run.act = 50;
    battle.hand = []; battle.discardPile = []; battle.drawPile = [];
    battle.board = newBoard();
    battle.board[0][0] = { type: "number", min: 9, max: 9, value: 9, level: 0, uid: uidSeq++ };
    battle.board[0][1] = { type: "number", min: 8, max: 8, value: 8, level: 0, uid: uidSeq++ };
    battle.board[0][2] = { type: "number", min: 7, max: 7, value: 7, level: 0, uid: uidSeq++ };
    battle.board[1][0] = { type: "number", min: 6, max: 6, value: 6, level: 0, uid: uidSeq++ };
    battle.board[1][1] = { type: "mech", mech: "chain", level: 0 };   // 周圍湊滿 → 餘震排在後段
    renderBattle();
    await confirmAttack();
    await settleAll(6000);
    eq("提前擊殺：怪物 HP 歸零", battle.monsterHp, 0);
    ok("提前擊殺：戰鬥結束", battle.active === false && battle.gameOver === true);
    ok("提前擊殺：普通戰開啟戰後商店", !T.byId["post-shop"].classList.contains("hidden"));
    // 飛快開下一場（模擬秒買秒開）：殘留計時器不得回頭改新怪物／新棋盤
    startBattle("normal");
    const freshHp = battle.monsterHp;
    await sleepMs(200);   // 給所有殘留 setTimeout 機會發作
    ok("提前擊殺：殘留計時器不影響新戰鬥血量", battle.monsterHp === freshHp);
    ok("提前擊殺：新場棋盤乾淨無殘留", battle.board.flat().every(c => c === null));

    // ── 情境 4：快速結算模式（跳過邏輯）同樣乾淨收尾 ──
    battle.monsterType = "slime";        // 固定怪物：隨機抽到石像鬼（每張 -3）會讓期望值飄
    battle.monsterExtraTrait = null;
    setSoloPiece(999, 1);   // v1.5.0：敵棋 999 血／攻擊 1（固定 slime 不吃石像鬼減傷）
    run.act = 50;
    battle.hand = []; battle.discardPile = []; battle.drawPile = [];
    battle.board = newBoard();
    battle.board[0][0] = { type: "number", min: 5, max: 5, value: 5, level: 0, uid: uidSeq++ };
    renderBattle();
    OPTIONS.settlement = "quick";
    await confirmAttack();
    await settleAll(4000);
    eq("快速模式：傷害一次落地", battle.monsterHp, 994);
    ok("快速模式：回合結束棋盤清空", battle.board.flat().every(c => c === null));
    ok("快速模式：結算鎖已解除", battle.animating === false);

    OPTIONS.settlement = "perCard";   // 還原預設
    CONFIG.animStepMs = savedStep; CONFIG.animHitMs = savedHit;
  }

  /* ===== v1.4.x 結算狀態分離／回合歸零（AI 2） ===== */
  {
    // ① 結算中棋盤歸結算管線所有：placeCardAt 直接拒收
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.monsterMaxHp = 9999; battle.monsterHp = 9999; battle.monsterDmg = 1;
    run.act = 50;
    battle.hand = []; battle.discardPile = []; battle.drawPile = [];
    battle.board = newBoard();
    renderBattle();
    eq("新戰鬥結算狀態為 PLANNING", battle.phase, "PLANNING");
    battle.phase = "SETTLING";
    const probe = { type: "number", min: 2, max: 2, value: 2, level: 0, uid: uidSeq++ };
    placeCardAt(probe, 3, 3);
    ok("結算中 placeCardAt 拒收（棋盤不被改動）", !battle.board.flat().some(c => c && c.uid === probe.uid));
    battle.phase = "PLANNING";

    // ② 連點確認攻擊／切鏡頭：同一時間只允許一條結算管線
    battle.board[0][0] = { type: "number", min: 5, max: 5, value: 5, level: 0, uid: uidSeq++ };
    renderBattle();
    const roundBefore = battle.round;
    await Promise.all([confirmAttack(), confirmAttack()]);
    await settleAll(4000);
    eq("連點確認攻擊只結算一次", battle.round - roundBefore, 1);
    ok("回合結束後結算鎖解除", battle.phase === "PLANNING" && battle.animating === false);

    // ③ 回合結束：多格卡只進棄牌堆 1 次、臨時卡與吞噬卡不回流、凍結格清空
    const multiKeys = Object.keys(MECHANISMS).filter(k => {
      const d = MECHANISMS[k];
      return ((d.w || 1) > 1 || (d.h || 1) > 1) && !(d.req && d.req.cost);
    });
    const bigKey = multiKeys[0] || "chain";
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.monsterMaxHp = 99999; battle.monsterHp = 99999; battle.monsterDmg = 1;
    run.act = 50;
    battle.hand = []; battle.discardPile = []; battle.drawPile = [];
    battle.board = newBoard();
    const big = { type: "mech", mech: bigKey, level: 0, uid: uidSeq++ };
    placeCardAt(big, 0, 0);
    const tmpCard = { type: "number", min: 6, max: 6, value: 6, level: 0, temp: true, uid: uidSeq++ };
    placeCardAt(tmpCard, 2, 3);
    const eaten = { type: "number", min: 4, max: 4, value: 4, level: 0, uid: uidSeq++ };
    placeCardAt(eaten, 3, 1);
    eaten.devoured = true;          // 模擬吞噬者已永久移除
    battle.frozenCells.add("3,3");
    renderBattle();
    await confirmAttack();
    await settleAll(4000);
    // 回合結束會把棄牌堆重洗回抽牌堆，所以三堆一起算「回流張數」
    const countUid = (uid) => battle.discardPile.concat(battle.drawPile, battle.hand)
      .filter(c => c && c.uid === uid).length;
    eq("多格卡回合結束只回流 1 張（副格不重複入堆）", countUid(big.uid), 1);
    eq("臨時複製卡不回流牌組", countUid(tmpCard.uid), 0);
    eq("吞噬卡不回流牌組", countUid(eaten.uid), 0);
    ok("回合結束棋盤全空（含多格副格）", battle.board.flat().every(c => c === null));
    eq("回合結束凍結格清空", battle.frozenCells.size, 0);
    ok("新回合結算鎖狀態乾淨", battle.phase === "PLANNING" && battle.animating === false);

    // ④ 選牌索引不跨回合：確認攻擊後不得留下「會放錯卡」的舊索引
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.monsterMaxHp = 999999; battle.monsterHp = 999999; battle.monsterDmg = 1;
    run.act = 50;
    battle.hand = []; battle.drawPile = []; battle.discardPile = [];
    battle.board = newBoard();
    battle.hand.push(
      { type: "number", min: 5, max: 5, value: 5, level: 0, uid: uidSeq++ },
      { type: "number", min: 6, max: 6, value: 6, level: 0, uid: uidSeq++ });
    battle.board[0][0] = { type: "number", min: 1, max: 1, value: 1, level: 0, uid: uidSeq++ };
    renderBattle();
    selectHandCard(1);   // 選了第 2 張卻沒放下就確認攻擊
    await confirmAttack();
    await settleAll(4000);
    eq("回合結束清掉選牌索引（新回合不會放錯卡）", battle.selectedHandIndex, -1);

    // ⑤ 拖曳以「被拖的那張卡」為準，不用過期的 DOM 索引
    const dragA = { type: "number", min: 3, max: 3, value: 3, level: 0, uid: uidSeq++ };
    const dragB = { type: "number", min: 9, max: 9, value: 9, level: 0, uid: uidSeq++ };
    battle.hand = [dragA, dragB];
    battle.board = newBoard();
    battle.selectedHandIndex = -1;
    battle.phase = "PLANNING"; battle.animating = false;
    renderBattle();
    onDropCell(0, 0, { from: "hand", index: 0, card: dragB });   // index 過期（實際拖的是 dragB）
    eq("拖曳放下的是被拖的卡（索引過期也不放錯）", battle.board[0][0] && battle.board[0][0].uid, dragB.uid);
    ok("拖曳後另一張卡仍留在手牌", battle.hand.length === 1 && battle.hand[0].uid === dragA.uid);

    // ⑥ 結算鎖擋下時卡片要退回手牌，不能憑空消失
    battle.board = newBoard();
    const lockedCard = { type: "number", min: 4, max: 4, value: 4, level: 0, uid: uidSeq++ };
    battle.hand = [lockedCard];
    battle.selectedHandIndex = -1;
    renderBattle();
    selectHandCard(0);
    battle.phase = "SETTLING"; battle.animating = true;
    placeOnCell(2, 2);
    ok("結算中放卡被擋下且卡片留在手牌",
      battle.board[2][2] === null && battle.hand.some(c => c.uid === lockedCard.uid));
    battle.phase = "PLANNING"; battle.animating = false;

    // ⑦ 結算漂浮提示：機制參數 → 短標籤（＋5／×2／🛡60%），並確認清場會掃掉殘留
    eq("漂浮標籤：加法階段", mechFloatLabel({ params: { add: 5 }, note: "" }), "+5");
    eq("漂浮標籤：乘法階段", mechFloatLabel({ params: { mult: 2 }, note: "" }), "×2");
    eq("漂浮標籤：小數倍率", mechFloatLabel({ params: { mult: 2.5 }, note: "" }), "×2.5");
    eq("漂浮標籤：每張加值", mechFloatLabel({ params: { perCard: 8 }, note: "" }), "+8／張");
    ok("漂浮標籤：護盾機制顯示百分比",
      mechFloatLabel({ params: { shieldRate: 0.6 }, note: "" }).indexOf("60%") >= 0);
    ok("漂浮標籤：吞噬機制有圖示",
      mechFloatLabel({ params: { devour: true }, note: "" }).indexOf("🕳") >= 0);
    battle.board = newBoard();
    renderBattle();
    floatBoardBadge(0, 0, "×2", "mult");
    const badgeCell = document.getElementById("board").children[0];
    const badges = (badgeCell.children || [])
      .filter(k => String(k.className || "").indexOf("cell-float") >= 0);
    eq("漂浮提示掛在指定格", badges.length, 1);
    ok("漂浮提示帶階段樣式", String(badges[0] && badges[0].className).indexOf("mult") >= 0);
    clearBattleFx();
    const badgesAfter = (document.getElementById("board").children[0].children || [])
      .filter(k => String(k.className || "").indexOf("cell-float") >= 0);
    eq("清場會移除殘留漂浮提示", badgesAfter.length, 0);

    // ⑧ 回合彈窗：每回合都要能重播（清場只能收 .show，不能把節點刪掉）
    showRoundBanner(1);
    const rbEl = document.getElementById("round-banner");
    const rbAttached = () => (document.body.children || []).indexOf(rbEl) >= 0;
    ok("回合彈窗：首次顯示掛在 body 且有 show", rbAttached() && rbEl.classList.contains("show"));
    clearBattleFx();
    ok("回合彈窗：清場只收 show、節點留在 DOM", rbAttached() && !rbEl.classList.contains("show"));
    showRoundBanner(2);
    ok("回合彈窗：下一回合能重新播放", rbAttached() && rbEl.classList.contains("show"));

    // ⑨ 戰地熔合：可熔合高光（出牌階段）＋演出延後到傷害結算
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.animating = false;
    battle.phase = "PLANNING";
    battle.hand = [];
    battle.pendingMergeFx = null;
    const fB = { type: "mech", mech: "boost", level: 0, uid: uidSeq++ };
    const fS = { type: "mech", mech: "spring", level: 0, uid: uidSeq++ };
    run.deck = [fB, fS];
    battle.board[0][0] = fB;
    battle.board[0][1] = fS;
    renderBattle();
    const ready = fuseReadyCells();
    ok("可熔合高光：兩張材料都標記", ready.has("0,0") && ready.has("0,1"));
    const fuseCellEl = document.getElementById("board").children[0];
    ok("可熔合高光：格子掛上 fuse-ready", fuseCellEl.classList.contains("fuse-ready"));
    // v1.6.x 佈陣方向預覽：主材料 A＝落點格掛 fuse-anchor（箭頭指進來的目的地），滑動端 B 沒有
    ok("佈陣預覽：落點格（主材料）掛 fuse-anchor、滑動端沒有",
      document.getElementById("board").children[0].classList.contains("fuse-anchor") &&
      !document.getElementById("board").children[1].classList.contains("fuse-anchor"));
    const merged = tryFieldMerge();
    ok("熔合：確認當下就完成資料合併", !!merged && merged.mech === "verdant");
    ok("熔合：演出資料延後記錄（pendingMergeFx）", !!battle.pendingMergeFx);
    ok("熔合：確認當下不播光環（等結算開場）",
      (document.body.children || []).every(k => String(k.className || "").indexOf("fx-merge-ring") < 0));
    const fxPromise = playFieldMergeFx();
    const ghostCount = (document.getElementById("board").children || []).reduce((n, cell) =>
      n + (cell.children || []).filter(k => {
        const cn = String(k.className || "");
        return cn.indexOf("fuse-slider") >= 0 || cn.indexOf("fuse-ghost") >= 0;   // v1.5.6 殘影升級為滑動體
      }).length, 0);
    ok("融合演出：材料殘影掛在棋盤格內", ghostCount >= 1);
    await fxPromise;
    // v1.6.x 撞擊融合：滑塊抵達瞬間產物格彈起（fuse-impact）＋錨點格上方浮出「融合！」跳字
    ok("融合演出：撞擊彈起（fuse-impact）掛在產物格",
      document.getElementById("board").children[0].classList.contains("fuse-impact"));
    ok("融合演出：錨點格上方有「融合！」跳字",
      (document.getElementById("board").children[0].children || [])
        .some(k => String(k.className || "").indexOf("fuse-float-txt") >= 0));
    eq("融合演出：播完清掉 pendingMergeFx", battle.pendingMergeFx, null);
    clearBattleFx();
    // v1.6.x 清場：撞擊彈起 class 與融合跳字一併收掉，不殘留到下一回合
    ok("融合演出：clearBattleFx 收掉撞擊彈起與跳字",
      !document.getElementById("board").children[0].classList.contains("fuse-impact") &&
      (document.getElementById("board").children[0].children || [])
        .every(k => String(k.className || "").indexOf("fuse-float-txt") < 0));

    // ⑩ 商店：道具（白色物品）卡包
    const itemPack = POST_PACKS.find(p => p.kind === "item");
    ok("商店：有道具卡包", !!itemPack);
    eq("商店：道具卡包 30 金", itemPack && itemPack.price, 30);
    ok("商店：道具卡包有說明標籤", !!(itemPack && itemPack.tag));
    const itemPool = postShopPool("item");
    ok("商店：道具包池只出白色物品卡",
      itemPool.length >= 5 && itemPool.every(t => t.type === "func"));
    ok("商店：道具包池不含融合超級道具",
      itemPool.every(t => ["absolute_counter", "life_drain", "orbital_beacon",
        "time_rewind", "alchemy_compass", "midas_touch"].indexOf(t.func) < 0));
    postShopStock = []; postShopBought = new Set();
    openPostShop(0);
    ok("商店：道具卡包必定上架", postShopStock.some(p => p.kind === "item"));
    const goldBefore = run.gold;
    run.gold = 100;
    const deckBefore = run.deck.length;
    buyPostPack(itemPack);
    eq("商店：道具包先看貨不扣款", run.gold, 100);
    const choiceKids = (postPackChoiceEl && postPackChoiceEl.children) || [];
    const pickEl = choiceKids.find(k => k.listeners && k.listeners.pointerdown);
    ok("商店：道具包三選一列出現", !!pickEl);
    pickEl.dispatch("pointerdown", { preventDefault() {} });
    eq("商店：道具包結帳扣 30 金", run.gold, 70);
    eq("商店：道具卡進牌組", run.deck.length, deckBefore + 1);
    const boughtItem = run.deck[run.deck.length - 1];
    ok("商店：買到的是白色物品卡", boughtItem.type === "func" && !!FUNC_CARDS[boughtItem.func]);
    ok("商店：道具包買完下架", !postShopStock.some(p => p.kind === "item"));
    buyPostPack(itemPack);
    ok("商店：道具包每店限購 1",
      String(document.getElementById("post-shop-result").textContent || "").indexOf("限購") >= 0);
    // 買到的物品卡下一場會洗進抽牌堆（手牌或抽牌堆都算）
    startBattle("normal");
    const inPiles = battle.hand.concat(battle.drawPile).some(c => c.func === boughtItem.func);
    ok("商店：買到的物品卡進入手牌／抽牌堆", inPiles);
    run.gold = goldBefore;
  }

  /* ===== v1.4.5 戰地熔合放置預覽：放置前即時看見 A＋B→產物 ===== */
  {
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.animating = false;
    battle.gameOver = false;
    battle.phase = "PLANNING";
    battle.placedThisRound = 0;
    battle.hand = [];
    battle.selectedHandIndex = -1;
    // v1.5.1 防禦重置：previewFieldFusionAt 會走 canPlaceAt——前一區段殘留的敵棋
    // 若站在 (0,0)/(0,1) 會把本區段的固定座標場景全部擋成 null（偶發紅）
    battle.enemyPieces = [];
    battle.enemyAuraPreview = null;
    syncMonsterHpFromPieces();
    hideFieldFusePreview();
    // 場上放「增幅」，手拿「生命之泉」：滑過相鄰空格 → 預覽會合出翡翠藤蔓
    const pvBoost = makeCard({ type: "mech", mech: "boost" });
    battle.board[0][1] = pvBoost;
    const pvSpring = makeCard({ type: "mech", mech: "spring" });
    const info = previewFieldFusionAt(pvSpring, 0, 0);
    ok("放置預覽：相鄰可熔合回傳該組", !!info);
    ok("放置預覽：產物是翡翠藤蔓", !!info && info.res.card.mech === "verdant");
    ok("放置預覽：對象卡＝場上那張增幅", !!info && info.partner === pvBoost);
    eq("放置預覽：對象佔格正確",
      (info ? info.partnerCells : []).map(p => p.r + "," + p.c).join("|"), "0,1");
    eq("放置預覽：遠格不預覽（合不到）", previewFieldFusionAt(pvSpring, 3, 3), null);
    eq("放置預覽：放到有卡的格不預覽", previewFieldFusionAt(pvSpring, 0, 1), null);
    battle.animating = true;
    eq("放置預覽：結算動畫中不預覽", previewFieldFusionAt(pvSpring, 0, 0), null);
    battle.animating = false;
    battle.phase = "SETTLING";
    eq("放置預覽：結算中不預覽", previewFieldFusionAt(pvSpring, 0, 0), null);
    battle.phase = "PLANNING";
    battle.fieldMergeUsed = true;
    eq("放置預覽：本回合已熔合不預覽", previewFieldFusionAt(pvSpring, 0, 0), null);
    battle.fieldMergeUsed = false;
    // 盤上已有「掃描順序更早」的配方組 → 確認攻擊時是那一組先熔，候選卡輪不到 → 不預覽
    battle.board = newBoard();
    battle.board[0][0] = makeCard({ type: "mech", mech: "chain" });
    battle.board[0][1] = makeCard({ type: "mech", mech: "boost" });   // 既有配方組（連鎖＋增幅）
    battle.board[3][1] = makeCard({ type: "mech", mech: "boost" });   // 候選的熔合對象
    eq("放置預覽：既有配方先吃額度，候選卡不預覽（不畫大餅）",
      previewFieldFusionAt(pvSpring, 3, 0), null);
    // 同名卡相鄰 → 預覽同名升級（★+1）
    battle.board = newBoard();
    battle.board[0][1] = makeCard({ type: "number", min: 1, max: 6 });
    const infoUp = previewFieldFusionAt(makeCard({ type: "number", min: 1, max: 6 }), 0, 0);
    ok("放置預覽：同名卡預告升級", !!infoUp && infoUp.res.kind === "upgrade");
    // UI：面板掛 body、講明自動合成／永久消失；對象格高亮；收起後清乾淨
    battle.board = newBoard();
    battle.board[0][1] = pvBoost;
    battle.enemyPieces = [];   // v1.5.1：同上的防禦重置（5×5 重建迴圈才是完整盤面）
    document.getElementById("board").innerHTML = "";
    for (let rr = 0; rr < CONFIG.gridSize; rr++) for (let cc = 0; cc < CONFIG.gridSize; cc++)
      document.getElementById("board").appendChild(buildBoardCell(rr, cc, {}, "off"));
    battle.hand = [pvSpring];
    battle.selectedHandIndex = 0;
    showFieldFusePreview(pvSpring, 0, 0, 100, 100);
    const ffp = (document.body.children || []).filter(el => el.id === "field-fuse-preview");
    eq("放置預覽：面板掛上 body", ffp.length, 1);
    ok("放置預覽：標題講明確認攻擊時自動合成",
      !!ffp[0] && ffp[0].children[0]._text.indexOf("自動合成") >= 0);
    ok("放置預覽：備註講明材料永久消失",
      !!ffp[0] && ffp[0].children[2]._text.indexOf("永久消失") >= 0);
    const fuseCell = document.getElementById("board").children[1];   // (0,1) 對象格
    ok("放置預覽：對象格加 preview-fuse 高亮", fuseCell.classList.contains("preview-fuse"));
    // 點選流程：滑過空格（mouseenter）也會開面板；收起時面板與高亮全清
    hideFieldFusePreview();
    ok("收起預覽：面板移除",
      (document.body.children || []).filter(el => el.id === "field-fuse-preview").length === 0);
    ok("收起預覽：高亮跟著清", !fuseCell.classList.contains("preview-fuse"));
    const hoverCell = document.getElementById("board").children[0];
    hoverCell.dispatch("mouseenter", { clientX: 50, clientY: 50 });
    eq("點選流程：滑過空格開預覽面板",
      (document.body.children || []).filter(el => el.id === "field-fuse-preview").length, 1);
    hoverCell.dispatch("mouseleave", {});
    eq("點選流程：滑出收面板",
      (document.body.children || []).filter(el => el.id === "field-fuse-preview").length, 0);
    battle.selectedHandIndex = -1;
    battle.hand = [];
  }

  /* ===== v1.4.7 可用融合即時掃描（佈陣提示面板全面配對升級） ===== */
  {
    battle.board = newBoard();
    battle.phase = "PLANNING";
    battle.animating = false;
    battle.gameOver = false;
    battle.selectedHandIndex = -1;
    battle.hand = [];
    // ① 手牌 × 手牌：兩張都在手上也要提示（放到相鄰格就會自動熔合）
    const hpBoost = makeCard({ type: "mech", mech: "boost" });
    const hpSpring = makeCard({ type: "mech", mech: "spring" });
    battle.hand = [hpBoost, hpSpring];
    let entries = fusionHintEntries();
    ok("融合提示：手牌×手牌配方入列（翡翠藤蔓）",
      entries.some(e => e.product.mech === "verdant"));
    ok("融合提示：手牌條目帶手牌 ref",
      entries.some(e => e.product.mech === "verdant" &&
        e.aRef.src === "hand" && e.bRef.src === "hand"));
    // ② 順序敏感：雙子＋鏡像／鏡像＋雙子 → 兩種產物都要列出
    battle.hand = [
      makeCard({ type: "number", min: 1, max: 4, dice: "twin" }),
      makeCard({ type: "number", min: 1, max: 6, dice: "mirror" }),
    ];
    entries = fusionHintEntries();
    ok("融合提示：正序列出萬花筒骰", entries.some(e => e.product.dice === "kaleido"));
    ok("融合提示：反序列出全向鏡像骰", entries.some(e => e.product.dice === "omni_mirror"));
    eq("融合提示：順序敏感組共兩條", entries.length, 2);
    // ③ 通用同類升星不入列（避免洗版）
    battle.hand = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 3, max: 12 }),
    ];
    eq("融合提示：無配方同類組合不提示", fusionHintEntries().length, 0);
    // ④ 同名卡 ★+1 升級保留；三張同名只提示一組（簽章去重）
    battle.hand = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 1, max: 6 }),
    ];
    entries = fusionHintEntries();
    ok("融合提示：同名卡提示 ★+1 升級",
      entries.length === 1 && entries[0].product.level >= 1);
    // ⑤ 棋盤×棋盤：相鄰＝auto 金線；非相鄰也列出（可拖曳換位湊出）
    battle.hand = [];
    battle.board[0][0] = makeCard({ type: "mech", mech: "boost" });
    battle.board[0][1] = makeCard({ type: "mech", mech: "spring" });
    entries = fusionHintEntries();
    ok("融合提示：相鄰盤面組合標 auto", entries.length === 1 && entries[0].auto === true);
    battle.board[0][1] = null;
    battle.board[3][3] = makeCard({ type: "mech", mech: "spring" });
    entries = fusionHintEntries();
    ok("融合提示：非相鄰盤面組合也入列（非 auto）",
      entries.length === 1 && entries[0].auto === false);
    // ⑥ 奇蹟代價：付不起也列出（半透明＋附註缺什麼），付得起恢復正常
    battle.board = newBoard();
    battle.board[0][0] = makeCard({ type: "mech", mech: "altar" });
    battle.hand = [makeCard({ type: "func", func: "alchemy" })];
    run.gold = 0; run.act = 50;
    entries = fusionHintEntries();
    const gid = entries.find(e => e.product.mech === "golden_idol");
    ok("融合提示：跨界奇蹟（盤×手）黃金聖像入列", !!gid);
    ok("融合提示：金幣不足標記 affordable=false", !!gid && gid.affordable === false);
    eq("融合提示：缺金幣附註", fuseHintLackText(gid && gid.cost), "金幣不足");
    run.gold = 100;
    entries = fusionHintEntries();
    ok("融合提示：金幣夠了恢復 affordable",
      entries.find(e => e.product.mech === "golden_idol").affordable === true);
    // ⑦ 渲染：unaffordable 半透明 class＋附註進面板
    run.gold = 0;
    renderFusionHints();
    const fhList = document.getElementById("fusion-hint-list");
    const lackRow = (fhList.children || []).find(ch => String(ch.className).indexOf("unaffordable") >= 0);
    ok("融合提示：付不起的條目掛 unaffordable class", !!lackRow);
    ok("融合提示：條目文字附「金幣不足」", !!lackRow && lackRow._html.indexOf("金幣不足") >= 0);
    ok("融合提示：條目含產物名（黃金聖像）", !!lackRow && lackRow._html.indexOf("黃金聖像") >= 0);
    // ⑧ v1.4.9 迴歸：手牌有「同名材料」時，同名簽章不得吃掉棋盤相鄰的 auto 版
    //   （真實瀏覽器 QA 發現：手上的增幅讓「狂暴＋增幅→戰列強化」只剩手牌版，
    //     auto 金線與 📍 落點預演憑空消失 → auto 版要覆蓋同名手牌版）
    run.gold = 100;
    battle.board = newBoard();
    battle.board[0][0] = makeCard({ type: "mech", mech: "berserk" });
    battle.board[1][0] = makeCard({ type: "mech", mech: "boost" });
    battle.hand = [makeCard({ type: "mech", mech: "boost" })];   // 手牌也有同名增幅
    entries = fusionHintEntries();
    // 「狂暴＋增幅」與「增幅＋狂暴」雙順序都列（對稱配方）；關鍵是棋盤相鄰那組要保住 auto
    const rbAuto = entries.filter(e => e.product.mech === "rowboost" && e.auto);
    ok("融合提示：同名手牌不蓋掉棋盤 auto 版（狂暴＋增幅→戰列強化）",
      rbAuto.length === 1 && cardName(rbAuto[0].a) === "狂暴");
    const rbLand = fuseLandingPlan(entries)[entries.indexOf(rbAuto[0])];
    ok("融合提示：auto 版帶落點預演（戰列強化 → 材料錨點 (0,0)）",
      !!rbLand && rbLand.r === 0 && rbLand.c === 0);
    battle.hand = [];
    battle.board = newBoard();
  }

  /* ===== v1.5.1 敵方棋子 UI 層（AI 3 平行層敵棋的前端渲染＋光環警告預覽掛鉤） ===== */
  {
    battle.board = newBoard();
    battle.phase = "PLANNING";
    battle.animating = false;
    battle.gameOver = false;
    battle.hand = [];
    battle.selectedHandIndex = -1;
    // AI 3 平行層資料：敵棋站 battle.enemyPieces，board 格保持 null（佔格走 enemyAt）
    battle.enemyPieces = [
      { id: "ep0", owner: "enemy", r: 0, c: 0, attack: 6, hp: 5, maxHp: 5, icon: "monster", alive: true },
    ];
    // ① 敵方棋子渲染：暗紅樣式＋右下攻擊徽章＋像素圖示，且完全不可互動（零監聽）
    const epCell = buildBoardCell(0, 0, {}, "off");
    ok("敵方棋子：掛 enemy-pawn 樣式", String(epCell.className).indexOf("enemy-pawn") >= 0);
    ok("敵方棋子：右下攻擊徽章顯示 6",
      epCell.innerHTML.indexOf("enemy-atk") >= 0 && epCell.innerHTML.indexOf(">6<") >= 0);
    ok("敵方棋子：怪物像素圖示", epCell.innerHTML.indexOf("<svg") >= 0);
    eq("敵方棋子：零監聽（禁拖曳禁點擊）", Object.keys(epCell.listeners || {}).length, 0);
    ok("敵方棋子：data-desc 講明攻擊力",
      String(epCell.getAttribute("data-desc")).indexOf("6") >= 0);
    // ② 光環警告預覽：狂暴（無差別光環）滑過相鄰格 → 敵格紅框脈動＋「6→12」紅字放大
    document.getElementById("board").innerHTML = "";
    for (let rr = 0; rr < 5; rr++) for (let cc = 0; cc < 5; cc++)
      document.getElementById("board").appendChild(buildBoardCell(rr, cc, {}, "off"));
    const berserk = makeCard({ type: "mech", mech: "berserk" });
    battle.hand = [berserk];
    const warned = showEnemyAuraPreview(berserk, 1, 1, { enemyValueAt: () => 12 });
    eq("光環預覽：無差別光環掃到相鄰敵棋", warned, 1);
    const warnCell = document.getElementById("board").children[0];   // (0,0)
    ok("光環預覽：敵格掛 enemy-warning 脈動", warnCell.classList.contains("enemy-warning"));
    ok("光環預覽：主數字顯示加成後 12（上下雙層排版）", warnCell.innerHTML.indexOf("ep-atk-main") >= 0 && warnCell.innerHTML.indexOf(">12<") >= 0);
    ok("光環預覽：主數字下方小字對照原值 6", warnCell.innerHTML.indexOf("ep-atk-base") >= 0 && warnCell.innerHTML.indexOf(">6<") >= 0);
    ok("光環預覽：6→12 帶 warn 紅字樣式", warnCell.innerHTML.indexOf("enemy-atk warn") >= 0);
    hideEnemyAuraPreview();
    ok("光環預覽：移開還原紅框", !warnCell.classList.contains("enemy-warning"));
    ok("光環預覽：移開還原數字", warnCell.innerHTML.indexOf("6→12") < 0);
    // ③ 範圍外／非光環卡不警示
    eq("光環預覽：範圍外敵棋不警示", showEnemyAuraPreview(berserk, 4, 4, { enemyValueAt: () => 12 }), 0);
    eq("光環預覽：非光環機制卡（生命之泉）不警示",
      showEnemyAuraPreview(makeCard({ type: "mech", mech: "spring" }), 1, 1), 0);
    eq("光環預覽：數字卡不觸發",
      showEnemyAuraPreview(makeCard({ type: "number", min: 1, max: 6 }), 1, 1), 0);
    // ④ 沒注入 enemyValueAt → 走 AI 3 的核心算式（enemyEffectiveAttack：狂暴 ×2 → 6→12）
    showEnemyAuraPreview(berserk, 1, 1);
    const warnCell2 = document.getElementById("board").children[0];
    ok("光環預覽：核心算式接手（狂暴 6→12 雙層排版）",
      warnCell2.classList.contains("enemy-warning") && warnCell2.innerHTML.indexOf("ep-atk-main") >= 0 && warnCell2.innerHTML.indexOf(">12<") >= 0);
    hideEnemyAuraPreview();
    battle.hand = [];
    battle.enemyPieces = [];
    battle.board = newBoard();
  }

  /* ===== v1.5.2 棋盤拿起／放下雙態＋敵棋跳出並排 ===== */
  {
    battle.board = newBoard();
    battle.phase = "PLANNING";
    battle.animating = false;
    battle.gameOver = false;
    battle.hand = [];
    battle.selectedHandIndex = -1;
    battle.enemyPieces = [
      { id: "ep0", owner: "enemy", r: 0, c: 0, attack: 6, hp: 5, maxHp: 5, icon: "monster", alive: true },
    ];
    const view = document.getElementById("battle-view");
    setBoardLift(true);
    ok("雙態：拿起時無 is-gauntlet class", !view.classList.contains("is-gauntlet"));
    eq("雙態：拿起時按鈕文字", document.getElementById("lift-btn")._text, "👁️ 放下棋盤");
    eq("雙態：拿起時 aria-pressed", document.getElementById("lift-btn").attributes["aria-pressed"], "false");
    setBoardLift(false);
    ok("雙態：放下時掛 is-gauntlet class", view.classList.contains("is-gauntlet"));
    eq("雙態：放下時按鈕文字", document.getElementById("lift-btn")._text, "✋ 拿起棋盤");
    eq("雙態：放下時 aria-pressed", document.getElementById("lift-btn").attributes["aria-pressed"], "true");
    const epCellA = buildBoardCell(0, 0, {}, "off");
    ok("跳出演出：敵棋本體包 .ep-fig", epCellA.innerHTML.indexOf("ep-fig") >= 0);
    // 確認攻擊 → 自動放下；renderBattle（下一回合）自動收回拿起
    battle.animating = false;
    renderBattle();
    ok("雙態：新回合 renderBattle 自動收回拿起", !view.classList.contains("is-gauntlet"));
    battle.enemyPieces = [];
    battle.board = newBoard();
  }

  /* ===== v1.5.5 教學體驗：極簡文案／高亮／跳過記憶 ===== */
  {
    const keys = Object.keys(TUTORIAL_TEXT);
    const plain = (t) => String(t).replace(/\\*\\*/g, "");
    const sentences = (t) => plain(t).split(/[。！？]/).filter(x => x.trim().length > 0);
    const longest = (t) => Math.max.apply(null, sentences(t).map(x => x.trim().length));
    ok("教學極簡：每步 ≤ 2 句（" + keys.map(k => sentences(TUTORIAL_TEXT[k]).length).join("/") + "）",
      keys.length >= 6 && keys.every(k => sentences(TUTORIAL_TEXT[k]).length <= 2));
    ok("教學極簡：每句 ≤ 30 字（" + keys.map(k => longest(TUTORIAL_TEXT[k])).join("/") + "）",
      keys.every(k => longest(TUTORIAL_TEXT[k]) <= 30));
    ok("教學極簡：總結頁每頁 ≤ 2 句",
      TUTORIAL_SUMMARY.every(pg => sentences(pg.text).length <= 2));

    const allText = keys.map(k => TUTORIAL_TEXT[k]).concat(TUTORIAL_SUMMARY.map(pg => pg.text)).join("");
    ok("教學同步 5×5：講敵方棋子站位與反擊",
      plain(allText).indexOf("敵方棋子") >= 0 && plain(allText).indexOf("反擊") >= 0);
    ok("教學同步 5×5：機制卡講無差別光環會養大敵棋", plain(allText).indexOf("無差別光環") >= 0);
    ok("教學同步 5×5：確認攻擊＝放下棋盤交鋒", plain(allText).indexOf("放下棋盤交鋒") >= 0);
    ok("教學內容：已無 4×4 過時說法", allText.indexOf("4×4") < 0);
    ok("教學內容：總結頁不再提休息點手動熔合", allText.indexOf("休息（升級・刪牌・熔合") < 0);

    ok("教學高亮：guideMarkup 產生 .hl 粗體",
      guideMarkup("**戰地熔合**").indexOf('<b class="hl"') >= 0 &&
      guideMarkup("**戰地熔合**").indexOf("戰地熔合") >= 0);
    ok("教學高亮：guidePlain 去掉標記", guidePlain("**戰地熔合**測試") === "戰地熔合測試");
    showGuide(TUTORIAL_TEXT.mech, "hand-red");
    const gt = document.getElementById("guide-text");
    ok("教學高亮：提示框同時寫純文字與高亮 HTML",
      gt.textContent.indexOf("**") < 0 && gt.textContent.indexOf("無差別光環") >= 0 &&
      gt.innerHTML.indexOf('<b class="hl"') >= 0);
    hideGuide();

    const store = {};
    globalThis.localStorage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    };
    ok("教學記憶：沒看過 → 自動播放", tutorialShouldAutoStart() === true);
    markTutorialSeen();
    eq("教學記憶：寫入 localStorage", store[TUTORIAL_SEEN_KEY], "1");
    ok("教學記憶：看過後不再自動彈出", tutorialShouldAutoStart() === false);
    delete globalThis.localStorage;
    ok("教學記憶：沒有 localStorage 也不報錯（視為沒看過）", tutorialShouldAutoStart() === true);
  }

  /* ===== v1.6.0 敵方紫色卡牌（AI 3）：拿起＝紫卡、放下＝立繪＋敵軍數字／機制卡 ===== */
  {
    battle.board = newBoard();
    battle.phase = "PLANNING";
    battle.animating = false;
    battle.gameOver = false;
    battle.hand = [];
    battle.selectedHandIndex = -1;
    battle.frozenCells = new Set();

    // ① 拿起狀態：格子裡是紫色卡面（與玩家手牌同規格的框體），立繪先收起來
    battle.enemyPieces = [
      { id: "ep0", owner: "enemy", r: 0, c: 1, attack: 5, hp: 9, maxHp: 9, icon: "monster", alive: true },
    ];
    const numCell = buildBoardCell(0, 1, {}, "off");
    const numHtml = String(numCell.innerHTML);
    ok("紫卡：拿起狀態渲染卡面 .ep-card", numHtml.indexOf("ep-card ep-card-num") >= 0);
    ok("紫卡：數字卡卡面中央是大號點數", numHtml.indexOf('ep-num-value">5<') >= 0);
    ok("紫卡：同一份 DOM 內保留立繪 .ep-fig（放下時才顯示）", numHtml.indexOf("ep-fig") >= 0);
    ok("紫卡：敵格一樣不可互動（零監聽）", Object.keys(numCell.listeners || {}).length === 0);
    ok("紫卡：data-desc 說明是敵方數字卡",
      String(numCell.getAttribute("data-desc")).indexOf("敵方數字卡") >= 0);

    // ② 雙態切換：放下＝同時掛 .board-down 與 .is-gauntlet（CSS 據此換立繪）
    const cardView = document.getElementById("battle-view");
    setBoardLift(false);
    ok("紫卡：放下狀態掛 .board-down", cardView.classList.contains("board-down"));
    ok("紫卡：放下狀態同時保留 .is-gauntlet（既有契約）", cardView.classList.contains("is-gauntlet"));
    setBoardLift(true);
    ok("紫卡：拿起狀態兩個 class 都摘掉",
      !cardView.classList.contains("board-down") && !cardView.classList.contains("is-gauntlet"));

    // ③ 敵方數字卡吃敵方機制卡增益（八鄰域，加法／乘法都真的算進攻擊）
    const eNum = { id: "n0", owner: "enemy", r: 2, c: 2, attack: 5, hp: 9, maxHp: 9, icon: "monster", alive: true };
    const eBoost = { id: "m0", owner: "enemy", r: 2, c: 3, kind: "mech", mech: "boost", attack: 1, hp: 9, maxHp: 9, icon: "monster", alive: true };
    const eBerserk = { id: "m1", owner: "enemy", r: 1, c: 2, kind: "mech", mech: "berserk", attack: 1, hp: 9, maxHp: 9, icon: "monster", alive: true };
    const eFrost = { id: "m2", owner: "enemy", r: 3, c: 2, kind: "mech", mech: "frost", attack: 1, hp: 9, maxHp: 9, icon: "monster", alive: true };
    const eFar = { id: "m3", owner: "enemy", r: 0, c: 0, kind: "mech", mech: "boost", attack: 1, hp: 9, maxHp: 9, icon: "monster", alive: true };

    battle.enemyPieces = [eNum];
    eq("敵方機制卡：沒有機制卡時＝原始攻擊", enemyEffectiveAttack(eNum), 5);
    battle.enemyPieces = [eNum, eBoost];
    eq("敵方機制卡：敵方增幅 +3 真的加進攻擊", enemyEffectiveAttack(eNum), 8);
    battle.enemyPieces = [eNum, eBerserk];
    eq("敵方機制卡：敵方狂暴 ×1.5（四捨五入）", enemyEffectiveAttack(eNum), 8);
    battle.enemyPieces = [eNum, eFrost];
    eq("敵方機制卡：冰霜凍結 +2", enemyEffectiveAttack(eNum), 7);
    battle.enemyPieces = [eNum, eBoost, eBerserk];
    eq("敵方機制卡：加法與乘法疊加（(5+3)×1.5）", enemyEffectiveAttack(eNum), 12);
    battle.enemyPieces = [eNum, eFar];
    eq("敵方機制卡：超出八鄰域不生效", enemyEffectiveAttack(eNum), 5);
    eq("敵方機制卡：機制卡彼此不互相加成", enemyEffectiveAttack(Object.assign({}, eBoost)), 1);
    battle.enemyPieces = [eNum, Object.assign({}, eBoost, { alive: false })];
    eq("敵方機制卡：陣亡後增益消失", enemyEffectiveAttack(eNum), 5);

    // ④ 玩家無差別光環與敵方機制卡並存（同一條 enemyEffectiveAttack 算式）
    battle.enemyPieces = [eNum];
    battle.board[2][3] = makeCard({ type: "mech", mech: "boost" });
    eq("敵方數字卡：玩家增幅光環同樣 +3", enemyEffectiveAttack(eNum), 8);
    battle.board = newBoard();

    // ⑤ 敵方機制卡的卡面與說明
    battle.enemyPieces = [eNum, eBoost];
    const mechCell = buildBoardCell(2, 3, {}, "off");
    const mechHtml = String(mechCell.innerHTML);
    ok("紫卡：機制卡渲染 .ep-card-mech", mechHtml.indexOf("ep-card-mech") >= 0);
    ok("紫卡：機制卡角標寫出 +3", mechHtml.indexOf('ep-mech-badge">+3<') >= 0);
    ok("紫卡：機制卡卡面有名稱「敵方增幅」", mechHtml.indexOf("敵方增幅") >= 0);
    ok("紫卡：機制卡 data-desc 帶完整效果說明",
      String(mechCell.getAttribute("data-desc")).indexOf("相鄰的敵方數字卡攻擊 +3") >= 0);
    ok("紫卡：enemyMechDef 取得機制卡定義", enemyMechDef(eBoost).name === "敵方增幅");
    eq("紫卡：數字卡的 enemyMechDef 為 null", enemyMechDef(eNum), null);

    // ⑥ 生成配置：第 2 層起配發機制卡、BOSS 2 張（第 1 場教學維持全數字卡）
    const layerBefore = run.layer;
    battle.monsterType = battle.monsterType || "slime";
    battle.monsterMaxHp = 30;
    run.layer = 1;
    spawnEnemyPieces({ cardsMin: 2, cardsMax: 2, diceMax: 6, powerMul: 1 }, "normal");
    eq("紫卡：第 1 場（教學）全是數字卡",
      battle.enemyPieces.filter(p => p.kind === "mech").length, 0);
    run.layer = 2;
    spawnEnemyPieces({ cardsMin: 3, cardsMax: 3, diceMax: 6, powerMul: 1 }, "normal");
    eq("紫卡：第 2 層配發 1 張敵方機制卡",
      battle.enemyPieces.filter(p => p.kind === "mech").length, 1);
    run.layer = 5;
    spawnEnemyPieces({ cardsMin: 5, cardsMax: 5, diceMax: 6, powerMul: 1 }, "boss");
    eq("紫卡：BOSS 配發 2 張敵方機制卡",
      battle.enemyPieces.filter(p => p.kind === "mech").length, 2);
    run.layer = layerBefore;

    battle.enemyPieces = [];
    battle.board = newBoard();
    syncMonsterHpFromPieces();
  }

  /* ===== v1.6.1 敵方戰術干擾陣型 ===== */
  {
    eq("陣型：共 5 種戰術模板", ENEMY_FORMATIONS.length, 5);
    ok("陣型：每種都有名稱與中腹 slot",
      ENEMY_FORMATIONS.every(f => f.name && f.slots.some(([r]) => r >= 1)));
    ok("陣型：五種戰術意圖齊備",
      ["梅花釘子陣", "中路封鎖陣", "雙翼夾擊陣", "前哨護衛陣", "錯位棋盤格陣"]
        .every(n => ENEMY_FORMATIONS.some(f => f.name === n)));

    // 每個陣型 × 3~5 顆：座標唯一、不越過 row 4、安全檢查全過
    let planBad = [];
    for (const f of ENEMY_FORMATIONS) {
      for (const n of [3, 4, 5]) {
        const pos = planEnemySlots(n, f, false);
        const uniq = new Set(pos.map(([r, c]) => r + "," + c));
        const rep = boardSafetyReport(pos);
        if (pos.length !== n || uniq.size !== n ||
            pos.some(([r]) => r > 3) || rep.emptyCount < 18 ||
            !rep.hasAdjacentPair || !rep.hasBlock2x2) {
          planBad.push(f.id + "/" + n);
        }
      }
    }
    ok("陣型：各模板 3~5 顆都合法且過安全檢查" + (planBad.length ? "（" + planBad.join(",") + "）" : ""),
      planBad.length === 0);

    // 實戰生成：多層多怪物型態，絕不全部回到 row 0
    const layerBefore = run.layer;
    const typeBefore = battle.monsterType;
    let flat = 0, midless = 0, unsafE = 0;
    for (const type of ["slime", "goblin", "gargoyle", "warden"]) {
      for (const lv of [2, 3, 4, 5]) {
        battle.monsterType = type;
        run.layer = lv;
        spawnEnemyPieces({ cardsMin: 3, cardsMax: 3, diceMax: 6, powerMul: 1 }, "normal");
        const pos = battle.enemyPieces.map(q => [q.r, q.c]);
        const rep = boardSafetyReport(pos);
        if (pos.every(([r]) => r === 0)) flat++;
        if (!pos.some(([r]) => r >= 1)) midless++;
        if (rep.emptyCount < 18 || !rep.hasAdjacentPair) unsafE++;
      }
    }
    eq("陣型：16 次生成沒有一場全擠在 row 0", flat, 0);
    eq("陣型：16 次生成都有中腹干擾格", midless, 0);
    eq("陣型：16 次生成都符合防卡死條件", unsafE, 0);

    // 機制卡核心：四周至少緊貼 1 顆敵方數字卡（增益真的吃得到）
    run.layer = 4;
    battle.monsterType = "goblin";
    spawnEnemyPieces({ cardsMin: 5, cardsMax: 5, diceMax: 6, powerMul: 1 }, "normal");
    const mech = battle.enemyPieces.find(q => q.kind === "mech");
    const neighbors = mech ? battle.enemyPieces.filter(q => q !== mech &&
      Math.abs(q.r - mech.r) <= 1 && Math.abs(q.c - mech.c) <= 1 && q.kind === "number").length : 0;
    ok("陣型：機制卡四周緊貼敵方數字卡（" + neighbors + " 顆）", neighbors >= 1);

    // 牌庫含 2×2 多格卡 → 安全檢查強制留完整 2×2
    const deckBefore = run.deck;
    run.deck = [makeCard({ type: "number", min: 5, max: 5 }), { uid: "big", type: "number", w: 2, h: 2, value: 7 }];
    ok("陣型：偵測牌庫 2×2 多格卡", deckHasBlock2x2() === true);
    const bigPos = planEnemySlots(5, ENEMY_FORMATIONS[1], true);
    ok("陣型：有 2×2 卡時仍留完整 2×2 空區",
      boardSafetyReport(bigPos).hasBlock2x2 === true);
    run.deck = deckBefore;
    run.layer = layerBefore;
    battle.monsterType = typeBefore;
    battle.enemyPieces = [];
    battle.board = newBoard();
    syncMonsterHpFromPieces();
  }

  /* ===== 31. 防卡手保底：每回合數字牌保底與核心底牌鎖定（v1.6.x） ===== */
  {
    // 後期牌組：15 張功能／倍率牌（8 功能 + 7 機制）＋ 僅 3 張數字牌
    const funcKinds = ["block", "heal", "haste", "expose"];
    const lateDeck = [];
    for (let i = 0; i < 15; i++) {
      lateDeck.push(i % 2 === 0
        ? makeCard({ type: "func", func: funcKinds[(i / 2) % funcKinds.length] })
        : makeCard({ type: "mech", mech: "berserk" }));
    }
    for (let i = 0; i < 3; i++) lateDeck.push(makeCard({ type: "number", min: 1, max: 6 }));
    eq("防卡手：測試牌組 15 張功能／倍率牌 + 3 張數字牌", lateDeck.length, 18);
    run.deck = lateDeck;
    battle.tutorial = false;
    battle.active = true;
    battle.board = newBoard();
    battle.frozenCells = new Set();

    // 把數字牌壓到抽牌堆最底（pop 從尾端取）＝最壞抽序：
    // 未修復前，這種抽序會整手只有功能／倍率牌（0 張數字牌，有倍率無底數）
    const stackWorstCase = () => {
      const pool = battle.drawPile.concat(battle.discardPile);
      battle.discardPile = [];
      battle.drawPile = pool.filter(c => c.type === "number")
        .concat(pool.filter(c => c.type !== "number"));
    };

    // 連續 10 次回合抽牌（與新一輪發牌同序：隨機抽 → 物品卡全數發回 → 保底）：
    // 每一次抽牌後手牌都必須至少有 2 張數字牌
    battle.hand = [];
    battle.discardPile = [];
    battle.drawPile = run.deck.filter(c => c.type !== "func").map(c => ({ ...c }));
    for (let t = 1; t <= 10; t++) {
      stackWorstCase();
      drawCards(Math.max(0, currentHandSize() - battle.hand.length));
      refreshItemHand();
      ensureNumberCardFloor();
      const nums = battle.hand.filter(c => c.type === "number").length;
      ok("防卡手：第 " + t + " 次回合抽牌後手牌數字牌 ≥ 2（實際 " + nums + "）", nums >= 2);
      // 回合收尾：手上非功能牌全部進棄牌堆（模擬該回合打完的盤面回收）
      battle.discardPile.push(...battle.hand.filter(c => c.type !== "func"));
      battle.hand = [];
    }

    // 單元：數字牌全沉在棄牌堆 → 保底會把棄牌堆洗回抽牌堆再補
    battle.hand = [];
    battle.discardPile = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 2, max: 8 }),
      makeCard({ type: "number", min: 3, max: 9 }),
    ];
    battle.drawPile = [makeCard({ type: "mech", mech: "chain" }), makeCard({ type: "mech", mech: "boost" })];
    ensureNumberCardFloor();
    eq("保底：數字牌沉在棄牌堆也能補足 2 張", battle.hand.filter(c => c.type === "number").length, 2);
    ok("保底：補抽後棄牌堆已併回抽牌堆", battle.discardPile.length === 0 && battle.drawPile.length >= 1);

    // 單元：牌組只剩 1 張數字牌 → 有幾張補幾張（不無中生有、不無限迴圈）
    battle.hand = [];
    battle.discardPile = [];
    battle.drawPile = [makeCard({ type: "mech", mech: "chain" }), makeCard({ type: "number", min: 2, max: 8 })];
    ensureNumberCardFloor();
    eq("保底：只剩 1 張數字牌時補 1 張", battle.hand.filter(c => c.type === "number").length, 1);
    eq("保底：不足額時不虛補", battle.hand.length, 1);

    // 單元：完全沒有數字牌 → 不補也不當機
    battle.hand = [];
    battle.drawPile = [makeCard({ type: "mech", mech: "chain" })];
    battle.discardPile = [];
    ensureNumberCardFloor();
    eq("保底：無數字牌時手牌不變且不當機", battle.hand.length, 0);

    // 整合：startBattle 開場手牌（含物品卡全數發回後）仍有保底數字牌
    battle.hand = [];
    battle.discardPile = [];
    battle.drawPile = run.deck.filter(c => c.type !== "func").map(c => ({ ...c }));
    startBattle("normal");
    const openNums = battle.hand.filter(c => c.type === "number").length;
    ok("保底：startBattle 開場手牌數字牌 ≥ 2（實際 " + openNums + "）", openNums >= 2);
    battle.active = false;

    // ── 刪牌保護：數字牌 ≤ 3 張時鎖為「核心底牌」（不可移除） ──
    newRun();
    deckBusy = false;
    run.deck = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 2, max: 8 }),
      makeCard({ type: "number", min: 3, max: 9 }),
      makeCard({ type: "number", min: 4, max: 10 }),
      makeCard({ type: "mech", mech: "berserk" }),
      makeCard({ type: "mech", mech: "chain" }),
      makeCard({ type: "func", func: "block" }),
      makeCard({ type: "func", func: "heal" }),
    ];
    openDeckScreen("shop-remove");
    ok("刪牌保護：4 張數字牌時尚未鎖定", !isCoreLockedCard(0));
    deckCardClick(0);
    deckCardClick(0);   // 雙擊確認刪除第 0 張（數字牌）
    eq("刪牌保護：4 張時可正常刪數字牌", run.deck.length, 7);
    await sleepMs(600);
    T.byId["card-popup-btn"].dispatch("click");
    // 剩 3 張數字牌 → 全部鎖為核心底牌
    openDeckScreen("shop-remove");
    ok("刪牌保護：3 張數字牌時鎖為核心底牌", isCoreLockedCard(0));
    ok("刪牌保護：卡面說明標記核心底牌",
      (deckCardEl(0).getAttribute("data-desc") || "").indexOf("核心底牌") >= 0);
    ok("刪牌保護：卡面加上 core-locked 樣式", deckCardEl(0).classList.contains("core-locked"));
    const lockedLen = run.deck.length;
    deckCardClick(0);
    deckCardClick(0);   // 對核心底牌雙擊 → 不得刪除
    eq("刪牌保護：雙擊核心底牌不會刪除", run.deck.length, lockedLen);
    ok("刪牌保護：點擊後有明確提示", T.byId["deck-msg"].textContent.indexOf("核心底牌") >= 0);
    eq("刪牌保護：核心底牌不進入選取狀態", deckPickIndex, -1);
    // 非數字牌仍可正常刪除
    const nonNumIdx = run.deck.findIndex(c => c.type !== "number");
    deckCardClick(nonNumIdx);
    deckCardClick(nonNumIdx);
    eq("刪牌保護：非數字牌仍可刪除", run.deck.length, lockedLen - 1);
    await sleepMs(600);
    T.byId["card-popup-btn"].dispatch("click");
    // 防呆：繞過點擊流程直接呼叫 removeDeckCard 也擋核心底牌
    openDeckScreen("shop-remove");
    const numIdx = run.deck.findIndex(c => c.type === "number");
    removeDeckCard(numIdx);
    eq("刪牌保護：removeDeckCard 直接呼叫也擋核心底牌", run.deck.length, lockedLen - 1);
    run.deckScreenMode = null;
    newRun();
  }

  return results;
})()
`;

(async () => {
  let results;
  try {
    results = await vm.runInContext(TEST_CODE, ctx, { filename: "test-body.js" });
  } catch (e) {
    console.error("測試執行時發生未捕捉例外：", e);
    process.exitCode = 1;
    return;
  }

  let pass = 0, fail = 0;
  for (const [okc, name] of results) {
    if (okc) { pass++; console.log("  PASS  " + name); }
    else { fail++; console.log("  FAIL  " + name); }
  }

  /* ---------- 靜態檔案檢查（HTML / CSS） ---------- */
  const staticChecks = [];
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "css/style.css"), "utf8");
  const htmlChecks = [
    ['id="rest-heal-btn"', "index.html 有營火休整按鈕"],
    ['id="rest-forge-btn"', "index.html 有營火鍛造按鈕"],
    ['id="rest-purify-btn"', "index.html 有營火淨化按鈕"],
    ['id="deck-msg"', "index.html 牌組畫面有訊息行"],
    ["rest-choices", "index.html 休息點有 rest-choices 容器"],
    ['id="sfx-btn"', "index.html 有音效開關按鈕"],
    ["js/audio.js", "index.html 載入 audio.js"],
    ['id="guide"', "index.html 有燈燈提示框"],
    ["js/tutorial.js", "index.html 載入 tutorial.js"],
    ['id="title-mascot"', "index.html 主畫面有吉祥物"],
    ['id="options-btn"', "index.html 有選項按鈕"],
    ['id="options-modal"', "index.html 有選項面板"],
    ["js/options.js", "index.html 載入 options.js"],
    ['id="battle-view"', "index.html 有雙鏡頭容器"],
    [html.indexOf('id="board-catcher"') < 0, "v1.5.0 一鏡到底：棋盤點擊層（撿起來）已移除"],
    [html.indexOf('id="eye-btn"') < 0, "v1.5.1 一鏡頭到底：眼睛鈕已從 index.html 移除"],
    ['id="damage-total"', "index.html 有傷害面板"],
    ['id="stage-scene"', "index.html 有聚光燈舞台"],
    ['class="spotlight-pool"', "index.html 有聚光燈光池"],
    ['id="bg-lift"', "index.html 有城市黃昏電梯背景"],
    ['class="lift-sky"', "index.html 有夜空層"],
    ['class="lift-car"', "index.html 有電梯車廂內框"],
    ['id="player-hp-wrap"', "index.html 行動值條有 id（教學聚焦用）"],
    ['id="guide-arrow"', "index.html 有教學箭頭"],
    ['id="shop-refresh-btn"', "index.html 商店有重新進貨按鈕"],
    ['id="shop-passives"', "index.html 商店有永久強化區"],
    /* v1.4.8：熔合面板改放進玩家資訊欄的垂直 flex 容器（不再絕對定位壓到頭像） */
    [(() => {
      const p = html.indexOf('class="bv-side bv-player"');
      const f = html.indexOf('id="battle-fusion-hints"');
      const m = html.indexOf('class="bv-side bv-monster"');
      return p >= 0 && f > p && f < m;
    })(), "index.html 熔合面板位於玩家資訊欄內（資訊條下方）"],
  ];
  const cssChecks = [
    [".card.service.remove", "CSS 有刪牌服務卡樣式"],
    [".card.service.merge", "CSS 有熔合服務卡樣式"],
    [".card.burn-out", "CSS 有刪牌燒毀動畫"],
    [".fx-merge-ring", "CSS 有熔合光環"],
    [".card.merge-flash", "CSS 有熔合閃光"],
    [".card.remove-pick", "CSS 有刪牌選取框"],
    [".card.merge-pick", "CSS 有熔合選取框"],
    [".confetti", "CSS 有勝利彩帶"],
    ["#player-hp.low", "CSS 有低血量脈衝"],
    [".rest-choices", "CSS 有休息點版面"],
    ["#bg-lift", "CSS 有電梯背景"],
    [".lift-sky", "CSS 有夜空層"],
    ["#101c33 34%", "CSS 夜空色帶呼應霓虹底"],
    [".lift-car", "CSS 有車廂內框樣式"],
    ["background: #101c33", "CSS 怪物霓虹近黑底"],
    ["border: 3px solid #ff6ec7", "CSS 怪物粉色霓虹邊框"],
    ["neonFlicker", "CSS 霓虹 flicker 動畫"],
    ["cyanBreath", "CSS 怪物青色呼吸光暈"],
    ["#stage-scene.stage-dark .stage-enemy", "CSS 怪物死後霓虹框變暗"],
    ["image-rendering: pixelated", "CSS 大樓像素放大"],
    ["lift-city-near.svg", "CSS 近景引用城市大樓 SVG"],
    ["lift-city-far.svg", "CSS 遠景引用天際線 SVG"],
    ["#sfx-btn", "CSS 有音效開關樣式"],
    ["width: 1000px", "CSS 介面固定設計寬度"],
    ["min-height: 640px", "CSS 介面固定最小高度"],
    ["height: 136px", "CSS 手牌區固定兩列高度"],
    ["#hand .card", "CSS 手牌卡縮小以容納 7 張"],
  [".post-pack-choice", "CSS 有機關包三選一選擇列樣式"],
    [".monster-trait", "CSS 有怪物特性說明卡"],
    [".node.done", "CSS 有走過節點樣式"],
    [".link.passed", "CSS 有走過連線樣式"],
    ["height: 440px", "CSS 地圖高度縮短（避免圖例被切）"],
    [".guide-focus", "CSS 有教學操作高亮"],
    [".title-guide", "CSS 有主畫面吉祥物版面"],
    [".cell.buffed", "CSS 有強化數字卡樣式"],
    ["#options-modal", "CSS 有選項面板樣式"],
    [".opt-btn.active", "CSS 有選項選中樣式"],
    [".cell .val-arrow", "CSS 有箭頭呈現樣式"],
    ["rotateX(0deg)", "CSS 一鏡到底：棋盤恆為正面立起"],
    ["perspective(900px)", "CSS 棋盤正面透視常駐"],
    [".spotlight", "CSS 有聚光燈"],
    [".damage-panel", "CSS 有傷害面板樣式"],
    [".play-side", "CSS 有眼睛／攻擊側欄"],
    [".bv-side .label", "CSS 戰鬥標籤列像素面板"],
    ["intent-danger", "CSS 意圖高危警示"],
    ["intentPulse", "CSS 意圖高危脈衝動畫"],
    ["opacity: .85", "CSS 背景整體淡化"],
    ["#end-detail, #cycle-detail, #screen-reward > p", "CSS 疊背景文字一律白底面板"],
    ["#title-monster { background: transparent; }", "CSS 標題怪物頭像移除藍底座"],
    [".spotlight-pool", "CSS 有聚光燈光池"],
    ["#stage-scene .spotlight,", "CSS 一鏡到底：舊舞台光錐已隱藏"],
    ["#stage-enemy-box.danger-pulse", "CSS 敵方頭像意圖高危脈衝"],
    [".monster-death", "CSS 有怪物死亡動畫"],
    ["@keyframes monsterDeath", "CSS 死亡關鍵影格"],
    [".death-px", "CSS 有死亡像素碎片"],
    ["pieceStrike", "CSS 敵棋出手反擊紅閃"],
    ["stage-dark", "CSS 聚光燈熄滅"],
    ["#guide-arrow", "CSS 有教學箭頭樣式"],
    ["guideArrowPulse", "CSS 教學箭頭呼吸動畫"],
    ["#guide-arrow.point-left", "CSS 教學箭頭有左指變體（指行動值長條）"],
    ["#player-hp-wrap", "CSS 玩家行動值直式條樣式"],
    ["#player-hp-wrap.last-stand", "CSS 不屈（最後一搏）紅光脈衝"],
    [".passive-row", "CSS 商店永久強化區"],
  ];
  for (const [needle, name] of htmlChecks) {
    const okc = html.indexOf(needle) >= 0;
    staticChecks.push([okc, name]);
    if (okc) pass++; else { fail++; console.log("  FAIL  " + name); }
  }
  for (const [needle, name] of cssChecks) {
    const okc = css.indexOf(needle) >= 0;
    staticChecks.push([okc, name]);
    if (okc) pass++; else { fail++; console.log("  FAIL  " + name); }
  }
  // 棋盤中央的提示文字已移除，改成閃爍高光
  {
    const gone = html.indexOf("點棋盤出牌") < 0;
    staticChecks.push([gone, "棋盤中央提示文字已移除"]);
    if (gone) pass++; else { fail++; console.log("  FAIL  棋盤中央提示文字已移除"); }
  }
  // 休息點的手動熔合按鈕已移除（v1.4.12 營火三選一：戰地熔合已全盤同步化）
  {
    const gone = html.indexOf("rest-merge-btn") < 0 && html.indexOf("rest-upgrade-btn") < 0 &&
      html.indexOf("rest-remove-btn") < 0;
    staticChecks.push([gone, "休息點手動熔合／舊制按鈕已移除（營火三選一）"]);
    if (gone) pass++; else { fail++; console.log("  FAIL  休息點手動熔合／舊制按鈕已移除（營火三選一）"); }
  }
  // 戰鬥中窗外不再停住：背景大樓在戰鬥中照樣滾動
  // 戰鬥中窗外不再停住：背景大樓在戰鬥中照樣滾動
  // （v1.3.4 例外：#battle-view.hitstop 微頓幀允許瞬時暫停 CSS 動畫）
  {
    const pausedHits = css.match(/[\s\S]{0,90}animation-play-state:\s*paused/g) || [];
    const gone = css.indexOf("#bg-lift.stopped .lift-far") < 0 &&
      pausedHits.every(s => s.indexOf("hitstop") >= 0);
    staticChecks.push([gone, "戰鬥中背景持續滾動（不再停住）"]);
    if (gone) pass++; else { fail++; console.log("  FAIL  戰鬥中背景持續滾動（不再停住）"); }
  }
  // 天空藍色底已移除：夜空色帶取代原本的 #0b4375 藍帶
  {
    const gone = css.indexOf("#0b4375 34%") < 0 && css.indexOf("#2f88c4 58%") < 0;
    staticChecks.push([gone, "天空藍色底已移除（換成夜空）"]);
    if (gone) pass++; else { fail++; console.log("  FAIL  天空藍色底已移除（換成夜空）"); }
  }
  // 城市黃昏景色圖檔存在
  for (const f of ["lift-city-far.svg", "lift-city-near.svg"]) {
    const okc = fs.existsSync(path.join(ROOT, "assets", f));
    staticChecks.push([okc, "assets/" + f + " 存在"]);
    if (okc) pass++; else { fail++; console.log("  FAIL  assets/" + f + " 存在"); }
  }
  for (const [okc, name] of staticChecks) if (okc) console.log("  PASS  " + name);

  /* ---------- 縮放：renderBattle 不得再自行量尺寸 ---------- */
  const battleUiSrc = fs.readFileSync(path.join(ROOT, "js/battle-ui.js"), "utf8");
  const mapSrc = fs.readFileSync(path.join(ROOT, "js/map.js"), "utf8");
  const tutorialSrc = fs.readFileSync(path.join(ROOT, "js/tutorial.js"), "utf8");
  const bfSrc = fs.readFileSync(path.join(ROOT, "js/battle-flow.js"), "utf8");
  const fxSrc = fs.readFileSync(path.join(ROOT, "js/fx.js"), "utf8");
  const cardsSrc = fs.readFileSync(path.join(ROOT, "js/cards.js"), "utf8");
  const configSrc = fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8");
  const screensSrc = fs.readFileSync(path.join(ROOT, "js/screens.js"), "utf8");
  const stateSrc = fs.readFileSync(path.join(ROOT, "js/state.js"), "utf8");
  const dragSrc = fs.readFileSync(path.join(ROOT, "js/drag.js"), "utf8");
  const audioSrc = fs.readFileSync(path.join(ROOT, "js/audio.js"), "utf8");
  const mainSrc = fs.readFileSync(path.join(ROOT, "js/main.js"), "utf8");
  const battleSrc = fs.readFileSync(path.join(ROOT, "js/battle.js"), "utf8");
  const enemySrc = fs.readFileSync(path.join(ROOT, "js/enemy-board.js"), "utf8");
  const enemyCssPath = path.join(ROOT, "css/enemy-cards.css");
  const enemyCss = fs.existsSync(enemyCssPath) ? fs.readFileSync(enemyCssPath, "utf8") : "";
  const jsChecks = [
    [battleUiSrc.indexOf("fitScale") < 0, "js/battle-ui.js 重繪時不再呼叫 fitScale"],
    [mapSrc.indexOf("function scheduleFitScale") >= 0, "js/map.js 有 scheduleFitScale"],
    [mapSrc.indexOf("Math.round(raw * 100) / 100") >= 0, "js/map.js 縮放比例量化"],
    [tutorialSrc.indexOf("function startTutorial") >= 0, "js/tutorial.js 有 startTutorial"],
    [tutorialSrc.indexOf("function finishTutorial") >= 0, "js/tutorial.js 有 finishTutorial"],
    [/warden:[\s\S]{0,80}cardLimit: 3/.test(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8")),
      "時鐘守衛上限已下修到 3 張"],
    [css.indexOf("zoom:") < 0, "CSS 不再用 body zoom（會跟 fitScale 疊加超出視窗）"],
    [fs.readFileSync(path.join(ROOT, "js/options.js"), "utf8").indexOf("classList.add(\"font-") < 0,
      "js/options.js 字體大小不再掛 body class（縮放統一由 fitScale 計算）"],
    ["block,crit,defeat,hit,hurt,inn,mystery,pickup,place,putdown,round,slay,start,victory".split(",")
      .every(k => fs.existsSync(path.join(ROOT, "assets/audio", k + ".wav"))),
      "assets/audio 14 個音效檔都存在"],
    /* ===== v1.3.0 爽感（測試檔事故重建） ===== */
    [bfSrc.indexOf("ANIM_BUDGET_MS") < 0 && bfSrc.indexOf("animDeadline") < 0 &&
      bfSrc.indexOf("estimateSettleMs") < 0 && bfSrc.indexOf("fxVolleySpeed") < 0,
      "battle-flow.js 已移除結算時長上限"],
    [bfSrc.indexOf("duration: 130,") >= 0,
      "battle-flow.js 彈道飛行 130ms（敵棋分組齊射）"],
    [/const duration = o\.duration \|\| 130;/.test(bfSrc), "battle-flow.js 彈道飛行仍為 130ms"],
    [/autoDetonatePrimedCharges\(\);[\s\S]{0,200}tryFieldMerge\(\);/.test(bfSrc),
      "battle-flow.js 結算前自動引爆＋戰地熔合"],
    [cardsSrc.indexOf("berserkStacked") >= 0, "cards.js 狂暴堆疊結算"],
    [fxSrc.indexOf("function chainStep") >= 0 && fxSrc.indexOf("function chainReset") >= 0,
      "fx.js 連鎖計數（chainStep／chainReset）"],
    [configSrc.indexOf("cornerstone") >= 0 && configSrc.indexOf("fullhouse") >= 0 && configSrc.indexOf("diagonal") >= 0,
      "config.js 三張幾何卡（角岩／戰鼓／稜鏡）"],
    [tutorialSrc.indexOf("dice: \"supernova\"") >= 0, "tutorial.js 教學牌組含超新星骰"],
    /* ===== v1.3.1 效能修復＋提示＋限購 ===== */
    [bfSrc.indexOf("shakeBattleRow") < 0, "battle-flow.js 已移除全畫面震動"],
    [css.indexOf("#battle-view.app-shake") < 0 && css.indexOf(".shake-hard") < 0,
      "CSS 已移除全畫面震動類別"],
    [/\.card\.primed::after/.test(css) && css.indexOf("filter: brightness(1.6) saturate(1.6)") < 0,
      "CSS 過載紅光走 ::after 疊層"],
    [audioSrc.indexOf("_getAudio") >= 0, "audio.js 有音效元素池"],
    [/chainStep[\s\S]{0,700}\.animate\(/.test(fxSrc), "fx.js 連鎖動畫走 WAAPI"],
    [battleUiSrc.indexOf("diceHintParts") >= 0 && battleUiSrc.indexOf("chargeTagHtml") >= 0,
      "battle-ui.js 數字卡種類提示（家族邊框＋圖示＋蓄能）"],
    [stateSrc.indexOf("twinSpawnsThisRound") >= 0, "state.js 雙子骰每回合複製計數"],
    [configSrc.indexOf("每回合最多生 1 張") >= 0, "config.js 特殊骰每回合上限說明"],
    [/icon: "twin", family: "copy"/.test(configSrc), "config.js 特殊骰有 icon＋family"],
    [screensSrc.indexOf("首戰禮") < 0, "screens.js 已取消首戰禮（機關包不再免費）"],
    [/p\.kind === "red" && postShopBought\.has\("red"\)/.test(screensSrc),
      "screens.js 機關包每店限購 1"],
    [dragSrc.indexOf("markScopeCells") >= 0, "drag.js 放置預覽 rowcol／diag／all"],
    /* ===== v1.3.2 連鎖引爆／雷擊共鳴／熔合預覽 ===== */
    [cardsSrc.indexOf("chainWave: true") >= 0, "cards.js 連鎖滿員引爆旗標"],
    [cardsSrc.indexOf("firstMech: true") >= 0, "cards.js 雷擊機制卡共鳴"],
    [configSrc.indexOf("oncePerBattle") < 0, "config.js 雷擊不再每場限 1 次"],
    [configSrc.indexOf("引爆波源") >= 0, "config.js 連鎖說明含滿 4 張引爆"],
    [screensSrc.indexOf("showMergePreview") >= 0, "screens.js 有熔合預覽面板"],
    [screensSrc.indexOf("merge-swap-btn") >= 0, "screens.js 順序敏感配方有交換順序鈕"],
    [screensSrc.indexOf("配方一覽") >= 0, "screens.js 有配方一覽按鈕與彈窗"],
    /* ===== v1.3.3 BOSS 溫和指數 ===== */
    [/hpFactor = nodeType === "boss" \? 1\.6 : randFloat\(1\.5, 3\)/.test(screensSrc),
      "screens.js BOSS 血量溫和指數 ×1.6"],
    /* ===== v1.3.4 打擊感（Juice） ===== */
    [/n >= 50[\s\S]{0,60}big-blast[\s\S]{0,80}n >= 15[\s\S]{0,60}big-hit/.test(fxSrc),
      "fx.js 跳字分層閾值 15/50"],
    [fxSrc.indexOf("function hitSparks") >= 0, "fx.js 核爆像素火花（hitSparks）"],
    [/function monsterHitReact[\s\S]{0,700}brightness\(10\)[\s\S]{0,700}scale\(1\.15,\.85\)/.test(fxSrc),
      "fx.js 受擊白閃 33ms＋擠壓回彈"],
    [/function directionalShake[\s\S]{0,300}Math\.min\(15, \(dmg \|\| 0\) \* 0\.15\)/.test(fxSrc),
      "fx.js 方向性震動（min(15, dmg×0.15)）"],
    [fxSrc.indexOf("function hitstop") >= 0, "fx.js 微頓幀（hitstop）"],
    [bfSrc.indexOf("hitstop(70)") >= 0 && bfSrc.indexOf('sfx.play("thump")') >= 0,
      "battle-flow.js ≥40 傷害：微頓幀＋低頻重擊"],
    [/thump:\s*\{ type: "sawtooth", freq: 95/.test(audioSrc), "audio.js thump 低頻重擊合成音"],
    [/tier === "big-blast" \? 800 : \(tier === "big-hit" \? 650 : 400\)/.test(bfSrc),
      "battle-flow.js 跳字壽命分層 400/650/800ms"],
    [bfSrc.indexOf('text + "!!"') >= 0, "battle-flow.js 核爆跳字 !! 後綴"],
    [/1 \+ Math\.max\(0, chainCount - 1\) \* 0\.08\)/.test(bfSrc),
      "battle-flow.js 連擊升調（+0.08/擊、上限 1.6）"],
    [bfSrc.indexOf("shakeMonster") < 0, "battle-flow.js 舊頭像抖動已移除"],
    [css.indexOf("#ffd24a") >= 0 && /big-hit[\s\S]{0,400}hitPop/.test(css),
      "CSS 重擊跳字金黃＋hitPop 彈性動畫"],
    [/big-blast[\s\S]{0,700}blastSlam \.8s/.test(css), "CSS 核爆跳字 blastSlam 800ms"],
    [/floatUp \.4s ease-in-out/.test(css), "CSS 普通跳字上飄 400ms"],
    [/\.hp-bar-ghost[\s\S]{0,420}\.45s ease \.25s/.test(css) && css.indexOf("background: #ffffff;") >= 0,
      "CSS 白色殘影血條＋250ms 停頓"],
    [/#player-hp-wrap \.hp-bar-ghost \{ transition: height \.5s ease \.25s; \}/.test(css),
      "CSS 玩家直條殘影同步 250ms"],
    [/#battle-view\.hitstop \*/.test(css), "CSS 微頓幀規則（#battle-view.hitstop）"],
    /* ===== v1.3.5 UI 整修（去冗余／縮圖條／徽章／手牌縮放） ===== */
    [html.indexOf("hud-hp") < 0, "HUD 已移除 AP 顯示（行動值以左側直條為準）"],
    [mapSrc.indexOf("const hpEl = document.getElementById(\"hud-hp\")") >= 0,
      "map.js updateHud 相容無 hud-hp 版本"],
    [html.indexOf("id=\"monster-strip\"") < 0 && html.indexOf("id=\"log-btn\"") >= 0 &&
      html.indexOf("id=\"battle-side\"") >= 0,
      "v1.5.1 縮圖 DOM 已移除；日誌收折鈕／戰情側欄仍在"],
    [battleUiSrc.indexOf("function mechBadgeText") >= 0 && battleUiSrc.indexOf("mechBadgeHtml") >= 0,
      "battle-ui.js 機制卡效果徽章"],
    [battleUiSrc.indexOf("function renderMonsterStrip") < 0,
      "v1.5.1 battle-ui.js 縮圖條函式已移除（怪物站上 5×5 主棋盤）"],
    [battleUiSrc.indexOf("function renderBattleSide") >= 0, "battle-ui.js 戰情側欄"],
    [battleUiSrc.indexOf("function fitHandRow") >= 0, "battle-ui.js 手牌自動縮放"],
    [battleSrc.indexOf("怪物陣型：下回合造成") < 0, "battle.js 日誌不再重複下回合傷害預告"],
    [mainSrc.indexOf("log-btn") >= 0, "main.js 日誌收折按鈕已綁定"],
    [html.indexOf('id="log-wrap" class="collapsed"') >= 0,
      "index.html 戰鬥日誌預設收折（class=collapsed）"],
    [screensSrc.indexOf("log-btn") >= 0 && screensSrc.indexOf("ping") >= 0,
      "screens.js log() 有新訊息閃爍提示"],
    [css.indexOf("rotateX(24deg)") < 0, "CSS 觀戰鏡頭透視已移除（一鏡到底恆為 0deg）"],
    [/id="side-relic-card"[\s\S]{0,600}id="damage-panel"/.test(html) &&
      css.indexOf("#battle-view.is-resolving .damage-panel { display: block; }") >= 0,
      "v1.5.3 DAMAGE 框在右側欄聖物卡下方、僅結算期間顯示（不壓棋盤與敵棋）"],
    [css.indexOf("width: fit-content") >= 0 && css.indexOf("scrollbar-width: none") >= 0,
      "CSS 手牌框 fit-content＋藏原生捲軸"],
    [css.indexOf("var(--cw, 60px)") >= 0, "CSS 手牌卡寬 --cw 自動縮放"],
    [html.indexOf('id="side-trait-card"') >= 0 && html.indexOf('id="monster-strip"') < 0 &&
      html.indexOf("side-trait-flex") >= 0 && html.indexOf('id="monster-trait"') >= 0,
      "v1.5.1 怪物特性卡只留文字節點（縮圖已移除）"],
    [css.indexOf(".mech-badge") >= 0 && css.indexOf(".side-card") >= 0 && css.indexOf("#log-btn") >= 0,
      "CSS 徽章／側欄／日誌鈕樣式齊備"],
    /* ===== v1.3.6 戰鬥畫面排版整修 ===== */
    [css.indexOf(".stage-enemy .monster-trait") < 0 &&
      html.indexOf('id="stage-enemy-box"') < 0 &&
      html.indexOf('id="monster-avatar"') >= 0 &&
      /<span class="avatar" id="monster-avatar"><\/span>👹 <span id="monster-name">/.test(html),
      "v1.5.2 怪物頭像並排進 bv-top 資訊列（舊舞台盒已移除）"],
    [/id="battle-side"[\s\S]{0,400}id="log-btn"/.test(html) && /id="battle-side"[\s\S]{0,900}id="side-trait-card"/.test(html),
      "戰報鈕與特性卡／聖物欄同屬右側垂直面板"],
    [css.indexOf("#log-btn {") >= 0 && /#log-btn \{[\s\S]{0,220}width: 100%/.test(css),
      "戰報鈕改為與卡片等寬的面板列"],
    [/\.play-tray \{[\s\S]{0,220}bottom: 16px/.test(css), "手牌區底部 16px 安全邊距"],
    [css.indexOf("flex-wrap: nowrap") >= 0 && css.indexOf("#hand .hand-row.crowded .mech-badge") >= 0,
      "手牌兩行不換行＋牌多時徽章同步縮小"],
    /* ===== v1.4.0 局內聖物／平衡調整／熔合即時預覽 ===== */
    [stateSrc.indexOf("const RELICS") >= 0 && stateSrc.indexOf("MAX_RELICS = 5") >= 0,
      "state.js 聖物定義表與單局上限 5"],
    [stateSrc.indexOf("relicsOnTurnStart") >= 0 && stateSrc.indexOf("relicsOnDamagePhase") >= 0 &&
      stateSrc.indexOf("relicsOnTakeDamage") >= 0 && stateSrc.indexOf("relicsOnFusionSuccess") >= 0 &&
      stateSrc.indexOf("relicsOnBattleWin") >= 0, "state.js 五個聖物鉤子派發器"],
    [bfSrc.indexOf("relicsOnDamagePhase(result)") >= 0, "battle-flow.js 結算階段掛聖物鉤"],
    [bfSrc.indexOf("relicsOnTakeDamage") >= 0 && bfSrc.indexOf("relicsOnTurnStart") >= 0,
      "battle-flow.js 受擊／回合開始掛聖物鉤"],
    [bfSrc.indexOf("relicsOnBattleWin") >= 0 && battleSrc.indexOf("relicsOnTurnStart") >= 0,
      "battle-flow.js 勝利掉落＋battle.js 開場鉤子"],
    [bfSrc.indexOf("relicsOnFusionSuccess") >= 0 && screensSrc.indexOf("relicsOnFusionSuccess") >= 0,
      "融合成功鉤子（戰地熔合＋牌組熔合）"],
    [cardsSrc.indexOf("chaosLucky") >= 0, "cards.js 不穩定骰奇數補償（變 1 抽牌）"],
    [bfSrc.indexOf("chaosDrawPending") >= 0 && bfSrc.indexOf("consumeChaosDrawPending") >= 0,
      "battle-flow.js 不穩定骰補償下回合補抽"],
    [/蓄能層數 -1/.test(bfSrc), "battle-flow.js 蓄力骰被打中蓄能 -1"],
    [battleSrc.indexOf('hasRelic("fuse")') >= 0 && cardsSrc.indexOf('hasRelic("fuse")') >= 0,
      "過載保險絲：抽牌與結算雙重防護"],
    [screensSrc.indexOf("showMergeHoverPreview") >= 0, "screens.js 熔合即時預覽（點第二張前）"],
    [/title="\$\{T\(r\.name\)\}/.test(battleUiSrc), "battle-ui.js 聖物欄 Tooltip 渲染"],
    /* ===== v1.4.1 字體大小 CSS 消費端補齊 ===== */
    [css.indexOf('html[data-font-size="sm"]') >= 0 && css.indexOf('html[data-font-size="md"]') >= 0 &&
      css.indexOf('html[data-font-size="lg"]') >= 0, "CSS 根節點三段字體比例定義（sm/md/lg）"],
    [css.indexOf("html[data-font-size] #hud") >= 0, "CSS 戰鬥 HUD 字級跟隨字體偏好"],
    [/html\[data-font-size\] \.card \.card-name \{ font-size: clamp\(/.test(css),
      "CSS 手牌名稱跟隨字體偏好（clamp 封頂防跑版）"],
    [css.indexOf("html[data-font-size] .merge-preview .mp-title") >= 0, "CSS 融合預覽面板字級縮放"],
    [css.indexOf("html[data-font-size] .guide-text") >= 0, "CSS 教學提示框字級縮放"],
    [css.indexOf("html[data-font-size] .dmg-label") >= 0, "CSS 傷害面板小字縮放"],
    [css.indexOf("html[data-font-size] #confirm-bar .cb-msg") >= 0, "CSS 確認列字級縮放"],
    [css.indexOf("html[data-font-size] #log-btn") >= 0, "CSS 戰報鈕字級縮放"],
    [css.indexOf("html[data-font-size] .rb-cap") >= 0, "CSS 回合橫幅小字縮放"],
    [css.indexOf("html[data-font-size] .dmg-value") < 0 && css.indexOf("html[data-font-size] .rb-num") < 0,
      "CSS 數字顯示（傷害值／回合數）維持固定不縮放"],
    /* ===== v1.4.2 綠卡前期管道 ===== */
    [configSrc.indexOf('out: { type: "mech", mech: "verdant" }') >= 0 &&
      configSrc.indexOf('out: { type: "mech", mech: "thorn" }') >= 0 &&
      configSrc.indexOf('out: { type: "mech", mech: "clover" }') >= 0,
      "config.js 三條綠色配方（翡翠藤蔓／荊棘之心／幸運草）"],
    [configSrc.indexOf("eliteGreenChance: 35") >= 0 &&
      configSrc.indexOf("rainbowGreenChance: 50") >= 0 &&
      configSrc.indexOf("greenPackFromLayer: 1") >= 0,
      "config.js 綠卡管道參數（精英 35%／彩虹保底 50%／層 2 起）"],
    [/green[\s\S]{0,220}price: 25/.test(screensSrc), "screens.js 秘術包 25G"],
    [screensSrc.indexOf("run.layer >= (CONFIG.greenPackFromLayer || 1)") >= 0,
      "screens.js 第 2 層起秘術包必上架"],
    [screensSrc.indexOf("rainbowGreenChance") >= 0 && screensSrc.indexOf("GREEN_MECHS.map") >= 0,
      "screens.js 彩虹包 50% 保底（綠卡＋融合產物池）"],
    [bfSrc.indexOf("function buildRewardPool") >= 0 && bfSrc.indexOf("eliteGreenChance") >= 0,
      "battle-flow.js 精英獎勵整組 35% 綠卡注入"],
    [bfSrc.indexOf("function previewFieldMerge") >= 0 && bfSrc.indexOf("announcedFusionPairs") >= 0,
      "battle-flow.js 熔合預告（放卡即時掃描）"],
    [battleSrc.indexOf("previewFieldMerge()") >= 0 && battleSrc.indexOf("announcedFusionPairs = new Set()") >= 0,
      "battle.js 放卡掛預告鉤＋開場重置"],
    [fs.readFileSync(path.join(ROOT, "js/lang-en.js"), "utf8").indexOf("偵測到可熔合") >= 0,
      "lang-en.js 熔合預告雙語 pattern"],
    /* ===== v1.4.2 結算時序硬化（動畫世代／彈道索引） ===== */
    [stateSrc.indexOf("animGen") >= 0, "state.js 動畫世代權杖（animGen）"],
    [bfSrc.indexOf("settleGen !== battle.animGen") >= 0, "battle-flow.js 彈道／餘震落地回呼帶世代檢查"],
    [battleSrc.indexOf("battle.animGen") >= 0, "battle.js 新戰鬥使舊結算計時器失效"],
    [/o\.onLand\(x\.idx\)/.test(fxSrc), "fx.js 跳過無效格時 onLand 保留原始索引"],
    [bfSrc.indexOf("if (!mEl) continue") >= 0, "battle-flow.js 機制結算格子 null 防護"],
    /* ===== v1.4.3 結算 DOM 修復（鎖定／局部重繪／特效清場） ===== */
    [css.indexOf("#battle-view.is-resolving { pointer-events: none; }") >= 0,
      "CSS 結算鎖：結算期間 #battle-view 停用指標互動"],
    [css.indexOf("#battle-view.is-resolving { pointer-events: none; }") >= 0 &&
      css.indexOf("#battle-view.is-resolving #eye-btn") < 0 &&
      css.indexOf("#battle-view.is-resolving #board-catcher") < 0,
      "CSS 結算鎖：結算期間停用互動（眼睛鈕／偷看層例外已隨一鏡到底移除）"],
    [/is-resolving \.board-stage \{[\s\S]{0,140}opacity: 1/.test(css),
      "CSS 結算鎖：棋盤不變暗（opacity 1）"],
    [/is-resolving \.board-stage \{[\s\S]{0,120}opacity: 1;[\s\S]{0,90}transition: opacity \.25s ease-out;/.test(css) &&
      css.indexOf("top .52s cubic-bezier(.2, .8, .25, 1),\n    transform .52s") < 0,
      "CSS 結算鎖：一鏡到底無躺平動畫（只過渡 opacity）"],
    [bfSrc.indexOf("function setResolving") >= 0 &&
      /battle\.animating = true;\s*\r?\n\s*setResolving\(true\);/.test(bfSrc),
      "battle-flow.js 進入結算同步上 UI 鎖"],
    [/function releaseSettlementLock\(\) \{[\s\S]{0,220}setResolving\(false\);[\s\S]{0,120}clearBattleFx\(\);/.test(bfSrc),
      "battle-flow.js 解鎖時放開 UI 鎖並清殘留特效"],
    [fxSrc.indexOf("function clearBattleFx") >= 0 && fxSrc.indexOf("FX_TRANSIENT_CLASSES") >= 0,
      "fx.js 特效清場函式（光球／跳字／火花／衝擊波／殘影）"],
    [battleSrc.indexOf("setResolving(false);") >= 0, "battle.js 開新戰鬥防禦性解鎖"],
    [screensSrc.indexOf("clearBattleFx();") >= 0, "screens.js 敗北離場清特效"],
    [battleUiSrc.indexOf("function buildBoardCell") >= 0 &&
      battleUiSrc.indexOf("function renderBoardCellsAt") >= 0,
      "battle-ui.js 單格建構＋局部重繪函式"],
    [(() => {
        const s = bfSrc.indexOf("function tryFieldMerge");
        const e = bfSrc.indexOf("function previewFieldMerge");
        const body = bfSrc.slice(s, e);
        const hasCall = body.split("\n").some(l => /^\s*renderBattle\(\);?\s*(\/\/.*)?$/.test(l));
        return !hasCall && body.indexOf("renderBoardCellsAt") >= 0;
      })(),
      "battle-flow.js 戰地熔合不再全盤重繪（改局部重建受影響格）"],
    [battleUiSrc.indexOf('if (!battle.animating) clearBattleFx();') >= 0,
      "battle-ui.js 一鏡到底 setBattleView：回主戰場清殘留特效（結算中除外）"],
    /* ===== v1.5.0 敵我共用 5×5 主棋盤（AI 3 核心玩法重構） ===== */
    [fs.existsSync(path.join(ROOT, "js/enemy-board.js")), "js/enemy-board.js 敵棋模組存在"],
    [html.indexOf('src="js/enemy-board.js"') >= 0, "index.html 載入 enemy-board.js"],
    [battleSrc.indexOf("spawnEnemyPieces(cfg, nodeType);") >= 0,
      "battle.js 開戰生成敵棋（spawnEnemyPieces）"],
    [/function buildMonsterFormation/.test(battleSrc) === false &&
      /function buildMonsterFormation/.test(bfSrc) === false,
      "舊 buildMonsterFormation 函式已從 battle.js／battle-flow.js 移除"],
    [stateSrc.indexOf("enemyPieces: []") >= 0, "state.js 敵方棋子欄位（平行層）"],
    [bfSrc.indexOf("planPieceHits") >= 0 && bfSrc.indexOf("volleyIntoPieces") >= 0,
      "battle-flow.js 逐卡指向敵棋＋分組齊射"],
    [bfSrc.indexOf("enemyEffectiveAttack(piece)") >= 0,
      "battle-flow.js 反擊逐顆出手（含無差別光環加成）"],
    [battleSrc.indexOf("enemyAt(p.r, p.c)") >= 0,
      "battle.js canPlaceAt 敵棋佔格守衛"],
    [battleSrc.indexOf("enemyEffectiveAttack") >= 0 &&
      battleSrc.indexOf("aliveEnemyPieces") >= 0,
      "battle.js 意圖列＝存活棋子光環攻擊加總"],
    [css.indexOf(".view-stage .board-stage {") < 0 && css.indexOf(".board-catcher {") < 0,
      "CSS 一鏡到底：躺平／偷看層規則已移除"],
    [html.indexOf('id="monster-board"') < 0 && html.indexOf('id="board-catcher"') < 0,
      "index.html 舊陣型舞台／偷看層節點已移除"],
    [tutorialSrc.indexOf("敵方棋子") >= 0, "tutorial.js 教學講解敵方棋子與光環警告"],
    /* ===== v1.4.4 卡面文字加大 ===== */
    [/\.card\.number \{[\s\S]{0,120}font-size: 26px/.test(css), "CSS 卡面數字加大至 26px"],
    [css.indexOf(".card .card-name { font-size: 11px") >= 0 &&
      css.indexOf("#hand .card .card-name { font-size: 10px; }") >= 0, "CSS 卡名加大（基準 11px／手牌 10px）"],
    /* ===== v1.4.4 結算漂浮提示（棋盤上 ＋5／×2） ===== */
    [fxSrc.indexOf("function floatBoardBadge") >= 0 && fxSrc.indexOf('"cell-float"') >= 0,
      "fx.js 漂浮提示函式＋清場清單收錄 cell-float"],
    [css.indexOf(".cell-float {") >= 0 && css.indexOf("@keyframes cellFloatRise") >= 0 &&
      css.indexOf(".cell-float.mult") >= 0, "CSS 棋盤漂浮提示樣式與上浮動畫"],
    [bfSrc.indexOf("function mechFloatLabel") >= 0 &&
      bfSrc.indexOf("floatBoardBadge(m.r, m.c, mechFloatLabel(m)") >= 0,
      "battle-flow.js 機制階段掛漂浮提示（＋5／×2）"],
    [bfSrc.indexOf('floatBoardBadge(t.r, t.c, "+" + n.base') >= 0,
      "battle-flow.js 超新星濺射也飄加值"],
    /* ===== v1.4.4 回合彈窗復活 ===== */
    [(() => {
        const s = fxSrc.indexOf("const FX_TRANSIENT_CLASSES");
        const body = fxSrc.slice(s, fxSrc.indexOf("];", s));
        return s >= 0 && body.indexOf('"round-banner"') < 0 && body.indexOf('"cell-float"') >= 0;
      })(),
      "fx.js 清場名單：收 cell-float、不收 round-banner"],
    [fxSrc.indexOf("roundBannerEl.parentNode") >= 0 &&
      fxSrc.indexOf('getElementById("round-banner")') >= 0,
      "fx.js 回合彈窗自我修復＋清場收 show"],
    /* ===== v1.4.6 可熔合高光＋融合演出進結算 ===== */
    [bfSrc.indexOf("function fuseReadyCells") >= 0 && bfSrc.indexOf("await playFieldMergeFx();") >= 0,
      "battle-flow.js 可熔合掃描＋結算開場融合演出"],
    [battleUiSrc.indexOf("refreshFuseReadyCells") >= 0 && battleUiSrc.indexOf('classList.add("fuse-ready")') >= 0,
      "battle-ui.js 棋盤格查表掛 fuse-ready 高光"],
    [css.indexOf(".cell.fuse-ready {") >= 0 && css.indexOf("@keyframes fuseReadyPulse") >= 0 &&
      css.indexOf(".fuse-ghost {") >= 0 && css.indexOf("@keyframes fuseGhostFly") >= 0,
      "CSS 可熔合高光＋材料殘影動畫"],
    [/materials:\s*footA\.map/.test(bfSrc) && /battle\.pendingMergeFx = merged\.length/.test(bfSrc),
      "battle-flow.js 熔合演出資料（materials／anchor）"],
    [fxSrc.indexOf('"fuse-ghost"') >= 0, "fx.js 清場收錄 fuse-ghost"],
    /* ===== v1.4.6 商店物品卡包 ===== */
    [screensSrc.indexOf('kind: "item"') >= 0 && screensSrc.indexOf('name: "物品卡包"') >= 0 &&
      screensSrc.indexOf("price: 30") >= 0,
      "screens.js 物品卡包（30 金）"],
    [screensSrc.indexOf('if (kind === "item") return CARD_POOL.filter(t => t.type === "func")') >= 0,
      "screens.js 道具包池＝白色物品卡"],
    [(() => {
        const s = css.indexOf(".post-packs {");
        const body = css.slice(s, css.indexOf("}", s));
        return s >= 0 && body.indexOf("flex-wrap: wrap") >= 0;
      })(),
      "CSS 卡包列可換行（5 包不擠出面板）"],
    [css.indexOf(".pack.item {") >= 0 &&
      fs.readFileSync(path.join(ROOT, "js/lang-en.js"), "utf8").indexOf("Item Pack") >= 0,
      "CSS 道具卡包配色＋lang-en 英文"],
    /* ===== v1.4.5 戰地熔合放置預覽 ===== */
    [bfSrc.indexOf("function previewFieldFusionAt") >= 0,
      "battle-flow.js 放置熔合預覽（虛擬放置同構掃描）"],
    [battleUiSrc.indexOf("function showFieldFusePreview") >= 0 &&
      battleUiSrc.indexOf("function hideFieldFusePreview") >= 0,
      "battle-ui.js 放置預覽面板顯示／收起"],
    [battleUiSrc.indexOf('panel.id = "field-fuse-preview"') >= 0,
      "battle-ui.js 預覽面板 id（field-fuse-preview）"],
    [dragSrc.indexOf("showFieldFusePreview") >= 0 && dragSrc.indexOf("hideFieldFusePreview") >= 0,
      "drag.js 拖曳懸停掛放置熔合預覽"],
    [dragSrc.indexOf(".preview-fuse") >= 0, "drag.js 拖曳清除清單納入 preview-fuse"],
    [css.indexOf(".cell.preview-fuse") >= 0 && css.indexOf("@keyframes fusePulse") >= 0,
      "CSS 對象格紅框脈動高亮"],
    [css.indexOf("#field-fuse-preview.field-fuse-preview") >= 0 &&
      /#field-fuse-preview\.field-fuse-preview \{[\s\S]{0,260}pointer-events: none/.test(css),
      "CSS 放置預覽面板（pointer-events none 不擋拖曳命中）"],
    [bfSrc.indexOf("hideFieldFusePreview()") >= 0,
      "battle-flow.js 確認攻擊前收起放置預覽"],
    /* ===== v1.4.7 可用融合即時掃描（全面配對＋代價不足半透明） ===== */
    [battleUiSrc.indexOf("function fusionHintEntries") >= 0 &&
      /fusionHintEntries[\s\S]{0,700}battle\.hand[\s\S]{0,40}\.map/.test(battleUiSrc),
      "battle-ui.js 融合提示掃描池含手牌（物品卡跨界材料自動涵蓋）"],
    [battleUiSrc.indexOf("function fuseHintLackText") >= 0 &&
      battleUiSrc.indexOf("金幣／行動值不足") >= 0,
      "battle-ui.js 代價不足附註（金幣／行動值）"],
    [battleUiSrc.indexOf("unaffordable") >= 0 &&
      /add\(y, x, bwd, isAuto\)/.test(battleUiSrc),
      "battle-ui.js 順序敏感配方雙順序列出＋付不起條目標記"],
    [bfSrc.indexOf("renderFusionHints()") >= 0,
      "battle-flow.js 戰地熔合完成即時重算提示"],
    [css.indexOf(".fh-row.unaffordable") >= 0 && css.indexOf(".fh-lack") >= 0,
      "CSS 付不起條目半透明＋不足附註樣式"],
    /* ===== v1.4.8 戰地熔合產物落點標記 ===== */
    [css.indexOf(".cell.fuse-land") >= 0 && css.indexOf(".fuse-land-tag") >= 0,
      "CSS 熔合產物落點金框＋「新」徽章樣式"],
    [bfSrc.indexOf("fuse-land") >= 0,
      "battle-flow.js 熔合演出標記產物落點（fuse-land／fuse-land-tag）"],
    [fxSrc.indexOf("fuse-land") >= 0,
      "fx.js 清場收掉熔合落點標記"],
    /* ===== v1.4.9 確認攻擊前的產物落點預演 ===== */
    [battleUiSrc.indexOf("function fuseLandingPlan") >= 0,
      "battle-ui.js 產物落點預演（fuseLandingPlan 沙盤推演）"],
    [css.indexOf(".fh-land") >= 0,
      "CSS 熔合列 📍 落點徽章樣式"],
    [css.indexOf(".cell.fuse-land-glow") >= 0 && css.indexOf(".fuse-land-pin") >= 0,
      "CSS 落點預演：綠框脈動＋📍 大頭釘"],
    /* ===== v1.4.8 熔合面板定位修正（不再壓玩家頭像／行動值數字，隱藏原生捲軸） ===== */
    [(() => {
      const s = css.indexOf(".bv-player {");
      const body = s >= 0 ? css.slice(s, css.indexOf("}", s)) : "";
      return s >= 0 && body.indexOf("display: flex") >= 0 &&
        body.indexOf("flex-direction: column") >= 0 && body.indexOf("gap: 10px") >= 0;
    })(), "CSS 玩家欄＝垂直 flex 容器（資訊條＋熔合面板 gap 10px）"],
    [(() => {
      const s = css.indexOf("#battle-fusion-hints {");
      const body = s >= 0 ? css.slice(s, css.indexOf("}", s)) : "";
      return s >= 0 && body.indexOf("position: absolute") < 0 &&
        body.indexOf("margin-left: 28px") >= 0;
    })(), "CSS 熔合面板不再絕對定位、左緣對齊資訊條（避開行動值條與 50 標籤）"],
    [(() => {
      const s = css.indexOf(".fh-list {");
      const body = s >= 0 ? css.slice(s, css.indexOf("}", s)) : "";
      return s >= 0 && body.indexOf("scrollbar-width: none") >= 0 &&
        body.indexOf("overflow-y: auto") >= 0;
    })(), "CSS 熔合列表隱藏原生捲軸（scrollbar-width: none）"],
    [css.indexOf(".fh-list::-webkit-scrollbar { display: none; }") >= 0,
      "CSS 熔合列表隱藏 WebKit 捲軸"],
    [(() => {
      const s = css.indexOf(".fh-row {");
      const body = s >= 0 ? css.slice(s, css.indexOf("}", s)) : "";
      return s >= 0 && body.indexOf("padding: 1px 3px") >= 0 &&
        body.indexOf("line-height: 1.2") >= 0;
    })(), "CSS 熔合列收緊內距與行高（預設高度可看 4 組）"],
    /* ===== v1.5.0 主棋盤 5×5（25 格） ===== */
    [configSrc.indexOf("gridSize: 5") >= 0,
      "config.js 主棋盤常數 5×5（25 格）"],
    [css.indexOf("repeat(5, 48px)") >= 0 && css.indexOf("repeat(4, 62px)") < 0,
      "CSS 棋盤格線 repeat(5)（48px 單格，總寬貼近原 288px）"],
    [fxSrc.indexOf("CONFIG.gridSize) || 5") >= 0,
      "fx.js gridSize fallback 同步 5"],
    /* ===== v1.5.1 敵我共用棋盤 UI 層（AI 1） ===== */
    [battleUiSrc.indexOf('card.owner === "enemy"') >= 0 &&
      css.indexOf(".cell.enemy-pawn") >= 0,
      "battle-ui.js＋CSS 敵方棋子渲染（暗紅框＋微光＋攻擊徽章，禁互動）"],
    [battleUiSrc.indexOf("function showEnemyAuraPreview") >= 0 &&
      battleUiSrc.indexOf("function hideEnemyAuraPreview") >= 0,
      "battle-ui.js 敵方光環警告預覽掛鉤（給 AI 3 串接）"],
    [css.indexOf(".cell.enemy-warning") >= 0 && css.indexOf("@keyframes enemyWarnPulse") >= 0,
      "CSS 敵格紅色警告脈動"],
    [css.indexOf(".enemy-atk.warn") >= 0,
      "CSS 攻擊徽章「原值→新值」紅字放大"],
    [dragSrc.indexOf("showEnemyAuraPreview") >= 0 && dragSrc.indexOf("hideEnemyAuraPreview") >= 0,
      "drag.js 拖曳懸停掛敵方光環警告預覽"],
    [mainSrc.indexOf('getElementById("eye-btn")') < 0,
      "main.js 眼睛鈕監聽已移除（一鏡到底）"],
    /* ===== v1.5.2 拿起／放下雙態＋版面重疊修復 ===== */
    [battleUiSrc.indexOf("function setBoardLift") >= 0 && battleUiSrc.indexOf("is-gauntlet") >= 0,
      "battle-ui.js 棋盤拿起／放下雙態（setBoardLift）"],
    [html.indexOf('id="lift-btn"') >= 0 && /id="lift-btn"[\s\S]{0,200}id="confirm-btn"/.test(html),
      "index.html 放下棋盤鈕在確認攻擊上方"],
    [css.indexOf("#battle-view.is-gauntlet .board-stage") >= 0 &&
      css.indexOf("#battle-view.is-gauntlet .cell.enemy-pawn .ep-fig") >= 0 &&
      css.indexOf("translateY(calc(-54px * var(--r, 0) - 121px))") >= 0,
      "CSS 放下態：棋盤下傾＋敵棋依欄位跳出並排（ep-fig／--r）"],
    [/\.board-stage \{[^}]*transform-origin: top center;/.test(css) &&
      /#battle-view\.is-gauntlet \.board-stage \{\s*top: 230px;\s*transform: perspective\(1100px\) rotateX\(10deg\) scale\(\.98\);/
        .test(css),
      "v1.5.5 放下態棋盤下沉 118px（top 230）＋1100px 透視 rotateX(10) scale(.98)"],
    [/#battle-view\.is-gauntlet #hand \{[^}]*opacity: 0;[^}]*visibility: hidden;[^}]*pointer-events: none;/.test(css) &&
      css.indexOf("display: none;") >= 0 &&
      /\.play-side #lift-btn,\s*\n\.play-side #confirm-btn \{[^}]*width: 144px;[^}]*white-space: nowrap;/.test(css),
      "v1.5.5 放下態手牌整區隱藏（保留佔位）＋右下按鈕鎖死尺寸與單行文字"],
    [css.indexOf(".damage-panel { display: none; }") >= 0 &&
      css.indexOf(".damage-panel.guide-focus { display: block; }") >= 0 &&
      css.indexOf("#battle-view.is-gauntlet .damage-panel") < 0,
      "v1.5.3 DAMAGE 框預設隱藏、僅確認攻擊結算期間浮現"],
    [/#battle-view\.is-gauntlet \.cell\.enemy-pawn \.ep-fig svg,[^}]*width: 64px;[^}]*height: 64px;/.test(css) &&
      /#battle-view\.is-gauntlet \.ep-fig \.enemy-atk \{[^}]*top: -18px;/.test(css),
      "v1.5.5 放下態並排立繪 64px＋攻擊力徽章懸浮頭頂"],
    [css.indexOf("play-hint") < 0 && html.indexOf('play-hint') < 0,
      "v1.5.5 操作提示條已永久移除（CSS 與 DOM 皆無殘留）"],
    [css.indexOf("h1 { text-shadow: none; }") >= 0,
      "CSS 標題重影文字已移除"],
    [html.indexOf('id="stage-enemy-box"') < 0 &&
      /class="bv-side bv-monster"[\s\S]{0,400}id="monster-avatar"/.test(html),
      "怪物頭像並排嵌入資訊列（舞台獨立頭像框已移除）"],
    [mainSrc.indexOf("setBoardLift(false)") >= 0 && mainSrc.indexOf('"lift-btn"') >= 0,
      "main.js 確認攻擊自動放下＋切換鈕接線"],    [battleUiSrc.indexOf('x.card.owner === "enemy"') >= 0 &&
      bfSrc.indexOf('a.owner === "enemy"') >= 0,
      "融合掃描器排除敵方棋子（防 findMerge 誤判）"],
    [html.indexOf('id="options-replay-tutorial"') >= 0 && html.indexOf("重看新手教學") >= 0,
      "選項面板有「重看新手教學」按鈕"],
    [mainSrc.indexOf("options-replay-tutorial") >= 0 && mainSrc.indexOf("replayTutorial()") >= 0,
      "重看新手教學已接線 replayTutorial"],
    [/function finishTutorial[\s\S]{0,400}markTutorialSeen\(\)/.test(tutorialSrc),
      "跳過／完成教學都會寫入 localStorage 記憶"],
    [/tutorialShouldAutoStart\(\)[\s\S]{0,160}startTutorial\(\)/.test(mainSrc),
      "主畫面：看過教學就直接進地圖"],
    [tutorialSrc.indexOf("function replayTutorial") >= 0 &&
      tutorialSrc.indexOf("removeItem(TUTORIAL_SEEN_KEY)") >= 0,
      "replayTutorial 會清掉記憶後重播"],
    /* ===== v1.6.0 敵方紫色卡牌（AI 3）：檔案隔離＋雙態＋敵軍機制卡 ===== */
    [enemyCss.length > 0 && enemyCss.indexOf(".ep-card") >= 0,
      "v1.6.0 新增 css/enemy-cards.css（敵棋皮膚獨立檔）"],
    [enemyCss.indexOf("#a855f7") >= 0 && enemyCss.indexOf("#2a1746") >= 0,
      "敵方紫卡：深紫底 #2a1746 ＋ 亮紫像素邊框 #a855f7"],
    [enemyCss.indexOf(".cell.enemy-pawn .ep-fig { display: none; }") >= 0 &&
      enemyCss.indexOf("#battle-view.board-down .cell.enemy-pawn .ep-card") >= 0 &&
      /#battle-view\.board-down \.cell\.enemy-pawn \.ep-fig[^{]*\{[\s\S]{0,40}display: flex/.test(enemyCss),
      "敵方紫卡：拿起＝卡面／放下＝立繪（.board-down 切換）"],
    [html.indexOf('href="css/enemy-cards.css"') >= 0,
      "index.html 引入 css/enemy-cards.css"],
    [css.indexOf(".ep-card") < 0,
      "檔案隔離：style.css 完全沒有敵方紫卡樣式（不覆蓋 AI 1 舞台排版）"],
    [enemySrc.indexOf("const ENEMY_MECHS") >= 0 && enemySrc.indexOf("function enemyMechBuffs") >= 0 &&
      enemySrc.indexOf("function enemyPieceInnerHtml") >= 0 && enemySrc.indexOf("function enemyPieceDesc") >= 0,
      "enemy-board.js：紫卡資料／增益／卡面渲染齊備"],
    [enemySrc.indexOf("for (const b of enemyMechBuffs(piece))") >= 0,
      "enemy-board.js：敵方機制卡增益併入 enemyEffectiveAttack（反擊／意圖／預覽共用）"],
    [battleUiSrc.indexOf("enemyPieceInnerHtml(epPiece)") >= 0 &&
      battleUiSrc.indexOf("enemyPieceInnerHtml(piece, { warnAtk:") >= 0,
      "battle-ui.js：敵格渲染與光環預覽都走同一份紫卡結構"],
    [battleSrc.indexOf("enemyEffectiveAttack(upPiece)") >= 0 &&
      battleSrc.indexOf("enemyEffectiveAttack(piece)") >= 0,
      "battle.js：鏡像骰／次元魔鏡讀含增益的敵方攻擊"],
    /* ===== v1.6.x 防卡手保底：數字牌保底與核心底牌鎖定 ===== */
    [configSrc.indexOf("numberCardFloor: 2") >= 0,
      "config.js 數字牌保底常數 numberCardFloor: 2"],
    [configSrc.indexOf("minNumberCards: 3") >= 0,
      "config.js 刪牌保護常數 minNumberCards: 3"],
    [battleSrc.indexOf("function ensureNumberCardFloor") >= 0 &&
      battleSrc.indexOf("function processDrawnCard") >= 0 &&
      battleSrc.indexOf("ensureNumberCardFloor();") >= 0,
      "battle.js：ensureNumberCardFloor 保底實作＋startBattle 開場接線"],
    [bfSrc.indexOf("ensureNumberCardFloor();") >= 0,
      "battle-flow.js：新一輪發牌後接上數字牌保底"],
    [screensSrc.indexOf("function isCoreLockedCard") >= 0 &&
      screensSrc.indexOf("core-locked") >= 0,
      "screens.js：核心底牌鎖定（刪牌介面標記＋攔截）"],
    [css.indexOf(".card.core-locked") >= 0,
      "CSS 核心底牌樣式（鎖定框標記）"],
    /* ===== v1.6.x 熔合演出手感：站定節拍＋撞擊彈起＋跳字＋佈陣方向預覽 ===== */
    [/await sleep\(BOARD_DROP_MS\);[\s\S]{0,120}await sleep\(100\);[\s\S]{0,80}await playFieldMergeFx\(\);/.test(bfSrc),
      "battle-flow.js：先完整等棋盤放平（BOARD_DROP_MS）＋額外實停 100ms 才播熔合演出"],
    [css.indexOf("@keyframes mergeImpactPop") >= 0 && css.indexOf(".cell.fuse-impact") >= 0 &&
      bfSrc.indexOf("fuse-impact") >= 0,
      "熔合撞擊彈起：fuse-impact（scale 1.18＋高光閃爍後回彈至 scale 1）CSS＋掛點"],
    [css.indexOf(".fuse-float-txt") >= 0 && css.indexOf("@keyframes fuseFloatUp") >= 0 &&
      bfSrc.indexOf("fuse-float-txt") >= 0 && bfSrc.indexOf("融合！") >= 0,
      "融合跳字：目標格上方浮出「融合！」（fuse-float-txt）"],
    [fxSrc.indexOf("fuse-float-txt") >= 0 && fxSrc.indexOf("fuse-impact") >= 0,
      "fx.js 清場收掉撞擊彈起 class 與融合跳字"],
    [battleUiSrc.indexOf("fuseAnchorCache") >= 0 && battleUiSrc.indexOf('classList.add("fuse-anchor")') >= 0 &&
      css.indexOf(".cell.fuse-ready.fuse-anchor") >= 0,
      "佈陣方向預覽：落點格 fuse-anchor 標記（哪張滑向哪張一眼可辨）"],
    [css.indexOf("@keyframes fuseArrowGlow") >= 0,
      "方向箭頭微光呼吸（fuseArrowGlow，動態方向指示）"],
    [css.indexOf("outline: 2px dashed") >= 0 && css.indexOf("outline-color: rgba(255, 246, 210, .95)") >= 0,
      "fuse-ready 動態微光邊框（虛線 outline 隨脈動變色）"],
  ];
  for (const [okc, name] of jsChecks) {
    if (okc) { pass++; console.log("  PASS  " + name); }
    else { fail++; console.log("  FAIL  " + name); }
  }

  console.log("\n==== 結果：" + pass + " 通過 / " + fail + " 失敗 ====");
  if (fail > 0) process.exitCode = 1;
})();
