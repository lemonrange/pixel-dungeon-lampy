"use strict";

/* ============================================================
 * 【狀態】
 * ============================================================ */
let uidSeq = 1;

function createShrinePending() {
  return { shield: 0, retainedFusions: 0, fusionJump: 0, weaken: 0, trialDamage: 0, trialReward: 0 };
}

const run = {
  act: CONFIG.playerMaxAct,   // 行動值：無上限（怪物攻擊扣這裡；歸零後打不死怪物就失敗）
  // maxAct 已移除（v1.4.6）：行動值就是單一數字，血條以 CONFIG.playerMaxAct 當滿格參考
  slain: 0,              // 打倒的怪物數：戰後行動值恢復量隨此成長
  gold: 0,
  deck: [],
  map: [],
  layer: -1,          // 目前所在層（-1 = 起點）
  nodeIndex: -1,
  reachable: [],      // 可選節點 [{layer, index}]
  path: [],           // 已走過的路徑 [{layer, index}]，畫地圖時標記「走過」
  cycle: 1,           // 無盡模式：第幾輪
  deckScreenMode: null, // "reward" | "rest" | "cycle" | "shop-upgrade" | "shop-remove" | "shop-merge" | "rest-remove" | "rest-merge" | "shop-star"
  passives: { hand: 0, recover: 0, shield: 0 },  // 商店永久被動：各已購買次數（價格隨之遞增）
  relics: [],            // 局內聖物（Run Relics）：精英／BOSS 勝利掉落的聖物 id，上限 MAX_RELICS 個
  shrineNextBattle: createShrinePending(),
  // v1.8.x 開局起手配置：loadoutId＝選定配置、handBase／maxAct＝該配置上限
  loadoutId: null,
  handBase: null,
  playLimit: null,          // 相容舊 UI：維持 null，所有配置不限放牌數
  compassUsed: false,
  pendingForge: false,
};

const battle = {
  active: false,
  // 結算狀態鎖：PLANNING＝出牌中、SETTLING＝結算管線執行中。
  // confirmAttack 與 runAttackSettlement 都靠它擋連點／鏡頭切換造成的第二條結算管線。
  phase: "PLANNING",
  nodeType: "normal",
  board: [],
  hand: [],
  drawPile: [],
  discardPile: [],
  // v1.4.6：道具欄移除——白色物品卡跟其他卡一樣進抽牌堆／手牌，放到棋盤上參與結算
  roundPierceMult: 1,        // 狙擊：本回合總傷害乘算倍率（1 = 未使用，同時無視怪物減傷）
  roundItemDouble: false,    // 疾風：本回合物品卡效果結算兩次
  roundBlock: false,         // 本回合格擋
  roundReflect: false,       // 絕對反擊：抵擋並反彈怪物攻擊
  roundShieldOverflow: false,// 生命汲取：回復溢出轉護盾
  roundLifesteal: false,     // 本回合吸血
  roundExpose: false,        // 本回合破防（怪物攻擊減半、受到傷害 +30%）
  shield: 0,                 // 護盾：怪物攻擊先扣這裡
  warpActive: false,         // 空間摺疊：本回合所有機制卡全場判定
  warpAdd: 0,                // 空間摺疊的全場加值
  chilledUids: new Set(),    // 過載冷卻中的數字卡（下次抽到數值減半）
  selectedHandIndex: -1,
  enemyPieces: [],           // v1.5.0 敵方棋子（敵我共用 5×5 主棋盤；舊 monsterBoard 已廢除）
  monsterHp: 0,
  monsterMaxHp: 0,
  monsterDmg: 0,
  monsterIntro: null,
  monsterType: "slime",      // 怪物種類（MONSTER_TYPES 的 key）
  tutorial: false,           // 教學關卡戰鬥（不發獎勵、不影響正式進度）
  view: "stage",             // 戰鬥鏡頭："stage" 觀戰／結算、"play" 出牌
  damageShown: 0,            // 傷害面板：本次結算目前累計的傷害
  damageNote: "等待攻擊",     // 傷害面板下方的小字
  frozenCells: new Set(),    // 冰霜法師：本回合不能放卡的格子 "r,c"
  placedThisRound: 0,        // 本回合累計打出的張數（裂隙沙漏判定用）
  monsterExtraTrait: null,   // 第 3 輪起隨機附加的第二特性（主特性永遠跟隨 monsterType）
  lastStandUsed: false,      // 「不屈」本場是否已用過（每場限 1 次）
  lastStand: false,          // 不屈發動中（最後一搏：這回合打不死就失敗）
  roundBerserkStack: false, // 至少 2 張狂暴作用於同一張數字卡：本回合怪物攻擊 +50%
  fieldMergeUsed: false,     // 戰地熔合：本回合是否已合成過（v1.4.6 起每次結算會合完所有配方）
  pendingMergeFx: null,      // 戰地熔合演出：結算開場要播的材料佔格／產物錨點（confirmAttack 寫入）
  pendingOverload: false,    // v1.7.12：融合超載演出旗標（產物 min+max > 30）
  fusionMult: 1,             // v1.7.12：融合共鳴倍率（每回合重置 1.0）
  shrineRetainedFusions: 0,
  shrineFusionJump: 0,
  shrineFusionJumpUsed: false,
  shrineTrialReward: 0,
  twinSpawnsThisRound: 0,    // 雙子骰：本回合已複製幾張（每回合限 1 張，防無限複製）
  kaleidoSpawnsThisRound: 0, // 萬花筒骰：本回合已複製幾張（每回合限 1 張）
  relicAdrenalineUsed: false, // 腎上腺素注射器：本回合是否已抽過緊急牌（每回合重置）
  chaosDrawPending: 0,       // 不穩定骰補償：結算落空的奇數累積，回合結束重抽後補抽
  monsterIntent: null,
  monsterConfig: null,
  round: 0,
  animating: false,
  animGen: 0,            // 動畫世代（v1.4.2）：每次結算與每場新戰鬥遞增——
                         // 舊世代排程的彈道落地回呼見到自己過期就停手，不回頭改新棋盤／新怪物
  fuseFxGen: 0,          // v1.7.15 融合演出世代：每次融合演出／清場遞增——
                         // 舊演出的收尾計時器（撞擊彈起、光暈環）過期就停手，
                         // 快速連續融合時不會把新一輪的動畫提前收掉或改錯格
  gameOver: false,
  pendingDeal: false,        // 下一次 render 是否播放發牌動畫
};

