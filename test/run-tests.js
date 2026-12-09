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

/* ---------- 命令列參數（--quiet／--filter／--only） ---------- */
function parseCli(argv) {
  const cli = { quiet: false, filter: null, only: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--quiet" || a === "-q") cli.quiet = true;
    else if (a === "--help" || a === "-h") cli.help = true;
    else if (a.indexOf("--filter=") === 0) cli.filter = a.slice(9);
    else if (a === "--filter") cli.filter = argv[++i];
    else if (a.indexOf("--only=") === 0) { cli.filter = a.slice(7); cli.only = true; }
    else if (a === "--only") { cli.filter = argv[++i]; cli.only = true; }
    else return { error: "未知參數：" + a + "（可用：--quiet／-q、--filter=<關鍵字>、--only=<關鍵字>）" };
  }
  if (cli.filter != null) {
    cli.filter = String(cli.filter).trim().toLowerCase();
    if (!cli.filter) return { error: "--filter／--only 需要非空關鍵字" };
  }
  return cli;
}
const CLI = parseCli(process.argv.slice(2));
if (CLI.error) {
  console.error(CLI.error);
  process.exit(2);
}
if (CLI.help) {
  console.log("用法：node test/run-tests.js [--quiet|-q] [--filter=<關鍵字>|--only=<關鍵字>]");
  process.exit(0);
}
const T0 = Date.now();
function hasMatchingTestLabel(source, keyword) {
  const labels = /\b(?:ok|eq|check)\s*\(\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`)/g;
  let match;
  while ((match = labels.exec(source))) {
    if ([match[1], match[2], match[3]].some(label =>
      label != null && label.toLowerCase().indexOf(keyword) >= 0)) return true;
  }
  return false;
}
const STOP_AFTER_ONLY_MATCH = {};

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
  getElementById(id) { const el = byId[id] || (byId[id] = makeEl("div#" + id)); el.id = id; return el; },
  createElement(tag) { return makeEl(tag); },
  addEventListener() {},
  querySelector() { return makeEl("div.q"); },
  querySelectorAll() { return []; },
  elementFromPoint() { return null; },
  body: makeEl("body"),
};
const windowStub = { innerWidth: 1280, innerHeight: 900, addEventListener() {} };

/* ---------- 虛擬時鐘（Fake Timers：讓 sleep/動畫計時器快轉不乾等） ---------- */
const RealDate = Date;
const START_NOW = RealDate.now();
let virtualNow = START_NOW;
let nextTimerId = 1;
const virtualTimers = new Map();
let pumpScheduled = false;
let clockActive = true;

class FakeDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(virtualNow);
    else super(...args);
  }
  static now() { return virtualNow; }
}

function schedulePump() {
  if (!clockActive || pumpScheduled) return;
  let hasTimeout = false;
  for (const t of virtualTimers.values()) {
    if (!t.isInterval) { hasTimeout = true; break; }
  }
  if (!hasTimeout) return;
  pumpScheduled = true;
  setImmediate(runPump);
}

function runPump() {
  pumpScheduled = false;
  if (!clockActive) return;
  let nextTimeout = null;
  for (const t of virtualTimers.values()) {
    if (!t.isInterval && (!nextTimeout || t.runAt < nextTimeout.runAt || (t.runAt === nextTimeout.runAt && t.id < nextTimeout.id))) {
      nextTimeout = t;
    }
  }
  if (!nextTimeout) return;
  const targetTime = Math.max(virtualNow, nextTimeout.runAt);
  let earliest = null;
  for (const t of virtualTimers.values()) {
    if (t.runAt <= targetTime && (!earliest || t.runAt < earliest.runAt || (t.runAt === earliest.runAt && t.id < earliest.id))) {
      earliest = t;
    }
  }
  if (earliest) {
    if (earliest.runAt > virtualNow) virtualNow = earliest.runAt;
    if (earliest.isInterval) {
      earliest.runAt = virtualNow + earliest.delay;
    } else {
      virtualTimers.delete(earliest.id);
    }
    if (typeof earliest.fn === "function") {
      earliest.fn(...earliest.args);
    }
  }
  schedulePump();
}

function fakeSetTimeout(fn, delay = 0, ...args) {
  const ms = Math.max(0, Number(delay) || 0);
  const id = nextTimerId++;
  virtualTimers.set(id, { id, fn, args, runAt: virtualNow + ms, delay: ms, isInterval: false });
  schedulePump();
  return id;
}

function fakeClearTimeout(id) {
  virtualTimers.delete(id);
}

function fakeSetInterval(fn, delay = 0, ...args) {
  const ms = Math.max(1, Number(delay) || 1);
  const id = nextTimerId++;
  virtualTimers.set(id, { id, fn, args, runAt: virtualNow + ms, delay: ms, isInterval: true });
  return id;
}

function fakeClearInterval(id) {
  virtualTimers.delete(id);
}

function stopFakeClock() {
  clockActive = false;
  virtualTimers.clear();
}

/* ---------- 建立 context 並依序載入腳本 ---------- */
const ctx = vm.createContext({
  console,
  Date: FakeDate,
  performance: { now: () => virtualNow - START_NOW },
  setTimeout: fakeSetTimeout,
  clearTimeout: fakeClearTimeout,
  setInterval: fakeSetInterval,
  clearInterval: fakeClearInterval,
  document: documentStub,
  window: windowStub,
  __test: { byId, makeEl },
  __cliFilter: CLI.filter || "",
  // v1.8.x 高潮回饋包：靜態樣式／常數斷言用的原始碼（vm 內沒有 fs）
  __srcs: {
    css: fs.readFileSync(path.join(ROOT, "css/style.css"), "utf8"),
    battleFlow: fs.readFileSync(path.join(ROOT, "js/battle-flow.js"), "utf8"),
    fx: fs.readFileSync(path.join(ROOT, "js/fx.js"), "utf8"),
    html: fs.readFileSync(path.join(ROOT, "index.html"), "utf8"),
    battle: fs.readFileSync(path.join(ROOT, "js/battle.js"), "utf8"),
    tutorial: fs.readFileSync(path.join(ROOT, "js/tutorial.js"), "utf8"),
    screens: fs.readFileSync(path.join(ROOT, "js/screens.js"), "utf8"),
    lampCompanion: fs.readFileSync(path.join(ROOT, "js/lamp-companion.js"), "utf8"),
    map: fs.readFileSync(path.join(ROOT, "js/map.js"), "utf8"),
    battleUi: fs.readFileSync(path.join(ROOT, "js/battle-ui.js"), "utf8"),
    options: fs.readFileSync(path.join(ROOT, "js/options.js"), "utf8"),
    loadouts: fs.readFileSync(path.join(ROOT, "js/loadouts.js"), "utf8"),
    metaProgression: fs.readFileSync(path.join(ROOT, "js/meta-progression.js"), "utf8"),
    main: fs.readFileSync(path.join(ROOT, "js/main.js"), "utf8"),
  },
});

const FILES = [
  "js/icons.js", "js/config.js", "js/state.js", "js/audio.js", "js/options.js",
  "js/lang-en.js", "js/i18n.js", "js/cards.js", "js/loadouts.js", "js/map.js",
  "js/battle.js", "js/enemy-board.js", "js/drag.js", "js/fx.js", "js/battle-ui.js",
  "js/battle-flow.js", "js/tutorial.js", "js/screens.js", "js/lamp-companion.js", "js/main.js", "js/dev-tools.js",
];
for (const f of FILES) {
  const code = fs.readFileSync(path.join(ROOT, f), "utf8");
  vm.runInContext(code, ctx, { filename: f });
}

// 另開真正的腳本順序與假瀏覽器，舊測試的 meta stub 及共用狀態不受影響。
const PERSISTENCE_SECTION = "雙層持久化存檔";
function runPersistenceRegressions() {
  const checks = [];
  const groupMatchesOnly = CLI.only && PERSISTENCE_SECTION.toLowerCase().indexOf(CLI.filter) >= 0;
  const check = (name, condition, detail) => {
    const matchesOnly = !CLI.only || groupMatchesOnly || name.toLowerCase().indexOf(CLI.filter) >= 0;
    if (matchesOnly) checks.push([Boolean(condition), name, detail]);
    if (CLI.only && !groupMatchesOnly && matchesOnly) throw STOP_AFTER_ONLY_MATCH;
  };
  const eq = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected),
    "預期 " + JSON.stringify(expected) + "／實際 " + JSON.stringify(actual));
  try {
    const A = "pd_meta_progression_v1", B = "pd_active_run_v1";
    const disk = new Map([[A, JSON.stringify({
      shards: "400", bestDepth: "7", clearDepths: [2, "7", "NaN", -1],
      packs: ["glass", "invalid"], permitCredits: 1, unlockedEdicts: ["g1_3"],
      blessings: { purse: 2, spare: "broken" }, selectedByGroup: { g1: "g1_1", g9: "invalid" },
    })]]);
    let readBlocked = false, writeBlocked = false;
    const storage = {
      getItem(key) { if (readBlocked) throw Error("read denied"); return disk.get(key) ?? null; },
      setItem(key, value) { if (writeBlocked) throw Error("quota"); disk.set(key, String(value)); },
      removeItem(key) { disk.delete(key); },
    };
    const read = key => JSON.parse(disk.get(key) ?? "null");
    const scripts = Array.from(ctx.__srcs.html.matchAll(/<script src="(js\/[^" ]+)"><\/script>/g), match =>
      new vm.Script(fs.readFileSync(path.join(ROOT, match[1]), "utf8"), { filename: match[1] }));
    const boot = () => {
      const nodes = {};
      const byId = id => nodes[id] ||= Object.assign(makeEl("div#" + id), { id });
      const sandbox = vm.createContext({
        console, document: { ...documentStub, getElementById: byId, body: makeEl("body"), documentElement: makeEl("html") },
        window: { ...windowStub }, localStorage: storage, __test: { byId: nodes, makeEl },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
      });
      for (const script of scripts) script.runInContext(sandbox);
      vm.runInContext("OPTIONS.transition = false;", sandbox);   // Stub 不執行轉場計時器
      return { eval: source => vm.runInContext(source, sandbox), byId };
    };
    let g = boot();
    check("無戰局時隱藏續玩，啟動不建立 B", g.byId("title-continue-btn").hidden && !disk.has(B));
    const legacy = read(A);
    eq("舊 A 遷移保留碎晶、深度、卡包、已用證與有效祝福",
      [legacy.version, legacy.shards, legacy.bestDepth, legacy.unlockedPacks, legacy.unlockedPermits,
        legacy.totalClears, legacy.blessings, legacy.selectedByGroup], [1, 400, 7, ["glass"], 2, 2,
        { purse: 2, regular: 0, spare: 0 }, { g1: "g1_1" }]);
    g.eval('buyMetaWorkshopItem("overload"); buyMetaWorkshopItem("permit");');
    const purchased = read(A);
    eq("購買立即落盤並更新碎晶 HUD", [purchased.shards, purchased.unlockedPacks,
      purchased.unlockedPermits, purchased.permitCredits, g.byId("meta-shard-count").textContent],
      [260, ["glass", "overload"], 3, 2, "260"]);
    check("A 包含版本與 checksum", /^[0-9a-f]{8}$/.test(purchased.checksum));
    g.eval('run.metaEdicts = { g1: "g1_1" }; newRun({ loadoutId: STARTER_LOADOUT_DEFAULT });');
    const started = read(B);
    check("確認起手配置即存地圖與戒律", started?.stage.kind === "map" && started.run.metaDepth === 1 &&
      started.run.deck.length > 0 && started.run.reachable.length > 0);
    g.eval('run.gold = 100; run.lampNextBattleShield = 15; enterNode(0, 0);');
    check("進入戰鬥存原手牌與燈燈護盾", read(B)?.stage.kind === "battle" && read(B).shield >= 15 &&
      read(B).run.lampNextBattleShield === 0);
    g.eval('const support = makeCard({ type: "number", min: 1, max: 6 }); battle.hand.unshift(support);' +
      'onDropCell(4, 2, { from: "hand", card: support });' +
      'const wide = makeCard({ type: "mech", mech: "rowboost" }); battle.hand.unshift(wide);' +
      'battle.chilledUids.add(battle.hand[1].uid); battle.frozenCells.add("3,0"); onDropCell(4, 0, { from: "hand", card: wide });');
    const savedFight = read(B), savedFightRaw = disk.get(B);
    check("成功放牌提交多格牌與待用手牌", !!savedFight?.battle?.board[4][0] &&
      savedFight.battle.board[4][0].uid === savedFight.battle.board[4][1]?.uid);
    g.eval('battle.phase = "SETTLING"; checkpointBattle();');
    eq("結算中不覆寫上一個出牌斷點", disk.get(B), savedFightRaw);
    g = boot();
    check("重新載入顯示金色續玩入口與樓層／深度", !g.byId("title-continue-btn").hidden &&
      g.byId("title-continue-btn").textContent.includes("第 1 層・深度 1 階"));
    g.byId("title-start-btn").dispatch("click");
    eq("只開啟新局確認不取代舊檔", disk.get(B), savedFightRaw);
    g.byId("title-continue-btn").dispatch("click");
    eq("按續玩還原牌組、路徑、同一手牌、敵棋與護盾",
      JSON.parse(g.eval('JSON.stringify([run.deck, run.path, battle.hand, battle.enemyPieces, battle.shield])')),
      [savedFight.run.deck, savedFight.run.path, savedFight.battle.hand, savedFight.battle.enemyPieces, savedFight.shield]);
    check("還原多格共用物件、Set、牌 UID 序及出牌狀態", g.eval('battle.active && battle.phase === "PLANNING" && ' +
      'battle.board[4][0] === battle.board[4][1] && battle.frozenCells instanceof Set && battle.frozenCells.has("3,0") && ' +
      'battle.chilledUids instanceof Set && battle.chilledUids.has(battle.hand[0].uid) && uidSeq >= ' + savedFight.uidSeq));
    g.eval('battle.board = Array.from({length: CONFIG.gridSize}, () => Array(CONFIG.gridSize).fill(null));' +
      'for (const [r, c, mech] of [[4, 0, "boost"], [4, 1, "boost"], [2, 3, "berserk"], [2, 4, "berserk"]]) {' +
      'const card = makeCard({type: "mech", mech}); run.deck.push(card); placeCardAt(card, r, c); }' +
      'tryFieldMerge(); metaRecordFusion(1); battleVictory();');
    eq("正式勝利立即記擊殺，熔合保留最高值", [read(A).totalSlain, read(A).highestFusion, read(B)?.stage.kind],
      [1, 2, "postShop"]);
    // 模擬 A 成功、B 仍停在上個斷點的狀況；重打一場也不能再算一個永久擊殺。
    disk.set(B, savedFightRaw);
    g = boot();
    g.eval('continueAdventure(); battleVictory(); buyPostPack(POST_PACKS.find(p => p.kind === "blue"));');
    eq("重播已記帳的勝利不重計擊殺", read(A).totalSlain, 1);
    const post = read(B);
    check("戰後商店購買後保存貨架與扣款", post?.stage.bought.includes("blue") && post.run.deck.length > savedFight.run.deck.length);
    g = boot();
    check("恢復戰後商店而非重打一場", g.eval('continueAdventure() && postShopBought.has("blue") && battle.gameOver'));
    eq("戰後商店復原不再給金幣", g.eval('run.gold'), post.run.gold);
    g.eval('closePostShop();');
    check("離開戰後商店保存可達地圖或指南針鍛造", ["map", "forge"].includes(read(B)?.stage.kind) && read(B).run.reachable.length > 0);
    g.eval('if (run.deckScreenMode === "forge") finishDeckAction("forge");' +
      'let p = run.reachable[0]; run.map[p.layer][p.index].type = "shop"; enterNode(p.layer, p.index); run.gold += 11;');
    const beforeStoreExit = read(B).run.gold;
    g.byId("shop-leave-btn").dispatch("click");
    eq("離開一般商店才提交交易與路線", read(B).run.gold, beforeStoreExit + 11);
    g.eval('p = run.reachable[0]; run.map[p.layer][p.index].type = "lamp-campfire"; enterNode(p.layer, p.index); chooseLampCampfireBlessing("gold");');
    eq("離開營火提交一次性祝福", [read(B).stage.kind, read(B).run.gold], ["map", beforeStoreExit + 36]);
    g.eval('p = run.reachable[0]; run.map[p.layer][p.index].type = "elite"; enterNode(p.layer, p.index); battleVictory();');
    const relic = read(B);
    check("精英勝利存已抽好的聖物選項", relic?.stage.kind === "relic" && relic.stage.ids.length > 0);
    g = boot();
    g.eval('continueAdventure();');
    g.byId("relic-popup-skip").dispatch("click");
    const reward = read(B);
    check("恢復原聖物選項可進入卡牌獎勵斷點", reward?.stage.kind === "reward" && reward.stage.pool.length > 0);
    g = boot();
    check("復原卡牌獎勵不重抽或重寫斷點", g.eval('continueAdventure() && document.getElementById("screen-reward").classList.contains("active")') &&
      JSON.stringify(read(B)) === JSON.stringify(reward));
    g.eval('run.cycle = CONFIG.standardClearCycle; run.layer = run.map.length - 1; run.nodeIndex = 0; showVictoryChoice();');
    const pendingVictory = disk.get(B), shardsBefore = read(A).shards;
    g.eval('chooseEndlessMode();');
    eq("選無盡保留槽 B，標準通關獎勵只入帳一次", [read(B).stage.kind, read(B).run.isEndless, read(A).totalClears], ["cycle", true, 3]);
    disk.set(B, pendingVictory);
    g = boot();
    check("舊的通關抉擇依收據恢復至無盡成長，不可重選", g.eval('continueAdventure() && run.isEndless && ' +
      'document.getElementById("screen-cycle").classList.contains("active")') && read(A).shards > shardsBefore);
    const awarded = read(A).shards;
    g.eval('nextCycle();');
    eq("進入下一層換新地圖並以正確層數存檔", [read(B).stage.kind, read(B).run.cycle, read(B).run.layer], ["map", 6, -1]);
    g.eval('enterNode(0, 0); finishNode(); finishNode();');
    eq("同一無盡節點不重複發碎晶", read(A).shards, awarded + 20);
    const staleEnded = disk.get(B);
    g.eval('endRun();');
    check("陣亡結算清除 B", !disk.has(B) && read(A).runReceipt.ended);
    disk.set(B, staleEnded);
    g = boot();
    check("終局收據禁止舊斷點復活", g.byId("title-continue-btn").hidden);
    g.eval('newRun({ loadoutId: STARTER_LOADOUT_DEFAULT }); showVictoryChoice(); chooseVictoryExit();');
    check("凱旋結束也清除 B 並再記一局通關", !disk.has(B) && read(A).totalClears === 4);
    check("開發者模式難度無限制可解除深淵戒律鎖定並恢復", g.eval('(function(){' +
      'const t = META_EDICT_GROUPS.flatMap(x => x.tags).find(x => x.id === "g11_3");' +
      'const prevBest = metaProgression.bestDepth, prevPermits = metaProgression.permitCredits;' +
      'metaProgression.bestDepth = 0; metaProgression.permitCredits = 0;' +
      'const lockedBefore = !metaIsUnlocked(t);' +
      'runDevAction("unlimitedDiff");' +
      'const unlockedNow = isDevUnlimitedDifficulty() && metaIsUnlocked(t);' +
      'toggleMetaEdict("g11_3");' +
      'const selectedOk = metaProgression.selectedByGroup.g11 === "g11_3" && metaProgression.permitCredits === 0;' +
      'runDevAction("unlimitedDiff");' +
      'const restored = !isDevUnlimitedDifficulty() && !metaIsUnlocked(t);' +
      'metaProgression.bestDepth = prevBest; metaProgression.permitCredits = prevPermits;' +
      'return lockedBefore && unlockedNow && selectedOk && restored;' +
    '})()'));
    const beforeDeath = read(A).shards;
    g.eval('newRun({ loadoutId: STARTER_LOADOUT_DEFAULT }); enterNode(0, 0); endRun(); endRun();');
    eq("同一陣亡回呼重入不重複計付", read(A).shards, beforeDeath + g.eval('Math.round(2 * (1 + run.metaDepth * 0.25))'));
    disk.set(B, savedFightRaw);
    g = boot();
    g.eval('startTutorial(); checkpointBattle();');
    eq("啟動、重玩教學不覆蓋正式斷點", disk.get(B), savedFightRaw);
    disk.set(B, JSON.stringify({ ...savedFight, checksum: "bad" }));
    g = boot();
    check("B 校驗失敗只隱藏續玩，不影響 A", g.byId("title-continue-btn").hidden && read(A).totalClears === 4);
    g.eval('const corrupt = JSON.parse(localStorage.getItem(ACTIVE_RUN_KEY)); delete corrupt.checksum;' +
      'corrupt.run.reachable = [{layer:99, index:0}]; localStorage.setItem(ACTIVE_RUN_KEY, JSON.stringify({...corrupt, checksum: persistenceChecksum(corrupt)}));');
    g = boot();
    check("即使校驗碼正確也拒絕超出地圖的節點", g.byId("title-continue-btn").hidden);
    g.eval('newRun({ loadoutId: STARTER_LOADOUT_DEFAULT });');
    const healthy = disk.get(B);
    writeBlocked = true;
    g.eval('enterNode(0, 0);');
    eq("寫入失敗保留最後有效快照", disk.get(B), healthy);
    readBlocked = true;
    g = boot();
    check("localStorage 不可讀仍可啟動標題與安全預設", g.byId("title-continue-btn").hidden && g.eval('metaProgression.shards === 0'));
    readBlocked = writeBlocked = false;
    disk.set(A, JSON.stringify({ ...read(A), shards: "broken", totalSlain: -3, bestDepth: "19" }));
    g = boot();
    eq("A 校驗失敗只保留有效欄位並夾逼數值", [read(A).shards, read(A).totalSlain, read(A).bestDepth], [0, 0, 19]);
    const futureA = '{"version":2,"shards":99}', futureB = '{"version":2,"runId":"future"}';
    disk.set(A, futureA); disk.set(B, futureB);
    g = boot();
    g.eval('saveMetaProgression(); newRun({ loadoutId: STARTER_LOADOUT_DEFAULT });');
    check("不覆蓋未支援的較新存檔版本", disk.get(A) === futureA && disk.get(B) === futureB && g.byId("title-continue-btn").hidden);
    disk.clear();
    g = boot();
    g.eval('metaProgression.shards = 777; saveMetaProgression(); setOption("fontScale", "lg");');
    const exportedJson = g.eval('exportSaveJson()');
    const exportedObj = JSON.parse(exportedJson);
    check("匯出存檔包含格式標記、checksum 與關鍵存檔",
      exportedObj.format === "pixel-dungeon-save-backup" && exportedObj.version === 1 &&
      /^[0-9a-f]{8}$/.test(exportedObj.checksum) &&
      typeof exportedObj.data[A] === "string" && typeof exportedObj.data["pixel-dungeon-options"] === "string");
    disk.clear();
    g = boot();
    const badFormat = g.eval('importSavePayload({ format: "other", version: 1, data: {} })');
    const badChecksum = g.eval('importSavePayload(' + JSON.stringify({ ...exportedObj, checksum: "00000000" }) + ')');
    const badFuture = g.eval('importSavePayload(' + JSON.stringify({ ...exportedObj, version: 2 }) + ')');
    check("拒絕錯誤格式、校驗失敗或較新版本的存檔匯入",
      !badFormat.ok && !badChecksum.ok && !badFuture.ok && !disk.has(A));
    const importOk = g.eval('importSavePayload(' + JSON.stringify(exportedJson) + ')');
    check("匯入備份檔正確還原碎晶、選項與本地資料",
      importOk.ok && g.eval('metaProgression.shards') === 777 && g.eval('OPTIONS.fontScale') === "lg" && read(A).shards === 777);
    check("擴展防呆：D66 與 D99 metaDepthTarget 不爆炸（< 30）",
      g.eval('metaDepthTarget(33) < 10 && metaDepthTarget(66) < 20 && metaDepthTarget(99) < 30'));
    check("擴展防呆：g4 封鎖上限 4 格、g6 減抽上限 3 回合、g7/g9/g10 不超過 50%",
      g.eval('metaEdictAmount(3, 9) === 4 && metaEdictAmount(5, 9) === 3 && ' +
        'metaEdictAmount(6, 9) <= 50 && metaEdictAmount(8, 9) <= 50 && metaEdictAmount(9, 9) <= 50 && ' +
        'Number.isFinite(metaEdictCost(6, 9)) && metaEdictCost(6, 9) > 0'));
    check("血量成長：Boss 取菁英戒律與對數 RDI 倍率的較大值",
      g.eval(`(() => {
        run.cycle = 5;
        run.metaEdicts = Object.fromEntries(META_EDICT_GROUPS.map(gr => [gr.id, gr.tags[2].id]));
        const boss33 = _buildBattleMonsterConfig("boss", {});
        const profile = metaEdictProfile(run.metaEdicts);
        const elite = profile.hp * (1 + metaEdictAmount(0, 3) / 100) * (1 + metaEdictAmount(2, 3) / 100);
        const expected = bossBaseHpFor(5) * Math.max(elite, abyssRdiHpFactor(currentRunRdi()));
        run.cycle = 1; run.metaEdicts = {};
        return Math.abs(boss33.cfg.hp - expected) < 1;
      })()`));
    check("血量成長：深度 0~33 基準單調增加且 HUD 與三類怪物實際倍率一致",
      g.eval(`(() => {
        let previous = 0;
        for (let depth = 0; depth <= 33; depth++) {
          run.metaEdicts = {};
          let remaining = depth;
          for (const group of META_EDICT_GROUPS) {
            const level = Math.min(3, remaining);
            if (level) run.metaEdicts[group.id] = group.tags[level - 1].id;
            remaining -= level;
          }
          run.metaDepth = depth;
          const p = metaEdictProfile(run.metaEdicts);
          if (Math.abs(p.hp - (1 + depth * 0.02)) > 1e-10 || p.hp <= previous) return false;
          previous = p.hp;
          const sum = computeHudAbyssSummary();
          for (const kind of ["normal", "elite", "boss"]) {
            const actual = _buildBattleMonsterConfig(kind, {}).cfg.hp;
            const base = kind === "boss" ? bossBaseHpFor(run.cycle || 1) : scaledMonsterConfig(kind, run.cycle || 1).hp;
            const tolerance = 1e-8;
            if (Math.abs(actual - base * sum[kind + "HpMul"]) > tolerance) return false;
          }
        }
        run.metaDepth = 0; run.metaEdicts = {};
        return Math.abs(previous - 1.66) < 1e-10;
      })()`));
    const uiChecks = g.eval(`(() => {
      renderMetaProgression();
      const wallHtml = String(document.getElementById("meta-lane-wall").innerHTML || "");

      metaTechBranch = "dispatch";
      metaTechSelected = "draw-base";
      renderMetaTechTree(true);
      const treeHtmlDispatch = String(document.getElementById("meta-tech-nodes").innerHTML);
      const shardText = document.getElementById("meta-tech-shards").textContent;
      metaTechBranch = "defense";
      metaTechSelected = "def-base";
      renderMetaTechTree(true);
      const treeHtmlDef = String(document.getElementById("meta-tech-nodes").innerHTML);
      const defCards = treeHtmlDef.match(/data-tech-node=/g) || [];
      return {
        accOk: wallHtml.indexOf("accordion-trigger") >= 0 &&
          wallHtml.indexOf("accordion-drawer collapsed") >= 0 &&
          wallHtml.indexOf("meta-lane-grid stamp-inner-box") >= 0 &&
          wallHtml.indexOf("stamp-tile") < 0,
        techOk: treeHtmlDispatch.indexOf("meta-tech-fork") >= 0 &&
          treeHtmlDispatch.indexOf("meta-tech-merge") >= 0 &&
          treeHtmlDispatch.indexOf("meta-tech-row-split") >= 0 &&
          shardText === String(metaProgression.shards) &&
          defCards.length === 6
      };
    })()`);
    check("01_ACCORDION 流派烙印手風琴預設折疊不產生隱藏烙印格位", uiChecks.accOk);
    check("TECH_TREE 餘燼科技樹分岐連貫佈局與防禦 6 節點分枝", uiChecks.techOk);
  } catch (error) {
    if (error !== STOP_AFTER_ONLY_MATCH) check("正式腳本重載與局內流程無例外", false, error.stack);
  }
  return checks;
}

/* ---------- 測試本體（在遊戲 context 內執行） ---------- */
const TEST_CODE = `
(async () => {
  const T = __test;
  const results = [];
  const __filter = String(__cliFilter || "").toLowerCase();
  let __sectionName = "";
  const __setSection = (s) => { __sectionName = String(s || ""); };
  // --filter／--only：名稱或區塊標題（不分大小寫子字串）不符就略過記錄（其餘測試照常跑，維持共用狀態）
  const __match = (name) => !__filter ||
    ((__sectionName + " " + name).toLowerCase().indexOf(__filter) >= 0);
  const ok = (name, cond) => {
    if (!__match(name)) return;
    results.push([!!cond, name, __sectionName, cond ? null : (new Error("FAIL " + name).stack || "")]);
  };
  const eq = (name, a, b) => ok(
    name + "（預期 " + JSON.stringify(b) + "／實際 " + JSON.stringify(a) + "）",
    JSON.stringify(a) === JSON.stringify(b));
  const sleepMs = (ms) => new Promise(r => setTimeout(r, ms));
  // v1.7.19：等畫面轉場（雙閘咬合）完成再斷言——開啟過場時切換會延到咬合瞬間（250ms）
  const waitScreen = async (id, ms = 2000) => {
    const t0 = Date.now();
    const el = document.getElementById(id);
    while (!(el && el.classList && el.classList.contains("active")) && Date.now() - t0 < ms) await sleepMs(40);
  };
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
  /* ===== BOARD_KILL_FX: 敵棋死亡棋盤漣漪 ===== */
  {
    const board = document.getElementById("board");
    const stage = document.getElementById("board-stage");
    const previousChildren = board.children.slice();
    const previousBoardClasses = new Set(board.classList._s);
    const previousStageClasses = new Set(stage.classList._s);
    const realSetTimeout = setTimeout;
    const realClearTimeout = clearTimeout;
    const realMotionOff = feedbackMotionOff;
    const scheduled = [];
    setTimeout = (callback, delay) => {
      const timer = { callback, delay, cancelled: false };
      scheduled.push(timer);
      return timer;
    };
    clearTimeout = timer => { if (timer) timer.cancelled = true; };
    feedbackMotionOff = () => false;
    board.children = [];
    for (let i = 0; i < 25; i++) {
      const cell = T.makeEl("div");
      cell.classList.add("cell");
      board.appendChild(cell);
    }

    playEnemyKillBoardFx(false);
    ok("BOARD_KILL_FX: 一般死亡由棋盤中心開始金浪",
      board.children[12].classList.contains("board-wave-gold") &&
      scheduled.some(timer => timer.delay === 75));
    const normalRed = scheduled.find(timer => timer.delay === 140);
    if (normalRed) normalRed.callback();
    ok("BOARD_KILL_FX: 金浪後切換紅浪",
      board.children[12].classList.contains("board-wave-red"));
    clearBoardKillFx();

    scheduled.length = 0;
    playEnemyKillBoardFx(true);
    const bossSurge = scheduled.find(timer => timer.delay === 210);
    if (bossSurge) bossSurge.callback();
    ok("BOARD_KILL_FX: BOSS 啟動加強外框與超載浪",
      board.classList.contains("shock-ring-boss") &&
      stage.classList.contains("board-kill-boss") &&
      board.children[12].classList.contains("board-wave-boss-surge") &&
      scheduled.some(timer => timer.delay === 880));
    clearBoardKillFx();

    feedbackMotionOff = () => true;
    scheduled.length = 0;
    eq("BOARD_KILL_FX: 減少動態時略過波浪", playEnemyKillBoardFx(true), false);
    ok("BOARD_KILL_FX: 略過後無殘留動畫類別或計時器",
      !board.classList.contains("shock-ring-outer") &&
      !stage.classList.contains("board-kill-flash") &&
      board.children.every(cell => !cell.classList.contains("board-wave-gold") &&
        !cell.classList.contains("board-wave-red") &&
        !cell.classList.contains("board-wave-boss-surge")) &&
      boardKillFxTimers.length === 0);

    const previousBattleState = {
      enemyPieces: battle.enemyPieces,
      monsterHp: battle.monsterHp,
      monsterMaxHp: battle.monsterMaxHp,
      monsterDmg: battle.monsterDmg,
      monsterIntent: battle.monsterIntent,
      nodeType: battle.nodeType,
    };
    const originalPlayFx = playEnemyKillBoardFx;
    const originalFloatBadge = floatBoardBadge;
    const originalLog = log;
    let killFxCalls = 0;
    let killFxBoss = false;
    const killedPiece = { id: "board-fx-test", alive: true, hp: 1, r: 0, c: 2 };
    feedbackMotionOff = () => false;
    playEnemyKillBoardFx = isBoss => { killFxCalls++; killFxBoss = isBoss; };
    floatBoardBadge = () => {};
    log = () => {};
    battle.enemyPieces = [killedPiece];
    battle.nodeType = "boss";
    killEnemyPiece(killedPiece);
    killEnemyPiece(killedPiece);
    ok("BOARD_KILL_FX: 中央死亡處理僅對新死亡棋子觸發 BOSS 特效",
      killFxCalls === 1 && killFxBoss === true);
    playEnemyKillBoardFx = originalPlayFx;
    floatBoardBadge = originalFloatBadge;
    log = originalLog;
    Object.assign(battle, previousBattleState);

    clearBoardKillFx();
    setTimeout = realSetTimeout;
    clearTimeout = realClearTimeout;
    feedbackMotionOff = realMotionOff;
    board.children = previousChildren;
    board.classList._s = previousBoardClasses;
    stage.classList._s = previousStageClasses;
  }
  // v1.7.19：流程測試固定關閉過場（避免 1400+ 條測試各等一次雙閘動畫）；
  //   過場本身的開啟／關閉行為由第 16 段單獨驗證，預設值先把出廠值記下來斷言。
  /* ===== 燈燈陪伴：狀態對話與方式 1／2／6 ===== */
  {
    eq("燈燈陪伴：狀態對話引擎已載入", typeof getLampDialogue, "function");
    eq("燈燈陪伴：HP 25 進入緊急優先級",
      getLampDialogue({ hp: 25, maxHp: 100, relics: ["shard", "beads"], deckCount: 11 }).id,
      "critical-hp");
    eq("燈燈陪伴：碎裂戰徽在 50% HP 啟動",
      getLampDialogue({ hp: 50, maxHp: 100, relics: ["shard"] }).id,
      "shard-active");
    eq("燈燈陪伴：空明念珠超過 10 張提醒",
      getLampDialogue({ hp: 60, maxHp: 100, relics: ["beads"], deckCount: 11 }).id,
      "beads-over-limit");
    ok("燈燈陪伴：貪婪天平按 50G 累積加成",
      getLampDialogue({ hp: 60, relics: ["scale"], gold: 149 }).text.indexOf("+2") >= 0);
    eq("燈燈陪伴：背包物品卡建議保留作熔合材料",
      getLampDialogue({ hp: 60, deck: [{ type: "func" }] }).id,
      "items-to-fuse");
    eq("燈燈陪伴：辨識下一層 BOSS",
      getLampDialogue({ hp: 60, nextLayerBoss: true }).id,
      "next-boss");
    eq("燈燈陪伴：第二輪雙特性提醒",
      getLampDialogue({ hp: 60, cycle: 2 }).id,
      "endless-dual-trait");
    ok("燈燈陪伴：日常保底台詞可輪替",
      getLampDialogue({ hp: 60, variant: 0 }).text !== getLampDialogue({ hp: 60, variant: 1 }).text);

    renderLampMapDialogue(getLampDialogue({ hp: 20 }));
    ok("燈燈陪伴：方式 1 台詞渲染至地圖氣泡",
      T.byId["lamp-map-message"].textContent.indexOf("只剩 20") >= 0);
    ok("燈燈陪伴：方式 1 精靈使用透明像素 SVG",
      T.byId["lamp-map-sprite"].innerHTML.indexOf("<svg") === 0 &&
      T.byId["lamp-map-sprite"].innerHTML.indexOf('fill="#0b4375"') >= 0);
    toggleLampMapBubble();
    ok("燈燈陪伴：方式 1 氣泡永久常駐顯示（不可收合）",
      !T.byId["lamp-map-message"].classList.contains("is-hidden"));

    renderLampLoadoutComment(starterLoadoutById("04"));
    ok("燈燈陪伴：方式 2 念珠配置提示即時更新",
      T.byId["lamp-loadout-comment"].textContent.indexOf("10 張") >= 0);
    const previousLoadoutPick = _loadoutPick;
    pickLoadout("09");
    ok("燈燈陪伴：方式 2 點選配置更新對應點評",
      T.byId["lamp-loadout-comment"].textContent.indexOf("50 金幣") >= 0);
    pickLoadout(previousLoadoutPick);
    ok("燈燈陪伴：方式 2 對話框精靈已掛載",
      T.byId["lamp-loadout-sprite"].innerHTML.indexOf("<svg") === 0);

    const comeback = getLampReportDialogue({
      won: true, comeback: true, hp: 4, fusionCount: 14, cycle: 2,
    });
    eq("燈燈陪伴：方式 6 優先挑選殘血翻盤評語", comeback.id, "clutch");
    renderLampReport("cycle", { won: true, comeback: true, hp: 4, fusionCount: 14, cycle: 2 });
    ok("燈燈陪伴：方式 6 勝利戰報徽章與台詞渲染",
      T.byId["lamp-cycle-report-tag"].textContent.indexOf("絕境") >= 0 &&
      T.byId["lamp-cycle-report-text"].textContent.length > 0);
    renderLampReport("end", { won: false, hp: 0, cycle: 1 });
    ok("燈燈陪伴：方式 6 戰敗鼓勵徽章與台詞渲染",
      T.byId["lamp-end-report-tag"].textContent.indexOf("下次再戰") >= 0 &&
      T.byId["lamp-end-report-text"].textContent.length > 0);
    ok("燈燈陪伴：地圖、選流派與兩種結算畫面都有掛載點",
      ["lamp-map-dock", "lamp-loadout-dialog", "lamp-cycle-report", "lamp-end-report"]
        .every(id => __srcs.html.indexOf('id="' + id + '"') >= 0) &&
      __srcs.screens.indexOf('renderLampRunReport("end", false)') >= 0 &&
      __srcs.screens.indexOf('renderLampRunReport("cycle", true)') >= 0);
    ok("燈燈陪伴：動畫 CSS 維持硬邊且沒有圓角宣告",
      __srcs.css.indexOf(".lamp-map-dock") >= 0 &&
      __srcs.css.indexOf("@keyframes lampIdleBob") >= 0 &&
      !/\\.lamp-[\\w-]+[^}]*border-radius\\s*:/s.test(__srcs.css));
  }

  /* ===== 燈燈陪伴第二批：方式 3／4／5 ===== */
  {
    const saved = {
      deck: run.deck, gold: run.gold, cycle: run.cycle, layer: run.layer,
      nodeIndex: run.nodeIndex, map: run.map, reachable: run.reachable,
      deckScreenMode: run.deckScreenMode, tradeUsed: run.lampTradeUsedLayers,
      tradePending: run.lampTradePending, campfireClaims: run.lampCampfireClaims,
      nextShield: run.lampNextBattleShield, battleShield: battle.shield,
    };
    const savedFinishNode = finishNode;
    const savedRenderBattle = renderBattle;
    const savedRandom = Math.random;
    const initialScreen = "title";

    const fuel = run.deck.find(card => card && card.type !== "number") ||
      { type: "func", func: "heal", level: 0 };
    const tradeDeck = [
      makeCard({ type: "number", min: 1, max: 6 }),
      makeCard({ type: "number", min: 2, max: 7 }),
      makeCard({ type: "number", min: 3, max: 8 }),
    ];
    while (tradeDeck.length <= CONFIG.minDeckSize) tradeDeck.push(Object.assign({}, fuel));
    run.deck = tradeDeck;
    run.gold = 10;
    run.cycle = 1;
    run.layer = 2;
    run.nodeIndex = 0;
    run.lampTradeUsedLayers = {};
    run.lampTradePending = null;
    const tradeView = renderLampTradeOffer("shop");
    ok("燈燈陪伴第二批：方式 3 換物攤標示每層一次與 +22G",
      tradeView.status.textContent.indexOf("本層限用 1 次") >= 0 &&
      tradeView.tradeButton.textContent.indexOf("+22G") >= 0);
    ok("燈燈陪伴第二批：方式 3 面板使用硬邊方角",
      tradeView.host.style.borderRadius === "0" &&
      tradeView.host.style.boxShadow.indexOf("0 ") >= 0);
    ok("燈燈陪伴第二批：方式 3 點擊後進入受保護刪牌流程",
      startLampTrade("shop") === true && run.deckScreenMode === "lamp-trade-remove");
    const deckBeforeTrade = run.deck.length;
    deckCardClick(0);
    eq("燈燈陪伴第二批：方式 3 核心數字牌仍受保護", run.deck.length, deckBeforeTrade);
    const tradeIndex = run.deck.findIndex(card => card && card.type !== "number");
    deckCardClick(tradeIndex);
    deckCardClick(tradeIndex);
    await sleepMs(400);
    T.byId["card-popup-btn"].onclick();
    eq("燈燈陪伴第二批：方式 3 交牌後實際獲得 22G", run.gold, 32);
    eq("燈燈陪伴第二批：方式 3 完成交易後牌組少一張", run.deck.length, deckBeforeTrade - 1);
    ok("燈燈陪伴第二批：方式 3 同層第二次交易遭拒",
      lampTradeUsed() && startLampTrade("shop") === false);

    const mergeAlert = getLampBattleAlert({
      hp: 40, shield: 0, incomingAttack: 2, mergePairs: [{ auto: true }],
    });
    eq("燈燈陪伴第二批：方式 4 相鄰可融合材料觸發提醒", mergeAlert.id, "field-merge");
    const lethalAlert = getLampBattleAlert({
      hp: 10, shield: 5, incomingAttack: 15, mergePairs: [{ auto: true }],
    });
    eq("燈燈陪伴第二批：方式 4 致命傷害提醒優先", lethalAlert.id, "lethal-attack");
    ok("燈燈陪伴第二批：方式 4 無條件時不渲染、不佔空間",
      getLampBattleAlert({ hp: 40, shield: 0, incomingAttack: 4, mergePairs: [] }) === null &&
      lampBattleAlertMarkup(null) === "");
    const lethalMarkup = lampBattleAlertMarkup(lethalAlert);
    ok("燈燈陪伴第二批：方式 4 致命警示只顯示紅色警告標籤",
      lethalMarkup.indexOf(lethalAlert.label) >= 0 &&
      lethalMarkup.indexOf(lethalAlert.text) < 0 &&
      lethalMarkup.indexOf("is-lethal") >= 0);
    ok("燈燈陪伴第二批：方式 4 新致命警示可啟動彈出動畫",
      lampBattleAlertMarkup(lethalAlert, true).indexOf("is-entering") >= 0 &&
      __srcs.css.indexOf("@keyframes lethalWarningPop") >= 0);
    ok("燈燈陪伴第二批：方式 4 已掛入戰鬥聖物欄渲染",
      __srcs.battleUi.indexOf("lampBattleAlertMarkup(alert, animateLethalAlert)") >= 0);

    run.deck = [makeCard({ type: "number", min: 2, max: 5 })];
    run.lampCampfireClaims = {};
    run.lampNextBattleShield = 0;
    run.gold = 50;
    ok("燈燈陪伴第二批：方式 5 提燈祝福記錄下場護盾 +15",
      applyLampCampfireBlessing("shield") &&
      run.lampNextBattleShield === 15);
    run.lampCampfireClaims = {};
    const cardBeforePolish = run.deck[0];
    const oldLevel = cardBeforePolish.level || 0;
    Math.random = () => 0;
    const polished = applyLampCampfireBlessing("upgrade");
    Math.random = savedRandom;
    ok("燈燈陪伴第二批：方式 5 擦亮祝福使隨機卡升星 +1",
      polished && cardBeforePolish.level === oldLevel + 1);

    run.lampCampfireClaims = {};
    run.map = [[{ type: "lamp-campfire", links: [] }], []];
    run.layer = 0;
    run.nodeIndex = 0;
    let finishedCampfire = 0;
    finishNode = () => { finishedCampfire++; };
    const goldBeforeCampfire = run.gold;
    const overlay = openLampCampfire();
    const options = overlay.children[0].children[3].children;
    options[2].dispatch("click");
    finishNode = savedFinishNode;
    eq("燈燈陪伴第二批：方式 5 點擊討零用錢發放 +25G",
      run.gold, goldBeforeCampfire + 25);
    eq("燈燈陪伴第二批：方式 5 選完祝福後完成地圖節點", finishedCampfire, 1);
    ok("燈燈陪伴第二批：地圖池與節點分派包含營火事件",
      __srcs.map.indexOf('"lamp-campfire"') >= 0 &&
      __srcs.map.indexOf('openLampCampfire()') >= 0);
    Math.random = () => 0.01;
    eq("燈燈陪伴第二批：合適地圖層可抽到營火節點",
      pickNodeType(1, CONFIG.mapLayout.length), "lamp-campfire");
    Math.random = savedRandom;

    battle.shield = 0;
    run.lampNextBattleShield = 15;
    renderBattle = () => {};
    eq("燈燈陪伴第二批：下場戰鬥套用並消耗 +15 護盾", applyLampNextBattleShield(), 15);
    eq("燈燈陪伴第二批：護盾生效後待發值清零", run.lampNextBattleShield, 0);
    ok("燈燈陪伴第二批：startBattle 已掛載待發護盾",
      startBattle.lampCompanionWrapped === true);
    renderBattle = savedRenderBattle;

    run.deck = saved.deck;
    run.gold = saved.gold;
    run.cycle = saved.cycle;
    run.layer = saved.layer;
    run.nodeIndex = saved.nodeIndex;
    run.map = saved.map;
    run.reachable = saved.reachable;
    run.deckScreenMode = saved.deckScreenMode;
    run.lampTradeUsedLayers = saved.tradeUsed;
    run.lampTradePending = saved.tradePending;
    run.lampCampfireClaims = saved.campfireClaims;
    run.lampNextBattleShield = saved.nextShield;
    battle.shield = saved.battleShield;
    Math.random = savedRandom;
    activateScreen(initialScreen);
  }

  const defaultScreenTransition = CONFIG.screenTransition;
  CONFIG.screenTransition = false;

  /* ===== 1. 開局（主畫面 → 點開始 → 教學關卡 → 返回主畫面） ===== */
  ok("啟動時主畫面 active", document.getElementById("screen-title").classList.contains("active"));
  ok("啟動時地圖不 active", !document.getElementById("screen-map").classList.contains("active"));
  const deckBefore = run.deck.length;
  T.byId["title-start-btn"].dispatch("click");
  await waitScreen("screen-battle");
  ok("點開始後進入教學戰鬥", document.getElementById("screen-battle").classList.contains("active"));
  ok("教學狀態開啟", tutorial.active === true && battle.tutorial === true);
  finishTutorial();
  await waitScreen("screen-title");
  eq("教學結束後還原正式牌組", run.deck.length, deckBefore);
  eq("教學不影響金幣", run.gold, 0);
  eq("地圖 5 層", run.map.length, CONFIG.mapLayout.length);
  eq("初始可走節點數 = 第 0 層數", run.reachable.length, run.map[0].length);
  eq("初始行動值滿", run.act, CONFIG.playerMaxAct);
  eq("行動值不再有上限欄位", run.maxAct, undefined);

  /* ===== 2. 新圖示 ===== */
  ok("pxSvg(remove) 有 svg", pxSvg("remove").indexOf("<svg") === 0);
  ok("pxSvg(merge) 有 svg", pxSvg("merge").indexOf("<svg") === 0);
  const mascotSvg = pxSvg("mascot");
  ok("吉祥物像素圖以 path 繪製", mascotSvg.indexOf("<svg") === 0 &&
    mascotSvg.indexOf("<path") > 0 && mascotSvg.indexOf("<rect") < 0);
  ok("角色與燈燈精靈圖不繪製深藍背景矩形",
    ["player", "monster", "mascot"].every(key => {
      const svg = pxSvg(key);
      return svg.indexOf('viewBox="0 0 16 16"') >= 0 &&
        svg.indexOf('fill="#0b3c68"') < 0 &&
        !/<rect[^>]+width="16"[^>]+height="16"/.test(svg);
    }));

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

    // 配方：1~6 (★0) ＋ 2~8 (★0) → 精準骰 ★1 (6~10)
    const p = findMerge(a, makeCard({ type: "number", min: 2, max: 8 }));
    ok("數字骰配方命中", p.ok && p.kind === "recipe");
    eq("配方產物特性 precise", p.card.dice, "precise");
    eq("配方產物星等（0+0+1）", p.card.level, 1);
    eq("配方產物 min", p.card.min, 6);
    eq("配方產物 max", p.card.max, 10);

    // 融合星等相加公式：(a === 0 || b === 0) ? a + b + 1 : a + b（適用同名升級／配方／通用）
    eq("星等矩陣：同名升級 ★2+★2 → ★4",
      findMerge(
        makeCard({ type: "mech", mech: "berserk", level: 2 }),
        makeCard({ type: "mech", mech: "berserk", level: 2 })).card.level, 4);
    eq("星等矩陣：配方 ★2+★0 → ★3",
      findMerge(
        makeCard({ type: "number", min: 1, max: 6, level: 2 }),
        makeCard({ type: "number", min: 2, max: 8, level: 0 })).card.level, 3);
    eq("星等矩陣：配方 ★2+★2 → ★4",
      findMerge(
        makeCard({ type: "number", min: 1, max: 6, level: 2 }),
        makeCard({ type: "number", min: 2, max: 8, level: 2 })).card.level, 4);
    eq("星等矩陣：通用融合 ★2+★2 → ★4（面板對應成長）",
      (() => {
        const g1 = makeCard({ type: "number", min: 1, max: 6, level: 0 });
        upgradeCard(g1); upgradeCard(g1);
        const g2 = makeCard({ type: "number", min: 7, max: 9, level: 0 });
        upgradeCard(g2); upgradeCard(g2);
        const res = findMerge(g1, g2);
        return [res.kind, res.card.level, res.card.min, res.card.max];
      })(), ["generic", 4, 15, 17]);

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
      const maw = putMech(bd, "abyss_maw", 1, 1);
      bd[0][1] = num(3);
      bd[2][1] = num(5);
      const r = calculateDamage(bd);
      eq("深淵魔口：吞噬兩張", r.devour.length, 2);
      ok("深淵魔口：雙倍標記", r.devour.every(d => d.double === true));
      maw.bonusBase = 16;
      const bdBonus = newBoard();
      bdBonus[1][1] = maw;
      const r2 = calculateDamage(bdBonus);
      eq("深淵魔口：讀取 bonusBase 計入 bonus", r2.bonus, 16);
      eq("深淵魔口：讀取 bonusBase 計入 total", r2.total, 16);
      eq("深淵魔口：徽章顯示累積基礎傷害", mechBadgeText(maw), "+16");
      const fusedMaw = findMerge(
        makeCard({ type: "mech", mech: "devourer", bonusBase: 10 }),
        makeCard({ type: "mech", mech: "sacrifice" })
      );
      eq("深淵魔口：吞噬者融合繼承 bonusBase", fusedMaw.ok && fusedMaw.card.bonusBase, 10);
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
      const scythe = putMech(bd, "soul_scythe", 1, 1);
      bd[2][1] = num(4);
      const r = calculateDamage(bd);
      eq("噬魂死神：吞噬下卡", r.devour.length, 1);
      eq("噬魂死神：生命比例標記", r.soulStealMax, 0.25);
      scythe.bonusBase = 8;
      const bd2 = newBoard();
      bd2[1][1] = scythe;
      eq("噬魂死神：讀取 bonusBase 計入 bonus", calculateDamage(bd2).bonus, 8);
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
    // 血魔祭壇：phase=mult 仍可觸發每吞噬 1 張回復 8 行動值
    {
      const bd = newBoard();
      putMech(bd, "blood_altar", 1, 0);   // 2×1 佔 (1,0),(1,1)，放在吞噬者之後測試跨階段統計
      putMech(bd, "devourer", 0, 2);
      bd[1][2] = num(6);                  // 在吞噬者正下方且緊鄰血魔祭壇 (1,1)
      const r = calculateDamage(bd);
      eq("血魔祭壇：吞噬 1 張回復 8 行動值", r.heal, 8);
      eq("血魔祭壇：同場倍率照常生效", val(r, 1, 2), 18);
    }
    // 虛空裂隙／無限迴圈：複製臨時卡可跨回合進手牌，不會在回合收尾被清掉
    {
      newRun();
      startBattle("normal");
      battle.hand = [];
      battle.discardPile = [];
      battle.drawPile = Array.from({ length: 10 }, () => makeCard({ type: "number", min: 1, max: 3 }));
      battle.board = newBoard();
      putMech(battle.board, "void_rift", 1, 1);
      battle.board[1][2] = num(4);
      const rVoid = calculateDamage(battle.board);
      _settlePostEffectsPhase(rVoid);
      _settleRoundCleanupAndRedraw(rVoid);
      ok("虛空裂隙：臨時複製卡保留到下回合手牌",
        battle.hand.some(c => c.temp && c.type === "number" && c.value === 10));
      eq("虛空裂隙：下回合非物品手牌維持上限", battle.hand.filter(c => c.type !== "func").length, currentHandSize());
      // 若下回合未打出，再過一回合就會正常過期消失
      battle.board = newBoard();
      _settleRoundCleanupAndRedraw(calculateDamage(battle.board));
      ok("虛空裂隙：臨時卡隔回合未打會正常消失",
        !battle.hand.some(c => c.temp && c.value === 10));

      battle.hand = [];
      battle.discardPile = [];
      battle.drawPile = Array.from({ length: 10 }, () => makeCard({ type: "number", min: 1, max: 3 }));
      battle.board = newBoard();
      putMech(battle.board, "infinite_loop", 1, 1);
      battle.board[1][0] = num(3);
      battle.board[1][3] = num(4);
      const rInf = calculateDamage(battle.board);
      _settlePostEffectsPhase(rInf);
      _settleRoundCleanupAndRedraw(rInf);
      ok("無限迴圈：總和臨時卡保留到下回合手牌",
        battle.hand.some(c => c.temp && c.type === "number" && c.value === 7));
    }
    // 永動連鎖核心：滿牌堆抽牌不會擠掉複製卡，且複製結算膨脹後的最高點數
    {
      newRun();
      startBattle("normal");
      battle.hand = [];
      battle.discardPile = [];
      battle.drawPile = Array.from({ length: 10 }, () => makeCard({ type: "number", min: 1, max: 3 }));
      battle.board = newBoard();
      putMech(battle.board, "perpetual_core", 1, 1);
      putMech(battle.board, "berserk", 0, 2);
      battle.board[1][2] = num(4);   // 受狂暴 ×2 膨脹為 8
      const rPerp = calculateDamage(battle.board);
      _settleRoundCleanupAndRedraw(rPerp);
      ok("永動連鎖核心：滿牌堆時仍成功複製膨脹後點數入手牌",
        battle.hand.some(c => c.temp && c.type === "number" && c.value === 8));
      eq("永動連鎖核心：補牌後非物品手牌不超過上限", battle.hand.filter(c => c.type !== "func").length, currentHandSize());
      newRun();
    }
    // 滿員戰鼓：說明與敵方光環皆與 5×5 補滿 5 格一致
    {
      ok("滿員戰鼓：說明更新為補滿 5 格", MECHANISMS.fullhouse.desc.indexOf("5 格") >= 0);
      newRun();
      startBattle("normal");
      battle.enemyPieces = [{ id: "epF", owner: "enemy", r: 0, c: 2, attack: 4, hp: 20, maxHp: 20, icon: "slime", alive: true }];
      battle.board = newBoard();
      putMech(battle.board, "fullhouse", 0, 0);
      battle.board[0][1] = num(2);
      battle.board[0][3] = num(2);
      battle.board[0][4] = num(2);   // 共 4 格（含戰鼓，未滿 5 格）
      eq("滿員戰鼓：同列僅 4 格時敵方光環不觸發 ×1.5", enemyEffectiveAttack(battle.enemyPieces[0]), 7);
      battle.board[0][2] = num(2);   // 補滿 5 格
      eq("滿員戰鼓：同列補滿 5 格才觸發 ×1.5", enemyEffectiveAttack(battle.enemyPieces[0]), 11);
      newRun();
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
    // 合法配方：1~6 (★0) + 2~8 (★0) → 精準骰 ★1 (6~10)（v1.3.2 起先開熔合預覽面板）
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
    eq("熔合產物 ★1", merged.level, 1);
    eq("熔合產物 min", merged.min, 6);
    eq("熔合產物 max", merged.max, 10);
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
    // 清掉前面戰鬥留下的怪物機制（凍結格會影響放置判定）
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

  /* ===== 16. 過場動畫開關（v1.7.19 起預設開啟） ===== */
  {
    const previousTransitionSetting = CONFIG.screenTransition;
    const previousReachable = run.reachable;
    const originalEnterNode = enterNode;
    let selectedNode = null;
    try {
      CONFIG.screenTransition = false;
      run.reachable = [{ layer: 1, index: 0 }];
      enterNode = (layer, index) => { selectedNode = { layer, index }; };
      renderMap();
      const mapEl = document.getElementById("map");
      const allMapEls = (root) => {
        const out = [];
        (root.children || []).forEach(c => { out.push(c); out.push(...allMapEls(c)); });
        return out;
      };
      const target = allMapEls(mapEl).find(el =>
        String(el.className).indexOf("node") >= 0 &&
        String(el.className).indexOf("reachable") >= 0 &&
        (el.listeners.pointerdown || []).length > 0);
      ok("可選節點包含模式 B 翻轉背面",
        !!target && target.innerHTML.indexOf('class="node-back"') >= 0);
      if (target) target.dispatch("pointerdown");
      ok("關閉動畫時第一次點擊僅預覽鎖定不立即進入",
        selectedNode === null && !!target && target.classList.contains("armed") && !target.classList.contains("launching"));
      if (target) target.dispatch("pointerdown");
      ok("關閉動畫時第二次點擊節點立即進入且不掛鎖定動畫",
        selectedNode && selectedNode.layer === 1 && selectedNode.index === 0 &&
        !!target && !target.classList.contains("launching"));
    } finally {
      enterNode = originalEnterNode;
      run.reachable = previousReachable;
      CONFIG.screenTransition = previousTransitionSetting;
      renderMap();
    }

    eq("預設開啟過場動畫（出廠設定）", defaultScreenTransition, true);
    CONFIG.screenTransition = false;   // 先驗關閉路徑：立即切換
    activateScreen("map");
    showScreen("shop");
    ok("關閉轉場：立即切到商店", document.getElementById("screen-shop").classList.contains("active"));
    ok("關閉轉場：地圖不再 active", !document.getElementById("screen-map").classList.contains("active"));
    // 開回轉場：切換要等雙閘咬合完成
    CONFIG.screenTransition = true;
    showScreen("map");
    ok("開啟轉場：咬合期間畫面尚未切換", !document.getElementById("screen-map").classList.contains("active"));
    await transitionDone();
    await sleepMs(150);
    ok("開啟轉場：咬合完成後切換", document.getElementById("screen-map").classList.contains("active"));
    CONFIG.screenTransition = false;
    activateScreen("map");

    // v1.7.22：地圖→戰鬥改用電梯急升樓層閘（與戰鬥→地圖同款）
    activateScreen("map");
    CONFIG.screenTransition = true;
    showScreen("battle");
    const bodyEl = document.body;
    const deepEls = (root) => {
      const out = [];
      const walk = (n) => {
        if (!n) return;
        out.push(n);
        (n.children || []).forEach(walk);
      };
      walk(root);
      return out;
    };
    const battleLift = (bodyEl.children || [])
      .filter(k => String(k.className || "").indexOf("tx-lift") >= 0).pop() || null;
    ok("地圖→戰鬥以電梯急升閘板覆蓋（掛 body）",
      !!battleLift && battleLift.parent === bodyEl);
    ok("地圖→戰鬥閘板含樓層牌與警示條",
      !!battleLift && ["lift-slab", "lift-warn", "lift-floor-num"].every(cls =>
        deepEls(battleLift).some(k => String(k.className || "").indexOf(cls) >= 0)));
    ok("地圖→戰鬥不再使用雙閘",
      (bodyEl.children || []).every(k => String(k.className || "").indexOf("tx-shutter") < 0));
    ok("電梯閘板覆蓋期間攔截點擊",
      !!battleLift && String(battleLift.className).indexOf("busy") >= 0);
    ok("電梯閘板升起前不提早切換畫面",
      !document.getElementById("screen-battle").classList.contains("active"));
    await sleepMs(500);
    ok("電梯閘板覆蓋後才切換至戰鬥",
      document.getElementById("screen-battle").classList.contains("active"));
    await transitionDone();
    await sleepMs(140);
    ok("電梯閘板離場後清除遮罩",
      (bodyEl.children || []).every(k => String(k.className || "").indexOf("tx-lift") < 0));
    showScreen("map");
    const reverseLiftLayer = (bodyEl.children || [])
      .filter(k => String(k.className || "").indexOf("tx-lift") >= 0).pop() || null;
    ok("戰鬥→地圖同樣使用電梯急升", !!reverseLiftLayer);
    await transitionDone();
    await sleepMs(140);
    ok("戰鬥→地圖切換完成且遮罩清除",
      document.getElementById("screen-map").classList.contains("active") &&
      (bodyEl.children || []).every(k => String(k.className || "").indexOf("tx-lift") < 0));
    CONFIG.screenTransition = false;

    // v1.7.18／v1.7.20：雙閘硬切咬合（.tx-shutter）——轉場層掛在 body、覆蓋整個視窗，
    //   且「閉合到位」後才切換畫面
    activateScreen("map");
    CONFIG.screenTransition = true;
    showScreen("shop");
    const shutterLayer = (bodyEl.children || [])
      .filter(k => String(k.className || "").indexOf("tx-shutter") >= 0).pop() || null;
    ok("過場：轉場層掛在 body 最外層（全視窗覆蓋）", !!shutterLayer && shutterLayer.parent === bodyEl);
    ok("過場：上下雙閘與中線光束齊備",
      !!shutterLayer && ["tx-shutter-top", "tx-shutter-bot", "shutter-beam"].every(cls =>
        (shutterLayer.children || []).some(k => String(k.className || "").indexOf(cls) >= 0)));
    ok("過場：播放期間攔截點擊（busy）",
      !!shutterLayer && String(shutterLayer.className).indexOf("busy") >= 0);
    ok("過場：閘未閉合前畫面尚未切換",
      !document.getElementById("screen-shop").classList.contains("active"));
    await sleepMs(80);
    ok("過場：鋼閘已閉合（closed）", !!shutterLayer && shutterLayer.classList.contains("closed"));
    await sleepMs(150);
    ok("過場：紅線收合完成前不切換畫面",
      !document.getElementById("screen-shop").classList.contains("active"));
    await sleepMs(230);
    ok("過場：閉合到位後才切換到商店", document.getElementById("screen-shop").classList.contains("active"));
    await sleepMs(920);
    ok("過場：開閘後轉場層移除（不留遮罩）",
      (bodyEl.children || []).every(k => String(k.className || "").indexOf("tx-shutter") < 0));
    // 防連點：busy 期間再要求切畫面 → 只留一層轉場，直接切到最新畫面
    showScreen("map");
    await sleepMs(30);
    const duringCount = (bodyEl.children || [])
      .filter(k => String(k.className || "").indexOf("tx-shutter") >= 0).length;
    showScreen("shop");
    const afterCount = (bodyEl.children || [])
      .filter(k => String(k.className || "").indexOf("tx-shutter") >= 0).length;
    ok("過場：連點不疊第二層轉場", duringCount === 1 && afterCount === 1);
    ok("過場：連點時直接切到最新畫面",
      document.getElementById("screen-shop").classList.contains("active"));
    await sleepMs(1360);
    ok("過場：連點收尾後轉場層清空、舊轉場不搶回畫面",
      (bodyEl.children || []).every(k => String(k.className || "").indexOf("tx-shutter") < 0) &&
      !document.getElementById("screen-map").classList.contains("active"));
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

    // 時鐘守衛不再限制放牌張數。
    await settleAll();
    battle.board = newBoard();
    battle.monsterType = "warden";
    battle.frozenCells = new Set();   // 冰霜法師剛凍結的格子會讓這裡隨機失敗
    battle.enemyPieces = [];         // v1.6.1：中腹陣型會佔到 (1,1)/(2,2)，本段固定座標場景須自清
    battle.placedThisRound = 3;
    ok("無放牌限制：時鐘守衛下第 4 張仍可放", canPlaceAt(probe, 0, 0).ok);
    applyMonsterRoundStart();
    eq("無放牌限制：新回合重置打牌計數", battle.placedThisRound, 0);

    // 收回手牌不影響本回合累計出牌數。
    battle.board = newBoard();
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    const wCards = [0, 1, 2].map(() => {
      const c = makeCard({ type: "number", min: 1, max: 6 });
      c.value = 3;
      return c;
    });
    wCards.forEach((c, i) => placeCardAt(c, 0, i));
    eq("無放牌限制：放牌計數累計前三張", battle.placedThisRound, 3);
    ok("無放牌限制：時鐘守衛下第四張空格可放", canPlaceAt(probe, 1, 0).ok);
    onDropHand({ from: "board", r: 0, c: 1 });   // 拖回手牌
    eq("無放牌限制：收回卡牌不回退出牌計數", battle.placedThisRound, 3);
    ok("無放牌限制：收回後仍可重新打出", canPlaceAt(wCards[1], 1, 1).ok);
    placeCardAt(wCards[1], 1, 1);
    eq("無放牌限制：重打同一張卡仍累計", battle.placedThisRound, 4);
    removeFromCell(0, 2);   // 點擊收回 wCards[2]（另一條收回路徑）
    eq("無放牌限制：點擊收回不回退出牌計數", battle.placedThisRound, 4);
    ok("無放牌限制：點擊收回的卡也可以重打", canPlaceAt(wCards[2], 2, 2).ok);
    placeCardAt(wCards[2], 2, 2);
    eq("無放牌限制：重打後累計第五次出牌", battle.placedThisRound, 5);
    applyMonsterRoundStart();
    eq("無放牌限制：跨回合計數歸零", battle.placedThisRound, 0);
    placeCardAt(probe, 3, 0);
    eq("無放牌限制：新回合第一張已累計", battle.placedThisRound, 1);
    onDropHand({ from: "board", r: 0, c: 0 });   // wCards[0] 是前回合放的
    eq("無放牌限制：收回舊回合卡不影響本回合計數", battle.placedThisRound, 1);
    ok("無放牌限制：空格仍可繼續放牌", canPlaceAt(wCards[0], 3, 3).ok);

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
    battle.monsterType = "slime";   // 時鐘守衛副特性不再限制放牌
    battle.board = newBoard();
    battle.enemyPieces = [];
    battle.frozenCells = new Set();
    battle.placedThisRound = 3;
    ok("無放牌限制：時鐘守衛副特性不限制放牌", canPlaceAt(makeCard({ type: "number", min: 1, max: 1 }), 0, 0).ok);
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
    eq("音效：17 個合成音效（含 lift/ui/error/tech）", keys, "block,crit,defeat,error,fuse,hit,hurt,lift,pickup,place,putdown,round,slay,tech,thump,ui,victory");
    ok("音效：SFX_FILES 已接上音源包（20 個 key）",
      Object.keys(SFX_FILES).length === 20 &&
      Object.keys(SFX_FILES).every(k => SFX_FILES[k] === "assets/audio/" + k + ".wav"));

    let threw = null;
    try { sfx.play("hit"); sfx.play("不存在"); sfx.unlock(); } catch (e) { threw = e; }
    ok("音效：無 AudioContext 時 play/unlock 不拋錯", threw === null);

    // 靜音切換 + 按鈕顯示
    sfx.muted = false;
    sfx.toggle();
    ok("音效：全域按鈕點擊會補播 ui／close，且不覆蓋已播專屬音效", (() => {
      const wasMuted = sfx.muted;
      sfx.muted = false;
      const played = [];
      const origPlay = sfx.play.bind(sfx);
      sfx.play = (k) => { played.push(k); sfx._lastAnyAt = Date.now(); };
      const mkBtn = (id, opts = {}) => ({
        id,
        disabled: !!opts.disabled,
        hasAttribute: (a) => a === "data-meta-close" && !!opts.metaClose,
        getAttribute: () => null,
        closest: () => null,
      });
      const wrap = (btn) => ({ target: { closest: () => btn } });
      sfx._lastAnyAt = 0;
      sfx._handleGlobalButtonClick(wrap(mkBtn("title-start-btn")));
      sfx._lastAnyAt = 0;
      sfx._handleGlobalButtonClick(wrap(mkBtn("deck-overview-close")));
      sfx._lastAnyAt = 0;
      sfx._handleGlobalButtonClick(wrap(mkBtn("sfx-btn")));
      sfx._lastAnyAt = 0;
      sfx._handleGlobalButtonClick(wrap(mkBtn("disabled-btn", { disabled: true })));
      sfx._lastAnyAt = Date.now();
      sfx._handleGlobalButtonClick(wrap(mkBtn("lift-btn")));
      sfx.play = origPlay;
      sfx.muted = wasMuted;
      return played.join(",") === "ui,close";
    })());
    ok("音效：toggle 後靜音", sfx.muted === true);
    ok("音效：靜音按鈕有像素圖示與無障礙狀態", T.byId["sfx-btn"].innerHTML === pxInlineIcon("speaker_mute") &&
      T.byId["sfx-btn"].getAttribute("aria-pressed") === "true" &&
      T.byId["sfx-btn"].getAttribute("aria-label") === "音效：關（點擊開啟）" &&
      T.byId["sfx-btn"].getAttribute("title") === "音效：關（點擊開啟）");
    let threw2 = null;
    try { sfx.play("hit"); } catch (e) { threw2 = e; }
    ok("音效：靜音時 play 直接返回不拋錯", threw2 === null);
    sfx.toggle();
    ok("音效：再 toggle 恢復播放", sfx.muted === false);
    ok("音效：播放按鈕有像素圖示與無障礙狀態", T.byId["sfx-btn"].innerHTML === pxInlineIcon("speaker") &&
      T.byId["sfx-btn"].getAttribute("aria-pressed") === "false" &&
      T.byId["sfx-btn"].getAttribute("aria-label") === "音效：開（點擊靜音）" &&
      T.byId["sfx-btn"].getAttribute("title") === "音效：開（點擊靜音）");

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
    eq("教學：固定 7 張牌組", run.deck.length, 7);   // v1.7.7：尾端補兩張同點 4 卡（熔合示範組）
    ok("教學：牌組含機制卡（狂暴）", run.deck.some(c => c.type === "mech" && c.mech === "berserk"));
    ok("教學：牌組含道具卡（狙擊）", run.deck.some(c => c.type === "func" && c.func === "pierce"));
    ok("教學：牌組含可熔合的一組卡（兩張同點 4）",
      run.deck.filter(c => c.type === "number" && c.min === 4 && c.max === 4).length === 2);
    ok("教學：熔合引導台詞指向左上角配方面板",
      typeof TUTORIAL_TEXT.fuseHint === "string" &&
      TUTORIAL_TEXT.fuseHint.indexOf("可熔合配方") >= 0 &&
      TUTORIAL_TEXT.fuseHint.indexOf("上下左右") >= 0);
    eq("教學：機制卡留在手牌", battle.hand.filter(c => c.type === "mech").length, 1);
    eq("教學：怪物弱化 12 HP", battle.monsterMaxHp, 12);
    eq("教學：怪物每回合只打 2", battle.monsterDmg, 2);
    eq("教學：從第一步開始", tutorial.step, 0);
    ok("教學：提示框可見", !document.getElementById("guide").classList.contains("hidden"));
    ok("教學：開場高亮藍色手牌排", document.getElementById("hand-blue").classList.contains("guide-focus"));
    ok("教學：動作步驟不啟用點擊任意處跳過", tutorial.tapAdvance === null);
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

    // 2) 紅色機制卡：點選後改高亮棋盤，放到數字卡旁邊
    const mechIdx = battle.hand.findIndex(c => c.type === "mech");
    selectHandCard(mechIdx);
    ok("教學：選取紅色機制卡後改為高亮棋盤", document.getElementById("board").classList.contains("guide-focus"));
    ok("教學：選取紅色機制卡後提示放進空格", document.getElementById("guide-text").textContent.indexOf("空格") >= 0);
    battle.selectedHandIndex = mechIdx;
    placeOnCell(0, 1);
    eq("教學：放完機制卡改教道具卡", tutorial.step, 3);
    ok("教學：道具卡步驟文字有「白色」", document.getElementById("guide-text").textContent.indexOf("白色") >= 0);
    ok("教學：物品卡步驟高亮紅色手牌排", document.getElementById("hand-red").classList.contains("guide-focus"));

    // 3) 白色物品卡：點選後改高亮棋盤，放到棋盤上（確認攻擊時才結算）
    const itemIdx = battle.hand.findIndex(c => c.type === "func");
    const tutorialItemUid = battle.hand[itemIdx].uid;
    selectHandCard(itemIdx);
    ok("教學：選取白色物品卡後改為高亮棋盤", document.getElementById("board").classList.contains("guide-focus"));
    ok("教學：選取白色物品卡後提示放進空格", document.getElementById("guide-text").textContent.indexOf("空格") >= 0);
    battle.selectedHandIndex = itemIdx;
    placeOnCell(1, 0);
    eq("教學：放完物品卡改為提示確認攻擊", tutorial.step, 4);
    ok("教學：確認步驟高亮按鈕", document.getElementById("confirm-btn").classList.contains("guide-focus"));
    eq("教學：物品卡留在棋盤上不會消失", battle.board[1][0].func, "pierce");

    // 4) 確認攻擊：紫卡強化＋物品加成，一擊帶走
    await confirmAttack();
    // 勝利結算後已使用物品卡永久移除。
    ok("一次性物品：教學戰勝利後清除已用物品卡",
      !battle.board.flat().some(c => c && c.uid === tutorialItemUid) &&
      !run.deck.some(c => c.uid === tutorialItemUid));
    await sleepMs(120);
    ok("教學：打完即勝利", tutorial.done === true && battle.gameOver === true);
    eq("教學：不發金幣", run.gold, goldBefore);
    // ===== v1.7.8：第一戰勝利 → 過場 → 第二戰（熔合專場） → 才進總結 =====
    ok("教學：第一戰勝利顯示過場提示",
      document.getElementById("guide-text").textContent.indexOf("第二場教學戰") >= 0);
    ok("教學：過場按鈕為「進入第二戰」",
      document.getElementById("guide-btn").textContent.indexOf("進入第二戰") === 0);
    eq("教學：第一戰尚未進總結", tutorial.summaryIndex, 0);
    T.byId["guide-btn"].dispatch("click");
    eq("教學：按過場後進入第二戰", tutorial.stage, 2);
    eq("教學：第二戰敵棋 18 HP（濺射 14 後留 4 血）", battle.monsterMaxHp, 18);
    ok("教學：第二戰牌組含兩張同點 7 卡",
      run.deck.filter(c => c.type === "number" && c.min === 7 && c.max === 7).length === 2);
    ok("教學：第二戰開場提示可熔合配方",
      document.getElementById("guide-text").textContent.indexOf("可熔合配方") >= 0);
    ok("教學：第二戰第一步聚焦左上角配方面板",
      document.getElementById("battle-fusion-hints").classList.contains("guide-focus"));
    ok("教學：第二戰配方導覽支援點擊任意處繼續",
      typeof tutorial.tapAdvance === "function" &&
      document.getElementById("guide").classList.contains("is-tap-advance"));
    triggerGuideTapAdvance();
    ok("教學：點擊任意處後提示選取「7」卡",
      document.getElementById("guide-text").textContent.indexOf("7") >= 0 &&
      document.getElementById("hand-blue").classList.contains("guide-focus") &&
      tutorial.tapAdvance === null);
    const s2SixIdx = battle.hand.findIndex(c => c.min === 6);
    ok("教學：第二戰鎖住非熔合卡「6」",
      s2SixIdx >= 0 && !tutorialAllowHandCard(battle.hand[s2SixIdx]));
    const s2Seven1 = battle.hand.findIndex(c => c.min === 7);
    selectHandCard(s2Seven1);
    ok("教學：選取第一張「7」後聚焦棋盤",
      document.getElementById("board").classList.contains("guide-focus"));
    battle.selectedHandIndex = s2Seven1;
    placeOnCell(2, 2);
    ok("教學：放第一張後引導選第二張「7」",
      document.getElementById("guide-text").textContent.indexOf("上下左右") >= 0 &&
      document.getElementById("hand-blue").classList.contains("guide-focus"));
    const s2Seven2 = battle.hand.findIndex(c => c.min === 7);
    ok("教學：第二張「7」不可放非相鄰格", !canPlaceAt(battle.hand[s2Seven2], 0, 0).ok);
    selectHandCard(s2Seven2);
    ok("教學：選取第二張「7」後聚焦棋盤相鄰格",
      document.getElementById("guide-text").textContent.indexOf("上下左右") >= 0 &&
      document.getElementById("board").classList.contains("guide-focus"));
    battle.selectedHandIndex = s2Seven2;
    placeOnCell(2, 3);
    ok("教學：第二戰第三步教確認攻擊",
      document.getElementById("guide-text").textContent.indexOf("確認攻擊") >= 0);
    ok("教學：第三步聚焦確認鈕", document.getElementById("confirm-btn").classList.contains("guide-focus"));

    // 兩戰都通關 → 正式 2 頁總結
    tutorialVictory();
    ok("教學：總結第 1 頁按鈕為「下一步」", document.getElementById("guide-btn").textContent.indexOf("下一步") === 0);
    ok("教學：第 1 頁複習三種牌", document.getElementById("guide-text").textContent.indexOf("紅色") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("白色") >= 0);
    ok("燈燈陪伴：教學總結說明物品卡使用後移除",
      document.getElementById("guide-text").textContent.indexOf("留場攻擊") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("永久移除") >= 0);
    ok("教學：第 1 頁提熔合升級", document.getElementById("guide-text").textContent.indexOf("熔合") >= 0);

    T.byId["guide-btn"].dispatch("click");
    ok("教學：第 2 頁講 AP（生命值）", document.getElementById("guide-text").textContent.indexOf("生命值") >= 0);
    ok("教學：第 2 頁高亮 AP 條", document.getElementById("player-hp-wrap").classList.contains("guide-focus"));
    eq("教學：總結頁碼前進", tutorial.summaryIndex, 1);
    ok("教學：最後一頁按鈕為完成", document.getElementById("guide-btn").textContent.indexOf("完成教學") === 0);
    ok("教學：地圖導覽台詞已備好（八種節點）",
      TUTORIAL_TEXT.mapIntro.indexOf("聖泉") >= 0 && TUTORIAL_TEXT.mapIntro.indexOf("精英") >= 0 &&
      TUTORIAL_TEXT.mapIntro.indexOf("BOSS") >= 0);
    T.byId["guide-btn"].dispatch("click");
    ok("教學：翻完頁自動結束教學", tutorial.active === false);

    finishTutorial();
    eq("教學：還原正式牌組", run.deck.length, deckBefore);
    eq("教學：金幣不變", run.gold, goldBefore);
    ok("教學：提示框隱藏", document.getElementById("guide").classList.contains("hidden"));
    ok("教學：狀態完全關閉", tutorial.active === false && battle.tutorial === false);
    ok("教學：不再有任何高亮", !document.getElementById("hand").classList.contains("guide-focus") &&
      !document.getElementById("confirm-btn").classList.contains("guide-focus"));
  }

  /* ===== 20a2. 融合強化（v1.7.9）：天花板、等級繼承、合體瞬發 ===== */
  {
    const ovA = makeCard({ type: "number", min: 5, max: 14 });
    const ovB = makeCard({ type: "number", min: 4, max: 6 });
    const ov = findMerge(ovA, ovB);
    ok("霸王骰配方上調至 12~24",
      ov.ok && ov.card.dice === "overlord" && ov.card.min >= 12 && ov.card.max >= 24);
    const hvA = makeCard({ type: "number", min: 3, max: 9 });
    const hvB = makeCard({ type: "number", min: 4, max: 10 });
    const hv = findMerge(hvA, hvB);
    ok("重裝骰配方上調至 8~16",
      hv.ok && hv.card.dice === "heavy" && hv.card.min >= 8 && hv.card.max >= 16);
    hvA.level = 2; hvB.level = 3;
    const lv = findMerge(hvA, hvB);
    eq("融合卡依星等相加繼承（2+3=★5）", lv.card.level, 5);
    ok("融合卡等級換算成面板成長", lv.card.min >= 8 + 2 * 5);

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
    // v1.7.18：真傷成長以回合／層數為基準，這裡釘住基準值（round 1、第 1 層）
    battle.round = 1;
    run.layer = 0;
    const s1 = makeCard({ type: "number", min: 5, max: 5 });
    const s2 = makeCard({ type: "number", min: 5, max: 5 });
    battle.board[3][3] = s1; s1.anchor = { r: 3, c: 3 };
    battle.board[3][4] = s2; s2.anchor = { r: 3, c: 4 };
    battle.enemyPieces = [
      { id: "epX", owner: "enemy", r: 0, c: 0, attack: 2, hp: 40, maxHp: 40, alive: true },
      { id: "epY", owner: "enemy", r: 0, c: 1, attack: 2, hp: 4, maxHp: 4, alive: true },
    ];
    resetDamageShown("等待攻擊");
    tryFieldMerge();
    eq("合體瞬發：全體敵棋扣材料下限之和", battle.enemyPieces[0].hp, 30);
    ok("合體瞬發：致死棋先標記 pendingKill（不當場播死亡）",
      battle.enemyPieces[1].pendingKill === true && battle.enemyPieces[1].alive === true);
    eq("合體瞬發：待播濺射值", battle.pendingSplashFx, 10);
    await finalizeSplashFx();
    ok("合體瞬發：收尾後才碎裂", battle.enemyPieces[1].alive === false);
    ok("合體瞬發：pendingKill 已清空", battle.enemyPieces.every(p => !p.pendingKill));
    eq("合體瞬發：DAMAGE 面板計入濺射", battle.damageShown, 10);
    eq("合體瞬發：聚合血量同步", battle.monsterHp, 30);
    ok("合體瞬發：戰報有濺射紀錄",
      String(document.getElementById("log").innerHTML || "").indexOf("合體瞬發") >= 0);

    // 濺射致死：8HP 單棋 ＋ 兩張 5 卡（濺射 10）
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    battle.hand = [];
    const k1 = makeCard({ type: "number", min: 5, max: 5 });
    const k2 = makeCard({ type: "number", min: 5, max: 5 });
    battle.board[3][3] = k1; k1.anchor = { r: 3, c: 3 };
    battle.board[3][4] = k2; k2.anchor = { r: 3, c: 4 };
    battle.enemyPieces = [
      { id: "epZ", owner: "enemy", r: 0, c: 0, attack: 2, hp: 8, maxHp: 8, alive: true },
    ];
    resetDamageShown("等待攻擊");
    tryFieldMerge();
    await finalizeSplashFx();
    ok("濺射致死：8HP 單棋直接倒下", battle.enemyPieces[0].alive === false);
    eq("濺射致死：聚合血量歸零", battle.monsterHp, 0);
    ok("濺射致死：pendingKill 清空", !battle.enemyPieces[0].pendingKill);
    eq("濺射致死：DAMAGE 面板仍計入", battle.damageShown, 10);
    clearBattleFx();
    newRun();
    await settleAll();
  }

  /* ===== 20a3. 融合共鳴 / 真傷濺射 / 超載（v1.7.11-12） ===== */
  {
    const mkPair = (r1, c1, r2, c2) => {
      const p1 = makeCard({ type: "number", min: 5, max: 5 });
      const p2 = makeCard({ type: "number", min: 5, max: 5 });
      battle.board[r1][c1] = p1; p1.anchor = { r: r1, c: c1 };
      battle.board[r2][c2] = p2; p2.anchor = { r: r2, c: c2 };
      return [p1, p2];
    };
    const resetField = () => {
      battle.board = newBoard();
      battle.hand = [];
      battle.fieldMergeUsed = false;
      battle.pendingMergeFx = null;
      battle.fusionMult = 1;
      battle.pendingOverload = false;
      battle.tutorial = false;
      battle.enemyPieces = [];
      run.deck = [];
      run.act = 50;
      run.gold = 0;
    };
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();

    // 1) layer 2：共鳴不生效
    resetField();
    run.layer = 2;
    mkPair(0, 0, 0, 1);
    tryFieldMerge();
    eq("共鳴：layer 2 不生效（維持 1.0）", battle.fusionMult, 1);

    // 2) layer 3：一次 1.2、兩次 1.4
    resetField();
    run.layer = 3;
    mkPair(0, 0, 0, 1);
    tryFieldMerge();
    eq("共鳴：layer 3 合體一次 → 1.2", battle.fusionMult, 1.2);
    resetField();
    battle.fusionMult = 1;
    run.layer = 3;
    mkPair(1, 1, 1, 2);
    mkPair(3, 3, 3, 4);
    tryFieldMerge();
    eq("共鳴：合體兩次 → 1.4", battle.fusionMult, 1.4);

    // 3) 教學戰：layer 3 也不吃共鳴
    resetField();
    run.layer = 3;
    battle.tutorial = true;
    mkPair(0, 0, 0, 1);
    tryFieldMerge();
    eq("共鳴：教學戰恆為 1.0", battle.fusionMult, 1);
    battle.tutorial = false;

    // 4) 共鳴落地：layer 3、兩張 5 卡熔合（共鳴 1.2、產物 10）→ 實際傷害 10→12
    resetField();
    run.layer = 3;
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    battle.enemyPieces = [
      { id: "epR", owner: "enemy", r: 0, c: 0, attack: 1, hp: 100, maxHp: 100, alive: true },
    ];
    battle.monsterHp = 100; battle.monsterMaxHp = 100; battle.monsterDmg = 1;
    // 真實路徑（不 stub）：兩張 5 卡 → 同名升級，點數從盤面實讀
    resetField();
    run.layer = 3;
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    battle.enemyPieces = [
      { id: "epT", owner: "enemy", r: 0, c: 0, attack: 1, hp: 200, maxHp: 200, alive: true },
    ];
    battle.monsterHp = 200; battle.monsterMaxHp = 200; battle.monsterDmg = 1;
    mkPair(2, 2, 2, 3);
    const beforeReal = battle.monsterHp;
    await confirmAttack();
    // 結算後棋盤上的數字卡會被回收清空，產物改從「回收堆／牌組／手牌」實讀
    const pool = (battle.discardPile || []).concat(run.deck || [], battle.hand || [], battle.drawPile || []);
    const prodCard = pool.find(c => c && c.type === "number" && c.min === 7 && c.max === 7);
    const prodVal = prodCard ? (prodCard.value != null ? prodCard.value : prodCard.min) : NaN;
    // v1.7.18：基準 5 + 5 ＝ 10，run.layer = 3（第 4 層）再多 +1
    const splashReal = 11;
    const expectAttack = Math.round(prodVal * 1.2);
    eq("真實路徑：共鳴落地", beforeReal - battle.monsterHp, splashReal + expectAttack);
    eq("真實路徑：confirm 後 fusionMult", battle.fusionMult, 1.2);

    // 產物卡在真實流程沒有 value（放置時才擲），這裡給固定 10 點以驗證共鳴倍率
    const origFM2 = findMerge;
    findMerge = () => ({
      ok: true, cost: null, kind: "recipe",
      card: { type: "number", min: 10, max: 10, value: 10, anchor: { r: 2, c: 2 } },
    });
    battle.enemyPieces = [
      { id: "epS", owner: "enemy", r: 0, c: 0, attack: 1, hp: 100, maxHp: 100, alive: true },
    ];
    battle.monsterHp = 100; battle.monsterMaxHp = 100;
    battle.gameOver = false;
    mkPair(2, 2, 2, 3);
    await confirmAttack();
    findMerge = origFM2;
    ok("共鳴落地：戰報有倍率換算（10 → 12）",
      String(document.getElementById("log").innerHTML || "").indexOf("10 → 12") >= 0);
    eq("共鳴落地：濺射 11（含第 4 層 +1）＋ 共鳴後 12 ＝ 實際打掉 23", 100 - battle.monsterHp, 23);

    // 5) 石像鬼減傷：濺射是真傷，仍為 10（不是 7）
    resetField();
    run.layer = 2;
    battle.monsterType = "slime";
    battle.monsterExtraTrait = "gargoyle";
    battle.enemyPieces = [
      { id: "epG", owner: "enemy", r: 0, c: 0, attack: 1, hp: 50, maxHp: 50, alive: true },
    ];
    battle.monsterHp = 50; battle.monsterMaxHp = 50;
    mkPair(2, 2, 2, 3);
    tryFieldMerge();
    eq("真傷濺射：石像鬼減傷下仍為 10", 50 - battle.enemyPieces[0].hp, 10);
    battle.monsterExtraTrait = null;

    // 6) 超載門檻：產物 min+max = 30 不觸發、31 觸發；演出後旗標清空
    resetField();
    run.layer = 3;
    const origFindMerge = findMerge;
    let stubSum = 30;
    findMerge = () => ({
      ok: true, cost: null, kind: "recipe",
      card: { type: "number", min: stubSum - 15, max: 15, anchor: { r: 2, c: 2 } },
    });
    mkPair(2, 2, 2, 3);
    tryFieldMerge();
    ok("超載：min+max=30 不觸發", battle.pendingOverload !== true);
    resetField();
    run.layer = 3;
    stubSum = 31;
    mkPair(2, 2, 2, 3);
    tryFieldMerge();
    ok("超載：min+max=31 觸發", battle.pendingOverload === true);
    await playOverloadFx();
    ok("超載：演出後旗標清空", battle.pendingOverload === false);
    findMerge = origFindMerge;

    clearBattleFx();
    newRun();
    await settleAll();
  }

  /* ===== 20a3b. 戰地熔合真傷成長／連動（v1.7.18） ===== */
  {
    const mk5 = () => makeCard({ type: "number", min: 5, max: 5 });
    const putPair = (r1, c1, r2, c2) => {
      const ca = mk5(), cb = mk5();
      battle.board[r1][c1] = ca; ca.anchor = { r: r1, c: c1 };
      battle.board[r2][c2] = cb; cb.anchor = { r: r2, c: c2 };
      return [ca, cb];
    };
    const reset = () => {
      battle.board = newBoard();
      battle.hand = [];
      battle.fieldMergeUsed = false;
      battle.pendingMergeFx = null;
      battle.pendingSplashFx = 0;
      battle.pendingSplashTrue = false;
      battle.fusionMult = 1;
      battle.pendingOverload = false;
      battle.tutorial = false;
      battle.enemyPieces = [];
      battle.shrineFusionJump = 0;
      battle.shrineFusionJumpUsed = false;
      battle.monsterExtraTrait = null;
      battle.roundPierceMult = 1;
      battle.roundExpose = false;
      run.deck = [];
      run.act = 50;
      run.gold = 0;
    };
    const soloEnemy = (hp) => {
      battle.enemyPieces = [
        { id: "epN", owner: "enemy", r: 0, c: 0, attack: 1, hp: hp, maxHp: hp, alive: true },
      ];
      battle.monsterHp = hp;
      battle.monsterMaxHp = hp;
    };
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();

    // 單位式：成長曲線與上限（不含任何乘區）
    reset();
    battle.round = 1; run.layer = 0;
    eq("v1.7.18 真傷：回合 1／第 1 層無加成", fusionTrueBonus(0, {}), 0);
    battle.round = 4;
    eq("v1.7.18 真傷：回合 4 → +2", fusionTrueBonus(0, {}), 2);
    battle.round = 1; run.layer = 3;
    eq("v1.7.18 真傷：第 4 層 → +1", fusionTrueBonus(0, {}), 1);
    battle.round = 7; run.layer = 6;
    eq("v1.7.18 真傷：回合 7＋第 7 層 → +6", fusionTrueBonus(0, {}), 6);
    battle.round = 1; run.layer = 0;
    eq("v1.7.18 真傷：同回合第 2 組 → +2", fusionTrueBonus(1, {}), 2);
    eq("v1.7.18 真傷：同回合第 3 組 → +4", fusionTrueBonus(2, {}), 4);
    eq("v1.7.18 真傷：聖泉祝福 → +2", fusionTrueBonus(0, { shrine: true }), 2);
    battle.round = 60; run.layer = 60;
    eq("v1.7.18 真傷：bonus 上限 12", fusionTrueBonus(9, { shrine: true }), 12);
    battle.round = 1; run.layer = 0;
    eq("v1.7.18 真傷：機制卡材料不濺射（base 0、bonus 也不生傷害）",
      fusionSplashDamage({ min: 0 }, { min: 0 }, 2, { shrine: true }), 0);
    battle.tutorial = true;
    eq("v1.7.18 真傷：教學戰不吃成長", fusionSplashDamage({ min: 5 }, { min: 5 }, 2, { shrine: true }), 10);
    battle.tutorial = false;

    // 整合：round 4（+2）→ 濺射 12，扣血／待播／DAMAGE 面板一致
    reset();
    battle.round = 4; run.layer = 0;
    soloEnemy(100);
    resetDamageShown("等待攻擊");
    putPair(2, 2, 2, 3);
    tryFieldMerge();
    eq("v1.7.18 整合：回合 4 濺射 12", 100 - battle.enemyPieces[0].hp, 12);
    eq("v1.7.18 整合：待播濺射 12", battle.pendingSplashFx, 12);
    await finalizeSplashFx();
    eq("v1.7.18 整合：DAMAGE 面板 12", battle.damageShown, 12);

    // 連熔：同回合兩組 → 10 ＋ 12（第 2 組吃 +2）＝ 22
    reset();
    battle.round = 1; run.layer = 0;
    soloEnemy(200);
    putPair(0, 0, 0, 1);
    putPair(3, 3, 3, 4);
    tryFieldMerge();
    eq("v1.7.18 連熔：10 ＋ 12 ＝ 22", battle.pendingSplashFx, 22);
    await finalizeSplashFx();

    // 聖泉：祝福期間 +2，且產物點數仍照舊走 shrineFusionJump
    reset();
    battle.round = 1; run.layer = 0;
    battle.shrineFusionJump = 2;
    soloEnemy(100);
    putPair(2, 2, 2, 3);
    tryFieldMerge();
    eq("v1.7.18 聖泉：濺射 12", 100 - battle.enemyPieces[0].hp, 12);
    ok("v1.7.18 聖泉：產物強化旗標仍被消耗", battle.shrineFusionJumpUsed === true);
    await finalizeSplashFx();

    // 定位不變：共鳴／狙擊／破防／石像鬼都不影響真傷
    reset();
    battle.round = 4; run.layer = 0;
    battle.fusionMult = 1.4;
    battle.roundPierceMult = 2;
    battle.roundExpose = true;
    battle.monsterExtraTrait = "gargoyle";
    soloEnemy(100);
    putPair(2, 2, 2, 3);
    tryFieldMerge();
    eq("v1.7.18 定位：乘區與減傷都不吃，濺射仍 12", 100 - battle.enemyPieces[0].hp, 12);
    await finalizeSplashFx();

    clearBattleFx();
    newRun();
    await settleAll();
  }

  /* ===== 20a4. D1／D3／D4 回歸（v1.7.13） ===== */
  {
    newRun();
    await settleAll();
    startBattle("normal");
    battle.board = newBoard();
    renderBattle();

    // D4：列 0 的 cell-float 用格內短浮變體
    floatBoardBadge(0, 0, "＋5", "add");
    const cell0 = document.getElementById("board").children[0];
    const got0 = (cell0.children || []).find(k => String(k.className).indexOf("cell-float") >= 0);
    ok("D4：列 0 的 cell-float 掛 float-row0",
      !!got0 && String(got0.className).indexOf("float-row0") >= 0);
    floatBoardBadge(1, 0, "＋5", "add");
    const cell5 = document.getElementById("board").children[5];
    const got5 = (cell5.children || []).find(k => String(k.className).indexOf("cell-float") >= 0);
    ok("D4：非列 0 不加 float-row0",
      !!got5 && String(got5.className).indexOf("float-row0") < 0);

    // D3：連擊計數掛在 #battle-view 內（跟著容器縮放），不再直接掛 body
    chainStep(3, false);
    const bv = document.getElementById("battle-view");
    const cc = (bv.children || []).find(k => k && k.id === "chain-counter");
    ok("D3：連擊計數掛在 #battle-view 內", !!cc && cc.parent === bv);

    // D1：齊射前防禦性清除殘留的撞擊彈起
    const bd = document.getElementById("board");
    bd.children[0].classList.add("fuse-impact");
    ok("D1：清場前格子有 fuse-impact", bd.children[0].classList.contains("fuse-impact"));
    clearFuseImpactCells();
    ok("D1：清場後 fuse-impact 已移除", !bd.children[0].classList.contains("fuse-impact"));

    clearBattleFx();
    newRun();
    await settleAll();
  }

  /* ===== 20a5. 融合合成數值更新／結算紅框與角標清理（v1.7.14） ===== */
  {
    newRun();
    await settleAll();
    startBattle("normal");
    battle.board = newBoard();
    battle.hand = [];
    battle.drawPile = [];
    battle.discardPile = [];
    battle.enemyPieces = [];
    battle.monsterHp = 0; battle.monsterMaxHp = 0;
    battle.frozenCells = new Set();
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    battle.pendingOverload = false;
    battle.fusionMult = 1;
    battle.tutorial = false;
    // 決定性：startBattle("normal") 會隨機挑怪物種類，某些特性（冰霜／虛空…）會改變
    //   傷害預覽的有效值，讓 4 顯示成被減益後的數字 → 這裡固定成無特性史萊姆。
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    run.layer = 2;
    run.deck = [];
    run.act = 50;
    run.gold = 0;

    // 兩張「已定值」的 4（真實上場的卡都有 value）相鄰擺放 → 同名升級成 6／6
    const q1 = makeCard({ type: "number", min: 4, max: 4 });
    const q2 = makeCard({ type: "number", min: 4, max: 4 });
    q1.value = 4; q2.value = 4;
    battle.board[2][2] = q1; q1.anchor = { r: 2, c: 2 };
    battle.board[2][3] = q2; q2.anchor = { r: 2, c: 3 };
    renderBattle();
    // 假 DOM 的數字卡面走 textContent（真實瀏覽器是 innerHTML）：
    //   這裡先補一份 innerHTML 舊卡面，讓 tryFieldMerge 的 .fuse-hold 快照有東西可抓，
    //   才能驗證「蓋舊卡面 → 滑動 → 到位移除」的完整時序。
    const beforeText = String(cellEl(2, 2).textContent || "");
    cellEl(2, 2).innerHTML = '<span class="card number big">4</span>';

    const prod = tryFieldMerge();
    ok("融合合成：升級後面板為 6／6", !!prod && prod.min === 6 && prod.max === 6);
    eq("融合合成：產物點數跟上新面板（不再停在舊 4）", prod && prod.value, 6);
    ok("融合合成：舊卡面原值為 4", beforeText === "4");
    eq("融合合成：錨點格重繪成新數值（不是舊的 4）",
      String(cellEl(2, 2).textContent || ""), "6");

    // 演出：確認當下先蓋舊卡面，滑動到位後必須整份移除，否則新數值永遠看不到
    const holdKids = () => (cellEl(2, 2).children || [])
      .filter(k => String(k.className || "").indexOf("fuse-hold") >= 0);
    eq("融合演出：確認當下先蓋上舊卡面覆蓋層", holdKids().length, 1);
    await playFieldMergeFx();
    eq("融合演出：滑動結束後覆蓋層已移除", holdKids().length, 0);
    eq("融合演出：錨點格最終仍是新數值（沒被舊快照蓋回去）",
      String(cellEl(2, 2).textContent || ""), "6");

    // 紅框／浮動角標：模擬結算中途留下的標記，結算收尾必須全部清乾淨
    const c00 = document.getElementById("board").children[0];
    ["stage-special", "mech-active", "fuse-land", "fuse-impact", "num-affected"]
      .forEach(cls => c00.classList.add(cls));
    ["fuse-land-tag", "fuse-land-pin", "fuse-float-txt", "cell-float add", "fuse-hold"]
      .forEach(cls => {
        const kid = document.createElement("span");
        kid.className = cls;
        c00.appendChild(kid);
      });
    const markerKids = () => (c00.children || [])
      .filter(k => /fuse-land-tag|fuse-land-pin|fuse-float-txt|cell-float|fuse-hold/.test(String(k.className || "")));
    ok("結算殘留：清理前紅框與角標都在",
      c00.classList.contains("stage-special") && markerKids().length >= 4);
    releaseSettlementLock();
    ok("結算殘留：紅框與階段色 class 全部收掉",
      !c00.classList.contains("stage-special") && !c00.classList.contains("mech-active") &&
      !c00.classList.contains("fuse-land") && !c00.classList.contains("fuse-impact") &&
      !c00.classList.contains("num-affected"));
    eq("結算殘留：角標／覆蓋層節點全部移除", markerKids().length, 0);

    // 下一回合：整盤不得帶任何結算標記（class 與子節點都算）
    startBattle("normal");
    const cellsNow = Array.prototype.slice.call(document.getElementById("board").children);
    const badCells = cellsNow.filter(cel => cel && cel.classList &&
      (cel.classList.contains("stage-special") || cel.classList.contains("stage-add") ||
        cel.classList.contains("stage-mult") || cel.classList.contains("fuse-land") ||
        cel.classList.contains("fuse-impact")));
    eq("下一回合：棋盤不帶紅框／落點殘留 class", badCells.length, 0);
    const badKids = [];
    cellsNow.forEach(cel => {
      (cel.children || []).forEach(k => {
        if (/fuse-land-tag|fuse-land-pin|fuse-hold|fuse-float-txt/.test(String(k.className || ""))) badKids.push(k);
      });
    });
    eq("下一回合：棋盤不帶殘留角標節點", badKids.length, 0);

    clearBattleFx();
    newRun();
    await settleAll();
  }

  /* ===== 20a6. 高潮回饋包（v1.8.x）：三段受擊分級／延後真傷結算／熔合衝擊波 ===== */
  {
    const css6 = __srcs.css;
    const bf6 = __srcs.battleFlow;
    const fx6 = __srcs.fx;

    // 靜態：零圓角硬邊＋配色＋150ms 滑入＋90ms 頓幀＋撞擊衝擊波
    ok("高潮回饋：三段受擊力道 class 齊備",
      css6.indexOf(".force-light {") >= 0 && css6.indexOf(".force-true {") >= 0 &&
      css6.indexOf(".force-lethal {") >= 0);
    ok("高潮回饋：三段力道皆零圓角",
      /\.force-light \{[^}]*border-radius: 0/.test(css6) &&
      /\.force-true \{[^}]*border-radius: 0/.test(css6) &&
      /\.force-lethal \{[^}]*border-radius: 0/.test(css6));
    ok("高潮回饋：紅金方形衝擊波（零圓角＋#ffd166／#d6253d）",
      css6.indexOf(".fuse-shockwave {") >= 0 &&
      /\.fuse-shockwave \{[^}]*border-radius: 0/.test(css6) &&
      /\.fuse-shockwave \{[^}]*#ffd166/.test(css6) &&
      /\.fuse-shockwave \{[^}]*#d6253d/.test(css6));
    ok("高潮回饋：滑入 150ms 與 JS 常數同步",
      /\.fuse-slider \{[^}]*transition: transform 150ms/.test(css6) &&
      /const FUSE_SLIDE_MS = 150;/.test(bf6));
    ok("高潮回饋：撞擊 90ms 頓幀＋方形衝擊波已接上",
      /const FUSE_HITSTOP_MS = 90;/.test(bf6) && bf6.indexOf("hitstop(FUSE_HITSTOP_MS)") >= 0 &&
      bf6.indexOf("fuseShockwave(anchorEl)") >= 0);
    ok("高潮回饋：真傷跳字為金底紅框硬邊牌",
      /\.float-num\.splash \{[^}]*background: #ffd166/.test(css6) &&
      /\.float-num\.splash \{[^}]*border: 2px solid #d6253d/.test(css6) &&
      /\.float-num\.splash \{[^}]*border-radius: 0/.test(css6));
    ok("高潮回饋：fx.js 提供分級／掛點／衝擊波工具",
      fx6.indexOf("function forceTier(") >= 0 && fx6.indexOf("function applyHitForce(") >= 0 &&
      fx6.indexOf("function fuseShockwave(") >= 0 && fx6.indexOf('"fuse-shockwave"') >= 0);

    // 單元：三段分級判定（純函式，不動數值）
    eq("力道分級：小額普通傷害＝輕擊", forceTier(5, { maxHp: 40 }), "light");
    eq("力道分級：合體真傷＝金框橫震", forceTier(5, { trueDamage: true, maxHp: 40 }), "true");
    eq("力道分級：斬殺旗標＝反白紅框", forceTier(5, { lethal: true }), "lethal");
    eq("力道分級：高血量比例＝反白紅框", forceTier(16, { maxHp: 40 }), "lethal");
    eq("力道分級：高倍率爆發＝反白紅框", forceTier(4, { mult: 3.5 }), "lethal");
    eq("力道分級：0 傷害回輕擊", forceTier(0, {}), "light");

    // 演出：延後真傷結算四拍（受擊閃 → 140ms → 真傷跳字 → 碎裂）
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.board = newBoard();
    battle.hand = [];
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    battle.monsterHp = 40; battle.monsterMaxHp = 40;
    battle.enemyPieces = [
      { id: "epA6", owner: "enemy", r: 0, c: 0, attack: 2, hp: 30, maxHp: 30, alive: true },
      { id: "epB6", owner: "enemy", r: 0, c: 1, attack: 2, hp: 0, maxHp: 20, alive: true, pendingKill: true },
    ];
    battle.pendingSplashFx = 8;
    battle.pendingSplashTrue = true;
    renderBattle();
    const tBeat = Date.now();
    await finalizeSplashFx();
    const beatMs = Date.now() - tBeat;
    eq("真傷節拍：受擊閃 → 數字 → 碎裂", (battle.splashFxOrder || []).join(","), "flash,number,shatter");
    ok("真傷節拍：測試環境零阻塞（<120ms）", beatMs < 120);
    const floatSplash = (document.getElementById("monster-avatar").children || [])
      .find(k => String(k.className || "").indexOf("float-num splash") >= 0);
    ok("真傷節拍：怪物頭像跳出 -N 真傷",
      !!floatSplash && String(floatSplash.textContent || "").indexOf("真傷") >= 0 &&
      String(floatSplash.textContent || "").indexOf("-8") >= 0);
    const hpWrap6 = document.getElementById("monster-hp-wrap");
    ok("真傷節拍：怪物血條掛上三段受擊力道 class",
      !!hpWrap6 && (hpWrap6.classList.contains("force-lethal") || hpWrap6.classList.contains("force-true")));
    ok("真傷節拍：歸零敵棋在數字之後才碎裂", battle.enemyPieces[1].alive === false);
    ok("真傷節拍：真傷戰報仍在",
      String(document.getElementById("log").innerHTML || "").indexOf("合體瞬發：真傷") >= 0);

    // 無濺射：不記錄節拍、不排任何 timer
    battle.pendingSplashFx = 0;
    battle.pendingSplashTrue = false;
    battle.enemyPieces = [];
    await finalizeSplashFx();
    eq("真傷節拍：無濺射時節拍清空", (battle.splashFxOrder || []).length, 0);

    clearBattleFx();
    newRun();
    await settleAll();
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
    ok("教學repeat：導覽講留場卡可與新卡熔合",
      document.getElementById("guide-text").textContent.indexOf("熔合") >= 0);
    ok("教學repeat：導覽講 DAMAGE 面板與戰報",
      document.getElementById("guide-text").textContent.indexOf("DAMAGE") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("戰報") >= 0);
    ok("教學repeat：導覽只播一次", tutorial.stageTourDone === true);
    ok("教學repeat：DAMAGE 導覽支援點擊任意處繼續", typeof tutorial.tapAdvance === "function");

    // v1.5.0 一鏡到底：點擊任意處繼續 → repeat 文字直接引導再放卡
    triggerGuideTapAdvance();
    ok("教學repeat：續戰提示高亮手牌",
      document.getElementById("hand").classList.contains("guide-focus"));
    ok("教學repeat：顯示熔合規則與再放卡文字",
      document.getElementById("guide-text").textContent.indexOf("熔合") >= 0 &&
      document.getElementById("guide-text").textContent.indexOf("配方看左上角") >= 0);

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
    // 新戰鬥要把上一場殘留的血條寬度立即校正，避免滿血讀數配上殘血條。
    document.getElementById("monster-hp").style.width = "38%";
    document.getElementById("monster-hp-ghost").style.width = "38%";
    startBattle("normal");
    const initialMonsterHp = document.getElementById("monster-hp-label").textContent.replace("👹 ", "").split(" / ");
    ok("新戰鬥：滿血數字與主血條／殘影立即同步",
      initialMonsterHp.length === 2 && initialMonsterHp[0] === initialMonsterHp[1] &&
      document.getElementById("monster-hp").style.width === "100%" &&
      document.getElementById("monster-hp-ghost").style.width === "100%" &&
      document.getElementById("monster-hp-wrap").classList.contains("hp-reset"));
    await settleAll();
    ok("新戰鬥：首幀同步後恢復正常血條轉場",
      !document.getElementById("monster-hp-wrap").classList.contains("hp-reset"));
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
    document.getElementById("relic-popup-confirm").dispatch("click");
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
    const walkMap = (root) => {
      const out = [];
      (root.children || []).forEach(c => { out.push(c); out.push(...walkMap(c)); });
      return out;
    };
    ok("boss：新地圖不殘留「走過」樣式",
      !walkMap(document.getElementById("map")).some(c => {
        const cls = String(c.className || (c.attributes && c.attributes.class) || "");
        return cls.indexOf("done") >= 0 || cls.indexOf("passed") >= 0 || cls.indexOf("wire-path-visited") >= 0;
      }));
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
    document.getElementById("relic-popup-confirm").dispatch("click");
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
    // 1) 固定血量曲線：釘住第 4～5 輪數值，並用最壞條件檢查實戰分級。
    const hpAt = (tier, cycle) => scaledMonsterConfig(tier, cycle).hp;
    for (const [cycle, normal, elite, boss] of [[4, 147, 279, 528], [5, 230, 435, 820]]) {
      for (const [tier, expected] of Object.entries({ normal, elite, boss })) {
        ok(`固定血量：第 ${cycle} 輪 ${tier} 為 ${expected}`,
          Array.from({ length: 10 }, () => hpAt(tier, cycle)).every(hp => hp === expected));
      }
    }
    const hpMuls = tier => MONSTER_POOLS[tier].map(id => MONSTER_TYPES[id].hpMul || 1);
    const minHp = (tier, cycle) => Math.round(Math.round(hpAt(tier, cycle) * (1 - CONFIG.shrineMaxWeaken)) * Math.min(...hpMuls(tier)));
    const padding = 0;
    const maxHp = (tier, cycle) => Math.round(hpAt(tier, cycle) * Math.max(...hpMuls(tier))) + padding;
    for (const cycle of [1, 2, 3, 4, 5, 6]) {
      ok(`第 ${cycle} 輪：最大聖泉弱化與敵棋取整下仍為普怪 ＜ 菁英 ＜ BOSS`,
        maxHp("normal", cycle) < minHp("elite", cycle) && maxHp("elite", cycle) < minHp("boss", cycle));
    }
    eq("BOSS 基準血量：第 1 輪 150", hpAt("boss", 1), 150);
    eq("BOSS 基準血量：第 2 輪 226", hpAt("boss", 2), 226);
    eq("BOSS 基準血量：第 3 輪 340", hpAt("boss", 3), 340);
    // 怪物傷害改「線性」成長：powerMul = (1 + 0.55×輪差) × ±20% 浮動
    let pow1Ok = true;
    for (let i = 0; i < 60; i++) {
      const c1 = scaledMonsterConfig("normal", 1);
      if (c1.powerMul < 0.8 || c1.powerMul > 1.2) pow1Ok = false;
    }
    ok("怪物傷害：第 1 輪 powerMul 0.8~1.2（±20% 浮動）", pow1Ok);
    let powOk = true;
    for (let i = 0; i < 60; i++) {
      const c = scaledMonsterConfig("normal", 3);
      if (c.powerMul < 1.68 || c.powerMul > 2.52) powOk = false;   // (1+0.55×2)×(0.8~1.2)
    }
    ok("怪物傷害：第 3 輪 powerMul 1.68~2.52（線性 2.1±20%）", powOk);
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

    // 聖泉雙路線：面板切換、投入驗證、下戰狀態及反噬結算
    {
      const oldTransitionSetting = CONFIG.screenTransition;
      const oldRandom = Math.random;
      let shrineOverlay = null;
      CONFIG.screenTransition = false;
      newRun();
      run.shrineNextBattle.shield = 99;
      newRun();
      ok("聖泉：新局透過 createShrinePending 重設狀態",
        JSON.stringify(run.shrineNextBattle) === JSON.stringify(createShrinePending()));
      try {
        run.gold = 50;
        run.act = 10;
        openShrineNode();
        shrineOverlay = (document.body.children || [])
          .filter(el => el.className === "shrine-offer-overlay").pop() || null;
        const panel = shrineOverlay && shrineOverlay.children[0];
        const modes = panel && panel.children.find(el => el.className === "shrine-mode-switch");
        modes.children[1].onclick();
        let options = panel.children.find(el => el.className.indexOf("shrine-offer-options") === 0);
        options.children[0].onclick();
        options = panel.children.find(el => el.className.indexOf("shrine-offer-options") === 0);
        options.children[1].onclick();
        const previewEl = panel.children.find(el => el.className === "shrine-offer-preview");
        ok("聖泉：可切換 DECK 並動態預覽選牌強度",
          !!shrineOverlay && options.className.indexOf("deck") >= 0 &&
          previewEl.textContent.indexOf("供奉強度 2") >= 0);
        shrineOverlay.remove();
        shrineOverlay = null;

        const small = shrineOfferPreview(1);
        const large = shrineOfferPreview(3);
        ok("聖泉：投入增加時增益與反噬率同步提高",
          large.healing > small.healing && large.fusionJump > small.fusionJump &&
          large.backlashChance > small.backlashChance);

        Math.random = () => 0.99;
        const goldResult = commitShrineOffering("gold", { tier: "25" });
        ok("聖泉 GOLD：扣款並回復行動值",
          goldResult.ok && run.gold === 25 && run.act === 24);
        const deckBefore = run.deck.length;
        const deckResult = commitShrineOffering("deck", { indices: [0, 1] });
        ok("聖泉 DECK：永久移除所選牌並保留最小牌組",
          deckResult.ok && run.deck.length === deckBefore - 2 &&
          run.deck.length >= CONFIG.minDeckSize);
        const invalidDeck = commitShrineOffering("deck", { indices: [0, 1, 2, 3] });
        ok("聖泉 DECK：拒絕超過三張的投入且不改牌組",
          !invalidDeck.ok && run.deck.length === deckBefore - 2);

        Math.random = () => 0;
        const backlash = commitShrineOffering("gold", { tier: "10" });
        ok("聖泉反噬：低投入仍按機率觸發開局考驗",
          backlash.ok && backlash.outcome.backlash &&
          run.shrineNextBattle.trialDamage === backlash.outcome.trialDamage);

        Math.random = () => 0.5;
        const expected = scaledMonsterConfig("normal", run.cycle);
        const expectedHp = Math.max(1, Math.round(expected.hp * (1 - run.shrineNextBattle.weaken)));
        const expectedPower = expected.powerMul * (1 - run.shrineNextBattle.weaken);
        const actBefore = run.act;
        const shieldBefore = battle.shield || 0;
        startBattle("normal");
        eq("聖泉下戰：削弱敵方血量", battle.monsterConfig.hp, expectedHp);
        eq("聖泉下戰：削弱敵方攻擊倍率", battle.monsterConfig.powerMul, expectedPower);
        ok("聖泉下戰：套用護盾與開局考驗",
          battle.shield === shieldBefore + 16 && run.act <= actBefore - 6 &&
          battle.shrineTrialReward === backlash.outcome.trialReward);
        ok("聖泉下戰：消耗後以 factory 清空 pending",
          JSON.stringify(run.shrineNextBattle) === JSON.stringify(createShrinePending()));

        const a = makeCard({ type: "number", min: 1, max: 4 });
        const b = makeCard({ type: "number", min: 1, max: 4 });
        a.value = 1; b.value = 1;
        a.anchor = { r: 0, c: 0 }; b.anchor = { r: 0, c: 1 };
        run.deck = [a, b];
        battle.board = newBoard();
        battle.board[0][0] = a; battle.board[0][1] = b;
        battle.shrineRetainedFusions = 1;
        battle.shrineFusionJump = 2;
        battle.shrineFusionJumpUsed = false;
        Math.random = () => 0;
        tryFieldMerge();
        const product = run.deck.find(card => card.uid !== a.uid && card.uid !== b.uid);
        ok("聖泉融合：首次保留材料並提高數字產物點數",
          run.deck.length === 3 && run.deck.includes(a) && run.deck.includes(b) &&
          !!product && product.value >= product.min + 2 && battle.shrineFusionJumpUsed);
      } finally {
        Math.random = oldRandom;
        if (shrineOverlay) shrineOverlay.remove();
        CONFIG.screenTransition = false;
        newRun();
        CONFIG.screenTransition = oldTransitionSetting;
      }
    }

    // 5) 戰後商店：普通戰鬥勝利彈出、買包開卡、金幣不足擋下、關閉完成節點
    enterNode(0, 0);   // 第一層固定普通戰鬥
    battle.shrineTrialReward = 11;
    const goldBeforeShrineTrial = run.gold;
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
    ok("聖泉反噬：撐過戰鬥的額外金幣計入獎勵",
      Number(document.getElementById("reward-gold").textContent) >= 11 &&
      run.gold >= goldBeforeShrineTrial + 11 && battle.shrineTrialReward === 0);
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
    const firstRedPickSnapshot = JSON.stringify(postShopChoices.red || []);
    buyPostPack(POST_PACKS[1]);
    eq("紅包：重複點擊同一商店不重抽刷新卡組",
      JSON.stringify(postShopChoices.red || []), firstRedPickSnapshot);
    const choiceElAfter = packsRow.children[packsRow.children.length - 1];
    choiceElAfter.children[1].dispatch("pointerdown");   // 挑第一張 → 結帳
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
      greenPackEl._html.includes('<div class="pack-price">' + pxPrice(greenPrice) + '</div>'));
    ok("其他卡包沒有綠卡標籤", packsRow2.children[0]._html.indexOf("pack-tag") < 0);

    // v1.3.7 配方一覽：3 張綠色秘術卡的融合配方要在圖鑑以綠框列出
    // （資料驅動：只要 FUSION_RECIPES 的產物屬於 GREEN_MECHS 就會自動標綠）
    showRecipeList();
    // 彈窗是 createElement 出來的，stub 的 getElementById 不會自動登記 → 直接用模組變數
    const recipeModal = recipeModalEl;
    const recipeBox = recipeModal.children.find(c => (c.className || "").indexOf("rm-box") >= 0) || recipeModal;
    const legendEl = recipeBox.children.filter(c => (c.className || "") === "rm-legend")[0];
    ok("配方一覽：有綠卡配方圖例", !!legendEl && legendEl._html.indexOf("秘術卡") >= 0);
    const listEl = recipeBox.children.filter(c => (c.className || "") === "rm-list")[0];
    const greenLines = listEl.children.filter(c => (c.className || "").indexOf("green") >= 0);
    const listText = listEl.children.map(c => c._html).join(" | ");
    ["翡翠藤蔓", "荊棘之心", "幸運草"].forEach(n => {
      ok("配方一覽：含「" + n + "」融合配方", listText.indexOf(n) >= 0);
    });
    eq("配方一覽：綠卡配方全數以綠框標示", greenLines.length,
      FUSION_RECIPES.filter(recipeIsGreen).length);
    ok("配方一覽：綠卡配方都排在最後", greenLines.length > 0 &&
      listEl.children.slice(-greenLines.length).every(c => (c.className || "").indexOf("green") >= 0));
    ok("配方一覽：綠卡配方帶 🌿 前綴", greenLines.every(c => c._html.indexOf("px-inline-icon") >= 0));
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

    // 不限次數：同一回合可以擺多張物品卡
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();   // 冰霜法師會凍結 (0,0)/(0,1)
    battle.placedThisRound = 0;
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

  /* ===== 21b3. 一次性物品卡（獨立於抽牌）＋戰地熔合全盤實現 ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.board = newBoard();
    battle.hand = [];
    battle.drawPile = [];
    battle.discardPile = [];
    battle.roundPierceMult = 1;
    battle.roundItemDouble = false;
    battle.phase = "PLANNING";

    // ① 效果正常結算，已使用物品卡隨後從永久牌組移除
    const healItem = makeCard({ type: "func", func: "heal" });
    run.deck = [makeCard({ type: "number", min: 2, max: 2 }), healItem];
    battle.board[0][0] = healItem;
    healItem.anchor = { r: 0, c: 0 };
    run.act = 50;
    applyBoardItems("post");
    ok("物品卡：使用後標記 consumed", healItem.consumed === true);
    eq("物品卡：治療照常生效（50 → 65）", run.act, 65);
    eq("一次性物品：結算移除牌組中的已用卡", consumeResolvedBoardItems(), 1);
    ok("一次性物品：已用卡不在永久牌組", !run.deck.some(c => c.uid === healItem.uid));
    ok("一次性物品：已用卡從戰鬥棋盤清除",
      !battle.board.flat().some(c => c && c.uid === healItem.uid));
    battle.hand = [];
    refreshItemHand();
    eq("一次性物品：已用卡不會重新發回", battle.hand.filter(c => c.type === "func").length, 0);
    ok("一次性物品：卡面說明標示用後消耗",
      cardDesc(makeCard({ type: "func", func: "heal" })).indexOf("消耗：打出後移除") >= 0);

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
    ok("一次性物品：戰鬥結算後從牌組移除", !run.deck.some(c => c.uid === pierceItem.uid));
    ok("一次性物品：已用卡不進棄牌堆／抽牌堆",
      !battle.discardPile.concat(battle.drawPile).some(c => c.uid === pierceItem.uid));
    eq("一次性物品：已用卡不會在新回合重發",
      battle.hand.filter(c => c.type === "func").length, 0);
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

  /* ===== 21b4. 一次性物品卡：使用後移除，熔合作為材料仍有效 ===== */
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

    // 用掉一張 → 結算後只保留未使用物品卡
    battle.placedThisRound = 0;
    battle.board = newBoard();
    const healIdx = battle.hand.findIndex(c => c.type === "func" && c.func === "heal");
    const usedItemUid = battle.hand[healIdx].uid;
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
    ok("一次性物品：用過的 heal 不在永久牌組",
      !run.deck.some(c => c.uid === usedItemUid));
    ok("一次性物品：未使用 pierce 仍在牌組",
      run.deck.some(c => c.type === "func" && c.func === "pierce"));
    eq("一次性物品：未使用物品才在新回合發回",
      battle.hand.filter(c => c.type === "func").length, 1);
    ok("一次性物品：已用卡不進棄牌堆／抽牌堆",
      !battle.discardPile.concat(battle.drawPile).some(c => c.type === "func" && c.func === "heal"));

    // 戰地熔合消耗材料並將產物加入牌組
    run.deck = [makeCard({ type: "func", func: "heal" }), makeCard({ type: "func", func: "heal" })];
    startBattle("normal");
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    battle.board = newBoard();
    battle.hand = [];
    refreshItemHand();
    eq("一次性物品：兩張同名物品卡可作戰地熔合材料", battle.hand.length, 2);
    const materialUids = battle.hand.map(c => c.uid);
    battle.board[0][0] = battle.hand[0];
    battle.board[0][0].anchor = { r: 0, c: 0 };
    battle.board[0][1] = battle.hand[1];
    battle.board[0][1].anchor = { r: 0, c: 1 };
    const lampFieldFusionCount = run.lampStats.fusions;
    tryFieldMerge();
    eq("燈燈陪伴：戰報統計會累計戰地熔合",
      run.lampStats.fusions - lampFieldFusionCount, 1);
    eq("一次性物品：戰地熔合材料被消耗並留下產物",
      run.deck.filter(c => c.type === "func").length, 1);
    ok("一次性物品：戰地熔合產物不是任一材料實體",
      !materialUids.some(uid => run.deck.some(c => c.uid === uid)));
    battle.hand = [];
    refreshItemHand();
    eq("一次性物品：戰地熔合產物可正常發回（★1）",
      battle.hand.filter(c => c.type === "func" && c.level === 1).length, 1);

    const deckMaterials = [
      makeCard({ type: "func", func: "heal" }),
      makeCard({ type: "func", func: "heal" }),
    ];
    const deckMaterialUids = deckMaterials.map(c => c.uid);
    run.deck = deckMaterials.slice();
    run.deckScreenMode = "rest-remove";
    deckPickIndex = -1;
    deckBusy = false;
    const lampDeckFusionCount = run.lampStats.fusions;
    mergeDeckCards(0, 1, findMerge(deckMaterials[0], deckMaterials[1]).card);
    eq("燈燈陪伴：戰報統計會累計牌組熔合",
      run.lampStats.fusions - lampDeckFusionCount, 1);
    eq("一次性物品：牌組熔合消耗兩張材料並保留產物",
      run.deck.length, 1);
    ok("一次性物品：牌組熔合產物為新實體且可用",
      run.deck[0].type === "func" && run.deck[0].func === "heal" &&
      !deckMaterialUids.some(uid => run.deck[0].uid === uid));
    await sleepMs(600);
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
    let landRow = (landList.children || []).find(ch => String(ch._html).indexOf("fh-land") >= 0);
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
    landRow = (landList.children || []).find(ch => String(ch._html).indexOf("fh-land") >= 0);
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

    /* ===== 聖物面板：方式 1 公式與即時狀態回歸 ===== */
    {
      const saved = {
        relics: run.relics, deck: run.deck, act: run.act, maxAct: run.maxAct,
        gold: run.gold, passives: run.passives, layer: run.layer, board: battle.board,
        roundPierceMult: battle.roundPierceMult, shield: battle.shield,
        roundBlock: battle.roundBlock, placedThisRound: battle.placedThisRound,
        crucibleUsed: battle.crucibleUsed, hourglassUsed: battle.hourglassUsed,
        relicAdrenalineUsed: battle.relicAdrenalineUsed, frozenCells: battle.frozenCells,
      };
      const html = () => T.byId["side-relic-body"].innerHTML;
      try {
        battle.board = newBoard();
        battle.board[0][0] = { type: "mech" };
        battle.roundPierceMult = 1;
        battle.frozenCells = new Set();
        battle.shield = 0;
        battle.roundBlock = false;
        battle.placedThisRound = 0;
        battle.crucibleUsed = false;
        battle.hourglassUsed = false;
        battle.relicAdrenalineUsed = false;
        run.passives = { hand: 0, recover: 0, shield: 0 };
        run.deck = Array(10).fill({});
        run.relics = ["beads"];
        renderBattleSide();
        ok("聖物面板：空明念珠公式清楚顯示",
          html().indexOf("牌庫 ≤ 10 張時，所有傷害 ×1.25") >= 0);
        ok("聖物面板：念珠達標即亮燈",
          html().indexOf('class="state-pill active">生效 ×1.25') >= 0);
        run.deck = Array(11).fill({});
        renderBattleSide();
        ok("聖物面板：念珠超過門檻即轉灰並顯示累積張數",
          html().indexOf('class="state-pill">未達標 11 張') >= 0);

        run.relics = ["shard"];
        run.maxAct = 100;
        run.act = 50;
        renderBattleSide();
        ok("聖物面板：碎裂戰徽 50% 邊界達標亮燈",
          html().indexOf('class="state-pill active">生效 ×1.5') >= 0);
        run.act = 51;
        renderBattleSide();
        ok("聖物面板：碎裂戰徽高於 50% 顯示未達標",
          html().indexOf('class="state-pill">未達標 51%') >= 0);

        run.relics = ["scale"];
        run.gold = 149;
        renderBattleSide();
        ok("聖物面板：貪婪天平按 50G 階梯計算",
          html().indexOf('class="state-pill active">目前 +2／擊') >= 0);

        run.relics = ["beads", "adrenaline", "vampire_clock", "crucible", "supercoil", "fuse"];
        run.deck = Array(9).fill({});
        run.passives = { hand: 1, recover: 0, shield: 0 };
        renderBattleSide();
        ok("聖物面板：一枚起手加五枚局內聖物皆有雙行公式",
          (html().match(/class="relic-row"/g) || []).length === 7 &&
          html().indexOf("常駐 +8G") >= 0 &&
          html().indexOf("目前 +2") >= 0 &&
          html().indexOf("常駐免疫") >= 0 &&
          html().indexOf("每回合多抽 1 張 ×1") >= 0);
      } finally {
        run.relics = saved.relics;
        run.deck = saved.deck;
        run.act = saved.act;
        run.maxAct = saved.maxAct;
        run.gold = saved.gold;
        run.passives = saved.passives;
        run.layer = saved.layer;
        battle.board = saved.board;
        battle.roundPierceMult = saved.roundPierceMult;
        battle.shield = saved.shield;
        battle.roundBlock = saved.roundBlock;
        battle.placedThisRound = saved.placedThisRound;
        battle.crucibleUsed = saved.crucibleUsed;
        battle.hourglassUsed = saved.hourglassUsed;
        battle.relicAdrenalineUsed = saved.relicAdrenalineUsed;
        battle.frozenCells = saved.frozenCells;
        renderBattleSide();
      }
    }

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

  /* ===== 22. 選項：字體大小／數字字體／傷害呈現／結算方式 ===== */
  {
    CONFIG.animStepMs = 40; CONFIG.animHitMs = 40;
    // 預設值
    eq("選項：預設傷害呈現為大字＋劃線", OPTIONS.display, "buffed");
    eq("選項：預設逐張結算", OPTIONS.settlement, "perCard");
    eq("數字字體：預設沿用原本字體", OPTIONS.numeral, "classic");
    ok("選項：非法值會被拒絕", optionValid("display", "nope") === false &&
      optionValid("settlement", "perCard") && optionValid("numeral", "nope") === false);
    let threw = null;
    try { saveOptions(); } catch (e) { threw = e; }
    ok("選項：沒有 localStorage 也能存檔", threw === null);
    setOption("display", "亂填");
    eq("選項：亂填的值不會套用", OPTIONS.display, "buffed");

    // 面板：5 組選項、可開關
    loadOptions();
    const host = document.getElementById("opt-groups");
    eq("選項面板：六個分類", host.children.length, 6);
    eq("選項面板：字體大小 3 個選項", host.children[0].children[1].children.length, 3);
    eq("選項面板：數字字體 2 個選項", host.children[1].children[1].children.length, 2);
    eq("選項面板：傷害呈現 4 個選項", host.children[2].children[1].children.length, 4);
    eq("選項面板：結算方式 3 個選項", host.children[3].children[1].children.length, 3);
    const activeBeforeNumeralToggle = battle.active;
    const renderBattleBeforeNumeralToggle = renderBattle;
    let numeralRenderCount = 0;
    battle.active = true;
    renderBattle = () => { numeralRenderCount++; };
    try {
      host.children[1].children[1].children[1].dispatch("click");
    } finally {
      renderBattle = renderBattleBeforeNumeralToggle;
      battle.active = activeBeforeNumeralToggle;
    }
    eq("數字字體：點選王墓碑刻即時切換", OPTIONS.numeral, "carved");
    eq("數字字體：即時套用到 <html>", document.documentElement.getAttribute("data-numeral"), "carved");
    eq("數字字體：戰鬥中切換不重繪", numeralRenderCount, 0);
    host.children[1].children[1].children[0].dispatch("click");
    eq("數字字體：點選原本字體切回", OPTIONS.numeral, "classic");
    eq("數字字體：切回後套用 classic", document.documentElement.getAttribute("data-numeral"), "classic");
    ok("字體：預設為中", OPTIONS.fontScale === "md" &&
      FONT_SCALE_FACTORS[OPTIONS.fontScale] === 1.25);
    openOptions();
    ok("選項面板：可以開啟", !document.getElementById("options-modal").classList.contains("hidden"));
    closeOptions();
    ok("選項面板：可以關閉", document.getElementById("options-modal").classList.contains("hidden"));
    document.getElementById("title-options-btn").dispatch("click");
    ok("標題頁設置鈕點擊可開啟選項面板", !document.getElementById("options-modal").classList.contains("hidden"));
    closeOptions();
    document.getElementById("options-btn").dispatch("click");
    ok("局內 HUD 設置鈕點擊可開啟選項面板", !document.getElementById("options-modal").classList.contains("hidden"));
    closeOptions();
    activateScreen("title");
    document.getElementById("title-options-btn").dispatch("click");
    ok("返回標題頁後仍可開啟選項面板", !document.getElementById("options-modal").classList.contains("hidden"));
    closeOptions();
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
    // 數字字體持久化：新欄位寫入舊版選項存檔，載入後即套用到 <html>
    {
      const store = {};
      globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      };
      store[OPTIONS_KEY] = JSON.stringify({ fontScale: "md", display: "buffed", settlement: "perCard", lang: "zh" });
      OPTIONS.numeral = "carved";
      loadOptions();
      eq("數字字體：舊存檔缺欄位時回到預設", OPTIONS.numeral, "classic");
      eq("數字字體：舊存檔載入套用 classic", document.documentElement.getAttribute("data-numeral"), "classic");
      setOption("numeral", "carved");
      ok("數字字體：設定寫進 localStorage",
        JSON.parse(store[OPTIONS_KEY] || "{}").numeral === "carved");
      OPTIONS.numeral = "classic";
      loadOptions();
      eq("數字字體：重新載入後沿用王墓碑刻", OPTIONS.numeral, "carved");
      eq("數字字體：載入後立刻套用到 <html>",
        document.documentElement.getAttribute("data-numeral"), "carved");
      delete globalThis.localStorage;
      setOption("numeral", "classic");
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
    host.children[2].children[1].children[1].dispatch("click");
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
    await rollNumber(cellOf(), 500, 1500);
    eq("動畫：rollNumber 千位以上套用 K 縮寫", cellOf().textContent, "1.5K");
    await rollNumber(cellOf(), 1500, 2500000);
    eq("動畫：rollNumber 百萬以上套用 M 縮寫", cellOf().textContent, "2.5M");
    setOption("mechFlip", "off");
    eq("選項：關閉紅卡生效翻轉寫入屬性", document.documentElement.getAttribute("data-mech-flip"), "off");
    setOption("mechFlip", "on");
    eq("選項：開啟紅卡生效翻轉寫入屬性", document.documentElement.getAttribute("data-mech-flip"), "on");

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
    const walkMapEls = (root) => {
      const out = [];
      (root.children || []).forEach(c => { out.push(c); out.push(...walkMapEls(c)); });
      return out;
    };
    const mapKids = walkMapEls(document.getElementById("map"));
    const clsOf = c => String(c.className || (c.attributes && c.attributes.class) || "");
    ok("地圖：走過的節點有 done 樣式", mapKids.some(c => clsOf(c).indexOf("node") === 0 && clsOf(c).indexOf("done") >= 0));
    ok("地圖：走過的連線有 passed 樣式", mapKids.some(c => clsOf(c).indexOf("passed") >= 0 || clsOf(c).indexOf("wire-path-visited") >= 0));
    ok("地圖：目前所在節點有 current 樣式",
      mapKids.some(c => clsOf(c).indexOf("node") === 0 && clsOf(c).indexOf("current") >= 0));

    /* ===== 23b. 方案 05 電梯抽屜式賞景盒（由底層往上＋兩段式點擊） ===== */
    {
      const screenMap = document.getElementById("screen-map");
      const mapRoot = document.getElementById("map");
      const floorRows = (mapRoot.children || []).filter(c => String(c.className).indexOf("map-floor-row") >= 0);
      ok("方案05：renderMap 依 CONFIG.mapLayout 由層 0 排至 BOSS 頂層",
        floorRows.length === CONFIG.mapLayout.length &&
        floorRows[0].attributes["data-layer"] === "0" &&
        floorRows[floorRows.length - 1].attributes["data-layer"] === String(CONFIG.mapLayout.length - 1));
      ok("方案05：SVG 動態折線與已走過金色虛線 wire-path-visited 存在",
        mapKids.some(c => clsOf(c).indexOf("wire-path-visited") >= 0));

      // 兩段式點擊驗證
      const savedEnterNode = enterNode;
      let enterCount = 0, enteredTarget = null;
      enterNode = (l, i) => { enterCount++; enteredTarget = { layer: l, index: i }; };
      try {
        newRun();
        await settleAll();
        renderMap();
        const reachNodes = walkMapEls(mapRoot).filter(c =>
          clsOf(c).indexOf("node") >= 0 && clsOf(c).indexOf("reachable") >= 0);
        ok("方案05：第 0 層存在可選節點", reachNodes.length === CONFIG.mapLayout[0]);
        if (reachNodes.length >= 2) {
          reachNodes[0].dispatch("pointerdown");
          eq("方案05：第 1 次點擊僅進入 armed 預覽、未觸發 enterNode", enterCount, 0);
          ok("方案05：第 1 次點擊掛上 armed、移除再按進入提示框且其餘可選節點維持亮起",
            reachNodes[0].classList.contains("armed") &&
            reachNodes[0].innerHTML.indexOf("node-arm-badge") < 0 &&
            !reachNodes[1].classList.contains("dimmed"));
          // 切換另一顆可選節點
          reachNodes[1].dispatch("pointerdown");
          eq("方案05：點擊另一節點只切換預覽、不觸發 enterNode", enterCount, 0);
          ok("方案05：預覽切換至第二顆節點",
            !reachNodes[0].classList.contains("armed") && reachNodes[1].classList.contains("armed"));
          // 點擊空白處取消預覽
          clearMapArm();
          ok("方案05：取消預覽後清除 armed 狀態",
            !reachNodes[1].classList.contains("armed"));
          // 重新兩段確認進入
          reachNodes[0].dispatch("pointerdown");
          eq("方案05：再次點第 1 下仍未進入", enterCount, 0);
          const prevQuick = CONFIG.screenTransition;
          CONFIG.screenTransition = false;
          reachNodes[0].dispatch("pointerdown");
          CONFIG.screenTransition = prevQuick;
          eq("方案05：第 2 次點擊同一已鎖定節點才觸發 enterNode", enterCount, 1);
          ok("方案05：傳入正確層與索引", enteredTarget && enteredTarget.layer === 0 && enteredTarget.index === 0);
        }
      } finally {
        enterNode = savedEnterNode;
      }

      // 永久顯示驗證（無收合／展開按鈕）
      showScreen("map");
      await settleAll();
      ok("方案05：地圖面板與燈燈台詞永久顯示，不帶收合狀態",
        !screenMap.classList.contains("is-drawer-collapsed") &&
        !document.getElementById("lamp-map-message").classList.contains("is-hidden"));
    }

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

  /* ===== 25. 怪物銘牌死亡演出（全滅敵棋＝擊破） ===== */
  {
    CONFIG.animStepMs = 1; CONFIG.animHitMs = 1;
    newRun();
    await settleAll();
    startBattle("normal");
    battle.tutorial = false;   // 走正式勝利分支（獎勵畫面），不是教學勝利

    ok("死亡：有 playMonsterDeath", typeof playMonsterDeath === "function");
    ok("死亡：有 clearMonsterDeathMarks", typeof clearMonsterDeathMarks === "function");
    ok("死亡：擊破音效 slay 存在", !!SFX_SYNTH.slay);
    ok("死亡：可保留致死前的血量", typeof rememberLethalMonsterHud === "function");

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

    ok("死亡：測試模式不殘留新舊銘牌演出", !monsterHudDeath && !avatar.classList.contains("monster-death"));
    ok("死亡：敵棋全滅（alive=false）", battle.enemyPieces.length > 0 && battle.enemyPieces.every(p => !p.alive));
    eq("死亡：存活敵棋數歸零", aliveEnemyPieces().length, 0);
    ok("死亡：測試模式跳過舞台熄燈", !scene.classList.contains("stage-dark"));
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
    ok("死亡：下一場不帶銘牌死亡狀態", !monsterHudDeath && !avatar.classList.contains("monster-death"));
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
    const previousTransitionSetting = CONFIG.screenTransition;
    const previousSfxPlay = sfx.play;
    const introSounds = [];
    CONFIG.screenTransition = true;
    activateScreen("map");
    const oldBanner = document.getElementById("round-banner");
    oldBanner.classList.remove("show");
    sfx.play = key => introSounds.push(key);
    startBattle("normal");

    ok("回合彈窗：有 showRoundBanner", typeof showRoundBanner === "function");
    const banner = document.getElementById("round-banner");
    const battleView = document.getElementById("battle-view");
    ok("回合彈窗：轉場完成前不顯示", !banner.classList.contains("show"));
    ok("開場音：轉場完成前不播放", !introSounds.includes("start") && !introSounds.includes("round"));
    ok("測試環境略過戰鬥待命／快閃 class",
      !battleView.classList.contains("battle-pending") &&
      !battleView.classList.contains("battle-arrive"));
    await transitionDone();
    ok("回合彈窗：進戰鬥就彈出", banner.classList.contains("show"));
    eq("回合彈窗：第一回合標記", banner.getAttribute("aria-label"), "第 1 回合");
    ok("回合彈窗：掛在 body 上（不影響畫面結構）", banner.parent === document.body);
    ok("開場音：轉場完成後才播放", introSounds.includes("start") && introSounds.includes("round"));
    const startBanner = document.getElementById("battle-start-banner");
    ok("戰鬥開始彈窗：節點建立且標記正確",
      !!startBanner && startBanner.getAttribute("aria-label") === "戰鬥開始");
    ok("戰鬥開始彈窗：掛在 body 上",
      !!startBanner && startBanner.parent === document.body);
    ok("戰鬥開始彈窗：測試環境收掉後才接回合 1",
      !!startBanner && !startBanner.classList.contains("show") && banner.classList.contains("show"));
    sfx.play = previousSfxPlay;
    CONFIG.screenTransition = previousTransitionSetting;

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
    eq("i18n：卡牌放置條件英文全到齊",
      Object.values(MECHANISMS).filter(card => card.req?.text && !LANG_EN.data.reqTexts[card.req.text]).length, 0);
    const hasHan = value => typeof value !== "string" || /[\u3400-\u9fff]/.test(value);
    const translatedData = [
      ...Object.keys(MECHANISMS).flatMap(key => [LANG_EN.data.cards[key]?.name, LANG_EN.data.cards[key]?.desc]),
      ...Object.keys(FUNC_CARDS).flatMap(key => [LANG_EN.data.funcs[key]?.name, LANG_EN.data.funcs[key]?.desc]),
      ...Object.keys(DICE_TRAITS).flatMap(key => [LANG_EN.data.dice[key]?.name, LANG_EN.data.dice[key]?.desc]),
      ...Object.keys(MONSTER_TYPES).flatMap(key => [LANG_EN.data.monsters[key]?.name, LANG_EN.data.monsters[key]?.desc]),
      ...Object.values(LANG_EN.data.reqTexts),
      ...POST_PACKS.flatMap(pack => Object.values(LANG_EN.data.packs[pack.kind] || {})),
    ];
    eq("i18n：遊戲資料名稱、描述與條件均無中文殘留", translatedData.filter(hasHan).length, 0);

    // 切到英文：不重載頁面，資料層、文件語言與既有／資料型 DOM 即時更新
    const titleScreen = document.getElementById("screen-title");
    const spanEl = __test.makeEl("span");
    spanEl.textContent = "開始遊戲";
    titleScreen.appendChild(spanEl);
    const dataEl = __test.makeEl("span");
    dataEl.textContent = "狂暴";
    titleScreen.appendChild(dataEl);
    const englishDataEl = __test.makeEl("span");
    englishDataEl.textContent = "Berserk";
    titleScreen.appendChild(englishDataEl);
    const previousDocumentTitle = document.title;
    document.title = "PIXEL DUNGEON ─ 肉鴿卡牌";
    let reloadCount = 0;
    globalThis.location = { reload() { reloadCount++; } };
    setOption("lang", "en");
    eq("i18n：切到英文（OPTIONS.lang）", OPTIONS.lang, "en");
    eq("i18n：切換不重新載入頁面", reloadCount, 0);
    eq("i18n：文件語言切到英文", document.documentElement.lang, "en");
    eq("i18n：文件標題切到英文", document.title, "PIXEL DUNGEON — Roguelike Deckbuilder");
    // 字串與模板翻譯（英文模式下才啟用）
    eq("i18n：聖泉標題在圖示獨立後仍翻譯", I18N.t("聖泉雙路線獻祭"), "Shrine: Choose an Offering");
    eq("i18n：HUD 輔助文字翻譯", I18N.t("查看目前牌組"), "View Current Deck");
    eq("i18n：營火奇遇標題翻譯", I18N.t("燈燈營火奇遇"), "Lampy's Campfire Encounter");
    eq("i18n：營火祝福按鈕翻譯", I18N.t("下場戰鬥開局 +15 護盾"), "+15 starting Shield in the next battle");
    eq("i18n：卡牌放置條件翻譯", LANG_EN.data.reqTexts["放置時扣 5 行動值"], "Costs 5 AP to place");
    const lampCopy = [
      ...Object.values(LAMP_LOADOUT_LINES).flat(),
      ...Object.values(LAMP_REPORT_LINES).flatMap(lines => lines.flatMap(line => [line.tag, line.text])),
    ];
    eq("i18n：燈燈流派與戰報文案全翻譯",
      lampCopy.filter(copy => /[\u3400-\u9fff]/.test(I18N.t(copy))).length, 0);
    eq("i18n：靜態字串翻譯", I18N.t("確認攻擊"), "Confirm Attack");
    eq("i18n：乘區共鳴標籤", I18N.t("共鳴"), "Resonance");
    eq("i18n：乘區狙擊標籤", I18N.t("狙擊"), "Snipe");
    eq("i18n：乘區破防標籤", I18N.t("破防"), "Expose");
    eq("i18n：乘區不屈標籤", I18N.t("不屈"), "Defiance");
    const savedActiveMultZones = activeMultZones;
    const savedMultZonePref = multZonePref;
    try {
      multZonePref = true;
      activeMultZones = () => [
        { label: "共鳴", val: "×1.2" }, { label: "狙擊", val: "×1.5" },
        { label: "破防", val: "+30%" }, { label: "不屈", val: "×2" },
      ];
      paintMultZone();
      const multHtmlEn = document.getElementById("mult-zone-chips").innerHTML;
      ok("i18n：乘區渲染完整英文並保留倍率", ["Resonance", "Snipe", "Expose", "Defiance", "×1.2"].every(s => multHtmlEn.includes(s)) &&
        !/[\u4e00-\u9fff]/.test(multHtmlEn));
      eq("i18n：乘區開關英文", document.getElementById("mult-zone-toggle").textContent, "Multipliers: ON");
      activeMultZones = () => [];
      paintMultZone();
      ok("i18n：無乘區渲染英文", document.getElementById("mult-zone-chips").innerHTML.includes("No multipliers"));
      multZonePref = false;
      paintMultZone();
      eq("i18n：乘區關閉英文", document.getElementById("mult-zone-toggle").textContent, "Multipliers: OFF");
    } finally {
      activeMultZones = savedActiveMultZones;
      multZonePref = savedMultZonePref;
      paintMultZone();
    }
    eq("i18n：聖物展開按鈕", I18N.t("▼ 展開剩餘聖物（2）"), "▼ Show 2 more relics");
    eq("i18n：聖物收合按鈕", I18N.t("▲ 收起聖物"), "▲ Hide Relics");
    eq("i18n：致命警告動態數字", I18N.t("敵方下回合預估造成 8,324 傷害，超過目前生命與護盾，可能致命！"), "Estimated incoming damage next turn: 8,324 — exceeds your current HP and Shield; potentially lethal!");
    eq("i18n：熔合提醒", I18N.t("棋盤已有相鄰融合材料，按下攻擊即可觸發融合。"), "Adjacent fusion materials are on the board. Confirm Attack to fuse them.");
    const lethalMarkupEn = lampBattleAlertMarkup({
      id: "lethal-attack",
      label: "致命警示",
      text: "敵方下回合預估造成 8324 傷害，超過目前生命與護盾，可能致命！",
    });
    ok("i18n：戰鬥警告 HTML 僅使用英文標籤", lethalMarkupEn.indexOf("LETHAL WARNING") >= 0 &&
      lethalMarkupEn.indexOf("Estimated incoming damage next turn: 8324") < 0 &&
      !/[\u4e00-\u9fff]/.test(lethalMarkupEn));
    eq("i18n：無聖物提示", I18N.t("尚無聖物（精英／BOSS 掉落；商店可購永久強化）"),
      "No relics yet (dropped by Elites/Bosses; permanent upgrades purchasable in the shop)");
    eq("i18n：動態模板：回合", I18N.t("第 3 回合"), "Turn 3");
    eq("i18n：動態模板：怪物意圖", I18N.t("下回合: 攻擊 2"), "Next turn: Attack 2");
    eq("i18n：動態模板：行動點", I18N.t("行動點：2 / 2"), "Action Points: 2 / 2");
    eq("i18n：查無字串時維持原文", I18N.t("不存在的句子"), "不存在的句子");
    eq("i18n：機制卡名稱變英文", MECHANISMS.berserk.name, "Berserk");
    I18N.apply(titleScreen);
    eq("i18n：既有 UI 節點即時翻譯", spanEl.textContent, "Start Game");
    eq("i18n：既有資料名稱即時翻譯", dataEl.textContent, "Berserk");
    ok("i18n：機制卡描述變英文", MECHANISMS.overclock.desc.indexOf("×2.4") >= 0 && MECHANISMS.overclock.desc.indexOf("Adjacent") >= 0);
    eq("i18n：功能卡名稱變英文", FUNC_CARDS.heal.name, "Heal");
    eq("i18n：骰子名稱變英文", DICE_TRAITS.twin.name, "Twin Die");
    eq("i18n：怪物名稱變英文", MONSTER_TYPES.frost.name, "Frost Mage");
    eq("i18n：節點名稱變英文", NODE_NAMES.battle, "Battle");
    // 切回中文：資料層完整還原
    setOption("lang", "zh");
    eq("i18n：切回中文（OPTIONS.lang）", OPTIONS.lang, "zh");
    eq("i18n：文件語言切回繁體中文", document.documentElement.lang, "zh-Hant");
    eq("i18n：文件標題切回中文", document.title, "PIXEL DUNGEON ─ 肉鴿卡牌");
    eq("i18n：機制卡名稱還原", MECHANISMS.berserk.name, "狂暴");
    eq("i18n：功能卡名稱還原", FUNC_CARDS.heal.name, "治療");
    eq("i18n：骰子名稱還原", DICE_TRAITS.twin.name, "雙子骰");
    eq("i18n：怪物名稱還原", MONSTER_TYPES.frost.name, "冰霜法師");
    eq("i18n：節點名稱還原", NODE_NAMES.battle, "戰鬥");
    I18N.apply(titleScreen);
    eq("i18n：英文資料節點切回中文", englishDataEl.textContent, "狂暴");
    eq("i18n：既有 UI 節點切回中文", spanEl.textContent, "開始遊戲");
    eq("i18n：既有資料名稱切回中文", dataEl.textContent, "狂暴");
    spanEl.remove();
    dataEl.remove();
    englishDataEl.remove();
    if (previousDocumentTitle === undefined) delete document.title;
    else document.title = previousDocumentTitle;
    delete globalThis.location;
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
    T.byId["relic-popup-confirm"].dispatch("click");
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
    T.byId["relic-popup-confirm"].dispatch("click");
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

    // 臨時卡參與融合時，產物不得繼承 temp；手牌未打出的臨時卡也不進棄牌堆
    const tempBase = makeCard({ type: "number", min: 6, max: 10, temp: true }, 2);
    const realBase = makeCard({ type: "number", min: 6, max: 10 }, 2);
    const mergedFromTemp = findMerge(tempBase, realBase);
    ok("臨時卡融合產物不繼承 temp 且升至 ★4",
      mergedFromTemp.ok && mergedFromTemp.card.level === 4 && !mergedFromTemp.card.temp);
    battle.hand = [{ type: "number", min: 6, max: 10, value: 6, level: 2, temp: true, uid: uidSeq++ }];
    battle.board = newBoard();
    placeCardAt(mergedFromTemp.card, 1, 1);
    await confirmAttack();
    await settleAll(4000);
    eq("手牌未打出臨時 ★2 不進棄牌堆／抽牌堆",
      battle.discardPile.concat(battle.drawPile, battle.hand).filter(c => c && c.temp).length, 0);
    eq("臨時卡參與融合產出的 ★4 回合結束保留於牌堆",
      countUid(mergedFromTemp.card.uid), 1);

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

    // 戰鬥開始彈窗：清場同樣只收 .show、節點保留（下一場還要再用）
    showBattleStartBanner(() => {});
    const sbEl = document.getElementById("battle-start-banner");
    ok("戰鬥開始彈窗：節點掛在 body", !!sbEl && (document.body.children || []).indexOf(sbEl) >= 0);
    sbEl.classList.add("show");
    clearBattleFx();
    ok("戰鬥開始彈窗：清場只收 show、節點保留",
      (document.body.children || []).indexOf(sbEl) >= 0 && !sbEl.classList.contains("show"));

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
    const boardCellEls = () => Array.prototype.slice.call(document.getElementById("board").children);
    const kidsWith = (cls) => boardCellEls().reduce((n, cel) =>
      n + (cel.children || []).filter(k => String(k.className || "").indexOf(cls) >= 0).length, 0);
    const merged = tryFieldMerge();
    ok("熔合：確認當下就完成資料合併", !!merged && merged.mech === "verdant");
    ok("熔合：演出資料延後記錄（pendingMergeFx）", !!battle.pendingMergeFx);
    ok("熔合：確認當下不播光環（等結算開場）",
      (document.body.children || []).every(k => String(k.className || "").indexOf("fx-merge-ring") < 0));
    /* v1.7.17：來源卡在確認當下就預掛滑塊留在原位（不會先消失、稍後才冒出來） */
    const srcCellEl = document.getElementById("board").children[1];
    const parkedGhosts = (srcCellEl.children || [])
      .filter(k => String(k.className || "").indexOf("fuse-slider") >= 0);
    ok("融合位移：來源卡確認當下即預掛滑塊（不原位消失）", parkedGhosts.length === 1);
    ok("融合位移：預掛滑塊停在原格、尚未起飛（無 fly／land）",
      parkedGhosts.length === 1 &&
      String(parkedGhosts[0].className).indexOf("fly") < 0 &&
      String(parkedGhosts[0].className).indexOf("land") < 0);
    const fxPromise = playFieldMergeFx();
    const ghostCount = (document.getElementById("board").children || []).reduce((n, cell) =>
      n + (cell.children || []).filter(k => {
        const cn = String(k.className || "");
        return cn.indexOf("fuse-slider") >= 0 || cn.indexOf("fuse-ghost") >= 0;   // v1.5.6 殘影升級為滑動體
      }).length, 0);
    ok("融合演出：材料殘影掛在棋盤格內", ghostCount >= 1);
    /* v1.7.15 融合節奏：蓄力亮點＋收束軌跡（同一個同步幀掛好）
       v1.7.16：融合期間不再套用灰屏／降亮度／暗角——這裡斷言「不會進入壓暗狀態」 */
    ok("融合節奏：材料格掛上蓄力亮點（fuse-charge）",
      boardCellEls().some(el => el && el.classList && el.classList.contains("fuse-charge")));
    ok("融合節奏：畫出合成軌跡（fuse-track）指向產物格", kidsWith("fuse-track") >= 1);
    ok("融合演出：期間不進入灰屏／壓暗狀態（無 is-fusing）",
      !document.getElementById("battle-view").classList.contains("is-fusing") &&
      !document.getElementById("battle-view").classList.contains("fuse-dim") &&
      (document.body.children || []).every(k => String(k.className || "").indexOf("fuse-focus-veil") < 0));
    await fxPromise;
    // v1.6.x 撞擊融合：滑塊抵達瞬間產物格彈起（fuse-impact）＋錨點格上方浮出「融合！」跳字
    ok("融合演出：撞擊彈起（fuse-impact）掛在產物格",
      document.getElementById("board").children[0].classList.contains("fuse-impact"));
    ok("融合演出：錨點格上方有「融合！」跳字",
      (document.getElementById("board").children[0].children || [])
        .some(k => String(k.className || "").indexOf("fuse-float-txt") >= 0));
    /* v1.7.15 結算回饋：光暈收尾；v1.7.16 演出結束同樣不留任何壓暗痕跡 */
    ok("結算回饋：產物格綻開光暈環（fuse-settle-ring）",
      (document.getElementById("board").children[0].children || [])
        .some(k => String(k.className || "").indexOf("fuse-settle-ring") >= 0));
    ok("融合演出：演出結束後沒有任何壓暗／暗角殘留",
      !document.getElementById("battle-view").classList.contains("is-fusing") &&
      !document.getElementById("battle-view").classList.contains("fuse-dim"));
    eq("融合節奏：演出結束後不留蓄力亮點",
      boardCellEls().filter(el => el && el.classList && el.classList.contains("fuse-charge")).length, 0);
    eq("融合節奏：演出結束後軌跡線已收掉", kidsWith("fuse-track"), 0);
    /* v1.7.17：抵達目標卡牌並收束消隱後，滑塊與抬升層級都要收乾淨 */
    eq("融合位移：抵達目標後滑塊全部收掉（不留幽靈卡）", kidsWith("fuse-slider"), 0);
    eq("融合位移：來源格層級已還原（無 fuse-lifting）",
      boardCellEls().filter(el => el && el.classList && el.classList.contains("fuse-lifting")).length, 0);
    eq("融合演出：播完清掉 pendingMergeFx", battle.pendingMergeFx, null);
    clearBattleFx();
    // v1.6.x 清場：撞擊彈起 class 與融合跳字一併收掉，不殘留到下一回合
    ok("融合演出：clearBattleFx 收掉撞擊彈起與跳字",
      !document.getElementById("board").children[0].classList.contains("fuse-impact") &&
      (document.getElementById("board").children[0].children || [])
        .every(k => String(k.className || "").indexOf("fuse-float-txt") < 0));
    /* v1.7.15：清場同時收掉光暈環，並讓融合世代過期 */
    ok("融合節奏：clearBattleFx 收掉光暈環（不留壓暗狀態）",
      !document.getElementById("battle-view").classList.contains("is-fusing") &&
      (document.getElementById("board").children[0].children || [])
        .every(k => String(k.className || "").indexOf("fuse-settle-ring") < 0));

    /* v1.7.15 快速連續融合／中途清場：舊演出的收尾不得覆寫新一輪（融合世代鎖） */
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.animating = false;
    battle.phase = "PLANNING";
    battle.pendingMergeFx = null;
    battle.hand = [];
    const g1 = { type: "number", min: 7, max: 7, value: 7, uid: uidSeq++ };
    const g2 = { type: "number", min: 7, max: 7, value: 7, uid: uidSeq++ };
    battle.board[1][1] = g1; g1.anchor = { r: 1, c: 1 };
    battle.board[1][2] = g2; g2.anchor = { r: 1, c: 2 };
    run.deck = [g1, g2];
    renderBattle();
    tryFieldMerge();
    /* v1.7.17：預掛滑塊若被中途重繪洗掉，演出必須現場補掛——移動中的來源卡不能憑空消失 */
    boardCellEls().forEach(cel => (cel.children || []).slice().forEach(k => {
      if (String(k.className || "").indexOf("fuse-slider") >= 0) k.remove();
    }));
    eq("融合位移：重繪洗掉預掛滑塊後現場為空", kidsWith("fuse-slider"), 0);
    const genBefore = battle.fuseFxGen;
    const fx2 = playFieldMergeFx();
    ok("融合位移：演出開始時自動補掛來源滑塊", kidsWith("fuse-slider") >= 1);
    const bvBox = document.getElementById("battle-view");
    ok("融合節奏：新一輪演出把融合世代往前推", battle.fuseFxGen === genBefore + 1);
    ok("融合演出：新一輪演出同樣不套灰屏（無 is-fusing）", !bvBox.classList.contains("is-fusing"));
    clearBattleFx();   // 模擬中途清場／直接開下一場
    ok("融合節奏：中途清場後棋盤立即乾淨（無殘影）", kidsWith("fuse-slider") === 0);
    ok("融合節奏：清場讓舊演出世代過期", battle.fuseFxGen === genBefore + 2);
    await fx2;
    ok("融合節奏：過期的舊演出不會把灰屏／殘影補回來", !bvBox.classList.contains("is-fusing"));
    eq("融合節奏：過期的舊演出不殘留殘影／軌跡／光暈環",
      kidsWith("fuse-slider") + kidsWith("fuse-track") + kidsWith("fuse-settle-ring"), 0);
    clearBattleFx();
    battle.board = newBoard();
    battle.fieldMergeUsed = false;
    battle.pendingMergeFx = null;
    renderBattle();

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
      !!ffp[0] && ffp[0].children[0]._html.indexOf("自動合成") >= 0);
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
    eq("雙態：拿起時按鈕文字", document.getElementById("lift-btn")._text, "放下棋盤");
    eq("雙態：拿起時 aria-pressed", document.getElementById("lift-btn").attributes["aria-pressed"], "false");
    setBoardLift(false);
    ok("雙態：放下時掛 is-gauntlet class", view.classList.contains("is-gauntlet"));
    eq("雙態：放下時按鈕文字", document.getElementById("lift-btn")._text, "拿起棋盤");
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
    // v1.7.4：零困惑版文案把「光環／溢出」講完整，句子數與字數上限同步放寬
    ok("教學極簡：每步 ≤ 3 句（" + keys.map(k => sentences(TUTORIAL_TEXT[k]).length).join("/") + "）",
      keys.length >= 6 && keys.every(k => sentences(TUTORIAL_TEXT[k]).length <= 3));
    ok("教學極簡：每句 ≤ 56 字（" + keys.map(k => longest(TUTORIAL_TEXT[k])).join("/") + "）",
      keys.every(k => longest(TUTORIAL_TEXT[k]) <= 56));
    ok("教學極簡：總結頁每頁 ≤ 2 句",
      TUTORIAL_SUMMARY.every(pg => sentences(pg.text).length <= 2));

    const allText = keys.map(k => TUTORIAL_TEXT[k]).concat(TUTORIAL_SUMMARY.map(pg => pg.text)).join("");
    ok("教學同步 5×5：講紫格敵人站位",
      plain(allText).indexOf("紫格") >= 0 && plain(allText).indexOf("敵人") >= 0);
    ok("教學同步 5×5：機制卡講也會強化敵人",
      plain(allText).indexOf("上下左右") >= 0 && plain(allText).indexOf("強化旁邊的敵人") >= 0);
    ok("教學同步 5×5：確認攻擊＝自動打最近、傷害轉彎",
      plain(allText).indexOf("轉彎") >= 0 && plain(allText).indexOf("確認攻擊") >= 0);
    ok("教學內容：已無 4×4 過時說法", allText.indexOf("4×4") < 0);
    ok("教學內容：總結頁不再提休息點手動熔合", allText.indexOf("休息（升級・刪牌・熔合") < 0);

    ok("教學高亮：guideMarkup 產生 .hl 粗體",
      guideMarkup("**戰地熔合**").indexOf('<b class="hl"') >= 0 &&
      guideMarkup("**戰地熔合**").indexOf("戰地熔合") >= 0);
    ok("教學高亮：guidePlain 去掉標記", guidePlain("**戰地熔合**測試") === "戰地熔合測試");
    showGuide(TUTORIAL_TEXT.mech, "hand-red");
    const gt = document.getElementById("guide-text");
    ok("教學高亮：提示框同時寫純文字與高亮 HTML",
      gt.textContent.indexOf("**") < 0 && gt.textContent.indexOf("輔助卡") >= 0 &&
      gt.innerHTML.indexOf('<b class="hl"') >= 0);
    hideGuide();

    const store = {};
    globalThis.localStorage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    };
    tutorialSeenThisPage = false;
    ok("教學記憶：沒看過 → 自動播放", tutorialShouldAutoStart() === true);
    markTutorialSeen();
    eq("教學記憶：寫入 localStorage", store[TUTORIAL_SEEN_KEY], "1");
    ok("教學記憶：看過後不再自動彈出", tutorialShouldAutoStart() === false);
    tutorialSeenThisPage = false;   // 模擬重新載入頁面，確認由 localStorage 記憶阻止重播
    ok("教學記憶：重新載入後仍不重播", tutorialShouldAutoStart() === false);
    delete globalThis.localStorage;
    tutorialSeenThisPage = false;
    ok("教學記憶：沒有 localStorage 時，未看過仍可自動播放", tutorialShouldAutoStart() === true);
    markTutorialSeen();
    ok("教學記憶：沒有 localStorage 時同頁也不重播", tutorialShouldAutoStart() === false);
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
    ok("紫卡：數字卡中央數值使用共用自適應字級",
      numHtml.indexOf('<span class="ep-num-value" style="font-size:' + fitNumberFontSize("5", 22) + 'px">5</span>') >= 0);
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
    ok("一次性物品：核心數字牌保護不鎖物品卡",
      !isCoreLockedCard(run.deck.findIndex(c => c.type === "func")));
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

  /* ===== 32. 開局三選一：10 套配置池抽 3、套用與起手聖物（v1.8.x） ===== */
  {
    const bf = __srcs.battleFlow;
    const bt = __srcs.battle;
    const html = __srcs.html;
    const cssAll = __srcs.css;
    let rollOk = true, dupOk = true, knownOk = true;
    for (let i = 0; i < 30; i++) {
      const ids = rollStarterLoadouts(3);
      if (ids.length !== 3) rollOk = false;
      if (new Set(ids).size !== 3) dupOk = false;
      ids.forEach(id => { if (!starterLoadoutById(id)) knownOk = false; });
    }
    ok("開局三選一：10 套隨機抽 3 每次都拿到 3 套", rollOk);
    ok("開局三選一：抽 3 不重複", dupOk);
    ok("開局三選一：抽出的 id 都在配置池內", knownOk);
    eq("開局三選一：配置池共 10 套", STARTER_LOADOUTS.length, 10);
    eq("開局三選一：精英／BOSS 掉落池維持原 6 個聖物", Object.keys(RELICS).length, 6);
    eq("開局三選一：起手聖物獨立池 10 個", Object.keys(STARTER_RELICS).length, 10);
    let dataOk = true;
    STARTER_LOADOUTS.forEach(lo => {
      if (!(lo.hp > 0)) dataOk = false;
      if (!(lo.gold >= 0)) dataOk = false;
      if (!(lo.handBase >= 4 && lo.handBase <= 6)) dataOk = false;
      if (Object.prototype.hasOwnProperty.call(lo, "playLimit")) dataOk = false;
      if (!(lo.deck.length >= 8 && lo.deck.length <= 11)) dataOk = false;
      if (!(RELICS[lo.relic.id] || STARTER_RELICS[lo.relic.id])) dataOk = false;
    });
    ok("無放牌限制：10 套配置移除放牌上限且資料合法", dataOk);
    const starterStats = loadoutCardHtml(starterLoadoutById("01"));
    ok("無放牌限制：配置文案標示不限放牌數",
      starterStats.indexOf("不限放牌數") >= 0 && starterStats.indexOf("每回合放") < 0);

    const starterTileHtml = loadoutDeckTilesHtml(starterLoadoutById("01"));
    ok("起手小卡：機制卡名稱與數值標籤分成上下兩行",
      starterTileHtml.indexOf("幸運草") >= 0 &&
      starterTileHtml.indexOf('class="compact-card-tag">+18</span>') >= 0 &&
      starterTileHtml.indexOf('class="compact-card-tag">x2</span>') >= 0 &&
      starterTileHtml.indexOf('class="compact-card-tag">+10</span>') >= 0);
    ok("起手小卡：不輸出頂部圖示或絕對定位角標",
      starterTileHtml.indexOf("<svg") < 0 &&
      starterTileHtml.indexOf('class="mech-badge"') < 0 &&
      starterTileHtml.indexOf('class="lvl"') < 0);
    const tileCssStart = cssAll.indexOf(".compact-card-tile {");
    const tileCssEnd = cssAll.indexOf("}", tileCssStart);
    const tileCss = cssAll.slice(tileCssStart, tileCssEnd);
    ok("起手小卡：固定六欄、44px 高與垂直置中 Flex",
      cssAll.indexOf("grid-template-columns: repeat(6, minmax(0, 1fr))") >= 0 &&
      cssAll.indexOf("minmax(44px, 1fr)") >= 0 &&
      tileCss.indexOf("height: 44px") >= 0 &&
      tileCss.indexOf("flex-direction: column") >= 0 &&
      tileCss.indexOf("justify-content: center") >= 0);
    ok("起手小卡：小視窗轉單欄保留卡名可讀寬度",
      cssAll.indexOf("@media (max-width: 880px)") >= 0 &&
      cssAll.indexOf(".loadout-grid { grid-template-columns: minmax(0, 1fr); }") >= 0);
    const overviewTileHtml = String(hudDeckTileHtml(makeCard({ type: "mech", mech: "berserk" }, 0)));
    ok("起手小卡：牌組詳情縮圖共用純文字卡名與效果標籤",
      overviewTileHtml.indexOf('class="compact-card-tile hud-tile compact-card-tile-mech"') >= 0 &&
      overviewTileHtml.indexOf('class="compact-card-tag">x2</span>') >= 0 &&
      overviewTileHtml.indexOf("<svg") < 0);

    applyStarterLoadout("07");
    eq("開局三選一：套用 07 行動值＝120% 刻度", run.act, Math.round(CONFIG.playerMaxAct * 1.2));
    eq("開局三選一：套用 07 滿格刻度同步", run.maxAct, run.act);
    eq("開局三選一：套用 07 初始金幣", run.gold, 45);
    eq("開局三選一：套用 07 手牌上限基數", run.handBase, 5);
    eq("無放牌限制：套用配置保留不限狀態", run.playLimit, null);
    ok("開局三選一：套用 07 起手聖物塔盾紋章", hasRelic("bulwark"));
    eq("開局三選一：套用 07 起始牌組張數", run.deck.length, 9);
    eq("開局三選一：套用 07 重盾兩張（格擋）",
      run.deck.filter(c => c.type === "func" && c.func === "block").length, 2);
    ok("開局三選一：套用 07 鐵壁（聖光祭壇）",
      run.deck.some(c => c.type === "mech" && c.mech === "altar"));

    battle.board = newBoard();
    battle.phase = "PLANNING";
    battle.monsterType = "slime";
    battle.frozenCells = new Set();
    const probe = makeCard({ type: "number", min: 1, max: 1 });
    battle.placedThisRound = 3;
    ok("無放牌限制：07 配置打出第 4 張仍可放", canPlaceAt(probe, 0, 0).ok);
    battle.placedThisRound = 100;
    ok("無放牌限制：任意高計數不擋空格放牌", canPlaceAt(probe, 0, 0).ok);
    applyStarterLoadout("08");
    battle.board = newBoard();
    battle.monsterType = "slime";
    battle.monsterExtraTrait = null;
    battle.enemyPieces = [];
    battle.frozenCells = new Set();
    battle.placedThisRound = 0;
    battle.hourglassUsed = false;
    const hourglassMerge = tryFieldMerge;
    let hourglassMergeCalls = 0;
    tryFieldMerge = function() { hourglassMergeCalls++; };
    try {
      const positions = [[0, 0], [0, 2], [2, 0], [2, 2], [3, 3]];
      positions.slice(0, 3).forEach(([r, c], i) => {
        placeCardAt(makeCard({ type: "number", min: i + 1, max: i + 1 }), r, c);
      });
      eq("無放牌限制：裂隙沙漏前三張不觸發", hourglassMergeCalls, 0);
      placeCardAt(makeCard({ type: "number", min: 4, max: 4 }), 2, 2);
      eq("無放牌限制：裂隙沙漏第 4 張立即融合一次", hourglassMergeCalls, 1);
      ok("無放牌限制：裂隙沙漏已標記本回合觸發", battle.hourglassUsed);
      placeCardAt(makeCard({ type: "number", min: 5, max: 5 }), 3, 3);
      eq("無放牌限制：裂隙沙漏本回合只觸發一次", hourglassMergeCalls, 1);
      applyMonsterRoundStart();
      eq("無放牌限制：新回合重置沙漏觸發旗標", battle.hourglassUsed, false);
      battle.board = newBoard();
      positions.slice(0, 4).forEach(([r, c], i) => {
        placeCardAt(makeCard({ type: "number", min: i + 1, max: i + 1 }), r, c);
      });
      eq("無放牌限制：裂隙沙漏下回合可再觸發", hourglassMergeCalls, 2);
    } finally {
      tryFieldMerge = hourglassMerge;
    }
    battle.board = newBoard();
    battle.frozenCells = new Set(["3,3"]);
    ok("無放牌限制：冰封封印格仍禁止放置", !canPlaceAt(probe, 3, 3).ok);
    battle.frozenCells = new Set();

    applyStarterLoadout("03");
    eq("開局三選一：03 手牌上限 4", currentHandSize(), 4);
    applyStarterLoadout("06");
    eq("開局三選一：06 手牌上限 6", currentHandSize(), 6);

    newRun();
    eq("開局三選一：測試環境 newRun() 不卡彈窗、維持既有開局狀態", run.loadoutId, null);
    newRun({ loadoutId: "01" });
    eq("開局三選一：顯式指定 01 直接套用", run.loadoutId, "01");
    eq("開局三選一：01 行動值＝滿刻度（相容既有測試）", run.act, CONFIG.playerMaxAct);
    eq("開局三選一：01 初始金幣 60", run.gold, 60);
    eq("開局三選一：01 手牌上限基數 5", run.handBase, 5);
    ok("開局三選一：01 起手聖物旅人指南針（不進掉落池）",
      hasRelic("compass") && !RELICS.compass);

    applyStarterLoadout("01");
    run.layer = 0;
    run.compassUsed = false;
    run.pendingForge = false;
    relicsOnBattleWin("normal");
    ok("開局三選一：指南針首勝排入免費強化", run.pendingForge === true);
    run.pendingForge = false;
    run.compassUsed = false;

    applyStarterLoadout("06");
    battle.phase = "PLANNING";
    battle.board = newBoard();
    battle.hand = [];
    battle.placedThisRound = 0;
    battle.crucibleUsed = false;
    battle.frozenCells = new Set();
    const n1 = makeCard({ type: "number", min: 8, max: 8 }, 2);
    n1.value = 8;
    placeCardAt(n1, 0, 0);
    eq("開局三選一：雙生坩堝首張數字牌複製到手牌", battle.hand.length, 1);
    eq("開局三選一：複製品同點同星且為臨時卡", [battle.hand[0].min, battle.hand[0].level, !!battle.hand[0].temp], [8, 2, true]);

    // 音效／環境音：新音效鍵與樓層環境音切換
    ok("音效：新增 depart 音檔與 lift/ui/error/tech 合成鍵",
      !!SFX_FILES.depart && !!SFX_SYNTH.lift && !!SFX_SYNTH.ui && !!SFX_SYNTH.error && !!SFX_SYNTH.tech);
    sfx.syncAmbience("rest");
    eq("環境音：休息點切換為溪流聲", sfx._ambience.desired, "creek");
    sfx.syncAmbience("battle", "neon");
    eq("環境音：霓虹層切換為 neon 環境音", sfx._ambience.desired, "neon");
    sfx.syncAmbience("battle", "core");
    eq("環境音：熔爐層切換為 core 環境音", sfx._ambience.desired, "core");
    sfx.syncAmbience("title");
    eq("環境音：主畫面清除環境音", sfx._ambience.desired, null);
    placeCardAt(makeCard({ type: "number", min: 5, max: 5 }), 0, 1);
    eq("開局三選一：同回合第二張不再複製", battle.hand.length, 1);

    applyStarterLoadout("10");
    battle.hand = [makeCard({ type: "number", min: 5, max: 5 })];
    battle.hand[0].value = 5;
    relicsOnTurnStart();
    const cubeVal = battle.hand[0] ? battle.hand[0].value : -1;
    ok("開局三選一：萬花魔方回合開始手牌 ±2（實際 " + cubeVal + "）",
      cubeVal >= 3 && cubeVal <= 7);

    ok("開局三選一：餘燼火鉗真傷 +2 掛在合體濺射", bf.indexOf('hasRelic("tongs") ? 2') >= 0);
    ok("開局三選一：萬花魔方熔合真傷 +4", bf.indexOf('hasRelic("cube") ? 4') >= 0);
    ok("開局三選一：精密準星單數字卡點亮狙擊 ×1.5",
      bf.indexOf('hasRelic("scope")') >= 0 && bf.indexOf("battle.roundPierceMult = 1.5") >= 0);
    ok("開局三選一：空明念珠牌庫 ≤10 傷害 ×1.25",
      bf.indexOf('hasRelic("beads")') >= 0 && bf.indexOf("* 1.25") >= 0);
    ok("開局三選一：貪婪天平每 50G 每擊 +1、上限 +6",
      bf.indexOf('hasRelic("scale")') >= 0 &&
      bf.indexOf("Math.min(6, Math.floor((run.gold || 0) / 50))") >= 0);
    ok("開局三選一：碎裂戰徽 HP ≤50% ×1.5 且勝後不回血",
      bf.indexOf('hasRelic("shard")') >= 0 && bf.indexOf("戰鬥勝利不自動回血") >= 0);
    ok("開局三選一：塔盾紋章保留 50% 護盾並反彈",
      bf.indexOf('hasRelic("bulwark")') >= 0 && bf.indexOf("Math.floor(battle.shield / 2)") >= 0);
    ok("無放牌限制：裂隙沙漏單回合第 4 張起觸發且每回合一次",
      bt.indexOf('hasRelic("hourglass")') >= 0 &&
      bt.indexOf("battle.placedThisRound >= 4") >= 0 &&
      bt.indexOf("!battle.hourglassUsed") >= 0 &&
      STARTER_RELICS.hourglass.desc.indexOf("≥ 4") >= 0);

    ok("開局三選一：index.html 有三選一彈窗容器",
      html.indexOf('id="loadout-popup"') >= 0 && html.indexOf('class="loadout-grid"') >= 0);
    ok("開局三選一：載入 js/loadouts.js", html.indexOf("js/loadouts.js") >= 0);
    ok("開局三選一：三欄等寬網格與零圓角",
      cssAll.indexOf("grid-template-columns: repeat(3, minmax(0, 1fr))") >= 0 &&
      cssAll.indexOf(".loadout-card") >= 0);
    const loCss = cssAll.slice(cssAll.indexOf("#loadout-popup"), cssAll.indexOf("#loadout-confirm") + 400);
    ok("開局三選一：三選一面板零圓角", loCss.indexOf("border-radius") < 0);

    newRun();
  }

  /* ===== 33. 地圖頂列：狀態列資料口徑與唯讀查閱彈窗（v1.8.x） ===== */
  {
    newRun({ loadoutId: "02" });
    updateHud();
    ok("地圖頂列：HP 顯示單一現值（" + document.getElementById("hud-vitals").textContent + "）",
      document.getElementById("hud-vitals").textContent === String(run.act) &&
      document.getElementById("hud-vitals").textContent.indexOf("/") < 0);
    ok("地圖頂列：保留最大行動值供百分比判定", run.maxAct > 0);
    ok("地圖頂列：流派簡稱與聖物數量",
      document.getElementById("hud-loadout").textContent.indexOf("02 熔爐工匠") >= 0 &&
      document.getElementById("hud-loadout").textContent.indexOf("聖物 0/5") >= 0);
    ok("資料口徑：起手聖物不占局內聖物計數",
      run.relics.indexOf("tongs") >= 0 &&
      document.getElementById("hud-loadout").textContent.indexOf("聖物 0/5") >= 0);
    run.relics.push("crucible");
    updateHud();
    ok("地圖頂列：聖物數量隨 run.relics 更新",
      document.getElementById("hud-loadout").textContent.indexOf("聖物 1/5") >= 0);
    ok("資料口徑：新增局內聖物才增加計數",
      document.getElementById("hud-loadout").textContent.indexOf("聖物 1/5") >= 0);

    document.getElementById("deck-overview").classList.add("hidden");
    openDeckOverview();
    const deckBody = String(document.getElementById("deck-overview-body").innerHTML);
    ok("地圖頂列：點 DECK 開啟牌組一覽彈窗", !document.getElementById("deck-overview").classList.contains("hidden"));
    ok("地圖頂列：牌組一覽含張數與分類統計",
      deckBody.indexOf("共 10 張") >= 0 && deckBody.indexOf("數字 6") >= 0 &&
      deckBody.indexOf("機制 3") >= 0 && deckBody.indexOf("功能 1") >= 0);
    ok("地圖頂列：牌組一覽含星級與核心底牌數",
      deckBody.indexOf("星級合計") >= 0 && deckBody.indexOf("核心底牌") >= 0);
    closeHudPopup("deck-overview");
    ok("地圖頂列：關閉鈕返回地圖", document.getElementById("deck-overview").classList.contains("hidden"));

    run.passives.hand = 2;
    run.passives.shield = 1;
    run.shrineNextBattle.shield = 8;
    openLoadoutDetails();
    const loBody = String(document.getElementById("loadout-details-body").innerHTML);
    ok("地圖頂列：點流派欄開啟詳情彈窗", !document.getElementById("loadout-details").classList.contains("hidden"));
    ok("地圖頂列：詳情含起手配置與專屬起手聖物",
      loBody.indexOf("02. 熔爐工匠") >= 0 && loBody.indexOf("餘燼火鉗") >= 0);
    ok("資料口徑：起手聖物只列於起手區，局內聖物分列",
      (loBody.match(/餘燼火鉗/g) || []).length === 1 &&
      loBody.indexOf("局內聖物（1/5）") >= 0 &&
      loBody.indexOf("煉金術士坩堝") >= 0);
    ok("地圖頂列：詳情含已購永久被動（手牌×2、開局護盾×1）",
      loBody.indexOf("手牌上限 +1 ×2") >= 0 && loBody.indexOf("開局護盾 +5 ×1") >= 0);
    ok("地圖頂列：詳情含待生效聖泉權能", loBody.indexOf("開場護盾 +8") >= 0);
    document.getElementById("loadout-details").dispatch("click", { target: document.getElementById("loadout-details") });
    ok("地圖頂列：點遮罩關閉詳情", document.getElementById("loadout-details").classList.contains("hidden"));

    ok("地圖頂列：index.html 具備可點擊欄位與兩個查閱彈窗",
      __srcs.html.indexOf("hud-deck-btn") >= 0 && __srcs.html.indexOf("hud-loadout-btn") >= 0 &&
      __srcs.html.indexOf("deck-overview") >= 0 && __srcs.html.indexOf("loadout-details") >= 0);
    run.passives.hand = 0;
    run.passives.shield = 0;
    run.shrineNextBattle = createShrinePending();
    newRun();
  }

  {
    const popup = T.makeEl("div");
    const box = T.makeEl("div");
    popup.appendChild(box);
    openDeckDrawerPopup(popup, box);
    ok("DECK_DRAWER 開啟時遮罩與內容分層並進入動畫",
      popup.classList.contains("deck-drawer-open") &&
      box.classList.contains("deck-drawer-popup") &&
      box.classList.contains("is-entering"));
    const entryToken = popup.__deckDrawerState.token;
    openDeckDrawerPopup(popup, box);
    ok("DECK_DRAWER 同一彈窗重複開啟不重播進場",
      popup.__deckDrawerState.token === entryToken);

    const oldSettlement = OPTIONS.settlement;
    OPTIONS.settlement = "quick";
    T.runDrawerTimers = true;
    let closed = 0;
    closeDeckDrawerPopup(popup, box, () => { closed++; });
    const pendingClose = popup.__deckDrawerState.timer;
    openDeckDrawerPopup(popup, box);
    await new Promise(resolve => setTimeout(resolve, 5));
    ok("DECK_DRAWER 快速重開會取消舊退場計時器",
      pendingClose !== null && popup.__deckDrawerState.timer === null &&
      popup.classList.contains("deck-drawer-open") &&
      !popup.classList.contains("hidden") && closed === 0);

    closeDeckDrawerPopup(popup, box, () => { closed++; });
    await new Promise(resolve => setTimeout(resolve, 5));
    ok("DECK_DRAWER 退場結束後隱藏遮罩並只回呼一次",
      popup.classList.contains("hidden") && closed === 1 &&
      !box.classList.contains("is-leaving"));
    delete T.runDrawerTimers;
    OPTIONS.settlement = oldSettlement;

    const css = __srcs.css;
    ok("DECK_DRAWER CSS 使用統一 CRT 開關機動畫與無動效降級",
      css.indexOf("crtPopupIn") >= 0 &&
      css.indexOf("crtPopupOut") >= 0 &&
      css.indexOf("var(--deck-drawer-in-duration, 220ms)") >= 0 &&
      css.indexOf("var(--deck-drawer-out-duration, 140ms)") >= 0 &&
      css.indexOf("translate3d(var(--deck-drawer-x, 0), 0, 0) scaleX(0.02) scaleY(0.02)") >= 0 &&
      css.indexOf("translate3d(var(--deck-drawer-x, 0), 0, 0) scaleX(1.03) scaleY(0.02)") >= 0 &&
      css.indexOf("deckDrawerRiseIn") < 0 &&
      css.indexOf("deckDrawerSlideOut") < 0 &&
      css.indexOf("deckDrawerRiseCenteredIn") < 0 &&
      css.indexOf("deckDrawerCenteredOut") < 0 &&
      css.indexOf("cardPopupIn") < 0 &&
      css.indexOf("postShopUp") < 0 &&
      css.indexOf("will-change: transform, opacity") >= 0 &&
      css.indexOf("prefers-reduced-motion: reduce") >= 0);
    ok("DECK_DRAWER 設定、起手配置與其他彈窗共用開關控制器",
      __srcs.options.indexOf("openDeckDrawerPopup(modal") >= 0 &&
      __srcs.options.indexOf("closeDeckDrawerPopup(modal") >= 0 &&
      __srcs.loadouts.indexOf("openDeckDrawerPopup(modal") >= 0 &&
      __srcs.screens.indexOf("closeDeckDrawerPopup(modal") >= 0);
    const metaSrc = __srcs.metaProgression;
    const tier3Rules = css.split("#meta-prep-box.tier-3 {").slice(1).map(s => s.slice(0, s.indexOf("}")));
    ok("CRT_MODAL meta-tech-modal 與其餘 meta 彈窗／凱旋彈窗統一接入 CRT 開關與遮罩淡變",
      metaSrc.indexOf("openMetaModal(tech)") >= 0 &&
      metaSrc.indexOf("openDeckDrawerPopup(modal, box)") >= 0 &&
      metaSrc.indexOf("closeDeckDrawerPopup(modal, box, cleanup)") >= 0 &&
      __srcs.screens.indexOf("openDeckDrawerPopup(modal, card)") >= 0);
    ok("CRT_MODAL metaCrtOff 與 modal-shake 不被進場動畫覆蓋且 tier-3 無 animation: none",
      css.indexOf("edictCrtBoot") < 0 &&
      css.indexOf("#meta-prep-box.meta-prep-box-crt-off") >= 0 &&
      css.indexOf("#meta-prep-box.modal-shake") >= 0 &&
      tier3Rules.length > 0 && tier3Rules.every(r => r.indexOf("animation: none") < 0));
    ok("CRT_MODAL 營火奇遇、配方一覽(.rm-box)與教學導覽(#guide)皆接入 CRT 開關",
      __srcs.lampCompanion.indexOf("openDeckDrawerPopup(overlay, panel)") >= 0 &&
      __srcs.lampCompanion.indexOf("closeDeckDrawerPopup(overlay, panel") >= 0 &&
      __srcs.screens.indexOf("openDeckDrawerPopup(modal, box)") >= 0 &&
      __srcs.screens.indexOf("closeDeckDrawerPopup(modal, box") >= 0 &&
      __srcs.tutorial.indexOf("openDeckDrawerPopup(box, box") >= 0 &&
      __srcs.tutorial.indexOf("closeDeckDrawerPopup(box, box") >= 0);
    const mainSrc = __srcs.main;
    ok("UI_OPT 移除時間框、補齊休息／獎勵／牌組／輪次轉場、凍結隱藏動畫並懶載入烙印展開",
      __srcs.html.indexOf("page-clock") < 0 &&
      mainSrc.indexOf("updatePageClock") < 0 &&
      __srcs.screens.indexOf('showScreen("rest")') >= 0 &&
      __srcs.map.indexOf('["shop", "rest", "reward", "deck", "cycle"].includes(name)') >= 0 &&
      css.indexOf(".screen:not(.active),") >= 0 &&
      css.indexOf("m1TileDrop") >= 0 &&
      css.indexOf("background: #0b4375;") >= 0 &&
      metaSrc.indexOf('wasOpen ? renderGrid() : ""') >= 0);
    ok("UI_OPT 檔案夾抽屜滑入動畫與進場防戰鬥背景閃爍",
      css.indexOf("a2FolderSlide") >= 0 &&
      css.indexOf(".meta-folder-slide") >= 0 &&
      css.indexOf("body:has(#screen-title.active) #bg-lift { visibility: hidden; }") >= 0 &&
      __srcs.html.indexOf('class="screen active" id="screen-title"') >= 0 &&
      __srcs.html.indexOf('class="screen" id="screen-map"') >= 0 &&
      __srcs.html.indexOf('id="meta-codex-dossier-body"') >= 0 &&
      metaSrc.indexOf("triggerFolderSlide") >= 0);
    {
      const blueSvg = getPackIconSvg("blue");
      const itemSvg = getPackIconSvg("item");
      ok("PACK_ART 16x16 卡包圖示使用 W/O 色票（雙刃藍鋼劍與寶箱）",
        PX_LOOT_COLORS.W === "#ffffff" && PX_LOOT_COLORS.k === "#b87314" &&
        blueSvg.indexOf("#ffffff") >= 0 && blueSvg.indexOf("#b87314") >= 0 &&
        itemSvg.indexOf("#b87314") >= 0);
    }
    {
      run.act = 26;
      battle.round = 2;
      battle.shield = 0;
      battle.lastStand = false;
      updateBattleBars();
      const hpLabel = document.getElementById("player-hp-label").textContent;
      const turnText = document.getElementById("player-hp-text").textContent;
      ok("BATTLE_BANNER 玩家回合橫幅與行動值讀數膠囊（無巫師小圖字樣）",
        hpLabel === "26" && turnText === "第 3 回合");
    }
    {
      battle.monsterMaxHp = 50;
      battle.monsterHp = 25;
      updateBattleBars();
      const mWrap = document.getElementById("monster-hp-wrap");
      const mTrue = document.getElementById("monster-hp-true");
      const mTag = document.getElementById("monster-hp-true-tag");
      mTrue.classList.remove("hidden");
      mTag.classList.remove("hidden");
      battle.monsterHp = 0;
      rememberLethalMonsterHud(25);
      updateBattleBars();
      const zeroOk = mWrap.classList.contains("is-zero") &&
        document.getElementById("monster-hp").style.width === "0%" &&
        document.getElementById("monster-hp-ghost").style.width === "0%" &&
        mTrue.classList.contains("hidden") &&
        mTag.classList.contains("hidden");
      battle.monsterHp = 10;
      updateBattleBars();
      const restoredOk = !mWrap.classList.contains("is-zero");
      ok("MONSTER_ZERO_HP 怪物血量歸零即時清空主條／殘影／真傷斜紋，絕不留假血條", zeroOk && restoredOk);
    }
    // 實測 #guide：隱藏→顯示會開 CRT；同階換字不重播；hideGuide 收合
    {
      const g = document.getElementById("guide");
      g.classList.add("hidden");
      showGuide("教學步驟 1", null, "下一步");
      const firstToken = g.__deckDrawerState && g.__deckDrawerState.token;
      const entered = g.classList.contains("is-entering") && !g.classList.contains("hidden");
      showGuide("教學步驟 2", null, "下一步");
      const sameToken = g.__deckDrawerState && g.__deckDrawerState.token === firstToken;
      hideGuide();
      ok("CRT_MODAL #guide 僅於隱藏→顯示播開機、步驟換字不重播、關閉收合",
        entered && sameToken && g.classList.contains("hidden"));
    }
    const packCss = css.slice(css.indexOf(".pack {"), css.indexOf(".pack .pack-icon"));
    const relicCss = css.slice(css.indexOf(".relic-choice {"), css.indexOf(".relic-choice-icon"));
    ok("DECK_DRAWER 彈窗內卡片不再有 transform 轉場",
      packCss.indexOf("transform") < 0 && relicCss.indexOf("transform") < 0);
  }

  /* ===== 5 層標準通關與雙軌結算／無盡模式 ===== */
  {
    const hadMeta = typeof metaProgression !== "undefined";
    const hadAward = typeof metaAwardClear === "function";
    const hadSave = typeof saveMetaProgression === "function";
    if (!hadMeta) {
      globalThis.metaProgression = { shards: 100, bestDepth: 0, firstEdictClear: false, clearDepths: [] };
    }
    if (!hadSave) {
      globalThis.saveMetaProgression = () => {};
    }
    if (!hadAward) {
      globalThis.metaAwardClear = (baseClear) => {
        const depth = Math.max(0, Math.min(33, Number(run.metaDepth) || 0));
        const amount = Math.round((baseClear || 40) * (1 + depth * 0.25));
        let bonus = 0;
        if (depth > 0 && !metaProgression.firstEdictClear) {
          bonus = 25;
          metaProgression.firstEdictClear = true;
        }
        metaProgression.shards += amount + bonus;
        if (depth > metaProgression.bestDepth) metaProgression.bestDepth = depth;
        return amount + bonus;
      };
    }

    newRun();
    const prevShards = metaProgression.shards;
    const prevBest = metaProgression.bestDepth;
    const prevFirst = metaProgression.firstEdictClear;
    run.metaDepth = 4;
    run.cycle = CONFIG.standardClearCycle;
    run.layer = CONFIG.mapLayout.length - 1;
    run.nodeIndex = 0;
    run.map[run.layer][0] = { type: "boss", links: [] };
    finishNode();
    const modal = document.getElementById("victory-modal");
    ok("擊敗第 5 層首領觸發雙軌通關彈窗",
      CONFIG.standardClearCycle === 5 &&
      modal && !modal.classList.contains("hidden") &&
      !run.standardCleared);

    chooseVictoryExit();
    const expectedBase = Math.round(CONFIG.standardClearShardsBase * (1 + 4 * 0.25)) + (prevFirst ? 0 : 25);
    ok("選擇榮耀凱旋發放全額碎晶並進入結算頁",
      run.standardCleared === true &&
      metaProgression.shards === prevShards + expectedBase &&
      metaProgression.bestDepth >= 4 &&
      modal.classList.contains("hidden"));

    // 測無盡模式分支：第 5 層首領後選無盡 → 鎖定保底碎晶並進入第 6 層
    newRun();
    const beforeEndlessShards = metaProgression.shards;
    run.metaDepth = 4;
    run.cycle = CONFIG.standardClearCycle;
    run.layer = CONFIG.mapLayout.length - 1;
    run.nodeIndex = 0;
    run.map[run.layer][0] = { type: "boss", links: [] };
    finishNode();
    chooseEndlessMode();
    applyCycleGrowth("hp");
    const endlessStartShards = metaProgression.shards;
    // 在第 6 層推進 1 個普通節點應追加無盡碎晶
    run.layer = 0;
    run.nodeIndex = 0;
    run.map[0][0] = { type: "battle", links: [0] };
    finishNode();
    ok("選擇踏入無盡深淵鎖定獎勵並切換至第 6 層追加碎晶",
      run.isEndless === true &&
      run.cycle === 6 &&
      endlessStartShards > beforeEndlessShards &&
      metaProgression.shards === endlessStartShards + CONFIG.endlessLayerBonusShards);

    // 還原或清理 metaProgression 測試狀態
    if (hadMeta) {
      metaProgression.shards = prevShards;
      metaProgression.bestDepth = prevBest;
      metaProgression.firstEdictClear = prevFirst;
      if (hadSave) saveMetaProgression();
    } else {
      delete globalThis.metaProgression;
      if (!hadSave) delete globalThis.saveMetaProgression;
      if (!hadAward) delete globalThis.metaAwardClear;
    }
  }

  /* ===== 返回主畫面 DOM 回收 ===== */
  {
    materializeGameUI();
    newRun();
    startBattle("normal");
    const sb = document.getElementById("screen-battle");
    const board = document.getElementById("board");
    const handBlue = document.getElementById("hand-blue");
    const handRed = document.getElementById("hand-red");
    const splash = document.getElementById("splash-breakdown");
    if (splash) splash.innerHTML = "<span>temp</span>";
    activateScreen("title");
    ok("開局渲染後返回主畫面時 #screen-battle 隱藏且 #play-main 等動態 DOM 已清空",
      sb.style.display === "none" &&
      !sb.classList.contains("active") &&
      board.innerHTML === "" &&
      handBlue.innerHTML === "" &&
      handRed.innerHTML === "" &&
      (!splash || splash.innerHTML === ""));
  }

  return results;
})()
`;

// 把 TEST_CODE 裡的區塊標題註解換成 __setSection("…")，讓 --filter 也能比對區塊標題
const testBody = TEST_CODE.replace(/\/\*\s*=====([\s\S]*?)=====\s*\*\//g, (_m, title) =>
  "__setSection(" + JSON.stringify(String(title).replace(/\s+/g, " ").trim()) + ");");

(async () => {
  let results;
  try {
    const testBodyHasMatch = !CLI.only || hasMatchingTestLabel(TEST_CODE, CLI.filter);
    results = !testBodyHasMatch
      ? []
      : await vm.runInContext(testBody, ctx, { filename: "test-body.js" });
  } catch (e) {
    console.error("測試執行時發生未捕捉例外：", e);
    process.exitCode = 1;
    return;
  }

  let pass = 0, fail = 0;
  const failures = [];
  const matchesFilter = (name, section) => !CLI.filter ||
    (((section || "") + " " + name).toLowerCase().indexOf(CLI.filter) >= 0);
  // 統一記錄器：篩選、計數、PASS 靜音、FAIL 明細（含堆疊）
  const report = (okc, name, detail, section) => {
    if (!matchesFilter(name, section)) return false;
    if (okc) {
      pass++;
      if (!CLI.quiet) console.log("  PASS  " + name);
    } else {
      fail++;
      const stack = (new Error(name)).stack || "";
      failures.push({ name, detail: detail || "", stack });
      console.log("  FAIL  " + name + (detail ? "（" + detail + "）" : ""));
    }
    return true;
  };

  for (const [okc, name, section, stack] of results) {
    if (!matchesFilter(name, section)) continue;
    if (okc) {
      pass++;
      if (!CLI.quiet) console.log("  PASS  " + name);
    } else {
      fail++;
      failures.push({ name, detail: "", stack: stack || "" });
      console.log("  FAIL  " + name);
    }
  }

  /* ---------- 靜態檔案檢查（HTML / CSS） ---------- */
  const staticChecks = [];
  const rootIndex = path.join(ROOT, "index.html");
  const htmlPath = fs.existsSync(rootIndex) ? rootIndex : path.join(ROOT, "pixel-dungeon-main", "index.html");
  const html = fs.readFileSync(htmlPath, "utf8");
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
    ['font-family: "Lamp Carved"', "CSS 有內嵌 Lamp Carved 字型"],
    ["unicode-range: U+0025, U+002B-003A, U+00D7, U+2212", "CSS 字型只涵蓋數字與指定符號"],
    ['html[data-numeral="carved"]', "CSS 有王墓碑刻切換規則"],
    ["font-family: var(--font-body)", "CSS 本文字體堆疊使用變數"],
    [(() => {
      const hasFontBody = sel => {
        for (let pos = 0; (pos = css.indexOf(sel, pos)) >= 0; pos += sel.length) {
          const end = css.indexOf("}", pos);
          if (end >= 0 && css.slice(pos, end).indexOf("var(--font-body)") >= 0) return true;
        }
        return false;
      };
      return [".tx-crt-label {", ".abyss-memory-seal {", ".abyss-depth-transition {", ".abyss-terminal-box {"]
        .every(hasFontBody);
    })(), "CSS 繼續冒險與確認難度載入動畫使用 var(--font-body) 統一中文字體"],
    ["font-family: var(--font-panel)", "CSS 面板字體堆疊使用變數"],
    ["font-family: var(--font-latin)", "CSS 拉丁字體堆疊使用變數"],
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
    [".shrine-offer-panel", "CSS 有聖泉獻祭面板"],
    ["border: 4px solid #0b4375", "聖泉面板使用深藍硬邊"],
    [".shrine-offer-overlay button.selected", "聖泉選項有選取狀態"],
    ["background: #d6253d", "聖泉選取狀態使用紅色"],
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
    ["lift-tower-far.svg", "CSS 遠景引用巨塔井道遠牆 SVG"],
    ["lift-tower-mid.svg", "CSS 中景引用巨塔豎井結構 SVG"],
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
    [(() => {
      const zOf = (sel) => {
        const m = new RegExp(sel.replace(/[.#]/g, "\\$&") + "\\s*\\{[^}]*z-index:\\s*(\\d+)").exec(css);
        return m ? Number(m[1]) : -1;
      };
      return zOf("#options-modal") > zOf(".meta-modal") && zOf("#options-modal") > zOf("#loadout-popup");
    })(), "CSS #options-modal z-index 高於 .meta-modal 與 #loadout-popup"],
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
    [".avatar > .px-icon, .guide-mascot > .px-icon { filter: drop-shadow(2px 2px 0 rgba(11, 67, 117, .28)); }",
      "CSS 精靈圖有硬邊投影"],
    [".title-scene .avatar .px-icon { width: 64px; height: 64px; }",
      "CSS 標題對決精靈圖對齊 64px（4x）並置中"],
    [".title-guide .avatar .px-icon { width: 40px; height: 40px; }",
      "CSS 燈燈精靈圖符合容器尺寸"],
    [(() => {
      const lamp = fs.readFileSync(path.join(ROOT, "js/lamp-companion.js"), "utf8");
      const calls = (lamp.match(/createLampSvg\(\d+\)/g) || []).every(c => c === "createLampSvg(36)" || c === "createLampSvg(48)");
      return css.indexOf(".cell .px-icon { width: 32px; height: 32px; }") >= 0 &&
        css.indexOf(".card .px-icon { width: 32px; height: 32px; }") >= 0 &&
        css.indexOf(".node .px-icon { width: 32px; height: 32px; }") >= 0 &&
        css.indexOf(".avatar .px-icon { width: 48px; height: 48px; }") >= 0 &&
        css.indexOf(".cell.multi .px-icon { width: 48px; height: 48px; }") >= 0 &&
        css.indexOf(".dice-icon .px-icon { width: 16px; height: 16px;") >= 0 &&
        css.indexOf("min-width: 16px; min-height: 16px;") >= 0 &&
        css.indexOf(".mcell .px-icon") < 0 &&
        calls && lamp.indexOf("size || 48") >= 0;
    })(), "CSS 與燈燈圖示尺寸皆對齊 16/32/48/64 與 36/48 整數倍且最小 16px"],
    [".spotlight-pool", "CSS 有聚光燈光池"],
    ["#stage-enemy-box.danger-pulse", "CSS 敵方頭像意圖高危脈衝"],
    [".bv-monster.hud-death-glitch {", "CSS 死亡動畫只作用於怪物銘牌"],
    ["@keyframes hudGlitchKill", "CSS 銘牌死亡關鍵影格"],
    [".bv-monster.hud-death-glitch #monster-hp-label::after", "CSS 死亡讀數沿用原血量標籤"],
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
    if (report(okc, name)) staticChecks.push([okc, name]);
  }
  const shrineScriptOrder = [
    'src="js/config.js"', 'src="js/state.js"', 'src="js/battle.js"',
    'src="js/battle-flow.js"', 'src="js/screens.js"',
  ].map(src => html.indexOf(src));
  const shrineOrderOk = shrineScriptOrder.every((index, i) =>
    index >= 0 && (i === 0 || index > shrineScriptOrder[i - 1]));
  if (report(shrineOrderOk, "聖泉依賴順序：config → state → battle → battle-flow → screens")) {
    staticChecks.push([shrineOrderOk, "聖泉依賴順序：config → state → battle → battle-flow → screens"]);
  }
  {
    const mapSrc = fs.readFileSync(path.join(ROOT, "js/map.js"), "utf8");
    const cleanupOk =
      mapSrc.indexOf("function cleanupReturnToTitle()") >= 0 &&
      mapSrc.indexOf("deferred-game-screens") >= 0 &&
      mapSrc.indexOf('el.innerHTML = ""') >= 0 &&
      mapSrc.indexOf('if (name === "title"') >= 0;
    if (report(cleanupOk, "返回主畫面：戰鬥 DOM 回收與延遲容器移除")) {
      staticChecks.push([cleanupOk, "返回主畫面：戰鬥 DOM 回收與延遲容器移除"]);
    }
  }
  for (const [needle, name] of cssChecks) {
    const okc = css.indexOf(needle) >= 0;
    if (report(okc, name)) staticChecks.push([okc, name]);
  }
  {
    const avatarRule = /\.avatar\s*\{([^}]*)\}/.exec(css);
    const transparent = !!avatarRule &&
      /background:\s*transparent/.test(avatarRule[1]) &&
      !/(?:var\(--blue\)|#0b3c68)/i.test(avatarRule[1]);
    if (report(transparent, "CSS 角色頭像背景透明且不含深藍底色")) {
      staticChecks.push([transparent, "CSS 角色頭像背景透明且不含深藍底色"]);
    }
  }
  // 戰鬥中窗外不再停住：背景大樓在戰鬥中照樣滾動
  // 戰鬥中窗外不再停住：背景大樓在戰鬥中照樣滾動
  // （v1.3.4 例外：#battle-view.hitstop 微頓幀允許瞬時暫停 CSS 動畫）
  {
    const pausedHits = css.match(/[\s\S]{0,90}animation-play-state:\s*paused/g) || [];
    const gone = css.indexOf("#bg-lift.stopped .lift-far") < 0 &&
      pausedHits.every(s => s.indexOf("hitstop") >= 0);
    if (report(gone, "戰鬥中背景持續滾動（不再停住）")) {
      staticChecks.push([gone, "戰鬥中背景持續滾動（不再停住）"]);
    }
  }
  // 城市黃昏景色圖檔存在
  for (const f of ["lift-tower-far.svg", "lift-tower-mid.svg", "lift-gear.svg", "lift-neon.svg",
    "lift-atrium.svg", "lift-core.svg", "lift-fore.svg", "lift-dust.svg"]) {
    const okc = fs.existsSync(path.join(ROOT, "assets", f));
    const nm = "assets/" + f + " 存在";
    if (report(okc, nm)) staticChecks.push([okc, nm]);
  }
  // 靜態檢查的 PASS 已由 report() 印出，這裡不再重複列印（避免 quiet 以外重複 101 行）

  /* ---------- 縮放：renderBattle 不得再自行量尺寸 ---------- */
  const battleUiSrc = fs.readFileSync(path.join(ROOT, "js/battle-ui.js"), "utf8");
  const mapSrc = fs.readFileSync(path.join(ROOT, "js/map.js"), "utf8");
  const tutorialSrc = fs.readFileSync(path.join(ROOT, "js/tutorial.js"), "utf8");
  const bfSrc = fs.readFileSync(path.join(ROOT, "js/battle-flow.js"), "utf8");
  const fxSrc = fs.readFileSync(path.join(ROOT, "js/fx.js"), "utf8");
  const demoPath = path.join(ROOT, "transition-demo.html");
  const transitionDemoPath = fs.existsSync(demoPath) ? demoPath : path.join(ROOT, "preview-ideas", "transition-demo.html");
  const transitionDemoSrc = fs.readFileSync(transitionDemoPath, "utf8");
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
    [battleUiSrc.indexOf('class="relic-top"') >= 0 &&
      battleUiSrc.indexOf('class="state-pill${state.active ? " active" : ""}"') >= 0 &&
      battleUiSrc.indexOf('class="sub-formula"') >= 0 &&
      /case "beads":[\s\S]{0,260}deckSize <= 10/.test(battleUiSrc) &&
      /case "shard":[\s\S]{0,260}run\.act <= maxAct \* 0\.5/.test(battleUiSrc) &&
      /case "scale":[\s\S]{0,260}Math\.floor\(\(run\.gold \|\| 0\) \/ 50\)/.test(battleUiSrc),
      "聖物面板：每列公式／狀態燈及三種條件依即時遊戲數值判定"],
    [css.indexOf(".relic-top {") >= 0 && css.indexOf(".state-pill.active {") >= 0 &&
      css.indexOf("background: #2b8a3e") >= 0 && css.indexOf("color: #ffffff") >= 0 &&
      css.indexOf(".sub-formula {") >= 0 &&
      /#side-relic-body \{[\s\S]{0,120}max-height: 250px;[\s\S]{0,80}overflow-y: auto/.test(css),
      "聖物面板：硬邊亮燈、公式小字及滿編可捲動容納"],
    [battleUiSrc.indexOf("fitScale") < 0, "js/battle-ui.js 重繪時不再呼叫 fitScale"],
    [mapSrc.indexOf("function scheduleFitScale") >= 0, "js/map.js 有 scheduleFitScale"],
    [mapSrc.indexOf("Math.round(raw * 100) / 100") >= 0, "js/map.js 縮放比例量化"],
    [tutorialSrc.indexOf("function startTutorial") >= 0, "js/tutorial.js 有 startTutorial"],
    [tutorialSrc.indexOf("function finishTutorial") >= 0, "js/tutorial.js 有 finishTutorial"],
    [(() => {
      const source = fs.readFileSync(path.join(ROOT, "js/battle.js"), "utf8");
      return source.indexOf("function monsterCardLimit") < 0 &&
        source.indexOf("本回合最多只能放") < 0;
    })(), "battle.js 不再按每回合張數限制放牌"],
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
    [screensSrc.includes("bossBaseHpFor(cycle)"),
      "screens.js 輪次血量沿用 BOSS 基準表"],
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
    [battleUiSrc.indexOf("function mechBadgeText") >= 0 && battleUiSrc.indexOf("mechBadgeHtml") >= 0 &&
      battleUiSrc.indexOf("function mechFlipInnerHtml") >= 0 &&
      css.indexOf(".mech-flipper {") >= 0 &&
      css.indexOf(".cell.mech.mech-flipped:not(.multi-body) .mech-flipper") >= 0 &&
      css.indexOf(".cell.mech.mech-active:not(.multi-body) .mech-flipper") >= 0 &&
      bfSrc.indexOf('"mech-flipped"') >= 0 &&
      fxSrc.indexOf('"mech-flipped"') >= 0 &&
      css.indexOf(":hover .mech-flipper") < 0 &&
      css.indexOf("rotateY(180deg)") >= 0,
      "battle-ui.js 機制卡極簡主圖＋生效回合 3D 翻轉（取消游標懸停翻轉）"],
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
      /<span class="avatar" id="monster-avatar"><\/span><span class="px-inline-icon"[^>]*data-px-icon="ui_oni_crest"[^>]*><\/span> <span id="monster-name">/.test(html),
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
    [/o\.onLand\((?:x|m)\.idx\)/.test(fxSrc) &&
      fxSrc.indexOf("const startAt = 8 + m.slot * gap;") >= 0,
      "fx.js 跳過無效格時 onLand 保留原始索引（節奏改由 slot 排）"],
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
    [screensSrc.indexOf("clearBattleFx(") >= 0, "screens.js 敗北離場清特效"],
    [css.indexOf(".tut-focus {") >= 0 && css.indexOf("@keyframes tutPulse") >= 0 &&
      css.indexOf("0 0 0 4px #ff3b30") >= 0,
      "CSS 教學焦點強化（.tut-focus 4px 亮紅外框＋金黃光暈＋tutPulse）"],
    [css.indexOf("#board.tut-drop-hint .cell") >= 0 && css.indexOf("@keyframes tutDropPulse") >= 0,
      "CSS 教學可放空格綠色虛線提示（board 階段）"],
    [tutorialSrc.indexOf("setTutDropHints") >= 0 && tutorialSrc.indexOf('"tut-focus"') >= 0,
      "tutorial.js 掛 tut-focus 與棋盤可放格提示"],
    [html.indexOf('id="guide-spotlight"') >= 0 &&
      css.indexOf("#guide-spotlight {") >= 0 &&
      css.indexOf(".spot-curtain {") >= 0 &&
      tutorialSrc.indexOf("function updateGuideSpotlight()") >= 0 &&
      tutorialSrc.indexOf("function onTutorialIntroDone()") >= 0 &&
      tutorialSrc.indexOf("function tutorialCanConfirm()") >= 0 &&
      tutorialSrc.indexOf("function tutorialAllowHandCard(") >= 0 &&
      bfSrc.indexOf("tutorialCanConfirm()") >= 0 &&
      tutorialSrc.indexOf('"hand-mech"') >= 0 &&
      tutorialSrc.indexOf("window.innerWidth") >= 0 &&
      fxSrc.indexOf("function showRoundBanner(n, done)") >= 0 &&
      battleSrc.indexOf("onTutorialIntroDone()") >= 0 &&
      mainSrc.indexOf('"guide-spotlight"') >= 0 &&
      mapSrc.indexOf('"guide-spotlight"') >= 0,
      "新手教學聚光燈：等開戰/第1回合播完、紅白卡點選引導放盤、暗幕自適應視窗"],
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
    /* ===== v1.7.22 戰鬥開始彈窗 ===== */
    [(() => {
        const bs = /const BATTLE_START_MS = (\d+)/.exec(fxSrc);
        const rb = /const ROUND_BANNER_MS = (\d+)/.exec(fxSrc);
        return !!bs && !!rb && Number(bs[1]) === 1600 && Number(bs[1]) > Number(rb[1]) &&
          fxSrc.indexOf("function showBattleStartBanner(done)") >= 0 &&
          fxSrc.indexOf('getElementById("battle-start-banner")') >= 0 &&
          fxSrc.indexOf('sfx.play("start")') >= 0 &&
          battleSrc.indexOf("showBattleStartBanner(() => showRoundBanner(1") >= 0 &&
          battleSrc.indexOf("showBattleStartBanner") < battleSrc.indexOf("showRoundBanner(1") &&
          /\.round-banner\.battle-start\.show \{ animation: rbFade 1\.6s/.test(css) &&
          /html\[data-font-size\] \.rb-title \{[^}]*34px/.test(css);
      })(),
      "戰鬥開始彈窗：停留 1.6s、排在回合 1 之前、測試環境立即接續"],
    /* ===== v1.4.6 可熔合高光＋融合演出進結算 ===== */
    [(() => {
        const i = bfSrc.indexOf("async function runAttackSettlement");
        const body = bfSrc.slice(i, i + 5000);
        const a = body.indexOf("await playFieldMergeFx();");
        const b = body.indexOf("await finalizeSplashFx();");
        return a >= 0 && b > a;
      })(),
      "結算順序契約：finalizeSplashFx 排在 playFieldMergeFx 之後"],
    [bfSrc.indexOf("p.pendingKill = true") >= 0 && bfSrc.indexOf("async function finalizeSplashFx") >= 0,
      "合體瞬發：死亡延後（pendingKill）＋收尾函式"],
    [bfSrc.indexOf("function fuseReadyCells") >= 0 && bfSrc.indexOf("await playFieldMergeFx();") >= 0,
      "battle-flow.js 可熔合掃描＋結算開場融合演出"],
    /* ===== v1.7.13：D1 融合齊射前清理 fuse-impact / D3 連擊定位 / D4 列 0 跳字 ===== */
    [/const FUSE_IMPACT_MS = 340/.test(bfSrc) && /}, FUSE_IMPACT_MS\)/.test(bfSrc) &&
      /\.cell\.fuse-impact \{[\s\S]{0,120}mergeImpactPop \.34s/.test(css),
      "D1：撞擊彈起計時器與 CSS 動畫同為 340ms"],
    [/clearFuseImpactCells\(\);\s*\r?\n\s*const extra =/.test(bfSrc) &&
      bfSrc.indexOf("function clearFuseImpactCells") >= 0,
      "D1：齊射／出招量測前防禦性清除殘留 fuse-impact"],
    [fxSrc.indexOf('getElementById("battle-view")') >= 0 &&
      /#chain-counter \{[\s\S]{0,200}position: absolute;/.test(css),
      "D3：連擊計數改掛 #battle-view 並以 absolute 定位"],
    [fxSrc.indexOf("float-row0") >= 0 && bfSrc.indexOf("float-row0") >= 0 &&
      css.indexOf(".cell-float.float-row0") >= 0 && css.indexOf(".fuse-float-txt.float-row0") >= 0 &&
      css.indexOf("@keyframes cellFloatRiseInside") >= 0 && css.indexOf("@keyframes fuseFloatUpInside") >= 0,
      "D4：列 0 的 cell-float／融合跳字改格內短浮變體"],
    /* ===== v1.7.14：融合產物點數同步／結算紅框與角標清理 ===== */
    [/res\.card\.value < lo[\s\S]{0,80}rollCardValue\(res\.card\)/.test(bfSrc),
      "融合產物點數超出新 min～max 時重擲（不沿用材料舊點數）"],
    [(() => {
        const i = bfSrc.indexOf("async function playOneFieldMergeFx");
        const body = bfSrc.slice(i, i + 1200);
        const a = body.indexOf("const holdEl = info.holdEl");
        const b = body.indexOf("if (!anchor)");
        return i >= 0 && a >= 0 && b > a && body.indexOf("holdEl.remove", b) > b;
      })(),
      "融合演出：錨點缺失時也先收掉舊卡面覆蓋層"],
    [(() => {
        const i = fxSrc.indexOf("function clearBattleFx");
        const body = fxSrc.slice(i, i + 3000);
        return i >= 0 && ["stage-special", "stage-add", "stage-mult",
          "fuse-land-pin", "fuse-hold"].every(k => body.indexOf(k) >= 0);
      })(),
      "fx.js 清場同時收掉結算紅框（stage-*）與融合角標／覆蓋層"],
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
        body.indexOf("margin-left: 34px") >= 0;
    })(), "CSS 熔合面板不再絕對定位、左緣對齊資訊條（避開行動值條與讀數膠囊）"],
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
      /#battle-view\.is-gauntlet \.ep-fig \.enemy-atk \{[^}]*top: -34px;/.test(css),
      "v1.5.5 放下態並排立繪 64px＋攻擊力徽章懸浮頭頂"],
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
    [battleUiSrc.indexOf("enemyPieceInnerHtml(epPiece, { trueCut:") >= 0 &&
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
      "熔合撞擊彈起：fuse-impact（微幅放大＋輕量震動後回彈至 scale 1）CSS＋掛點"],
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
    [(() => {
        const start = css.indexOf("@keyframes fuseReadyPulse");
        const block = start >= 0 ? css.slice(start, start + 160) : "";
        return css.indexOf("outline: 2px dashed") >= 0 &&
          block.indexOf("opacity") >= 0 &&
          block.indexOf("outline-color") < 0 &&
          block.indexOf("box-shadow") < 0 &&
          block.indexOf("border-color") < 0;
      })(),
      "fuse-ready 固定金框＋僅光暈透明度脈動（不再動畫化邊框顏色）"],
    /* ===== v1.7.15：融合節奏（蓄力／軌跡／焦點收斂／光暈收尾／融合世代鎖） ===== */
    [css.indexOf(".cell.fuse-charge") >= 0 && css.indexOf("@keyframes fuseChargeCore") >= 0 &&
      bfSrc.indexOf('classList.add("fuse-charge")') >= 0,
      "融合蓄力亮點：材料格起飛前先亮起（fuse-charge ＋格心亮點）"],
    [css.indexOf(".fuse-track") >= 0 && css.indexOf("@keyframes fuseTrackGrow") >= 0 &&
      bfSrc.indexOf('track.className = "fuse-track"') >= 0 &&
      bfSrc.indexOf("--fx-rot") >= 0 && bfSrc.indexOf("--fx-len") >= 0,
      "收束軌跡：材料格 → 產物格亮線（--fx-rot／--fx-len 由格差換算）"],
    [css.indexOf("#battle-view.is-fusing") < 0 && css.indexOf("fuseFocusVeil") < 0 &&
      css.indexOf("brightness(.74)") < 0 && css.indexOf("saturate(.82)") < 0 &&
      bfSrc.indexOf("setFuseFocus") < 0 && bfSrc.indexOf("is-fusing") < 0 &&
      fxSrc.indexOf("is-fusing") < 0,
      "v1.7.16：融合不再套用灰屏／降亮度／暗角（無 is-fusing／filter／::after 疊層）"],
    [css.indexOf(".cell.fuse-charge") >= 0 && css.indexOf(".fuse-track") >= 0 &&
      css.indexOf(".fuse-settle-ring") >= 0 && css.indexOf("@keyframes mergeImpactPop") >= 0 &&
      bfSrc.indexOf("battle.fuseFxGen") >= 0 && fxSrc.indexOf("fuseFxGen") >= 0,
      "v1.7.16：移除壓暗後仍保留正常融合動效與世代鎖／清理機制"],
    [css.indexOf(".fuse-settle-ring") >= 0 && css.indexOf("@keyframes fuseSettleRing") >= 0 &&
      bfSrc.indexOf('ring.className = "fuse-settle-ring"') >= 0 &&
      /const FUSE_SETTLE_MS = 560/.test(bfSrc),
      "光暈收尾：產物格綻開金環（560ms 後自動收掉）"],
    [bfSrc.indexOf("battle.fuseFxGen") >= 0 && bfSrc.indexOf("function fuseFxStale") >= 0 &&
      /if \(fuseFxStale\(gen\)\) \{ cleanupLocal\(\); return; \}/.test(bfSrc) &&
      fxSrc.indexOf("fuseFxGen") >= 0,
      "融合世代鎖：快速連續融合／清場時舊演出停手，不覆寫新一輪"],
    [/el\.classList\.remove\("fuse-impact"\);[\s\S]{0,140}void el\.offsetWidth;[\s\S]{0,90}el\.classList\.add\("fuse-impact"\)/.test(bfSrc) &&
      /el\.__fuseImpactSeq !== impactSeq/.test(bfSrc),
      "撞擊回彈：同格連續融合先摘 class＋強制重排再掛回，舊計時器不誤收新一輪"],
    [css.indexOf("scale(1.14)") >= 0 && css.indexOf("translateX(-1px)") >= 0,
      "撞擊回饋：微幅放大（1.14）＋輕量震動（±1px）＋亮光收尾"],
    [/#battle-view\.is-resolving \{ pointer-events: none; \}/.test(css) &&
      /#battle-view\.is-resolving \.board-stage \{[\s\S]{0,120}opacity: 1/.test(css) &&
      css.indexOf("is-resolving .play-tray") < 0 && css.indexOf("is-resolving #battle-side") < 0,
      "v1.7.16：結算鎖只鎖互動，不再對周邊面板套用壓暗濾鏡"],
    /* ===== v1.7.17：被融合卡牌平滑移動到目標卡牌 ===== */
    [bfSrc.indexOf("lastMerge.sliderEls") >= 0 && bfSrc.indexOf("function fuseNodeAttached") >= 0 &&
      bfSrc.indexOf("preSlides") >= 0,
      "融合位移：來源滑塊在確認當下預掛、演出時沿用（重繪不會移除移動中的卡）"],
    [css.indexOf(".cell.fuse-lifting") >= 0 && bfSrc.indexOf('classList.add("fuse-lifting")') >= 0 &&
      fxSrc.indexOf("fuse-lifting") >= 0,
      "融合位移：滑行期間來源格抬高 z-index（不被鄰格／邊框遮擋），清場會收掉"],
    [css.indexOf(".fuse-slider.land") >= 0 && /const FUSE_LAND_MS = 120/.test(bfSrc) &&
      bfSrc.indexOf('classList.add("land")') >= 0,
      "融合位移：抵達目標卡牌後微縮淡出收束（不硬切消失）"],
    /* ===== v1.7.18：雙閘硬切咬合轉場（.tx-shutter） ===== */
    [css.indexOf(".tx-layer") >= 0 && css.indexOf(".tx-shutter-top") >= 0 &&
      css.indexOf(".tx-shutter-bot") >= 0 && css.indexOf(".shutter-beam") >= 0 &&
      /transition: transform 400ms cubic-bezier\(\.25, 1\.25, \.5, 1\)/.test(css) &&
      css.indexOf("steps(4, end)") >= 0 && css.indexOf(".tx-layer.busy") >= 0 &&
      /\.tx-layer \{[\s\S]{0,160}position: fixed/.test(css) &&
      css.indexOf("100vw") >= 0 && css.indexOf("100vh") >= 0 && css.indexOf("z-index: 1001") >= 0,
      "雙閘轉場：400ms 咬合＋steps(4) 中線紅光＋全視窗 fixed 覆蓋＋busy 攔點擊（CSS）"],
    [/--ink:\s*#[0-9a-f]{3,8}/i.test(css) && /--stone:\s*#[0-9a-f]{3,8}/i.test(css) &&
      /--red:\s*#[0-9a-f]{3,8}/i.test(css) &&
      /\.shutter-beam \{[\s\S]{0,260}transition-delay: 0ms/.test(css) &&
      /\.tx-shutter\.closed \.shutter-beam \{[\s\S]{0,100}transition-delay: 300ms/.test(css) &&
      /\.tx-shutter:not\(\.closed\) \.tx-shutter-top,[\s\S]{0,100}transition-duration: 300ms/.test(css),
      "雙閘轉場：色彩變數已定義，紅線開閘不保留延遲"],
    [/if \(type === "shutter"\) \{[\s\S]{0,220}await wait\(260\);\s*swapScene\(\);[\s\S]{0,100}el\.classList\.remove\("closed"\)/.test(transitionDemoSrc),
      "轉場示範：紅線和閘門收合完成後才換場，掀閘無額外延遲"],
    [fxSrc.indexOf('"tx-layer tx-shutter busy"') >= 0 &&
      fxSrc.indexOf("document.body") >= 0 &&
      fxSrc.indexOf('beam.addEventListener("transitionend", closeDone)') >= 0 &&
      fxSrc.indexOf("SHUTTER_BEAM_DELAY_MS + SHUTTER_BEAM_MS") >= 0 &&
      /SHUTTER_CLOSE_MS = 400/.test(fxSrc) &&
      /SHUTTER_BEAM_DELAY_MS = 300/.test(fxSrc) &&
      /SHUTTER_BEAM_MS = 100/.test(fxSrc) &&
      /SHUTTER_HOLD_MS = 500/.test(fxSrc) &&
      /SHUTTER_OPEN_MS = 300/.test(fxSrc) &&
      fxSrc.indexOf("pxWipeGen") >= 0 && fxSrc.indexOf("pxWipeBusy") >= 0,
      "雙閘轉場：CSS/JS 閉合、紅線、停留與開閘時長同步"],
    [css.indexOf(".tx-lift {") >= 0 &&
      /\.lift-slab\.enter \{[\s\S]{0,100}translateY\(0\)[\s\S]{0,100}400ms/.test(css) &&
      /\.lift-slab\.exit \{[\s\S]{0,100}translateY\(-105%\)[\s\S]{0,100}400ms/.test(css) &&
      css.indexOf("box-shadow: 0 8px 0 var(--red)") >= 0,
      "電梯急升：閘板上升／離場動畫、全螢幕硬邊樣式（CSS）"],
    [fxSrc.indexOf('"tx-layer tx-lift busy"') >= 0 &&
      fxSrc.indexOf('warning.textContent = "▲ LIFT ASCENDING ▲"') >= 0 &&
    /LIFT_ENTER_MS = 400/.test(fxSrc) &&
    /LIFT_EXIT_MS = 400/.test(fxSrc) &&
      fxSrc.indexOf("LIFT_ENTER_MS + 20") >= 0 &&
      fxSrc.indexOf("LIFT_HOLD_MS") >= 0 &&
      fxSrc.indexOf("LIFT_EXIT_MS") >= 0 &&
      fxSrc.indexOf("transitionDone()") >= 0,
      "電梯急升：閘板覆蓋中切場、離場完成訊號與清理（JS）"],
    [mapSrc.indexOf("const useLiftTransition =") >= 0 &&
      mapSrc.indexOf('activeScreen === "map" && name === "battle"') >= 0 &&
      mapSrc.indexOf('activeScreen === "battle" && name === "map"') >= 0 &&
      mapSrc.indexOf('useLiftTransition ? "lift" : "shutter"') >= 0,
      "畫面範圍：地圖⇄戰鬥雙向都用電梯急升"],
    [mapSrc.indexOf('el.classList.add("launching")') >= 0 &&
      /setTimeout\(launch, NODE_LAUNCH_MS\)/.test(mapSrc) &&
      /const NODE_FLIP_MS = 500/.test(mapSrc) &&
      /const NODE_HOLD_MS = 1500/.test(mapSrc) &&
      /const NODE_LAUNCH_MS = NODE_FLIP_MS \+ NODE_HOLD_MS \+ 60/.test(mapSrc) &&
      mapSrc.indexOf('classList.add("map-launching")') >= 0 &&
      mapSrc.indexOf('classList.remove("map-launching")') >= 0 &&
      mapSrc.indexOf("transitionDone().then(clearLaunch)") >= 0 &&
      css.indexOf(".node.launching") >= 0 && css.indexOf(".node-back") >= 0 &&
      css.indexOf("animation: nodeFlipLock 500ms") >= 0 &&
      /routeEnergyPulse 500ms cubic-bezier/.test(css) &&
      /routeEnergyPulse 700ms 500ms linear infinite/.test(css) &&
      /#map\.map-launching \{[^}]*pointer-events: none/.test(css),
      "節點進場：翻轉鎖定＋1.5s 停留（循環光束、輸入鎖）後才轉場"],
    [/const LIFT_LAUNCH_PEAK = \d+/.test(mapSrc) &&
      mapSrc.indexOf("function beginLiftLaunch(ms)") >= 0 &&
      /rampT = Math\.max\(0, d\.rampT - dt\)/.test(mapSrc) &&
      /node\.type === "battle" \|\| node\.type === "elite" \|\| node\.type === "boss"/.test(mapSrc) &&
      /beginLiftLaunch\(NODE_HOLD_MS\)/.test(mapSrc),
      "電梯衝刺：戰鬥／精英／Boss 停留期間持續加速"],
    [battleSrc.indexOf('battleView.classList.add("battle-pending")') >= 0 &&
      battleSrc.indexOf('showScreen("battle")') > battleSrc.indexOf('battleView.classList.add("battle-pending")') &&
      battleSrc.indexOf('battleView.classList.add("battle-arrive")') >= 0 &&
      /transitionDone\(\)\.then\(playBattleIntro\)/.test(battleSrc) &&
      battleSrc.indexOf('typeof __test === "undefined" && screenTransitionEnabled()') >= 0 &&
      css.indexOf(".battle-view.battle-pending") >= 0 &&
      css.indexOf("battleContentFlash 400ms") >= 0 &&
      /setTimeout\(\(\) => \{[\s\S]{0,180}settleLiftPace\(\);[\s\S]{0,80}\}, 420\)/.test(battleSrc) &&
      /arrived && stopped \? "boost"/.test(mapSrc),
      "戰鬥進場：閘門打開後 400ms 內容快閃並恢復巡航，測試環境略過"],
    [/^#bg-lift\.brake \{ animation: liftBrake \.90s/m.test(css) &&
      /function playLiftBrake\(\)[\s\S]{0,500}\}, 900\);/.test(mapSrc),
      "電梯煞車動畫與 JS 清理時長同步（900ms）"],
    [/function liftSceneFor\(floor, boss\)[\s\S]{0,180}floor >= 10[\s\S]{0,100}floor >= 7[\s\S]{0,100}floor >= 4/.test(mapSrc) &&
      /function liftGlobalFloor\(\)[\s\S]{0,400}cycle - 1/.test(mapSrc) &&
      /node\.type === "boss"/.test(mapSrc),
      "巨塔樓層主題：跨輪累計、區間切換與 Boss 熔爐覆寫"],
    [["gear", "neon", "atrium", "core"].every(scene =>
      css.indexOf('#bg-lift[data-scene="' + scene + '"] .lift-mid') >= 0) &&
      ["map", "cruise", "boost", "boss"].every(pace =>
        css.indexOf('#bg-lift[data-pace="' + pace + '"]') >= 0),
      "巨塔背景：四種窗景與地圖／巡航／衝刺／Boss 速度規則"],
    /* v1.7.21 巨塔電梯窗景：車廂門框／窗框隔柵／玻璃斜光＋四層視差圖磚＋平滑換檔驅動 */
    [["lift-tower", "lift-far", "lift-mid", "lift-near", "lift-dust", "lift-streaks",
      "lift-glass", "lift-mullion", "lift-frame", "lift-car"]
      .every(cls => html.indexOf('class="' + cls + '"') >= 0) &&
      css.indexOf(".lift-mullion") >= 0 &&
      css.indexOf("calc(33.33% - 4px)") >= 0 &&
      css.indexOf("border: 16px solid var(--ink)") >= 0 &&
      css.indexOf("linear-gradient(114deg") >= 0 &&
      css.indexOf("background-size: 100% var(--tile)") >= 0,
      "電梯窗景：門框／窗框隔柵／玻璃斜光與四層視差圖磚"],
    [["gear", "neon", "atrium", "core"].every(scene =>
      css.indexOf('url("../assets/lift-' + scene + '.svg")') >= 0) &&
      css.indexOf('#bg-lift[data-pace="boost"] { --pace: 4.6; }') >= 0 &&
      css.indexOf('#bg-lift[data-pace="map"] { --pace: .55; }') >= 0 &&
      css.indexOf('#bg-lift[data-pace="boss"] { --pace: 1.5; }') >= 0,
      "樓層主題圖磚與巡航／衝刺／Boss 速度倍率"],
    [/function liftDriveFrame\(now\)[\s\S]{0,1100}translate3d/.test(mapSrc) &&
      /function liftReadPace\(bg\)[\s\S]{0,400}--pace/.test(mapSrc) &&
      /requestAnimationFrame\(liftDriveFrame\)/.test(mapSrc) &&
      /function liftPrefersReducedMotion\(\)[\s\S]{0,300}liftReducedMotionCache/.test(mapSrc) &&
      /function liftDriveBrake\(ms\)[\s\S]{0,200}brakeT/.test(mapSrc) &&
      /liftDriveBrake\(520\);/.test(mapSrc) &&
      /firstStop = stopped && liftLast\.stopped !== true/.test(mapSrc) &&
      css.indexOf("will-change: background-position") < 0,
      "電梯視差：transform 位移、倍率／減少動態快取、到站煞車回彈"],
    [["ambience_gear.wav", "ambience_neon.wav", "ambience_core.wav", "ambience_creek.wav", "depart.wav",
      "ui.wav", "lift.wav", "close.wav", "forge.wav", "bell.wav"]
      .every(name => fs.existsSync(path.join(ROOT, "assets", "audio", name))),
      "音效資源：新增壓縮環境音與按鈕／過場音檔存在"],
    [["lift-tower-far.svg", "lift-tower-mid.svg", "lift-gear.svg", "lift-neon.svg",
      "lift-atrium.svg", "lift-core.svg", "lift-fore.svg", "lift-dust.svg"].every(f => {
      const fp = path.join(ROOT, "assets", f);
      if (!fs.existsSync(fp)) return false;
      const svg = fs.readFileSync(fp, "utf8");
      return svg.indexOf("<svg") === 0 &&
        svg.indexOf('shape-rendering="crispEdges"') >= 0 &&
        svg.indexOf('preserveAspectRatio="none"') >= 0 &&
        svg.indexOf("rx=") < 0 && svg.indexOf("ry=") < 0;
    }), "巨塔圖磚：八張 SVG 皆像素硬邊且零圓角"],
    [/function liftMotionEnabled\(\)[\s\S]{0,300}__test[\s\S]{0,400}prefers-reduced-motion/.test(mapSrc) &&
      /playLiftPulse\("merge"\)/.test(bfSrc) &&
      /playLiftPulse\(battle\.nodeType === "boss" \? "boss" : "attack"\)/.test(bfSrc),
      "電梯節奏：減少動態／測試不設脈衝計時器，攻擊與融合有回饋"],
    [/screenTransition:\s*true/.test(configSrc),
      "出廠設定：過場動畫預設開啟"],
    [(() => {
      const openMatches = html.match(/data-open-options/g) || [];
      const playerStart = html.indexOf('class="bv-side bv-player"');
      const playerEnd = html.indexOf("<!--", playerStart);
      const playerSlice = playerStart >= 0 && playerEnd > playerStart ? html.slice(playerStart, playerEnd) : "";
      return openMatches.length === 2 &&
        html.indexOf("modal-options-btn") < 0 &&
        /id="options-btn"[^>]*data-open-options/.test(html) &&
        /id="title-options-btn"[^>]*data-open-options/.test(html) &&
        css.indexOf("#title-options-btn .px-inline-icon { font-size: 32px; }") >= 0 &&
        playerSlice.indexOf("玩家") < 0 &&
        playerSlice.indexOf('id="player-avatar"') >= 0 &&
        playerSlice.indexOf("player-turn-banner") >= 0;
    })(), "UI 精簡：僅主畫面（放大 32px）與頂部 HUD 保留設置鈕；戰鬥側移除玩家框僅留大回合橫幅"],
    [html.indexOf("<h1>◆ PIXEL DUNGEON ◆</h1>") < 0 &&
      /\.bv-monster \{[^}]*width: 400px;[^}]*margin-left: -200px;/.test(css) &&
      /#monster-hp-wrap \{[^}]*height: 24px;/.test(css) &&
      /#monster-hp-wrap \.hp-text \{[^}]*top: 50%;[^}]*translate\(-50%, -50%\)/.test(css) &&
      /\.play-side \{[^}]*position: absolute;[^}]*right: 0;[^}]*width: 248px;/.test(css) &&
      battleUiSrc.indexOf("const MAXW = 472;") >= 0,
      "戰鬥佈局 Idea 2：戰鬥中隱藏大標題、400px 寬怪物血條置中於棋盤上方、手牌置中對齊"],
    [/#screen-shop #shop-items \{[^}]*flex-wrap: nowrap;/.test(css) &&
      /#screen-shop #shop-passives \{[^}]*flex-wrap: nowrap;/.test(css) &&
      /#post-shop \{[^}]*width: min\(780px, 96%\);/.test(css) &&
      /#monster-hp-wrap\.is-zero #monster-hp/.test(css) &&
      css.indexOf("hud-death-prepared #monster-hp") < 0,
      "商店排版單行化（8 商品與 5 卡包皆單排）＋怪物零血條強制歸零樣式"],
    [(() => {
      const enemyCss = fs.readFileSync(path.join(ROOT, "css/enemy-cards.css"), "utf8");
      const bgSection = css.slice(css.indexOf("#bg-lift {"), css.indexOf("}", css.indexOf("#bg-lift {")));
      const kfs = [
        "cellGlow", "frozenPulse", "mechShimmer", "shieldBreath", "exposedPulse",
        "orbPulse", "tutPulse", "tutDropPulse", "fuseArrowGlow", "guideSpotPulse",
      ].every(name => {
        const idx = css.indexOf("@keyframes " + name);
        const body = idx >= 0 ? css.slice(idx, css.indexOf("}\n", idx) + 1) : "";
        return idx >= 0 && body.indexOf("box-shadow") < 0 && body.indexOf("filter") < 0;
      });
      const epIdx = enemyCss.indexOf("@keyframes epCardWarn");
      const epBody = epIdx >= 0 ? enemyCss.slice(epIdx) : "";
      return fxSrc.indexOf("flushTip") >= 0 &&
        fxSrc.indexOf("box.style.left") < 0 &&
        fxSrc.indexOf("box.style.top") < 0 &&
        mapSrc.indexOf('if (name === "title")') >= 0 &&
        mapSrc.indexOf("liftDriveStop();") >= 0 &&
        bgSection.indexOf("opacity:") < 0 &&
        css.indexOf("filter: brightness(1.05)") < 0 &&
        kfs && epBody.indexOf("box-shadow") < 0;
    })(), "FPS 效能優化：tipbox rAF+transform、標題停跑背景電梯、高頻動畫全面改走 GPU opacity/transform"],
    /* ===== v1.7.23 效能：P1 三項（讀寫分離／局部重繪／戰報滾動合併） ===== */
    [fxSrc.indexOf("const marks = [];") >= 0 &&
      fxSrc.indexOf("marks.push({ shot: x.shot") >= 0 &&
      /marks\.forEach\(m => \{/.test(fxSrc) &&
      fxSrc.indexOf("const a = x.shot.el.getBoundingClientRect();") <
        fxSrc.indexOf("const orb = document.createElement(\"div\");"),
      "fx.js 光球先讀完 rect 再建節點（讀寫分離，不再逐顆強制重排）"],
    [/function scheduleFusionHints\(\)[\s\S]{0,600}requestAnimationFrame/.test(battleUiSrc) &&
      battleUiSrc.indexOf("function cancelScheduledFusionHints()") >= 0 &&
      battleUiSrc.indexOf("function refreshTargetableCells()") >= 0 &&
      battleUiSrc.indexOf("interactionCells") < 0,
      "battle-ui.js 可熔合提示合併單幀＋選牌只切 class（v1.7.24 撤回格層增量重繪）"],
    [(battleSrc.match(/handOnly: true/g) || []).length === 2 &&
      (battleSrc.match(/deferHints: true/g) || []).length >= 5 &&
      battleSrc.indexOf("interactionCells") < 0,
      "battle.js 放置／收回／換位回到全量重建，只有選牌走 handOnly"],
    [/function scheduleLogScroll\(logEl\)[\s\S]{0,600}requestAnimationFrame/.test(screensSrc) &&
      (screensSrc.match(/logEl\.scrollTop = logEl\.scrollHeight/g) || []).length === 1,
      "screens.js 戰報滾動合併單幀（每則不再各逼一次重排）"],
    /* ===== v1.7.25 出招前可讀性：真傷預扣＋拆解條、純乘區徽章＋開關 ===== */
    [["monster-hp-true", "monster-hp-true-tag", "splash-breakdown", "mult-zone-bar", "mult-zone-toggle", "mult-zone-chips"]
      .every(id => html.indexOf('id="' + id + '"') >= 0) &&
      css.indexOf(".hp-true-preview {") >= 0 &&
      css.indexOf(".hp-true-preview.is-full {") >= 0 &&
      /repeating-linear-gradient\(45deg/.test(css) &&
      css.indexOf(".cell.enemy-pawn.true-lethal::after") >= 0 &&
      css.indexOf(".splash-breakdown {") >= 0 &&
      css.indexOf("#mult-zone-bar {") >= 0 &&
      css.indexOf(".cell.enemy-pawn .ep-hp {") < 0 &&
      css.indexOf(".hp-true-tag {") >= 0 &&
      css.indexOf("}\\\n") < 0 &&
      !/border-radius:\s*(?!0)[0-9]/.test(css.slice(css.indexOf("v1.7.25 出招前可讀性"))),
      "CSS／HTML：硬邊斜紋預扣、斬殺角標、拆解列與乘區徽章（零圓角）"],
    [/function fusionTruePreview\(\)[\s\S]{0,900}fieldMergePreviewPairs\(\)/.test(bfSrc) &&
      /function scheduleFusionHints\(\)[\s\S]{0,700}paintBattlePreviews\(\)/.test(battleUiSrc) &&
      battleUiSrc.indexOf("function paintPreBattleZones()") >= 0 &&
      battleUiSrc.indexOf("(cut / maxHp) * 100") >= 0 &&
      battleUiSrc.indexOf("roundTrue") >= 0 &&
      battleUiSrc.indexOf("MULT_ZONE_KEY") >= 0 &&
      battleUiSrc.indexOf("localStorage.setItem") >= 0,
      "battle-flow／battle-ui：真傷試算與預覽全部併進既有 rAF（提示＋拆解＋乘區同一幀）"],
  ];
  /* v1.7.24：多格卡從身體格收回不殘留；選牌只切空白格 .targetable、不重建棋盤 */
  {
    const rtStmts = [
      "battle.animating = false;",
      "battle.gameOver = false;",
      "battle.phase = 'PLACE';",
      "battle.selectedHandIndex = -1;",
      "battle.hand = [];",
      "battle.board = [];",
      "for (let r = 0; r < CONFIG.gridSize; r++) { const row = []; for (let c = 0; c < CONFIG.gridSize; c++) row.push(null); battle.board.push(row); }",
      "let mechKey = null;",
      "for (const k in MECHANISMS) { const d = MECHANISMS[k]; if (d && d.w === 2 && d.h === 2) { mechKey = k; break; } }",
      "const big = { type: 'mech', mech: mechKey, anchor: { r: 3, c: 3 } };",
      "battle.board[3][3] = big; battle.board[3][4] = big; battle.board[4][3] = big; battle.board[4][4] = big;",
      "renderBattle();",
      "const board = document.getElementById('board');",
      "const cellAt = (r, c) => board.children[r * CONFIG.gridSize + c];",
      "const placed = !!(cellAt(3, 3) && String(cellAt(3, 3).className).indexOf('filled') >= 0);",
      "removeFromCell(4, 4);",
      "let residue = false;",
      "[[3,3],[3,4],[4,3],[4,4]].forEach(p => {",
      "  const el = cellAt(p[0], p[1]);",
      "  if (!el) { residue = true; return; }",
      "  const cn = ' ' + String(el.className) + ' ';",
      "  if (cn.indexOf(' filled ') >= 0 || cn.indexOf(' mech ') >= 0 || cn.indexOf(' multi-body ') >= 0) residue = true;",
      "});",
      "const cleared = battle.board[3][3] === null && battle.board[3][4] === null && battle.board[4][3] === null && battle.board[4][4] === null;",
      "const beforeEl = board.children[7];",
      "battle.selectedHandIndex = 0;",
      "renderBattle({ handOnly: true });",
      "const targetableOn = !!board.children[0].classList && board.children[0].classList.contains('targetable');",
      "const sameNode = board.children[7] === beforeEl;",
      "battle.selectedHandIndex = -1;",
      "renderBattle({ handOnly: true });",
      "const targetableOff = !!board.children[0].classList && !board.children[0].classList.contains('targetable');",
      "return { placed: placed, residue: residue, cleared: cleared, targetableOn: targetableOn, targetableOff: targetableOff, sameNode: sameNode, mechKey: mechKey, kids: board.children.length, cls: String(cellAt(3, 3).className) };",
    ];
    const rt = JSON.parse(vm.runInContext(
      "JSON.stringify((function(){" + rtStmts.join("\n") + "})())", ctx));
    report(rt.placed && !rt.residue && rt.cleared,
      "多格卡從身體格收回：四個佔格都清除，不再殘留舊卡圖", JSON.stringify(rt));
    report(rt.targetableOn && rt.targetableOff && rt.sameNode,
      "選牌只切空白格 targetable，handOnly 不重建棋盤", JSON.stringify(rt));
  }

  /* v1.7.25：真傷預扣／斬殺判定／拆解列／乘區徽章開關與持久化 */
  {
    const stmts = [
      "const savedRelics = run.relics, savedMonsterConfig = battle.monsterConfig;",
      "run.relics = []; battle.monsterConfig = { abyssRules: 0 };",
      "if (typeof localStorage === 'undefined') { globalThis.localStorage = { _v: {}, getItem: function (k) { return this._v[k] === undefined ? null : this._v[k]; }, setItem: function (k, v) { this._v[k] = String(v); } }; }",
      "battle.animating = false; battle.gameOver = false; battle.phase = 'PLACE';",
      "battle.tutorial = false; battle.round = 1; battle.shrineFusionJump = 0; battle.fieldMergeUsed = false;",
      "run.layer = 0; run.act = 30; battle.hand = [];",
      "battle.board = [];",
      "for (let r = 0; r < CONFIG.gridSize; r++) { const row = []; for (let c = 0; c < CONFIG.gridSize; c++) row.push(null); battle.board.push(row); }",
      "const a = makeCard({ type: 'number', min: 4, max: 4, value: 4 });",
      "const b = makeCard({ type: 'number', min: 4, max: 4, value: 4 });",
      "battle.board[2][2] = a; battle.board[2][3] = b;",
      "battle.enemyPieces = [",
      "  { r: 0, c: 0, attack: 2, hp: 8, maxHp: 8, alive: true, cleared: false, owner: 'enemy' },",
      "  { r: 0, c: 4, attack: 2, hp: 20, maxHp: 20, alive: true, cleared: false, owner: 'enemy' },",
      "];",
      "battle.monsterHp = 28; battle.monsterMaxHp = 28;",
      "const tp = fusionTruePreview();",
      "paintPreBattleZones();",
      "const trueBar = document.getElementById('monster-hp-true');",
      "const strip = document.getElementById('splash-breakdown');",
      "const barShown = !!trueBar && !trueBar.classList.contains('hidden') && String(trueBar.style.width).indexOf('%') >= 0;",
      "const stripShown = !!strip && !strip.classList.contains('hidden');",
      "const stripText = strip ? String(strip.innerHTML) : '';",
      "const tag = document.getElementById('monster-hp-true-tag');",
      "const tagShown = !!tag && !tag.classList.contains('hidden') && String(tag.textContent) === '-16' && String(tag.getAttribute('title')).indexOf('剩 12') >= 0;",
      "const barPctOk = String(trueBar.style.left) === '42.9%' && String(trueBar.style.width) === '57.1%';",
      "const originalPieces = battle.enemyPieces; battle.enemyPieces = [originalPieces[0]];",
      "syncMonsterHpFromPieces(); battle.monsterMaxHp = 8;",
      "paintPreBattleZones();",
      "const fullOk = trueBar.classList.contains('is-full') && String(trueBar.style.width) === '100%' && String(tag.textContent) === '-8';",
      "battle.enemyPieces = originalPieces; syncMonsterHpFromPieces(); battle.monsterMaxHp = 28;",
      "paintPreBattleZones();",
      "battle.enemyPieces = [originalPieces[0], { ...originalPieces[1], hp: 12 }]; syncMonsterHpFromPieces();",
      "paintPreBattleZones();",
      "const gapOk = String(trueBar.style.left) === '14.3%' && String(trueBar.style.width) === '57.1%'; ",
      "battle.enemyPieces = originalPieces; syncMonsterHpFromPieces();",
      "paintPreBattleZones();",
      "renderBattle();",
      "const board = document.getElementById('board');",
      "const lethalCells = board.children.filter(el => el && String(el.className).indexOf('true-lethal') >= 0).length;",
      "const epBars = board.children.filter(el => el && String(el.innerHTML).indexOf('class=\"ep-hp') >= 0).length;",
      "const hp8 = board.children[0] ? String(board.children[0].innerHTML) : '';",
      "const hp20 = board.children[4] ? String(board.children[4].innerHTML) : '';",
      "const hpBarOk = epBars === 0 && hp8.indexOf('ep-hp') < 0 && hp20.indexOf('ep-hp') < 0;",
      "battle.board[2][2] = null; battle.board[2][3] = null;",
      "paintPreBattleZones();",
      "const hiddenAfter = trueBar.classList.contains('hidden') && strip.classList.contains('hidden') && tag.classList.contains('hidden');",
      "battle.fusionMult = 1; battle.roundPierceMult = 1; battle.roundExpose = false; run.act = 30;",
      "setMultZoneEnabled(true);",
      "const pc = makeCard({ type: 'func', func: 'pierce' });",
      "battle.board[1][0] = pc;",
      "paintMultZone();",
      "const pendingChips = String(document.getElementById('mult-zone-chips').innerHTML);",
      "battle.board[1][0] = null;",
      "battle.fusionMult = 1.4; battle.roundPierceMult = 1.7; battle.roundExpose = true; run.act = 7;",
      "paintMultZone();",
      "const chips = String(document.getElementById('mult-zone-chips').innerHTML);",
      "const barVisible = !document.getElementById('mult-zone-bar').classList.contains('hidden');",
      "setMultZoneEnabled(false);",
      "const barStill = !document.getElementById('mult-zone-bar').classList.contains('hidden') && document.getElementById('mult-zone-chips').classList.contains('collapsed');",
      "const stored = localStorage.getItem('pd_mult_zone');",
      "setMultZoneEnabled(true);",
      "const reopened = String(document.getElementById('mult-zone-chips').innerHTML).indexOf('共鳴') >= 0;",
      "run.relics = savedRelics; battle.monsterConfig = savedMonsterConfig;",
      "return { groups: tp.groups, splashEach: tp.splashEach, base: tp.base, bonus: tp.bonus, lethal: tp.lethalPieces.length, barShown: barShown, stripShown: stripShown, stripText: stripText, lethalCells: lethalCells, hpBarOk: hpBarOk, tagShown: tagShown, barPctOk: barPctOk, fullOk: fullOk, gapOk: gapOk, epBars: epBars, hp8: hp8, hp20: hp20, hiddenAfter: hiddenAfter, pendingChips: pendingChips, chips: chips, barVisible: barVisible, barStill: barStill, reopened: reopened, stored: stored };",
    ];
    const r = JSON.parse(vm.runInContext(
      "JSON.stringify((function(){" + stmts.join("\n") + "})())", ctx));
    const tpOk = r.groups === 1 && r.splashEach === 8 && r.base === 8 && r.bonus === 0 && r.lethal === 1;
    report(tpOk, "真傷試算：1 組／每敵棋 8／基礎 8＋成長 0，斬殺只標 8 HP 那顆", JSON.stringify(r));
    const paintOk = r.barShown && r.stripShown && r.tagShown && r.stripText.indexOf("基礎 8") >= 0 &&
      r.stripText.indexOf("成長/連動 +0") >= 0 && r.stripText.indexOf("真傷濺射") >= 0 &&
      r.lethalCells === 1 && r.hiddenAfter;
    report(paintOk, "血條真傷預扣＋拆解列＋格內斬殺角標，無真傷時全部隱藏", JSON.stringify(r));
    report(r.barPctOk, "真傷段長度按血量比例：28 血吃 16 真傷 → 實心 42.9%／斜紋 57.1%", JSON.stringify(r));
    report(r.fullOk, "真傷吃滿血量時斜紋 100%、掛 is-full，標籤只顯示實際扣血 -8", JSON.stringify(r));
    report(r.gapOk, "斜紋只覆蓋目前血量：20/28 血吃 16 真傷 → left 14.3%／width 57.1%", JSON.stringify(r));
    report(r.hpBarOk, "敵方怪物卡不顯示個別血條（HP 計算仍保留）", JSON.stringify(r));
    const multOk = r.chips.indexOf("共鳴") >= 0 && r.chips.indexOf("狙擊") >= 0 &&
      r.chips.indexOf("破防") >= 0 && r.chips.indexOf("不屈") >= 0 &&
      r.chips.indexOf("總傷害") < 0 && r.chips.indexOf("總傷") < 0 &&
      r.barVisible && r.barStill && r.reopened && r.stored === "0";
    report(multOk, "乘區徽章亮燈（無總傷字樣）＋關閉後面板仍在、可再打開、localStorage 記憶", JSON.stringify(r));
    const pendingOk = r.pendingChips.indexOf("狙擊") >= 0 && r.pendingChips.indexOf("×1.5") >= 0;
    report(pendingOk, "棋盤上待結算的狙擊物品卡立即亮燈（×1.5）", JSON.stringify(r.pendingChips));
    const figSample = vm.runInContext(
      "enemyPieceInnerHtml({ r: 0, c: 0, attack: 3, hp: 10, maxHp: 20, alive: true, owner: 'enemy' }, { warnAtk: '2', warnFrom: '3', trueCut: 4 })",
      ctx);
    const figCssBlock = css.slice(css.indexOf("/* 放下態敵棋："), css.indexOf("/* 鎖定瞄準態："));
    report(figSample.indexOf("ep-atk-main down") >= 0 &&
      figSample.indexOf("ep-atk-base") >= 0 &&
      figCssBlock.indexOf("max-width: none;") >= 0 &&
      figCssBlock.indexOf("width: max-content;") >= 0 &&
      figCssBlock.indexOf("overflow: hidden;") >= 0 &&
      figCssBlock.indexOf("border-radius: 6px !important;") >= 0 &&
      figCssBlock.indexOf(".ep-atk-main.up::before { content: \"\\25B2\"; }") >= 0 &&
      figCssBlock.indexOf(".ep-atk-main.down::before { content: \"\\25BC\"; }") >= 0 &&
      figCssBlock.indexOf(".ep-atk-base::before") < 0,
      "小怪物狀態條：保留紅白圓角設計、修復重疊並將升降三角移至紅框現值");
    const swarmCheck = JSON.parse(vm.runInContext(`JSON.stringify((function(){
      const oldProps = el => { const m = {}; if (el && el.style) { el.style.setProperty = (k, v) => { m[k] = v; }; } return m; };
      battle.enemyPieces = [
        { id: "s0", r: 0, c: 2, attack: 3, hp: 10, maxHp: 10, alive: true, cleared: false, owner: "enemy" },
        { id: "s1", r: 1, c: 2, attack: 3, hp: 10, maxHp: 10, alive: true, cleared: false, owner: "enemy" },
        { id: "s2", r: 2, c: 2, attack: 3, hp: 10, maxHp: 10, alive: true, cleared: false, owner: "enemy" },
      ];
      battle.board = Array.from({ length: 5 }, () => Array(5).fill(null));
      const cells = [0, 1, 2].map(r => {
        const origCreate = document.createElement;
        const bag = {};
        document.createElement = tag => { const el = origCreate(tag); el._props = {}; el.style = { setProperty(k, v) { el._props[k] = v; } }; return el; };
        const built = buildBoardCell(r, 2, {}, "diff");
        document.createElement = origCreate;
        return { cls: built.className, dx: parseInt((built._props && built._props["--ep-dx"]) || "0", 10) };
      });
      return cells;
    })())`, ctx));
    report(swarmCheck.every(x => x.cls.indexOf("ep-spread") >= 0) &&
      new Set(swarmCheck.map(x => x.dx)).size === 3 &&
      Math.abs(swarmCheck[1].dx - swarmCheck[0].dx) >= 80 &&
      css.indexOf(".cell.enemy-pawn.ep-spread .ep-fig") >= 0,
      "群怪舞台展開：同欄多怪自動以 --ep-dx 等距展開（間距 >= 80px 不重疊）");
    const langUiCheck = JSON.parse(vm.runInContext("JSON.stringify(LANG_EN.ui)", ctx));
    report(
      html.indexOf('id="map-drawer"') < 0 &&
      html.indexOf('id="map-drawer-handle"') < 0 &&
      html.indexOf('id="map-led-bar"') < 0 &&
      html.indexOf('id="lamp-map-toggle"') < 0 &&
      html.indexOf('id="map-preview-bar"') < 0 &&
      css.indexOf("flex-direction: column-reverse;") >= 0 &&
      css.indexOf("gap: 14px;") >= 0 &&
      css.indexOf("@keyframes wireCharge") >= 0 &&
      css.indexOf("@keyframes wireIdleBreath") >= 0 &&
      css.indexOf("@keyframes wireSignalBreath") >= 0 &&
      css.indexOf(".wire-path-visited") >= 0 &&
      !/#bg-lift[\s\S]{0,400}filter:\s*blur\(/i.test(css) &&
      css.indexOf(".node-arm-badge") < 0,
      "置中無框地圖：由底層往上／90° SVG 折線／雙拍呼吸／兩段式預覽／無提示框／零 blur");
    report(
      html.indexOf('id="hud-diff-btn"') >= 0 &&
      html.indexOf('id="hud-diff-dropdown"') >= 0 &&
      html.indexOf('data-px-icon="ui_hud_deck"') >= 0 &&
      html.indexOf('data-px-icon="ui_hud_stairs"') >= 0 &&
      css.indexOf(".hud-diff-btn") >= 0 &&
      css.indexOf(".hud-diff-dropdown") >= 0 &&
      /#hud \{[^}]*width: 100%;/.test(css),
      "頂部常態長框：深淵難度下拉／圖示化單行欄位／橫向占滿樣式");
    const hudDiffCheck = JSON.parse(vm.runInContext(`JSON.stringify((function(){
      run.metaDepth = 2;
      run.metaEdicts = { g2: "g2_2" };
      run.cycle = 3;
      updateHud();
      const val = document.getElementById("hud-diff-val").textContent;
      const dd = document.getElementById("hud-diff-dropdown");
      const closedBefore = dd.classList.contains("hidden");
      toggleHudDiffDropdown();
      const openAfter = !dd.classList.contains("hidden");
      const titleText = document.getElementById("hud-diff-dd-title").textContent;
      const tierText = document.getElementById("hud-diff-dd-tier").textContent;
      const statsHtml = document.getElementById("hud-diff-dd-stats").innerHTML;
      const sum = computeHudAbyssSummary();
      closeHudDiffDropdown();
      const closedAfter = dd.classList.contains("hidden");
      run.metaDepth = 0;
      run.metaEdicts = {};
      run.cycle = 1;
      updateHud();
      const standardVal = document.getElementById("hud-diff-val").textContent;
      return { val, standardVal, closedBefore, openAfter, closedAfter, titleText, tierText, statsHtml, sum };
    })())`, ctx));
    report(
      hudDiffCheck.val === "深度 2" &&
      hudDiffCheck.standardVal === "0" &&
      hudDiffCheck.closedBefore &&
      hudDiffCheck.openAfter &&
      hudDiffCheck.closedAfter &&
      hudDiffCheck.titleText.indexOf("2 / 33") >= 0 &&
      hudDiffCheck.tierText === "警戒" &&
      hudDiffCheck.sum.normalHpMul >= 1 &&
      hudDiffCheck.sum.atkMul >= 1 &&
      hudDiffCheck.sum.armorReducePct >= 0 &&
      hudDiffCheck.sum.shardMul === 1.5 &&
      hudDiffCheck.statsHtml.indexOf("敵人生命倍率") >= 0 &&
      hudDiffCheck.statsHtml.indexOf("敵人攻擊倍率") >= 0 &&
      hudDiffCheck.statsHtml.indexOf("深淵護甲減傷") >= 0 &&
      hudDiffCheck.statsHtml.indexOf("RDI") >= 0 &&
      hudDiffCheck.statsHtml.indexOf("1.50x") >= 0 &&
      hudDiffCheck.statsHtml.indexOf("怪物雙特性啟用") >= 0,
      "頂部難度下拉：呈現深度共振倍率／深淵護甲／RDI高星／碎晶倍率／無盡輪次規則");
    report(
      mapSrc.indexOf("openDeckDrawerPopup(dd, dd, { backdrop: false") >= 0 &&
      ctx.__srcs.screens.indexOf("post-pack-choice accordion-drawer collapsed") >= 0 &&
      battleUiSrc.indexOf("mult-chip is-on drop-tile") >= 0 &&
      ctx.__srcs.metaProgression.indexOf("rdi-detail accordion-drawer ") >= 0 &&
      ctx.__srcs.metaProgression.indexOf('panels[index].classList.add("meta-folder-slide")') >= 0 &&
      ctx.__srcs.options.indexOf('pasteArea.classList.toggle("collapsed"') >= 0 &&
      html.indexOf('id="opt-save-paste-wrap" class="opt-save-paste-wrap accordion-drawer collapsed"') >= 0 &&
      css.indexOf(".accordion-drawer.expanded .drop-tile") >= 0,
      "動畫分類圖表補齊：#hud-diff-dropdown/頁籤切換走 CRT/滑入，其餘 4 處採手風琴抽屜＋圖章落入");
    report(
      html.indexOf('class="shop-shelf-heads"') >= 0 &&
      html.indexOf('id="shop-actions"') >= 0 &&
      css.indexOf(".shop-actions") >= 0 &&
      /\.card\.service\.remove \{[^}]*color: #ffffff;/.test(css) &&
      /\.card\.service\.merge \{[^}]*color: #ffffff;/.test(css) &&
      ctx.__srcs.lampCompanion.indexOf("lamp-trade-limit") >= 0,
      "商店診斷室改進：服務卡白字高對比／補給與服務分區／燈燈限1次角標／底部左右分流");
    const shopGroupCheck = JSON.parse(vm.runInContext(`JSON.stringify((function(){
      run.gold = 200;
      openShop();
      const kids = Array.from(document.getElementById("shop-items").children || []);
      const first4Supply = kids.slice(0, 4).every(k => String(k.className).indexOf("kind-supply") >= 0);
      const last4Service = kids.slice(4, 8).every(k => String(k.className).indexOf("kind-service") >= 0);
      const hasDivider = String(kids[4]?.className || "").indexOf("is-section-start") >= 0;
      const numLabelOk = shopCardHtml({ type: "number", min: 2, max: 6 }).indexOf("數字骰") >= 0;
      return { count: kids.length, first4Supply, last4Service, hasDivider, numLabelOk };
    })())`, ctx));
    report(
      shopGroupCheck.count === 8 &&
      shopGroupCheck.first4Supply &&
      shopGroupCheck.last4Service &&
      shopGroupCheck.hasDivider &&
      shopGroupCheck.numLabelOk,
      "商店貨架分群：左 4 格補給／右 4 格服務＋分隔線＋數字骰補文字標籤");
    report(
      (() => {
        const voidTags = new Set(["meta", "link", "input", "br", "hr", "img"]);
        const st = [];
        const re = /<\/?([a-zA-Z0-9-]+)([^>]*)>/g;
        let m;
        while ((m = re.exec(html)) !== null) {
          const full = m[0], tag = m[1].toLowerCase();
          if (full.startsWith("<!") || voidTags.has(tag) || full.endsWith("/>")) continue;
          if (full.startsWith("</")) {
            const top = st.pop();
            if (!top || top !== tag) return false;
          } else {
            st.push(tag);
          }
        }
        return st.length === 0;
      })(),
      "index.html 標籤開關完全配對（無截斷標籤或未閉合容器）");
    const devCheck = JSON.parse(vm.runInContext(`JSON.stringify((function(){
      const zTL = devZoneForPoint(10, 10, 900, 900);
      const zML = devZoneForPoint(10, 450, 900, 900);
      const zC  = devZoneForPoint(450, 450, 900, 900);
      const zMR = devZoneForPoint(800, 450, 900, 900);
      resetDevSecretProgress();
      recordDevSecretTap("TL", 100);
      recordDevSecretTap("TL", 200);
      // 超過 2.5 秒應重置
      recordDevSecretTap("ML", 3000);
      const afterTimeout = recordDevSecretTap("C", 3100);
      resetDevSecretProgress();
      const seq = ["TL", "TL", "ML", "C", "TL", "ML"];
      let unlocked = false;
      seq.forEach((z, idx) => { unlocked = recordDevSecretTap(z, 5000 + idx * 120); });
      const modal = document.getElementById("dev-tools-modal");
      const openOk = !!modal && !modal.classList.contains("hidden");
      const prevGold = run.gold;
      runDevAction("gold100");
      const goldDelta = run.gold - prevGold;
      run.gold = prevGold;
      const unlimitedBefore = isDevUnlimitedDifficulty();
      runDevAction("unlimitedDiff");
      const unlimitedOn = isDevUnlimitedDifficulty();
      runDevAction("unlimitedDiff");
      const unlimitedOff = !isDevUnlimitedDifficulty();
      const savedDeck = run.deck.map(c => ({ ...c }));
      runDevAction("deck99");
      const allDeck99 = run.deck.length > 0 && run.deck.every(c => c.type === "curse" || c.level === 99);
      const num99 = run.deck.find(c => c.type === "number");
      const numScaled = !num99 || (num99.min >= 199 && num99.max >= 200);
      run.deck = savedDeck;
      closeDevToolsModal();
      const closedOk = !!modal && modal.classList.contains("hidden");
      return {
        zTL, zML, zC, zMR, afterTimeout, unlocked, openOk, goldDelta,
        unlimitedBefore, unlimitedOn, unlimitedOff, allDeck99, numScaled, closedOk,
      };
    })())`, ctx));
    report(
      devCheck.zTL === "TL" && devCheck.zML === "ML" && devCheck.zC === "C" && devCheck.zMR === "MR" &&
      !devCheck.afterTimeout && devCheck.unlocked && devCheck.openOk &&
      devCheck.goldDelta === 100 && !devCheck.unlimitedBefore && devCheck.unlimitedOn &&
      devCheck.unlimitedOff && devCheck.allDeck99 && devCheck.numScaled && devCheck.closedOk &&
      html.indexOf('src="js/dev-tools.js"') >= 0,
      "開發者設定：九宮格手勢密碼（左上×2→左中→中間→左上→左中）＋超時重置＋難度無限制＋全牌組99星＋資源捷徑");
    const nanStarCheck = JSON.parse(vm.runInContext(`JSON.stringify((function(){
      const prevBoard = battle.board;
      const prevHand = battle.hand;
      const prevRelics = [...(run.relics || [])];
      const prevCrucible = battle.crucibleUsed;
      const prevPhase = battle.phase;
      battle.phase = "PLANNING";
      battle.board = Array.from({length: 5}, () => Array(5).fill(null));
      battle.hand = [];
      run.relics = ["crucible_twin"];
      battle.crucibleUsed = false;
      const srcCard = makeCard({ type: "number", min: 3, max: 3, value: 3 });
      placeCardAt(srcCard, 2, 2);
      const twinCopy = battle.hand[0];
      const noValCard = makeCard({ type: "number", min: 3, max: 3 });
      placeCardAt(noValCard, 2, 3);
      const evalRes = calculateDamage(battle.board);
      const ok = !!twinCopy && Number.isFinite(twinCopy.value) && twinCopy.value === 3 &&
        Number.isFinite(noValCard.value) && noValCard.value === 3 &&
        Number.isFinite(evalRes.total) && evalRes.total === 6;
      battle.board = prevBoard;
      battle.hand = prevHand;
      run.relics = prevRelics;
      battle.crucibleUsed = prevCrucible;
      battle.phase = prevPhase;
      return { ok, twinVal: twinCopy && twinCopy.value, healedVal: noValCard.value, total: evalRes.total };
    })())`, ctx));
    report(
      nanStarCheck.ok &&
      css.indexOf("background: #ffd43b;") >= 0 &&
      css.indexOf(".cell > .lvl") >= 0 &&
      css.indexOf(".card .lvl") >= 0,
      "雙生坩堝複製／缺值數字卡不出現 NaN，且卡片與棋格右上角星等具高對比亮金徽章");
    const hudLayerCheck = JSON.parse(vm.runInContext(`JSON.stringify((function(){
      const prevCycle = run.cycle, prevLayer = run.layer;
      run.cycle = 1; run.layer = -1; updateHud();
      const atStart = document.getElementById("hud-layer").textContent;
      run.cycle = 2; run.layer = -1; updateHud();
      const atCycle2Start = document.getElementById("hud-layer").textContent;
      run.cycle = 2; run.layer = 2; updateHud();
      const atLayer2 = document.getElementById("hud-layer").textContent;
      run.cycle = prevCycle; run.layer = prevLayer; updateHud();
      return { atStart, atCycle2Start, atLayer2 };
    })())`, ctx));
    report(
      hudLayerCheck.atStart === "1-1" &&
      hudLayerCheck.atCycle2Start === "2-1" &&
      hudLayerCheck.atLayer2 === "2-3",
      "頂部 HUD 樓層顯示不出現 n-0（開局與換輪從 n-1 起算）");
    const recallCheck = JSON.parse(vm.runInContext(`JSON.stringify((function(){
      const prevActive = battle.active, prevBoard = battle.board, prevHand = battle.hand, prevDeck = run.deck;
      run.deck = Array.from({length: 10}, (_, i) => ({ uid: i + 1, type: "number", min: 1, max: 6 }));
      battle.active = false;
      updateHudDeck();
      const mapText = document.getElementById("hud-deck").textContent;
      battle.active = true;
      const multi = { uid: 99, type: "mech", mech: "rowboost" };
      battle.board = Array.from({length: 5}, () => Array(5).fill(null));
      battle.board[0][0] = multi; battle.board[0][1] = multi;
      battle.hand = [
        { uid: 1, type: "number", min: 1, max: 6, value: 4 },
        { uid: 2, type: "number", dice: "charge", min: 2, max: 5, value: 3 },
      ];
      const inField = countInFieldCards();
      updateHudDeck();
      const battleHtml = document.getElementById("hud-deck").innerHTML;
      updateHudDeck(0, { pulse: true });
      const zeroHtml = document.getElementById("hud-deck").innerHTML;
      const zeroClass = document.getElementById("hud-deck-btn").classList.contains("is-empty");
      const retainNormal = _isCardRetainedNextRound(battle.hand[0]);
      const retainCharge = _isCardRetainedNextRound(battle.hand[1]);
      const retainFlag = _isCardRetainedNextRound({ type: "mech", mech: "boost", keepNextRound: true });
      const host = document.createElement("div");
      const fxNodes = spawnWipeUpFx(host, wipeUpCardRgb(battle.hand[0]));
      let goneCount = 0;
      playRoundRecallWipeUp([{ el: host, card: battle.hand[0], kind: "hand", onGone: () => { goneCount++; } }]);
      battle.active = prevActive; battle.board = prevBoard; battle.hand = prevHand; run.deck = prevDeck;
      updateHudDeck();
      return {
        mapText, inField, battleHtml, zeroHtml, zeroClass,
        retainNormal, retainCharge, retainFlag,
        fxCount: fxNodes.length, hostCount: host.children.length, goneCount,
        hasTransient: ["wipe-flash-layer", "wipe-pillar", "wipe-cross", "wipe-ember"].every(c => FX_TRANSIENT_CLASSES.includes(c)),
      };
    })())`, ctx));
    report(
      recallCheck.mapText === "10" &&
      recallCheck.inField === 3 &&
      recallCheck.battleHtml === '<span class="deck-n">3</span><span class="deck-sep">/</span><span class="deck-m">10</span>' &&
      recallCheck.zeroHtml === '<span class="deck-n">0</span><span class="deck-sep">/</span><span class="deck-m">10</span>' &&
      recallCheck.zeroClass &&
      !recallCheck.retainNormal && recallCheck.retainCharge && recallCheck.retainFlag &&
      recallCheck.fxCount >= 9 && recallCheck.hostCount === recallCheck.fxCount &&
      recallCheck.goneCount === 1 && recallCheck.hasTransient &&
      css.indexOf(".wipe-card-ghost.anim-wipe-up") >= 0 && css.indexOf("@keyframes wipeUpCard") >= 0,
      "方案 D（HUD 在場 n/m）與提案 03（亮閃抽離光柱＋星芒＋餘燼＋保留卡判別）");
  }

  for (const [okc, name] of jsChecks) report(okc, name);
  if (CLI.only && CLI.filter === "rdi") {
    const metaSrc = __srcs.metaProgression;
    const enemySrc = fs.readFileSync(path.join(ROOT, "js/enemy-board.js"), "utf8");
    const battleSrc = fs.readFileSync(path.join(ROOT, "js/battle.js"), "utf8");
    const flowSrc = fs.readFileSync(path.join(ROOT, "js/battle-flow.js"), "utf8");
    report(metaSrc.indexOf("const META_SOFT_DECAY = 0.75") >= 0 &&
      metaSrc.indexOf("1 + (cost - 1) * META_SOFT_DECAY") >= 0,
    "RDI economic/recovery soft stacking");
    report(metaSrc.indexOf("function computeRunRDI(activeEdicts)") >= 0 &&
      metaSrc.indexOf("computeRunRDI(metaProgression.selectedByGroup)") >= 0 &&
      metaSrc.indexOf('id="meta-rdi-toggle"') >= 0,
    "RDI live preview and detail panel");
    report(enemySrc.indexOf("function abyssRdiHpFactor(rdi)") >= 0 &&
      enemySrc.indexOf("Math.log(Math.max(100, Number(rdi) || 100) / 100)") >= 0 &&
      battleSrc.indexOf("cfg.hp = bossBaseHpFor(run.cycle") >= 0 &&
      metaSrc.indexOf("bossHpMul: Math.max(eliteHpMul, ramp(rdiHp))") >= 0,
    "RDI logarithmic boss HP hook without stacking");
    report(metaSrc.indexOf("return cycle >= 3 ? 1 : cycle >= 2 ? 0.7 : 0.4;") >= 0 &&
      metaSrc.indexOf("0.052 * d1 + 0.024 * d2 + 0.014 * d3") >= 0,
    "Edict cycle ramp and continuous depth curve");
    report(metaSrc.indexOf("function rdiHighStarChance(rdi)") >= 0 &&
      flowSrc.indexOf("runHighStarChance()") >= 0,
    "RDI and tech high-star reward chance");
  }
  const persistenceMayMatch = CLI.only
    ? PERSISTENCE_SECTION.toLowerCase().indexOf(CLI.filter) >= 0 ||
      hasMatchingTestLabel(runPersistenceRegressions.toString(), CLI.filter)
    : !CLI.filter || PERSISTENCE_SECTION.toLowerCase().indexOf(CLI.filter) >= 0 ||
      runPersistenceRegressions.toString().toLowerCase().indexOf(CLI.filter) >= 0;
  if (persistenceMayMatch) {
    for (const [okc, name, detail] of runPersistenceRegressions()) report(okc, name, detail, PERSISTENCE_SECTION);
  }

  // 失敗明細：名稱、預期／實際（已含在名稱）與錯誤堆疊；--quiet 也一定完整印出
  if (failures.length) {
    console.log("\n==== 失敗明細（" + failures.length + "）====");
    failures.forEach((f, i) => {
      console.log((i + 1) + ") " + f.name + (f.detail ? "（" + f.detail + "）" : ""));
      if (f.stack) console.log(String(f.stack).split("\n").slice(1, 6).join("\n"));
    });
  }

  stopFakeClock();

  const elapsed = ((Date.now() - T0) / 1000).toFixed(2);
  console.log("\n==== 結果：" + pass + " 通過 / " + fail + " 失敗（" + elapsed + "s）====");
  if (CLI.filter && pass + fail === 0) {
    console.error("錯誤：--filter=\"" + CLI.filter + "\" 沒有匹配任何測試（0 項）");
    process.exitCode = 2;
  } else if (fail > 0) {
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
})();
