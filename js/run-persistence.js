"use strict";

/* ============================================================
 * 【局內進度持久化與續玩還原（run-persistence.js）】
 *   1. 存檔欄位定義與快照驗證
 *   2. 讀寫、檢查點與清除
 *   3. 標題續玩入口與戰局還原
 * ============================================================ */

/* ============================================================
 * 1. 存檔欄位定義與快照驗證
 * ============================================================ */
const ACTIVE_RUN_KEY = "pd_active_run_v1";
let activeRunWriteKey = ACTIVE_RUN_KEY;
const ACTIVE_RUN_FIELDS = [
  "act", "maxAct", "slain", "gold", "deck", "map", "layer", "nodeIndex", "reachable", "path", "cycle",
  "passives", "relics", "shrineNextBattle", "loadoutId", "handBase", "playLimit", "compassUsed", "pendingForge",
  "arenaBonus", "restVisits", "isEndless", "standardCleared", "awardedShards", "metaDepth", "metaEdicts",
  "techLoadout", "techShopLayer", "techLastEmberUsed",
  "lampCampfireClaims", "lampNextBattleShield", "lampStats", "lampTradeUsedLayers",
];
const ACTIVE_BATTLE_FIELDS = [
  "nodeType", "board", "hand", "drawPile", "discardPile", "enemyPieces", "monsterHp", "monsterMaxHp", "monsterDmg",
  "monsterType", "monsterExtraTrait", "monsterConfig", "monsterIntent", "round", "view", "damageShown", "damageNote",
  "roundPierceMult", "roundItemDouble", "roundBlock", "roundReflect", "roundShieldOverflow", "roundLifesteal",
  "roundExpose", "roundBerserkStack", "warpActive", "warpAdd", "placedThisRound", "wardenPlacedUids", "lastStandUsed", "lastStand",
  "fieldMergeUsed", "fusionMult", "shrineRetainedFusions", "shrineFusionJump", "shrineFusionJumpUsed",
  "shrineTrialReward", "twinSpawnsThisRound", "kaleidoSpawnsThisRound", "relicAdrenalineUsed", "chaosDrawPending",
  "crucibleUsed", "hourglassUsed",
  "techMulligansUsed", "techOpeningClosed", "techFusionUsed", "techGridReliefUsed", "techBulwarkUsed", "techLastEmberActive",
];
const ACTIVE_STAGES = ["map", "battle", "postShop", "relic", "reward", "forge", "cycle", "victory"];
const ACTIVE_BATTLE_STAGES = ["battle", "postShop", "relic"];
let activeRunRestoring = false;
let activeRunNotice = "";
let activeRunSequence = 0;
let activeRejectedRunId = null;

function pickSaveFields(state, fields) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(state, key)).map(key => [key, state[key]]));
}

function validSaveNumber(value, min = 0) {
  return Number.isFinite(value) && value >= min && value <= Number.MAX_SAFE_INTEGER;
}

function validSaveInt(value, min = 0) {
  return Number.isSafeInteger(value) && value >= min;
}

function validSaveIdIn(id, registry) {
  return typeof id === "string" && Object.hasOwn(registry, id);
}

function validSaveCell(r, c) {
  return validSaveInt(r) && r < CONFIG.gridSize && validSaveInt(c) && c < CONFIG.gridSize;
}

function validSavedCard(card, template = false) {
  if (!persistenceRecord(card) || (!template && !validSaveInt(card.uid, 1))) return false;
  if (card.level !== undefined && !validSaveInt(card.level)) return false;
  if (card.anchor != null && (!persistenceRecord(card.anchor) || !validSaveCell(card.anchor.r, card.anchor.c))) return false;
  if (card.type === "curse") return !template;
  if (card.type === "mech") return validSaveIdIn(card.mech, MECHANISMS);
  if (card.type === "func") return validSaveIdIn(card.func, FUNC_CARDS);
  return card.type === "number" && (card.dice == null || validSaveIdIn(card.dice, DICE_TRAITS)) &&
    [card.min, card.max, card.value].every(n => n == null || validSaveNumber(n, -Number.MAX_SAFE_INTEGER));
}