/* ============================================================
 * 【局內聖物 Run Relics】單局最多 MAX_RELICS 個，新局（initRunState）清空
 *   取得：精英／BOSS 戰鬥勝利時彈出「聖物三選一」，從未持有的聖物池
 *         隨機開最多 3 個讓玩家挑 1 個（見 battleVictory → showRelicChoice）
 *   五個鉤子由派發器統一呼叫（掛載點見 battle.js／battle-flow.js／screens.js）：
 *     relicsOnTurnStart()        回合開始（怪物回合機制套用後，含第一回合）
 *     relicsOnFusionSuccess()    融合成功（戰地熔合／牌組熔合）
 *     relicsOnDamagePhase(res)   結算階段（總傷害定案後、動畫播放前）
 *     relicsOnTakeDamage(ctx)    被怪物打中（行動值扣完後）
 *     relicsOnBattleWin(nodeType) 戰鬥勝利（聖物自身效果；掉落改為三選一，見 battleVictory）
 *   鉤子回傳字串＝要寫進戰鬥日誌的訊息；回傳空字串不記錄
 * ============================================================ */
const MAX_RELICS = 5;

const RELICS = {
  adrenaline: {
    icon: "adrenaline", name: "腎上腺素注射器",
    desc: "受到怪物攻擊後，緊急抽 1 張牌（每回合限 1 次）",
    onTakeDamage() {
      if (battle.relicAdrenalineUsed) return "";
      battle.relicAdrenalineUsed = true;
      drawCards(1);
      return "💉 腎上腺素注射器：受到攻擊，緊急抽 1 張牌！";
    },
  },
  vampire_clock: {
    icon: "vampire_clock", name: "吸血鬼懷錶",
    desc: "每次結算造成傷害後，回復總傷害 10% 的行動值",
    onDamagePhase(result) {
      const heal = Math.max(0, Math.round((result.total || 0) * 0.1));
      if (heal <= 0) return "";
      const before = run.act;
      run.act += heal;   // v1.4.6：行動值無上限
      const got = run.act - before;
      if (got <= 0) return "";
      if (typeof updateBattleBars === "function") updateBattleBars();
      if (typeof updateHud === "function") updateHud();
      return `🕰️ 吸血鬼懷錶：汲取總傷害 10%，回復 ${got} 行動值`;
    },
  },
  crucible: {
    icon: "crucible", name: "煉金術士坩堝",
    desc: "每次融合成功獲得 8 金幣（戰地熔合／牌組熔合都算）",
    onFusionSuccess() {
      run.gold += 8;
      if (typeof updateHud === "function") updateHud();
      return "⚗️ 煉金術士坩堝：融合副產品 +8 金幣";
    },
  },
  supercoil: {
    icon: "supercoil", name: "超導線圈",
    desc: "結算時場上每張機制卡追加 2 傷害",
    onDamagePhase(result) {
      const mechs = (result.mechs || []).length;
      if (mechs <= 0) return "";
      const add = mechs * 2;
      result.relicSupercoil = add;
      result.total += add;
      return `🔌 超導線圈：場上 ${mechs} 張機制卡導通，追加 ${add} 傷害`;
    },
  },
  fuse: {
    icon: "fuse", name: "過載保險絲",
    desc: "「過載」的冷卻副作用不再觸發（受影響數字卡不會減半）",
    // 純被動：battle.js 抽牌減半與 cards.js 冷卻收集兩處檢查 hasRelic("fuse")
  },
  ice_hammer: {
    icon: "ice_hammer", name: "破冰重錘",
    desc: "回合開始時敲碎所有凍結格（冰霜特性失效）",
    onTurnStart() {
      const n = (battle.frozenCells && battle.frozenCells.size) || 0;
      if (n <= 0) return "";
      battle.frozenCells.clear();
      if (typeof renderBattle === "function") renderBattle();
      return `🔨 破冰重錘：敲碎 ${n} 個凍結格`;
    },
  },

};