function validSavedMap(map) {
  return Array.isArray(map) && map.length === CONFIG.mapLayout.length && map.every((row, layer) =>
    Array.isArray(row) && row.length === CONFIG.mapLayout[layer] && row.every(node =>
      persistenceRecord(node) && (validSaveIdIn(node.type, NODE_NAMES) || node.type === "lamp-campfire") &&
      Array.isArray(node.links) && node.links.every(i => validSaveInt(i) && i < (map[layer + 1]?.length || 0))));
}

function validSavedRunState(data) {
  if (!persistenceRecord(data) || !validSavedMap(data.map)) return false;
  const tech = data.techLoadout;
  if (tech !== undefined && (!persistenceRecord(tech) || typeof tech.pure !== "boolean" ||
      !Array.isArray(tech.ids) || tech.ids.length > META_TECH_NODES.length || (tech.pure && tech.ids.length) ||
      !tech.ids.every(id => META_TECH_NODES.some(node => node.id === id)))) return false;
  if (data.techShopLayer !== undefined && (typeof data.techShopLayer !== "string" ||
      !/^\d+:\d+$/.test(data.techShopLayer))) return false;
  if (data.techLastEmberUsed !== undefined && typeof data.techLastEmberUsed !== "boolean") return false;
  const point = (layer, index) => validSaveInt(layer) && validSaveInt(index) && Boolean(data.map[layer]?.[index]);
  const points = list => Array.isArray(list) && list.every(at => persistenceRecord(at) && point(at.layer, at.index));
  return ((data.layer === -1 && data.nodeIndex === -1) || point(data.layer, data.nodeIndex)) &&
    points(data.reachable) && points(data.path) && validSaveInt(data.cycle, 1) && validSaveInt(data.slain) &&
    validSaveNumber(data.gold) && validSaveNumber(data.act) && (data.maxAct == null || validSaveNumber(data.maxAct, 1)) &&
    (data.handBase == null || validSaveInt(data.handBase, 1)) && Array.isArray(data.deck) &&
    data.deck.every(card => validSavedCard(card)) && Array.isArray(data.relics) &&
    data.relics.every(id => validSaveIdIn(id, RELICS) || validSaveIdIn(id, STARTER_RELICS)) &&
    persistenceRecord(data.passives) && ["hand", "recover", "shield"].every(key => validSaveInt(data.passives[key])) &&
    persistenceRecord(data.shrineNextBattle) && Object.keys(createShrinePending()).every(key => validSaveNumber(data.shrineNextBattle[key])) &&
    typeof data.isEndless === "boolean" && typeof data.standardCleared === "boolean" && validSaveNumber(data.awardedShards) &&
    persistenceRecord(data.metaEdicts) && Object.keys(normalizeSavedEdicts(data.metaEdicts)).length === Object.keys(data.metaEdicts).length &&
    data.metaDepth === savedEdictDepth(data.metaEdicts);
}

function validSavedBattleState(data) {
  if (!persistenceRecord(data) || !["normal", "elite", "boss"].includes(data.nodeType) ||
      !validSaveIdIn(data.monsterType, MONSTER_TYPES) || !validSaveInt(data.round) ||
      ![data.monsterHp, data.monsterMaxHp, data.monsterDmg].every(n => validSaveNumber(n)) ||
      !persistenceRecord(data.monsterConfig)) return false;
  const strength = data.monsterConfig.abyssStrength;
  if (strength !== undefined && ![0, 0.4, 0.7, 1].includes(strength)) return false;
  if (data.techMulligansUsed !== undefined && (!validSaveInt(data.techMulligansUsed) || data.techMulligansUsed > 2)) return false;
  if (["techOpeningClosed", "techFusionUsed", "techGridReliefUsed", "techBulwarkUsed", "techLastEmberActive"]
    .some(key => data[key] !== undefined && typeof data[key] !== "boolean")) return false;
  if (![data.hand, data.drawPile, data.discardPile].every(pile =>
    Array.isArray(pile) && pile.every(card => validSavedCard(card)))) return false;
  const seen = new Map();
  if (!Array.isArray(data.board) || data.board.length !== CONFIG.gridSize || !data.board.every(row =>
    Array.isArray(row) && row.length === CONFIG.gridSize && row.every(card => {
      if (card === null) return true;
      if (!validSavedCard(card)) return false;
      const signature = JSON.stringify(card);
      if (seen.has(card.uid)) return seen.get(card.uid) === signature;
      seen.set(card.uid, signature);
      return true;
    }))) return false;
  return Array.isArray(data.enemyPieces) && data.enemyPieces.every(piece => persistenceRecord(piece) &&
    typeof piece.id === "string" && /^ep\d+$/.test(piece.id) && validSaveCell(piece.r, piece.c) &&
    [piece.hp, piece.maxHp, piece.attack].every(n => validSaveNumber(n)) &&
    (piece.kind === "number" || piece.kind === "mech") && typeof piece.cleared === "boolean") &&
    Array.isArray(data.chilledUids) && data.chilledUids.every(uid => validSaveInt(uid, 1)) &&
    Array.isArray(data.frozenCells) && data.frozenCells.every(key => {
      if (typeof key !== "string" || !/^\d+,\d+$/.test(key)) return false;
      return validSaveCell(...key.split(",").map(Number));
    });
}