/* ============================================================
 * 【開局起手聖物】v1.8.x：10 套配置池各綁 1 個，不進精英／BOSS 掉落池
 *   與 RELICS 同 schema、共用五個鉤子派發器與 hasRelic／grantRelic
 * ============================================================ */
const STARTER_RELICS = {
  compass: {
    icon: "compass", name: "旅人指南針",
    desc: "首場戰鬥額外掉落 1 張自選強化卡",
    onBattleWin(nodeType) {
      if ((run.layer || 0) !== 0 || run.compassUsed) return "";
      run.pendingForge = true;
      return "🧭 旅人指南針：首勝額外獲得 1 張自選強化卡";
    },
  },
  tongs: {
    icon: "tongs", name: "餘燼火鉗",
    desc: "每次戰地熔合的真傷濺射額外 +2",
    // 純被動：battle-flow.js 的合體真傷濺射讀 hasRelic("tongs")
  },
  scope: {
    icon: "scope", name: "精密準星",
    desc: "當回合只打 1 張數字牌時，觸發狙擊 ×1.5",
    // 純被動：confirmAttack 內統計數字卡張數後開狙擊
  },
  beads: {
    icon: "beads", name: "空明念珠",
    desc: "牌庫總數 ≤ 10 張時，所有傷害額外 ×1.25",
    // 純被動：confirmAttack 內檢查 run.deck.length
  },
  shard: {
    icon: "shard", name: "碎裂戰徽",
    desc: "HP ≤ 50% 時常駐不屈 ×1.5；戰鬥勝利不自動回血",
    // 純被動：confirmAttack（×1.5）與 battleVictory（跳過恢復）
  },
  crucible_twin: {
    icon: "crucible_twin", name: "雙生坩堝",
    desc: "每回合首張打出的數字牌，自動複製一張同點卡到手牌",
    // 純被動：placeCardAt 內以 battle.crucibleUsed 每回合限 1 次
  },
  bulwark: {
    icon: "bulwark", name: "塔盾紋章",
    desc: "回合結束時保留 50% 未消耗格擋，並反彈等量傷害",
    // 純被動：battle-flow.js 怪物攻擊結算後結算
  },
  hourglass: {
    icon: "hourglass", name: "裂隙沙漏",
    desc: "單回合打出 ≥ 4 張牌時，立刻觸發一次額外融合判定（每回合限觸發 1 次）",
    // 純被動：placeCardAt 內第 4 張起每回合觸發一次 tryFieldMerge
  },
  scale: {
    icon: "scale", name: "貪婪天平",
    desc: "每持有 50G，所有攻擊基礎點數 +1（上限 +6）",
    // 純被動：confirmAttack 內以 run.gold 換算
  },
  cube: {
    icon: "cube", name: "萬花魔方",
    desc: "每回合開始時手牌數字隨機 ±2，且熔合真傷額外 +4",
    onTurnStart() {
      const hand = (battle.hand || []).filter(c => c && c.type === "number");
      if (!hand.length) return "";
      hand.forEach(c => {
        const d = rand(5) - 2;   // -2 ~ +2
        const base = (c.value != null) ? c.value : (c.min || 1);
        c.value = Math.max(1, Math.min(99, base + d));
      });
      if (typeof renderBattle === "function") renderBattle({ handOnly: true, deferHints: true });
      return "🎲 萬花魔方：手牌數字隨機 ±2";
    },
  },
};