function validActiveRunSnapshot(snapshot) {
  if (!persistenceRecord(snapshot) || snapshot.version !== 1 || !validRunSaveId(snapshot.runId) ||
      !validSaveInt(snapshot.savedAt) || !validSaveInt(snapshot.uidSeq, 1) || !validSaveNumber(snapshot.shield) ||
      !validSavedRunState(snapshot.run) || !persistenceRecord(snapshot.stage)) return false;
  const stage = snapshot.stage;
  if (!ACTIVE_STAGES.includes(stage.kind) ||
      (ACTIVE_BATTLE_STAGES.includes(stage.kind) ? !validSavedBattleState(snapshot.battle) : snapshot.battle !== null)) return false;
  if (stage.kind === "postShop") {
    const packs = list => Array.isArray(list) && list.every(kind => POST_PACKS.some(pack => pack.kind === kind));
    const validChoices = stage.choices === undefined || (
      persistenceRecord(stage.choices) &&
      Object.entries(stage.choices).every(([kind, list]) =>
        POST_PACKS.some(pack => pack.kind === kind) &&
        Array.isArray(list) && list.every(card => validSavedCard(card, true)))
    );
    return validSaveNumber(stage.gold) && packs(stage.stock) && packs(stage.bought) && validChoices;
  }
  if (stage.kind === "relic") return validSaveNumber(stage.gold) && Array.isArray(stage.ids) &&
    stage.ids.length > 0 && stage.ids.every(id => validSaveIdIn(id, RELICS));
  if (stage.kind === "reward") return validSaveNumber(stage.gold) && Array.isArray(stage.pool) &&
    stage.pool.length > 0 && stage.pool.every(card => validSavedCard(card, true));
  return true;
}

/* ============================================================
 * 2. 讀寫、檢查點與清除
 * ============================================================ */
function readActiveSaveRecord() {
  const raw = localStorage.getItem(ACTIVE_RUN_KEY);
  return raw === null ? null : JSON.parse(raw);
}

function activeSaveFromNewerVersion(saved) {
  return persistenceRecord(saved) && Number.isInteger(saved.version) && saved.version > 1;
}

function loadActiveRun() {
  try {
    const saved = readActiveSaveRecord();
    if (saved === null) return null;
    if (activeSaveFromNewerVersion(saved)) {
      activeRunNotice = "戰局存檔來自較新版本，已保留原檔。";
      return null;
    }
    if (!persistenceRecord(saved)) throw new Error("invalid save record");
    const { checksum, ...snapshot } = saved;
    if (checksum !== persistenceChecksum(snapshot) || !validActiveRunSnapshot(snapshot)) throw new Error("invalid save data");
    const receipt = metaProgression.runReceipt;
    if (snapshot.runId === activeRejectedRunId || (receipt?.runId === snapshot.runId && receipt.ended)) return null;
    return snapshot;
  } catch (_) {
    activeRunNotice = "戰局存檔無法讀取，永久進度不受影響。";
    return null;
  }
}

function saveActiveRun(stage) {
  if (activeRunRestoring || stage == null || !validRunSaveId(run.runId) || run.runId === activeRejectedRunId || battle.tutorial ||
      (typeof tutorial !== "undefined" && tutorial.active)) return false;
  try {
    // A corrupt v1 save can be replaced by a confirmed new run, but a newer format cannot.
    const raw = localStorage.getItem(activeRunWriteKey);
    let previous = null;
    if (raw !== null) { try { previous = JSON.parse(raw); } catch (_) { /* replace corrupt data */ } }
    if (activeSaveFromNewerVersion(previous)) {
      activeRunNotice = "戰局存檔來自較新版本，已保留原檔。";
      return false;
    }
    const fight = ACTIVE_BATTLE_STAGES.includes(stage.kind) ? {
      ...pickSaveFields(battle, ACTIVE_BATTLE_FIELDS), chilledUids: [...battle.chilledUids], frozenCells: [...battle.frozenCells],
    } : null;
    // Normalize to JSON before validating or checksumming, so undefined cannot create a different roundtrip.
    const snapshot = JSON.parse(JSON.stringify({
      version: 1, runId: run.runId, savedAt: Date.now(), stage, run: pickSaveFields(run, ACTIVE_RUN_FIELDS),
      shield: battle.shield, battle: fight, uidSeq,
    }));
    if (!validActiveRunSnapshot(snapshot)) throw new Error("invalid checkpoint state");
    localStorage.setItem(activeRunWriteKey, JSON.stringify({ ...snapshot, checksum: persistenceChecksum(snapshot) }));
    activeRunNotice = "";
    return true;
  } catch (_) {
    const message = "無法寫入戰局存檔，已保留上一個有效斷點。";
    if (activeRunNotice !== message && typeof log === "function") log(message);
    activeRunNotice = message;
    return false;
  }
}

function startActiveRun(devTest = false) {
  activeRunWriteKey = devTest ? ACTIVE_RUN_KEY + "_dev" : ACTIVE_RUN_KEY;
  run.runId = typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() :
    "run-" + Date.now().toString(36) + "-" + (++activeRunSequence).toString(36) + "-" + Math.random().toString(36).slice(2);
  run.metaEdicts = normalizeSavedEdicts(run.metaEdicts);
  run.metaDepth = savedEdictDepth(run.metaEdicts);
  battle.shield = 0;
  battle.tutorial = false;
  return saveActiveRun({ kind: "map" });
}

function checkpointBattle() {
  if (!battle.active || battle.gameOver || battle.animating || battle.phase !== "PLANNING") return false;
  return saveActiveRun({ kind: "battle" });
}

function clearActiveRun() {
  const id = run.runId;
  if (!validRunSaveId(id)) return;
  // Keep the in-memory ID until the next run so even a repeated end callback is idempotent.
  activeRejectedRunId = id;
  try {
    const raw = localStorage.getItem(activeRunWriteKey);
    if (raw === null) return;
    let saved;
    try { saved = JSON.parse(raw); } catch (_) { /* invalid slot, nothing to preserve */ }
    if (!activeSaveFromNewerVersion(saved) && (!validRunSaveId(saved?.runId) || saved.runId === id)) {
      localStorage.removeItem(activeRunWriteKey);
    }
  } catch (_) {
    activeRunNotice = "無法清除已結束的戰局存檔。";
  }
}

/* ============================================================
 * 3. 標題續玩入口與戰局還原
 * ============================================================ */