// 是否持有某聖物
function hasRelic(id) {
  return Array.isArray(run.relics) && run.relics.indexOf(id) >= 0;
}

// 給予聖物（不重複、超過上限不給）；成功回傳 true
function grantRelic(id) {
  if (!(RELICS[id] || STARTER_RELICS[id]) || hasRelic(id)) return false;
  if (!Array.isArray(run.relics)) run.relics = [];
  if (run.relics.length >= MAX_RELICS) return false;
  run.relics.push(id);
  return true;
}

// 隨機掉落 1 個未持有的聖物 id；沒有可掉落的（全持有／已達上限）回傳 null
function randomRelicDrop() {
  if ((run.relics || []).length >= MAX_RELICS) return null;
  const pool = Object.keys(RELICS).filter(id => !hasRelic(id));
  if (!pool.length) return null;
  return pool[rand(pool.length)];
}

// 抽取「聖物三選一」的候選（v1.6.1）：從未持有的聖物池隨機取最多 count 個。
// 優雅降級：未持有剩 1~2 個時照樣回傳剩餘全部（彈窗只列剩餘數量，
// 不因不足 3 個就跳過彈窗）；全持有／已達單局上限時回傳空陣列
// （這時 battleVictory 才直接跳過彈窗、開獎勵卡畫面）。
function rollRelicChoices(count) {
  const n = count || 3;
  if (!Array.isArray(run.relics) || run.relics.length >= MAX_RELICS) return [];
  return shuffle(Object.keys(RELICS).filter(id => !hasRelic(id))).slice(0, n);
}

// ---- 鉤子派發器：逐一呼叫已持有聖物的對應鉤子，並把回傳訊息寫進日誌 ----
function _relicLog(msg) {
  if (msg && typeof log === "function") log(msg);
}

function relicsOnTurnStart() {
  for (const id of (run.relics || [])) {
    const r = RELICS[id] || STARTER_RELICS[id];
    if (r && typeof r.onTurnStart === "function") _relicLog(r.onTurnStart());
  }
}

function relicsOnFusionSuccess() {
  for (const id of (run.relics || [])) {
    const r = RELICS[id] || STARTER_RELICS[id];
    if (r && typeof r.onFusionSuccess === "function") _relicLog(r.onFusionSuccess());
  }
}

function relicsOnDamagePhase(result) {
  for (const id of (run.relics || [])) {
    const r = RELICS[id] || STARTER_RELICS[id];
    if (r && typeof r.onDamagePhase === "function") _relicLog(r.onDamagePhase(result));
  }
}

function relicsOnTakeDamage(ctx) {
  for (const id of (run.relics || [])) {
    const r = RELICS[id] || STARTER_RELICS[id];
    if (r && typeof r.onTakeDamage === "function") _relicLog(r.onTakeDamage(ctx));
  }
}

// 戰鬥勝利：跑聖物自身的 onBattleWin 效果（目前無聖物使用）。
// 精英／BOSS 的聖物掉落改由 battleVictory 開「聖物三選一」讓玩家挑選：
// 候選由 rollRelicChoices 抽出（未持有的聖物池，最多 3 個）、showRelicChoice 彈窗。
function relicsOnBattleWin(nodeType) {
  for (const id of (run.relics || [])) {
    const r = RELICS[id] || STARTER_RELICS[id];
    if (r && typeof r.onBattleWin === "function") _relicLog(r.onBattleWin());
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rand = (n) => Math.floor(Math.random() * n);
const randBetween = (a, b) => a + rand(b - a + 1);
// 含小數的隨機區間（怪物指數血量的浮動倍率用）
const randFloat = (a, b) => a + Math.random() * (b - a);
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};