function _snapshotEscape(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function _snapshotRelicName(id) {
  if (!id) return "";
  const relic = (typeof RELICS !== "undefined" && RELICS[id]) ||
    (typeof STARTER_RELICS !== "undefined" && STARTER_RELICS[id]);
  return relic ? relic.name : String(id);
}

function renderTitleRunSnapshot(snapshot) {
  const el = document.getElementById("title-run-snapshot");
  if (!el) return;
  if (!snapshot || !snapshot.run) {
    el.innerHTML = '<h3>🧭 升降梯整備待命</h3><p class="snapshot-empty">目前沒有進行中的遠征。選好難度與流派後，就能踏上第五層。</p>';
    return;
  }
  const r = snapshot.run;
  const lo = (typeof starterLoadoutById === "function") ? starterLoadoutById(r.loadoutId) : null;
  const depth = Number.isFinite(r.metaDepth) ? r.metaDepth : 0;
  const relicIds = Array.isArray(r.relics) ? r.relics.slice() : [];
  if (lo && lo.relic && lo.relic.id && relicIds.indexOf(lo.relic.id) < 0) relicIds.unshift(lo.relic.id);
  const relicText = relicIds.slice(0, 3).map(_snapshotRelicName).filter(Boolean).join("、") || "尚無";
  const deck = Array.isArray(r.deck) ? r.deck : [];
  const core = deck.slice().sort((a, b) => (b.level || 0) - (a.level || 0)).slice(0, 3).map(card => {
    try { return typeof cardPreviewName === "function" ? cardPreviewName(card) : (card.name || "卡牌"); }
    catch (e) { return "卡牌"; }
  });
  const hp = Number.isFinite(r.act) ? r.act : 0;
  const maxHp = Number.isFinite(r.maxAct) && r.maxAct > 0 ? r.maxAct : hp;
  const gold = Number.isFinite(r.gold) ? r.gold : 0;
  const loadoutName = lo ? lo.name : "未選流派";
  el.innerHTML =
    '<h3>⚡ 進行中的遠征快照</h3>' +
    '<div class="snapshot-meta">' +
      `<span class="snapshot-chip">${_snapshotEscape(loadoutName)}</span>` +
      `<span class="snapshot-chip">第 ${_snapshotEscape(r.cycle || 1)} 層</span>` +
      `<span class="snapshot-chip">深度 ${_snapshotEscape(depth)} 階</span>` +
    "</div>" +
    '<ul class="snapshot-lines">' +
      `<li>行動值 <b>${_snapshotEscape(hp)} / ${_snapshotEscape(maxHp)}</b>　金幣 <b>${_snapshotEscape(gold)}G</b></li>` +
      `<li>起手聖物 <b>${_snapshotEscape(relicText)}</b></li>` +
      `<li>核心牌 <b>${_snapshotEscape(core.join("、") || "—")}</b></li>` +
    "</ul>" +
    `<p class="snapshot-deck">牌組 ${_snapshotEscape(deck.length)} 張・存檔於本機</p>`;
}

function renderContinueAdventure() {
  const button = document.getElementById("title-continue-btn");
  if (!button) return;
  const snapshot = loadActiveRun();
  button.hidden = !snapshot;
  if (snapshot) {
    const lo = (typeof starterLoadoutById === "function") ? starterLoadoutById(snapshot.run.loadoutId) : null;
    button.textContent = "▶ 繼續冒險（第 " + snapshot.run.cycle + " 層・深度 " + snapshot.run.metaDepth + " 階" +
      (lo ? "・" + lo.name : "") + "）";
  }
  renderTitleRunSnapshot(snapshot);
  const notice = document.getElementById("active-save-notice");
  if (notice) { notice.textContent = activeRunNotice; notice.hidden = !activeRunNotice; }
}

function restoreSavedBattle(snapshot, inCombat) {
  const data = snapshot.battle;
  if (data) {
    for (const key of ACTIVE_BATTLE_FIELDS) if (!Object.hasOwn(data, key)) delete battle[key];
    Object.assign(battle, pickSaveFields(data, ACTIVE_BATTLE_FIELDS));
    battle.techOpeningClosed ??= true; // 舊戰鬥快照無法確認是否已經使用過物品或落牌。
    const byUid = new Map();
    battle.board = data.board.map(row => row.map(card => {
      if (!card) return null;
      if (!byUid.has(card.uid)) byUid.set(card.uid, card);
      return byUid.get(card.uid);
    }));
    battle.chilledUids = new Set(data.chilledUids);
    battle.frozenCells = new Set(data.frozenCells);
  }
  Object.assign(battle, {
    active: inCombat, phase: "PLANNING", gameOver: !inCombat, tutorial: false, animating: false,
    shield: snapshot.shield, selectedHandIndex: -1, pendingDeal: false, pendingMergeFx: null,
    pendingOverload: false, pendingSplashFx: null, pendingSplashTrue: null, enemyAuraPreview: null,
    animGen: (battle.animGen || 0) + 1,
  });
  if (typeof setResolving === "function") setResolving(false);
  if (data) {
    activateScreen("battle");
    setBattleView(data.view === "stage" ? "stage" : "play", { silent: true });
    const confirm = document.getElementById("confirm-btn");
    if (confirm) confirm.disabled = !inCombat;
    renderBattle();
  }
}

function continueAdventureFromTitle() {
  if (activeRunRestoring || transitionRunning()) return false;
  const title = document.getElementById("screen-title");
  if (!coreStageMotion() || !title?.classList.contains("active")) return continueAdventure();
  const snapshot = loadActiveRun();
  if (!snapshot) { renderContinueAdventure(); return false; }
  const floor = Math.max(1, snapshot.run.layer + 1);
  const wasInert = title.inert;
  title.inert = true;
  pixelTransition(() => {
    if (title.classList.contains("active")) continueAdventure();
  }, "crt", `LOADING SAVE // 正在還原第 ${floor} 層戰局...`);
  transitionDone().then(() => { title.inert = wasInert; });
  return true;
}

function continueAdventure() {
  if (activeRunRestoring) return false;
  const snapshot = loadActiveRun();
  if (!snapshot) { renderContinueAdventure(); return false; }
  activeRunRestoring = true;
  try {
    const pendingConfirm = document.getElementById("confirm-bar");
    if (pendingConfirm) discardDeckDrawerPopup(pendingConfirm);
    materializeGameUI();
    for (const key of [...ACTIVE_RUN_FIELDS, "deckScreenMode", "pendingShopItem", "pendingShopPaidPrice", "lampTradePending", "restUsed", "restActionsLeft"]) delete run[key];
    Object.assign(run, pickSaveFields(snapshot.run, ACTIVE_RUN_FIELDS), { runId: snapshot.runId });
    activeRunWriteKey = ACTIVE_RUN_KEY;
    run.techLoadout ??= createMetaTechLoadout();
    const receipt = metaRunReceipt();
    let stage = snapshot.stage;
    if (receipt) {
      run.awardedShards = Math.max(run.awardedShards, receipt.awardedShardsTotal);
      if (receipt.standardOutcome === "endless" && stage.kind === "victory") {
        run.standardCleared = true;
        run.isEndless = true;
        stage = { kind: "cycle" };
      }
    }
    uidSeq = Math.max(uidSeq, snapshot.uidSeq);
    const observe = card => { if (card) uidSeq = Math.max(uidSeq, card.uid + 1); };
    run.deck.forEach(observe);
    if (snapshot.battle) {
      const { hand, drawPile, discardPile, board } = snapshot.battle;
      for (const cards of [hand, drawPile, discardPile, ...board]) cards.forEach(observe);
    }
    setPixelAvatar(document.getElementById("player-avatar"), "player");
    setPixelAvatar(document.getElementById("monster-avatar"), "monster");
    updateHud();
    const hasBattleScreen = ACTIVE_BATTLE_STAGES.includes(stage.kind);
    restoreSavedBattle(hasBattleScreen ? snapshot : { ...snapshot, battle: null }, stage.kind === "battle");
    if (!hasBattleScreen) { activateScreen("map"); renderMap(); }
    if (stage.kind === "postShop") openPostShop(stage.gold, stage);
    if (stage.kind === "relic") showRelicChoice(stage.ids, () => openEliteBossReward(null, stage.gold));
    if (stage.kind === "reward") openEliteBossReward(stage.pool, stage.gold);
    if (stage.kind === "forge") openDeckScreen("forge");
    if (stage.kind === "cycle") showCycleClear();
    if (stage.kind === "victory") showVictoryChoice();
    // If only B reached disk on the previous visit, repair the permanent kill high-water mark.
    if (run.slain > (receipt?.slainThrough || 0)) metaRecordBattleWin();
    return true;
  } catch (error) {
    console.warn("[active-run] 無法還原戰局畫面：", error);
    activeRejectedRunId = snapshot.runId;
    activeRunNotice = "無法還原這個戰局，請開始新的冒險。";
    delete run.runId;
    activateScreen("title");
    return false;
  } finally {
    activeRunRestoring = false;
  }
}
