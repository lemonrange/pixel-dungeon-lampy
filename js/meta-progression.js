"use strict";

/* ============================================================
 * 【局外進度與深淵戒律（meta-progression.js）】
 *   1. 常數、流派與科技樹定義
 *   2. 雙語文字與 RDI／戒律數學
 *   3. 永久存檔讀寫與資料正規化
 *   4. 局外彈窗、整備介面與 RDI／戒律面板
 *   5. 餘燼工坊與科技樹
 *   6. 深淵圖鑑（Codex）與標題 HUD 更新
 *   7. 局內收據、通關／無盡／陣亡結算
 *   8. 出征轉場、主畫面頁籤與初始化
 * ============================================================ */

/* ============================================================
 * 1. 常數、流派與科技樹定義
 * ============================================================ */
const META_PROGRESS_KEY = "pd_meta_progression_v1";
const META_LANE_LOADOUTS = [
  ["01", "標準冒險者"], ["02", "熔爐工匠"], ["03", "狙擊賭徒"], ["04", "極簡苦行者"],
  ["05", "血怒狂戰士"], ["06", "鍊金複製師"], ["07", "重裝堡壘騎士"], ["08", "時空過載術士"],
  ["09", "黃金賞金獵人"], ["10", "混沌變異體"],
];
const META_TECH_BRANCHES = [
  { id: "dispatch", label: { zh: "調度控場", en: "Dispatch" }, rail: { zh: "調度", en: "DRAW" } },
  { id: "economy", label: { zh: "經濟補給", en: "Economy & Supply" }, rail: { zh: "補給", en: "SUPPLY" } },
  { id: "defense", label: { zh: "防禦抗壓", en: "Defense & Resilience" }, rail: { zh: "抗壓", en: "GUARD" } },
];
const META_TECH_NODES = [
  ["draw-base","dispatch","起手整備","Opening Prep",0,0,90,[],"整理起手牌序，降低開局卡手。","Smooths opening draws to reduce dead hands.","每場開戰額外抽 1 張牌。","Draw 1 extra card at the start of each battle."],
  ["draw-a","dispatch","燈火重整","Lampy Mulligan",1,6,140,["draw-base"],"提供一次重整整手牌的機會。","One full-hand mulligan per battle.","每戰開局重抽 1 次，替換數字／機制牌。首次落牌、用物品或確認攻擊前可用。","Mulligan number and mechanism cards once per battle, before playing a card, using an item or attacking."],
  ["draw-b","dispatch","餘溫微調","Ember Buffer",1,6,140,["draw-base"],"高深度熔合時提供少量護盾緩衝。","Small shield cushion on deep-run merges.","D6+ 每戰首次成功戰地熔合獲得 3 護盾。","At D6+, your first field fusion each battle grants 3 shield."],
  ["draw-relay","dispatch","流轉節拍","Tempo Cadence",2,12,200,["draw-a","draw-b"],"拓寬手牌調度空間。","Adds room for hand management.","手牌上限 +1。","Hand size +1."],
  ["draw-core","dispatch","時序共鳴樞紐","Cadence Nexus",3,18,260,["draw-relay"],"周期性補牌，穩定長戰節奏。","Periodic draw for steadier long fights.","每完成 3 個回合，額外抽 1 張牌。","Draw 1 extra card after every 3 completed rounds."],
  ["draw-apex-a","dispatch","餘音迴響","Lantern Echo",4,25,340,["draw-core"],"終焉深度增加一次重抽容錯。","One extra late-depth mulligan.","D25+ 每戰開局重抽額外 +1 次（共 2 次）。","At D25+, gain one extra opening mulligan (2 per battle)."],
  ["draw-apex-b","dispatch","清格共鳴","Grid Relief",4,25,340,["draw-core"],"提供孤立棋格微調的戰術選項。","Offers a tactical orphan-tile adjustment.","D25+ 每戰首次戒律封格時少封 1 格，優先解除孤立封格。","At D25+, spare 1 cell from the first edict seal each battle, preferring an isolated cell."],
  ["econ-base","economy","精簡行囊","Lean Pack",0,0,100,[],"降低牌組整理成本。","Reduces deck-maintenance costs.","商店刪牌減 5 金幣。","Shop card removal costs 5 less gold."],
  ["econ-a","economy","餘燼回收","Shard Salvage",1,8,150,["econ-base"],"小幅提高結算碎晶回收。","Slightly improves settlement shard recovery.","標準通關基礎碎晶及無盡節點碎晶 +10%，額外量向下取整。","Earn 10% more base shards from standard clears and endless milestones, rounded down."],
  ["econ-b","economy","黑市折扣","Market Rebate",1,8,150,["econ-base"],"降低每層首次強化花費。","Discounts the first upgrade each floor.","同輪同層首筆商店強化或升星減 5 金幣；成功才消耗折扣。","Save 5 gold on the first shop upgrade or star service each floor; consumed only on completion."],
  ["econ-relay","economy","備用金庫","Reserve Stash",2,14,210,["econ-a","econ-b"],"每局開局額外獲得 15 金幣。","Gain 15 starting gold per run.","每局開局 +15 金幣。","Start each run with 15 extra gold."],
  ["econ-core","economy","匠心共鳴核心","Artisan Core",3,20,280,["econ-relay"],"微幅提高高星強化卡出現權重。","Slightly improves high-star upgrade odds.","既有 ★3–★5 出現機率 +5 個百分點。","Add 5 percentage points to existing ★3–★5 rolls."],
  ["econ-apex-a","economy","破戒賞金增幅","Edict Bounty",4,25,360,["econ-core"],"高深度通關追加碎晶賞金。","Adds shards for high-depth clears.","D25+ 標準通關額外獲得 20 碎晶。","Earn 20 extra shards on a standard clear at D25+."],
  ["econ-apex-b","economy","商會通膨緩衝","Guild Tax Shield",4,25,360,["econ-core"],"降低終焉商店刪牌與升星花費。","Reduces late-depth shop purge and upgrade costs.","D25+ 商店刪牌與升星在戒律通膨後打八折。","At D25+, shop removal and star services cost 20% less after edict inflation."],
  ["def-base","defense","微光護體","Glimmer Ward",0,0,110,[],"開戰初始護盾，避免前期突然失守。","A modest opening guard against early pressure.","每場開戰 +8 護盾。","Gain 8 shield at the start of each battle."],
  ["def-a","defense","迎戰姿態","Boss Stance",1,10,170,["def-base"],"首領戰提供額外防禦準備。","Extra preparation for boss encounters.","首領開戰額外 +6 護盾。","Gain 6 extra shield at the start of boss battles."],
  ["def-b","defense","晶壁餘盾","Residual Aegis",1,10,170,["def-base"],"回合結束保留少量未消耗護盾。","Retains a small amount of unused block.","回合結束有餘盾時，追加最多 3 點餘盾至下一回合（加成後不超過 12，不扣原護盾）。","Carry remaining shield forward and add up to 3 more, up to 12 shield total; existing shield is never lost."],
  ["def-core","defense","終焉急救壁壘","Abyssal Bulwark",2,20,300,["def-a","def-b"],"危急時提供一次小額護盾緩衝。","A one-time small guard at critical health.","每戰一次：敵棋傷害預計使行動值降至上限的 25% 或以下時，先補 6 護盾。","Once per battle, add 6 shield before an enemy hit would leave you at or below 25% of maximum AP."],
  ["def-apex-a","defense","巨塔鋼心","Tower Ironheart",3,25,380,["def-core"],"降低終焉首領重擊的部分壓力。","Softens late-depth boss heavy-hit pressure.","D25+ 首領每段 ≥8 的反擊傷害降低 15%（護盾前，四捨五入）。","At D25+, reduce boss counter hits of 8 or more damage by 15% before shield, rounded to the nearest integer."],
  ["def-apex-b","defense","餘燼燈火守護","Last Ember Save",3,25,380,["def-core"],"終焉每局一次保留最後反擊機會。","One late-run safety net per run.","D25+ 每局一次：原本即將戰敗時，保留一回合的 0 行動值反擊機會。","Once per run at D25+, take one last round at 0 AP instead of losing a battle."],
].map(([id, branch, zh, en, tier, reqDepth, cost, prereqs, descZh, descEn, effectZh, effectEn]) => ({
  id, branch, tier, reqDepth, cost, prereqs,
  name: { zh, en }, desc: { zh: descZh, en: descEn }, effect: { zh: effectZh, en: effectEn },
}));
/* ============================================================
 * 2. 雙語文字與 RDI／戒律數學
 * ============================================================ */
function metaIsEnglish() {
  return typeof OPTIONS !== "undefined" && OPTIONS.lang === "en";
}
function metaSetText(element, text) {
  if (!element) return;
  element.__zh = text;
  element.textContent = text;
}
function metaTranslate(text) {
  if (typeof text !== "string" || !metaIsEnglish() || typeof LANG_EN === "undefined") return text;
  return LANG_EN.ui[text]
    || text.replace(/^一般戰勝賞金 −([\d.]+)%$/, "Base victory gold −$1%")
      .replace(/^戰後行動值回復 −([\d.]+)%$/, "Post-battle action recovery −$1%")
      .replace(/^每回合至多封鎖 (\d+) 個空格，不封最後一格$/, "Seal up to $1 empty cells per turn, never the last open cell")
      .replace(/^第 2 回合起，每 4 回合的前 (\d+) 回合少補 1 張牌（有缺額至少補 1 張）$/, "From turn 2, draw 1 fewer on the first $1 of every 4 turns (draw at least 1 when refilling)");
}
// 各組一階的實際懲罰（百分比或整數）；描述、戰鬥與 RDI 共用。
const META_EDICT_STEPS = Object.freeze([6, 5, 8, 1, 1, 1, 12, 6.5, 6.5, 2.5, 3]);
const META_EDICT_DESCRIPTIONS = [
  "敵方初始生命 +{n}%",
  "敵方基礎攻擊 +{n}%",
  "菁英／首領初始生命 +{n}%",
  "每回合至多封鎖 {n} 個空格，不封最後一格",
  "戰地熔合基礎濺射 −{n}（最低 0）",
  "第 2 回合起，每 4 回合的前 {n} 回合少補 1 張牌（有缺額至少補 1 張）",
  "一般戰勝賞金 −{n}%",
  "局內商店與戰後卡包金幣價格 +{n}%",
  "戰後行動值回復 −{n}%",
  "持有聖物時，非穿透普通傷害 −{n}%",
  "第 7 回合起，每顆敵棋反擊攻擊 +{n}"
];

function metaEdictAmount(index, level) {
  const lv = Math.max(0, Number(level) || 0);
  const raw = META_EDICT_STEPS[index] * lv;
  if (index === 3) return Math.min(4, Math.round(raw));
  if (index === 5) return Math.min(3, Math.round(raw));
  // Match the old Lv.1 penalties; later levels approach 100% without crossing it.
  const k = index === 6 ? 3 / 22 : index === 8 ? 13 / 187 : 0;
  if (k) return 100 * (1 - 1 / (1 + k * lv));
  if (index === 9 && raw > 36) {
    return Math.round((36 + 14 * (1 - Math.exp(-(raw - 36) / 40))) * 10) / 10;
  }
  return raw;
}

/* 經濟／回復剝奪類：第 2 條起邊際衰減 0.75×，避免經濟鎖死 */
const META_SOFT_GROUPS = new Set([6, 7, 8]);
const META_SOFT_DECAY = 0.75;
function computeRunRDI(activeEdicts) {
  let rdi = 100, soft = 0;
  META_EDICT_GROUPS.forEach((group, index) => {
    const level = metaEdictLevel(activeEdicts, index);
    if (!level) return;
    let cost = metaEdictCost(index, level);
    if (META_SOFT_GROUPS.has(index)) {
      if (soft > 0) cost = 1 + (cost - 1) * META_SOFT_DECAY;
      soft++;
    }
    rdi *= cost;
  });
  return Math.round(rdi);
}
function rdiHighStarChance(rdi) {
  return Math.max(0, Math.min(24, Math.floor(Math.max(0, rdi - 100) / 500) * 4));
}
function currentRunRdi() {
  return typeof computeRunRDI === "function" ? computeRunRDI(run.metaEdicts || {}) : 100;
}
function metaEdictDescription(group, level, amount = metaEdictAmount(group - 1, level)) {
  return META_EDICT_DESCRIPTIONS[group - 1].replace("{n}", Number(amount.toFixed(2)));
}

// 固定參考情境的難度成本：25 格、濺射 8、每 4 回合補 20 張，
// 菁英與首領占四分之一；單顆攻擊 6，四分之一的反擊發生在第七回合後。
function metaEdictCost(index, level) {
  const amount = metaEdictAmount(index, level);
  const pct = amount / 100;
  switch (index) {
    case 0: case 1: case 7: return 1 + pct;
    case 2: return (1 + pct) ** 0.25;
    case 3: return 25 / Math.max(1, 25 - Math.min(24, amount));
    case 4: return 8 / Math.max(1, 8 - Math.min(7, amount));
    case 5: return 20 / Math.max(1, 20 - Math.min(19, amount));
    case 6: case 8: case 9: return 1 / Math.max(0.5, 1 - Math.min(0.5, pct));
    case 10: return 1 + amount / 24;
    default: return 1;
  }
}

function metaDepthTarget(depth) {
  const d = Math.max(0, Number(depth) || 0);
  const d1 = Math.min(d, 33);
  const d2 = Math.min(33, Math.max(0, d - 33));
  const d3 = Math.max(0, d - 66);
  return Math.exp(0.052 * d1 + 0.024 * d2 + 0.014 * d3);
}

// 條件幾何平均：固定一組階級，計算其他十組能達成該深度的組合數。
const META_DEPTH_RESONANCE = (() => {
  let ways = [1];
  for (let group = 0; group < META_EDICT_STEPS.length - 1; group++) {
    const next = Array(ways.length + 3).fill(0);
    ways.forEach((count, depth) => {
      for (let level = 0; level <= 3; level++) next[depth + level] += count;
    });
    ways = next;
  }
  const logCost = [0, 1, 2, 3].map(level => META_EDICT_STEPS.reduce(
    (sum, _, index) => sum + Math.log(metaEdictCost(index, level)), 0));
  return Object.freeze(Array.from({length: 34}, (_, depth) => {
    let count = 0;
    let cost = 0;
    for (let level = 0; level <= 3; level++) {
      const n = ways[depth - level] || 0;
      count += n;
      cost += n * logCost[level];
    }
    return metaDepthTarget(depth) / Math.exp(cost / count);
  }));
})();

function metaEdictLevel(selection, index) {
  const group = META_EDICT_GROUPS[index];
  return group.tags.find(tag => tag.id === selection?.[group.id])?.level || 0;
}

function metaEdictProfile(selection) {
  const levels = META_EDICT_GROUPS.map((_, index) => metaEdictLevel(selection, index));
  const depth = levels.reduce((sum, level) => sum + level, 0);
  const resonance = depth < META_DEPTH_RESONANCE.length
    ? META_DEPTH_RESONANCE[depth]
    : metaDepthTarget(depth) / Math.exp(META_EDICT_STEPS.reduce((sum, _, index) =>
      sum + Math.log(metaEdictCost(index, levels[index] || 0)), 0) || 1);
  return { depth, levels, resonance, hp: 1 + 0.02 * depth, attack: resonance ** 0.20, armor: resonance ** 0.15 };
}

function metaEdictCycleStrength(cycle) {
  return cycle >= 3 ? 1 : cycle >= 2 ? 0.7 : 0.4;
}

function metaEdictCombatProfile(selection, rdi, strength) {
  const raw = metaEdictProfile(selection);
  if (!raw.depth) strength = 0;
  const ramp = mult => 1 + strength * (mult - 1);
  const factor = index => 1 + metaEdictAmount(index, raw.levels[index]) / 100;
  const nominalNormalHp = raw.hp * factor(0);
  const eliteHpMul = ramp(nominalNormalHp * factor(2));
  const rdiHp = typeof abyssRdiHpFactor === "function" ? abyssRdiHpFactor(rdi) : 1;
  return {
    depth: raw.depth, strength,
    normalHpMul: ramp(nominalNormalHp), eliteHpMul,
    bossHpMul: Math.max(eliteHpMul, ramp(rdiHp)),
    atkMul: ramp(raw.attack * factor(1)), armor: ramp(raw.armor),
  };
}

function metaBattleEdictStrength() {
  if (battle.tutorial || battle.monsterConfig?.abyssRules !== 1) return 0;
  // 舊戰鬥保留原有怪物數值，也沿用它開戰時的滿強度懲罰。
  return battle.monsterConfig.abyssStrength ?? 1;
}

function metaEdictScaledAmount(selection, index, strength) {
  const amount = metaEdictAmount(index, metaEdictLevel(selection, index)) * strength;
  // 封格、濺射、少抽回合數及第七回合起的敵方追加傷害都是整數。
  return [3, 4, 5, 10].includes(index) ? Math.round(amount) : Math.round(amount * 100) / 100;
}

function metaBattleEdictAmount(index) {
  const strength = metaBattleEdictStrength();
  return strength ? metaEdictScaledAmount(run.metaEdicts, index, strength) : 0;
}

function metaEdictShopPrice(base) {
  const strength = typeof battle !== "undefined" && battle.tutorial ? 0 : metaEdictCycleStrength(run.cycle);
  const inflation = metaEdictScaledAmount(run.metaEdicts, 7, strength);
  return inflation ? Math.ceil(base * (10000 + Math.round(inflation * 100)) / 10000) : base;
}

function metaHudEdictProfile() {
  const fighting = typeof battle !== "undefined" && battle.active && !battle.gameOver;
  const strength = fighting ? metaBattleEdictStrength() : metaEdictCycleStrength(run.cycle);
  const rdi = currentRunRdi();
  const legacy = fighting && strength === 1 && battle.monsterConfig?.abyssStrength === undefined;
  return { ...metaEdictCombatProfile(run.metaEdicts, rdi, strength), rdi, legacy };
}

function metaEdictBattleLabel(cfg) {
  const strength = Math.round(cfg.abyssStrength * 100);
  const hp = cfg.abyssHpMul.toFixed(2);
  const attack = cfg.abyssAtkMul.toFixed(2);
  const armor = cfg.abyssArmor.toFixed(2);
  return metaIsEnglish()
    ? `C${run.cycle} Edicts ${strength}%: HP ×${hp} / Attack ×${attack} / Armor ×${armor}`
    : `C${run.cycle} 戒律強度 ${strength}%：生命 ×${hp}／攻擊 ×${attack}／護甲 ×${armor}`;
}

const META_EDICT_GROUPS = [
  { id: "g1", title: "Ⅰ. 敵方生命強化", tags: [
    { id: "g1_1", level: 1, name: "魔物：厚甲 I", desc: metaEdictDescription(1, 1), reqBest: 0 },
    { id: "g1_2", level: 2, name: "魔物：厚甲 II", desc: metaEdictDescription(1, 2), reqBest: 0 },
    { id: "g1_3", level: 3, name: "魔物：不朽鋼軀 III", desc: metaEdictDescription(1, 3), reqBest: 8 },
  ] },
  { id: "g2", title: "Ⅱ. 敵方攻勢強化", tags: [
    { id: "g2_1", level: 1, name: "敵襲：利爪 I", desc: metaEdictDescription(2, 1), reqBest: 0 },
    { id: "g2_2", level: 2, name: "敵襲：狂暴 II", desc: metaEdictDescription(2, 2), reqBest: 0 },
    { id: "g2_3", level: 3, name: "敵襲：處決律令 III", desc: metaEdictDescription(2, 3), reqBest: 10 },
  ] },
  { id: "g3", title: "Ⅲ. 首領與菁英異變", tags: [
    { id: "g3_1", level: 1, name: "異變：菁英增援 I", desc: metaEdictDescription(3, 1), reqBest: 0 },
    { id: "g3_2", level: 2, name: "異變：雙重詞綴 II", desc: metaEdictDescription(3, 2), reqBest: 4 },
    { id: "g3_3", level: 3, name: "異變：深淵災厄 III", desc: metaEdictDescription(3, 3), reqBest: 12 },
  ] },
  { id: "g4", title: "Ⅳ. 棋盤格位封鎖", tags: [
    { id: "g4_1", level: 1, name: "陣法：碎石阻斷 I", desc: metaEdictDescription(4, 1), reqBest: 0 },
    { id: "g4_2", level: 2, name: "陣法：四角封鎖 II", desc: metaEdictDescription(4, 2), reqBest: 0 },
    { id: "g4_3", level: 3, name: "陣法：十字絕域 III", desc: metaEdictDescription(4, 3), reqBest: 12 },
  ] },
  { id: "g5", title: "Ⅴ. 戰地熔合法則", tags: [
    { id: "g5_1", level: 1, name: "熔合：微幅損耗 I", desc: metaEdictDescription(5, 1), reqBest: 0 },
    { id: "g5_2", level: 2, name: "熔合：過載衰變 II", desc: metaEdictDescription(5, 2), reqBest: 6 },
    { id: "g5_3", level: 3, name: "熔合：禁斷煉成 III", desc: metaEdictDescription(5, 3), reqBest: 15 },
  ] },
  { id: "g6", title: "Ⅵ. 手牌與抽牌干擾", tags: [
    { id: "g6_1", level: 1, name: "心智：迷霧干擾 I", desc: metaEdictDescription(6, 1), reqBest: 0 },
    { id: "g6_2", level: 2, name: "心智：重壓牌組 II", desc: metaEdictDescription(6, 2), reqBest: 6 },
    { id: "g6_3", level: 3, name: "心智：遺忘詛咒 III", desc: metaEdictDescription(6, 3), reqBest: 15 },
  ] },
  { id: "g7", title: "Ⅶ. 戰利賞金緊縮", tags: [
    { id: "g7_1", level: 1, name: "地城：賞金削減 I", desc: metaEdictDescription(7, 1), reqBest: 0 },
    { id: "g7_2", level: 2, name: "地城：貧瘠荒原 II", desc: metaEdictDescription(7, 2), reqBest: 0 },
    { id: "g7_3", level: 3, name: "地城：無償苦旅 III", desc: metaEdictDescription(7, 3), reqBest: 18 },
  ] },
  { id: "g8", title: "Ⅷ. 黑市商店通膨", tags: [
    { id: "g8_1", level: 1, name: "黑市：稅率上調 I", desc: metaEdictDescription(8, 1), reqBest: 0 },
    { id: "g8_2", level: 2, name: "黑市：物資短缺 II", desc: metaEdictDescription(8, 2), reqBest: 0 },
    { id: "g8_3", level: 3, name: "黑市：壟斷暴利 III", desc: metaEdictDescription(8, 3), reqBest: 18 },
  ] },
  { id: "g9", title: "Ⅸ. 生命回復抑制", tags: [
    { id: "g9_1", level: 1, name: "代價：傷口難癒 I", desc: metaEdictDescription(9, 1), reqBest: 0 },
    { id: "g9_2", level: 2, name: "代價：枯竭詛咒 II", desc: metaEdictDescription(9, 2), reqBest: 6 },
    { id: "g9_3", level: 3, name: "代價：背水死戰 III", desc: metaEdictDescription(9, 3), reqBest: 20 },
  ] },
  { id: "g10", title: "Ⅹ. 聖物共鳴壓制", tags: [
    { id: "g10_1", level: 1, name: "封印：共鳴減弱 I", desc: metaEdictDescription(10, 1), reqBest: 0 },
    { id: "g10_2", level: 2, name: "封印：槽位受限 II", desc: metaEdictDescription(10, 2), reqBest: 8 },
    { id: "g10_3", level: 3, name: "封印：絕魔領域 III", desc: metaEdictDescription(10, 3), reqBest: 22 },
  ] },
  { id: "g11", title: "Ⅺ. 深淵回合沙漏", tags: [
    { id: "g11_1", level: 1, name: "沙漏：緊迫節奏 I", desc: metaEdictDescription(11, 1), reqBest: 0 },
    { id: "g11_2", level: 2, name: "沙漏：深淵侵蝕 II", desc: metaEdictDescription(11, 2), reqBest: 10 },
    { id: "g11_3", level: 3, name: "沙漏：終焉倒數 III", desc: metaEdictDescription(11, 3), reqBest: 24 },
  ] },
];

/* ============================================================
 * 3. 永久存檔讀寫與資料正規化
 * ============================================================ */
const META_PACK_IDS = ["overload", "glass", "vampire"];
let metaSaveWarning = "";
let metaSaveNeedsRewrite = false;
let metaSaveBlocked = false;

function persistenceRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Sort object keys recursively so property order is not part of the save format.
function persistenceChecksum(payload) {
  const json = JSON.stringify(payload, (_, value) => persistenceRecord(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function clampFiniteInt(val, min, max, def = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function validRunSaveId(value) {
  return typeof value === "string" && /^[a-z0-9-]{1,128}$/i.test(value);
}

function normalizeSavedEdicts(value) {
  const result = {};
  if (!persistenceRecord(value)) return result;
  for (const group of META_EDICT_GROUPS) {
    if (group.tags.some(tag => tag.id === value[group.id])) result[group.id] = value[group.id];
  }
  return result;
}

function savedEdictDepth(edicts) {
  return META_EDICT_GROUPS.reduce((sum, group) =>
    sum + (group.tags.find(tag => tag.id === edicts[group.id])?.level || 0), 0);
}

function normalizeMetaProgression(saved) {
  const count = (value, fallback = 0) => clampFiniteInt(value ?? fallback, 0, Number.MAX_SAFE_INTEGER, fallback);
  const ids = (value, allowed) => Array.isArray(value) ? [...new Set(value.filter(id => allowed.includes(id)))] : [];
  const clearDepths = Array.isArray(saved.clearDepths) ? saved.clearDepths.filter(n =>
    (typeof n === "number" || (typeof n === "string" && n.trim())) &&
    Number.isInteger(Number(n)) && Number(n) >= 0 && Number(n) <= 33).map(Number) : [];
  const unlockedEdicts = ids(saved.unlockedEdicts, META_EDICT_GROUPS.flatMap(group => group.tags.map(tag => tag.id)));
  const permitCredits = count(saved.permitCredits);
  const blessings = persistenceRecord(saved.blessings) ? saved.blessings : {};
  const savedLaneRecords = persistenceRecord(saved.laneRecords) ? saved.laneRecords : {};
  const laneRecords = {};
  for (const [id] of META_LANE_LOADOUTS) {
    const record = persistenceRecord(savedLaneRecords[id]) ? savedLaneRecords[id] : {};
    laneRecords[id] = {
      clears: count(record.clears),
      bestDepth: clampFiniteInt(record.bestDepth, 0, 33),
    };
  }
  const techIds = META_TECH_NODES.map(node => node.id);
  const techNodes = Array.isArray(saved.techNodes)
    ? [...new Set(saved.techNodes.filter(id => techIds.includes(id)))]
    : [];
  const receipt = saved.runReceipt;
  return {
    shards: count(saved.shards),
    bestDepth: Math.max(clampFiniteInt(saved.bestDepth, 0, 33), clearDepths.reduce((best, depth) => Math.max(best, depth), 0)),
    firstEdictBounty: Math.min(55, count(saved.firstEdictBounty,
      saved.firstEdictClear === true ? 25 : 0)),
    firstEdictClear: saved.firstEdictClear === true || count(saved.firstEdictBounty) > 0 ||
      clearDepths.some(depth => depth > 0),
    clearDepths,
    selectedByGroup: normalizeSavedEdicts(saved.selectedByGroup), unlockedEdicts, permitCredits,
    unlockedPacks: ids(saved.unlockedPacks ?? saved.packs, META_PACK_IDS),
    unlockedPermits: Math.max(count(permitCredits + unlockedEdicts.length), count(saved.unlockedPermits)),
    blessings: {
      purse: clampFiniteInt(blessings.purse, 0, 3),
      regular: clampFiniteInt(blessings.regular, 0, 3),
      spare: clampFiniteInt(blessings.spare, 0, 3),
    },
    laneRecords,
    techNodes,
    pureChallenge: saved.pureChallenge === true,
    totalClears: Math.max(clearDepths.length, count(saved.totalClears)),
    totalSlain: count(saved.totalSlain), highestFusion: count(saved.highestFusion),
    bestEndlessFloor: count(saved.bestEndlessFloor),
    runReceipt: persistenceRecord(receipt) && validRunSaveId(receipt.runId) ? {
      runId: receipt.runId, slainThrough: count(receipt.slainThrough),
      standardOutcome: ["exit", "endless"].includes(receipt.standardOutcome) ? receipt.standardOutcome : null,
      standardShards: count(receipt.standardShards),
      endlessCycle: count(receipt.endlessCycle), endlessLayer: clampFiniteInt(receipt.endlessLayer ?? -1, -1, Number.MAX_SAFE_INTEGER, -1),
      awardedShardsTotal: count(receipt.awardedShardsTotal), ended: receipt.ended === true,
    } : null,
  };
}

function loadMetaProgression() {
  try {
    const raw = localStorage.getItem(META_PROGRESS_KEY);
    if (!raw) return normalizeMetaProgression({});
    const saved = JSON.parse(raw);
    if (!persistenceRecord(saved)) throw new Error("invalid meta save");
    if (Number.isInteger(saved.version) && saved.version > 1) {
      metaSaveBlocked = true;
      metaSaveWarning = "永久存檔來自較新版本，已保留原檔。";
      return normalizeMetaProgression({});
    }
    const { checksum, ...payload } = saved;
    const normalized = normalizeMetaProgression(saved);
    const verified = saved.version === 1 && checksum === persistenceChecksum(payload);
    if (verified && normalized.runReceipt?.endlessLayer >= 0) {
      normalized.bestEndlessFloor = Math.max(normalized.bestEndlessFloor, normalized.runReceipt.endlessCycle);
    }
    metaSaveNeedsRewrite = checksum !== persistenceChecksum({ version: 1, ...normalized });
    if (checksum !== undefined && !verified) {
      metaSaveWarning = "永久存檔校驗失敗，已保留可讀取的欄位。";
      metaSaveNeedsRewrite = true;
    }
    return normalized;
  } catch (_) {
    metaSaveWarning = "無法讀取永久存檔，目前使用預設進度。";
    return normalizeMetaProgression({});
  }
}

let metaProgression = loadMetaProgression();

function saveMetaProgression() {
  let saved = false;
  if (!metaSaveBlocked) {
    try {
      const payload = { version: 1, ...normalizeMetaProgression(metaProgression) };
      localStorage.setItem(META_PROGRESS_KEY, JSON.stringify({ ...payload, checksum: persistenceChecksum(payload) }));
      metaSaveNeedsRewrite = false;
      if (metaSaveWarning === "無法寫入永久存檔，這次變更僅保留在目前頁面。") metaSaveWarning = "";
      saved = true;
    } catch (_) {
      metaSaveWarning = "無法寫入永久存檔，這次變更僅保留在目前頁面。";
    }
  }
  if (typeof document !== "undefined") renderMetaProgression();
  return saved;
}

/* ============================================================
 * 4. 局外彈窗、整備介面與 RDI／戒律面板
 * ============================================================ */
function metaDepth() {
  return META_EDICT_GROUPS.reduce((sum, group) => {
    const tag = group.tags.find(t => t.id === metaProgression.selectedByGroup[group.id]);
    return sum + (tag ? tag.level : 0);
  }, 0);
}

function metaHas(groupId, minimumLevel) {
  const group = META_EDICT_GROUPS.find(g => g.id === groupId);
  const tag = group && group.tags.find(t => t.id === metaProgression.selectedByGroup[groupId]);
  return !!tag && tag.level >= (minimumLevel || 1);
}

function metaIsUnlocked(tag) {
  if (typeof isDevUnlimitedDifficulty === "function" && isDevUnlimitedDifficulty()) return true;
  return metaProgression.bestDepth >= tag.reqBest || metaProgression.unlockedEdicts.includes(tag.id);
}

function metaLampLine(text) {
  const line = document.getElementById("meta-lamp-line");
  metaSetText(line, text);
}

function metaTier(depth) {
  if (depth <= 0) return 0;
  if (depth <= 10) return 1;
  if (depth <= 24) return 2;
  return 3;
}

function metaFirstClearBounty(depth) {
  return [0, 20, 35, 55][metaTier(depth)];
}

let lastMetaDepth = 0;
let lastMetaTier = 0;
let lastStampedTagId = null;
let lastStampedLevel = 0;

function initMetaAbyssEmbers(box) {
  if (box.children.length) return;
  for (let i = 0; i < 14; i++) {
    const spark = document.createElement("div");
    spark.className = "abyss-spark" + (i % 3 === 0 ? " gold-ember" : "");
    spark.style.left = `${Math.random() * 100}%`;
    spark.style.animationDuration = `${3 + Math.random() * 4}s`;
    spark.style.animationDelay = `${-Math.random() * 5}s`;
    box.appendChild(spark);
  }
}

const META_MODAL_CONTENT = {
  "meta-prep-modal": "meta-edict-groups",
  "meta-workshop-modal": "meta-workshop-items",
  "meta-codex-modal": "meta-codex-groups",
  "meta-tech-modal": "meta-tech-nodes",
};

function openMetaModal(modal) {
  if (!modal) return;
  const box = modal.querySelector ? modal.querySelector(".meta-modal-box") : null;
  if (typeof openDeckDrawerPopup === "function") openDeckDrawerPopup(modal, box);
  else modal.classList.remove("hidden");
}

function closeMetaModal(modal, instant) {
  if (!modal) return;
  if (!instant && typeof sfx !== "undefined" && sfx.play) sfx.play("close");
  const cleanup = () => {
    const hostId = META_MODAL_CONTENT[modal.id];
    const host = hostId && document.getElementById(hostId);
    if (host) host.innerHTML = "";
    if (modal.id === "meta-prep-modal") {
      modal.querySelector("#meta-stage-bg")?.remove();
      const embers = document.getElementById("meta-abyss-embers");
      if (embers) embers.innerHTML = "";
    }
  };
  const box = modal.querySelector ? modal.querySelector(".meta-modal-box") : null;
  if (!instant && typeof closeDeckDrawerPopup === "function") {
    closeDeckDrawerPopup(modal, box, cleanup);
    return;
  }
  const state = modal.__deckDrawerState;
  if (state) {
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    state.token++;
    state.closing = false;
    state.open = false;
  }
  modal.classList.remove("deck-drawer-open");
  if (box && box.classList) box.classList.remove("is-entering", "is-leaving");
  modal.classList.add("hidden");
  cleanup();
}

function openAdventurePrep() {
  const scenery = document.getElementById("meta-prep-scenery");
  if (scenery?.content && !document.getElementById("meta-stage-bg")) {
    scenery.parentNode.insertBefore(scenery.content.cloneNode(true), scenery);
  }
  lastMetaDepth = metaDepth();
  lastMetaTier = metaTier(lastMetaDepth);
  lastStampedTagId = null;
  lastStampedLevel = 0;
  metaRdiDetailOpen = false;
  renderMetaEdicts();
  openMetaModal(document.getElementById("meta-prep-modal"));
}

let metaRdiDetailOpen = false;
function rawRunRdi(selection) {
  return Math.round(META_EDICT_GROUPS.reduce((rdi, group, index) => {
    const level = metaEdictLevel(selection, index);
    return level ? rdi * metaEdictCost(index, level) : rdi;
  }, 100));
}
function renderRdiPanel() {
  const host = document.getElementById("meta-rdi-panel");
  if (!host) return;
  const rdi = computeRunRDI(metaProgression.selectedByGroup);
  const depth = metaDepth();
  const tier = rdi < 200 ? "steady" : (rdi < 800 ? "high" : "extreme");
  const english = metaIsEnglish();
  const label = english
    ? { steady: "Steady", high: "High", extreme: "Extreme" }[tier]
    : { steady: "穩健", high: "偏高", extreme: "極度高壓" }[tier];
  const bossPct = Math.max(0, Math.round(
    (typeof abyssRdiHpFactor === "function" ? abyssRdiHpFactor(rdi) - 1 : 0.36 * Math.log(Math.max(100, rdi) / 100)) * 100
  ));
  const raw = rawRunRdi(metaProgression.selectedByGroup);
  const buffer = raw > 100 ? Math.max(0, Math.round((1 - (rdi - 100) / (raw - 100)) * 100)) : 0;
  const starPct = rdiHighStarChance(rdi);
  const rowsHtml = [
    (english ? "Boss RDI factor (full strength) " : "首領 RDI 倍率（滿強度） ") + '<b>+' + bossPct + '%</b> ' + (english ? "HP" : "生命值"),
    (english ? "Stacking price buffer: " : "物價疊加緩衝：已減免 ") + '<b>' + buffer + '%</b> ' + (english ? "extra inflation" : "額外漲價"),
    (english ? "High-star upgrade chance " : "高星強化卡出現率 ") + '<b>+' + starPct + '%</b>',
  ];
  let detail = host.querySelector("#meta-rdi-detail");
  if (!detail) {
    host.innerHTML = '<div class="rdi-lite">' +
      '<span class="rdi-badge"></span><span class="rdi-depth"></span>' +
      '<button type="button" class="rdi-toggle" id="meta-rdi-toggle" aria-controls="meta-rdi-detail" aria-expanded="false"></button></div>' +
      '<div id="meta-rdi-detail" class="ui-fold-drawer collapsed" inert aria-hidden="true"><div class="ui-fold-clip"><ul class="rdi-detail">' +
      rowsHtml.map((row, i) => '<li class="ui-fold-stamp" style="--tile-idx:' + i + '">' + row + '</li>').join("") +
      '</ul></div></div>';
    detail = host.querySelector("#meta-rdi-detail");
    const toggle = host.querySelector("#meta-rdi-toggle");
    toggle.addEventListener("click", () => {
      metaRdiDetailOpen = !metaRdiDetailOpen;
      renderRdiPanel();
    });
  }
  const badge = host.querySelector(".rdi-badge");
  badge.className = "rdi-badge " + tier;
  badge.textContent = label;
  host.querySelector(".rdi-depth").innerHTML = (english ? "Trial Depth " : "試煉深度 ") + '<b>' + depth + ' / 33</b>';
  const toggle = host.querySelector("#meta-rdi-toggle");
  toggle.textContent = (english ? "Details " : "詳細 ") + (metaRdiDetailOpen ? "▲" : "▼");
  detail.querySelectorAll(".rdi-detail li").forEach((row, i) => {
    if (row.innerHTML !== rowsHtml[i]) row.innerHTML = rowsHtml[i];
  });
  setUiFoldOpen(detail, metaRdiDetailOpen, toggle);
}
function renderMetaTierRuler(tier) {
  const ruler = document.getElementById("meta-tier-ruler");
  const slider = document.getElementById("meta-tier-slider");
  if (!ruler || !slider) return;
  const english = metaIsEnglish();
  const labels = english
    ? ["0 STANDARD", "1–10 ALERT", "11–24 ABYSS", "25–33 END"]
    : ["0 標準", "1–10 警戒", "11–24 深淵", "25–33 終焉"];
  const ariaLabel = english ? "Abyss trial tier ruler" : "深淵試煉階段標尺";
  if (!ruler.__zhAttr) ruler.__zhAttr = {};
  ruler.__zhAttr["aria-label"] = ariaLabel;
  ruler.setAttribute("aria-label", ariaLabel);
  ruler.className = `meta-tier-ruler tier-${tier}`;
  slider.className = `meta-tier-slider tier-${tier}`;
  slider.style.transform = `translateX(${tier * 100}%)`;
  ruler.querySelectorAll(".meta-tier-segment").forEach(segment => {
    const index = Number(segment.dataset.tier);
    const active = index === tier;
    metaSetText(segment, labels[index]);
    segment.classList.toggle("is-active", active);
  });
}
function renderMetaEdicts() {
  const host = document.getElementById("meta-edict-groups");
  if (!host) return;
  const scrollTop = host.scrollTop;
  const focusedEdict = host.contains(document.activeElement) ? document.activeElement.dataset.metaEdict : null;
  const choicesInEnglish = metaIsEnglish();
  const clear = document.getElementById("meta-prep-clear-edicts");
  const copy = [
    ["meta-prep-choices-title", choicesInEnglish ? "Choose difficulty edicts" : "選擇難度詞條"],
    ["meta-prep-choices-guide", choicesInEnglish ? "One per group. Pick again to remove." : "同組擇一，跨組疊加；再次點選可取消"],
    ["meta-prep-clear-edicts", choicesInEnglish ? "Clear to D0" : "清回 D0"],
  ];
  copy.forEach(([id, text]) => {
    const node = document.getElementById(id);
    if (!node) return;
    delete node.__zh;
    node.textContent = text;
  });
  if (clear) clear.disabled = metaDepth() === 0;
  const note = document.getElementById("meta-edict-strength-note");
  if (note) {
    delete note.__zh;
    note.textContent = metaIsEnglish()
      ? "Edicts are listed at full strength: Cycle 1 applies 40%, Cycle 2 70%, and Cycle 3 onward 100%."
      : "詞條以滿強度列示；第 1 輪套用 40%，第 2 輪 70%，第 3 輪起 100%。";
  }
  const depth = metaDepth();
  const tier = metaTier(depth);
  const isHigher = depth > lastMetaDepth;
  renderRdiPanel();

  host.innerHTML = META_EDICT_GROUPS.map(group =>
    `<section class="meta-edict-group"><h3>${group.title}</h3>` +
    group.tags.map(tag => {
      const selected = metaProgression.selectedByGroup[group.id] === tag.id;
      const locked = !metaIsUnlocked(tag);
      const stamp = selected && lastStampedTagId === tag.id ? " stamp-anim" : "";
      return `<button class="meta-edict-option${selected ? " selected" : ""}${locked ? " locked" : ""}${stamp}" ` +
        `data-meta-edict="${tag.id}" aria-label="${metaIsEnglish() ? `Depth ${tag.level}: ${metaTranslate(tag.name)}` : `${tag.name}，深度 ${tag.level}`}" aria-pressed="${selected}" ${locked && !metaProgression.permitCredits ? "disabled" : ""}>` +
        `<b>+${tag.level}</b><span>${metaTranslate(tag.name)}<small><span>${metaTranslate(tag.desc)}</span>${locked ? ` · <span>${metaIsEnglish() ? `Requires best depth ${tag.reqBest}` : `需最高深度 ${tag.reqBest}`}</span>` : ""}</small></span></button>`;
    }).join("") + "</section>"
  ).join("");
  host.querySelectorAll("[data-meta-edict]").forEach(button => {
    button.addEventListener("click", () => toggleMetaEdict(button.dataset.metaEdict));
  });
  host.scrollTop = scrollTop;
  if (focusedEdict) host.querySelector(`[data-meta-edict="${focusedEdict}"]`)?.focus({ preventScroll: true });

  const box = document.getElementById("meta-prep-box");
  if (box && box.classList) {
    box.classList.remove("tier-0", "tier-1", "tier-2", "tier-3");
    box.classList.add(`tier-${tier}`);
    if (isHigher && (tier > lastMetaTier || lastStampedLevel >= 3 || depth >= 11)) {
      box.classList.remove("is-entering", "modal-shake");
      void box.offsetWidth;
      box.classList.add("modal-shake");
      const flash = document.getElementById("meta-tier-flash");
      if (flash && flash.classList) {
        flash.classList.remove("sweep");
        void flash.offsetWidth;
        flash.classList.add("sweep");
      }
    }
  }
  const stageBg = document.getElementById("meta-stage-bg");
  if (stageBg?.dataset) {
    const palette = String(tier);
    if (stageBg.dataset.tier !== palette) stageBg.dataset.tier = palette;
    stageBg.style?.setProperty?.("--meta-shaft-heat", String(.14 + .28 * depth / 33));
  }

  const embers = document.getElementById("meta-abyss-embers");
  if (embers?.style) {
    if (tier === 3) initMetaAbyssEmbers(embers);
    embers.style.display = tier === 3 ? "block" : "none";
  }

  const depthEl = document.getElementById("meta-depth-value");
  if (depthEl) {
    metaSetText(depthEl, `${depth} / 33`);
    if (depth !== lastMetaDepth && depthEl.classList) {
      depthEl.classList.remove("depth-pop");
      void depthEl.offsetWidth;
      depthEl.classList.add("depth-pop");
    }
  }
  const depthCard = document.getElementById("meta-depth-card");
  if (depthCard) {
    depthCard.className = `meta-depth-card tier-${tier}`;
    if (depth !== lastMetaDepth) {
      depthCard.classList.remove("pop");
      void depthCard.offsetWidth;
      depthCard.classList.add("pop");
    }
  }
  const tierLabel = document.getElementById("meta-depth-tier-label");
  if (tierLabel) {
    const multiplier = (1 + depth * 0.25).toFixed(2);
    const english = metaIsEnglish();
    metaSetText(tierLabel, depth === 0
      ? (english ? `Standard dungeon (${multiplier}x shards)` : `標準地城探索（${multiplier}x 碎晶）`)
      : (english ? `Abyss trial depth ${depth} (${multiplier}x shards)` : `深淵試煉第 ${depth} 階（${multiplier}x 碎晶）`));
  }
  renderMetaTierRuler(tier);
  lastMetaDepth = depth;
  lastMetaTier = tier;
  lastStampedTagId = null;
  lastStampedLevel = 0;
  updateMetaPrepFeedback(depth, tier);
}

function updateMetaPrepFeedback(depth, tier = metaTier(depth)) {
  const multiplier = 1 + depth * 0.25;
  const formattedMultiplier = multiplier.toFixed(2);
  const estimate = Math.round(40 * multiplier);
  const topHint = document.getElementById("meta-prep-hint");
  const bottomHint = document.getElementById("meta-prep-lamp-bottom");
  const reward = document.getElementById("meta-prep-reward");
  const english = metaIsEnglish();

  if (topHint) {
    const lines = [
      english ? "Lampy: Standard mode is a safe start. Add Edicts for more shards!" : "燈燈：標準模式很穩妥；想加碼碎晶就勾選深淵戒律吧！",
      english ? `Lampy: Trial depth ${depth}! The dungeon stirs; shard rewards rise to ${formattedMultiplier}×!` : `燈燈：試煉深度 ${depth} 階！地城魔物開始躁動，碎晶收益升到 ${formattedMultiplier}x！`,
      english
        ? `Lampy: mid-depth stages (11–24) scale smoothly! Trial depth ${depth} earns ${formattedMultiplier}× shards!`
        : `燈燈：中段 11–24 階逐階加壓！試煉深度 ${depth} 階，碎晶收益升到 ${formattedMultiplier}x！`,
      english
        ? `Lampy: late-depth stages (25–33) accelerate smoothly! Depth ${depth} / 33 (${formattedMultiplier}×) — the whole dungeon trembles!`
        : `燈燈：終段 25–33 階平滑加速！深度 ${depth} / 33 階（${formattedMultiplier}x 倍率），整座地城都在為你顫抖！`,
    ];
    metaSetText(topHint, lines[tier]);
  }
  if (bottomHint) {
    metaSetText(bottomHint, depth === 0
      ? (english ? "Lampy: No extra Edicts selected. Safe travels; a clear earns about 40 shards." : "燈燈：目前沒有額外戒律，安全出發，通關預估可得 40 碎晶。")
      : (english ? `Lampy: Higher risk, higher reward. Make sure your deck can handle depth ${depth}.` : `燈燈：風險越高、回報越多！記得確認你的牌組能扛住 ${depth} 階。`));
  }
  if (reward) {
    const bountyTarget = metaFirstClearBounty(depth);
    const bountyDue = Math.max(0, bountyTarget - metaProgression.firstEdictBounty);
    const clearRewardCopy = english
      ? `Clear reward multiplier: ${formattedMultiplier}× (estimated +${estimate} Ember Shards)`
      : `通關餘燼碎晶倍率：${formattedMultiplier}x（預估 +${estimate} 碎晶）`;
    const bountyCopy = english
      ? `First-clear Edict bounty: I +20 / II +35 / III +55 (this run: +${bountyDue})`
      : `破戒首通懸賞：Ⅰ +20／Ⅱ +35／Ⅲ +55（本次補領 +${bountyDue}）`;
    reward.innerHTML = `${pxInlineIcon("shard")} <span>${clearRewardCopy}</span>` +
      `<span>${bountyCopy}</span>`;
  }
}

function toggleMetaEdict(tagId) {
  const group = META_EDICT_GROUPS.find(g => g.tags.some(t => t.id === tagId));
  const tag = group && group.tags.find(t => t.id === tagId);
  if (!group || !tag) return;
  if (!metaIsUnlocked(tag)) {
    if (metaProgression.permitCredits <= 0) return;
    metaProgression.permitCredits--;
    metaProgression.unlockedEdicts.push(tag.id);
  }
  const prevDepth = metaDepth();
  const prevTier = metaTier(prevDepth);
  const turningOn = metaProgression.selectedByGroup[group.id] !== tag.id;
  metaProgression.selectedByGroup[group.id] = turningOn ? tag.id : null;
  lastStampedTagId = turningOn ? tag.id : null;
  lastStampedLevel = turningOn ? tag.level : 0;
  const nextDepth = metaDepth();
  const nextTier = metaTier(nextDepth);
  if (typeof sfx !== "undefined" && typeof sfx.playEscalation === "function") {
    sfx.playEscalation(nextDepth, nextDepth > prevDepth, nextTier > prevTier);
  }
  saveMetaProgression();
  renderMetaEdicts();
  renderMetaProgression();
  metaLampLine(metaIsEnglish()
    ? `Abyss depth set to ${nextDepth} / 33.`
    : `已配置深淵深度 ${nextDepth} / 33。`);
}

function setMetaPreset(level, count) {
  const prevDepth = metaDepth();
  const prevTier = metaTier(prevDepth);
  metaProgression.selectedByGroup = {};
  META_EDICT_GROUPS.forEach((group, index) => {
    if (count && index >= count) return;
    const tag = group.tags[level - 1];
    if (tag && metaIsUnlocked(tag)) metaProgression.selectedByGroup[group.id] = tag.id;
  });
  const nextDepth = metaDepth();
  const nextTier = metaTier(nextDepth);
  if (typeof sfx !== "undefined" && typeof sfx.playEscalation === "function") {
    sfx.playEscalation(nextDepth, nextDepth > prevDepth, nextTier > prevTier);
  }
  saveMetaProgression();
  renderMetaEdicts();
  renderMetaProgression();
}

/* ============================================================
 * 5. 餘燼工坊與科技樹
 * ============================================================ */
const META_COSMETIC_SKINS = [
  { id: "board-classic", type: "board", name: "標準深藍石盤", note: "經典深藍棋盤與電光藍硬邊。", theme: "board-classic" },
  { id: "board-obsidian", type: "board", name: "黑曜熔岩棋盤", note: "深海夜藍底色搭配猩紅熔岩格。", theme: "board-obsidian" },
  { id: "board-gilded", type: "board", name: "皇室鎏金棋盤", note: "琥珀金邊框，維持清晰棋格辨識。", theme: "board-gilded" },
  { id: "card-royal", type: "card", name: "皇家電光卡框", note: "深藍卡面與電光藍硬邊。", theme: "card-royal" },
  { id: "card-crimson", type: "card", name: "猩紅契約卡框", note: "猩紅卡面搭配琥珀金卡框。", theme: "card-crimson" },
  { id: "card-abyss", type: "card", name: "深淵金紋卡框", note: "深藍卡面與琥珀金細框。", theme: "card-abyss" },
];
let metaWorkshopFilter = "all";
let metaWorkshopBoard = "board-classic";
let metaWorkshopCard = "card-royal";

function renderMetaWorkshop() {
  const host = document.getElementById("meta-workshop-items");
  if (!host) return;
  const board = META_COSMETIC_SKINS.find(skin => skin.id === metaWorkshopBoard);
  const card = META_COSMETIC_SKINS.find(skin => skin.id === metaWorkshopCard);
  const stage = document.getElementById("meta-skin-stage");
  if (stage) stage.className = `meta-skin-stage ${board.theme} ${card.theme}`;
  const title = document.getElementById("meta-skin-title");
  metaSetText(title, `${metaTranslate(board.name)} + ${metaTranslate(card.name)}`);
  const description = document.getElementById("meta-skin-description");
  metaSetText(description, metaTranslate("純外觀搭配，不改變傷害、掉落、牌組或任何戰鬥數值。"));
  const balance = document.getElementById("meta-workshop-shards");
  metaSetText(balance, String(metaProgression.shards));
  const skins = META_COSMETIC_SKINS.filter(skin => metaWorkshopFilter === "all" || skin.type === metaWorkshopFilter);
  host.innerHTML = skins.map(skin => {
    const selected = skin.type === "board" ? skin.id === metaWorkshopBoard : skin.id === metaWorkshopCard;
    return `<button class="meta-skin-card${selected ? " selected" : ""}" type="button" data-meta-skin="${skin.id}" aria-pressed="${selected}">` +
      `<span>${metaTranslate(skin.type === "board" ? "棋盤皮膚" : "卡牌皮膚")}</span><b>${metaTranslate(skin.name)}</b>` +
      `<small>${metaTranslate(skin.id === "board-classic" || skin.id === "card-royal" ? "預設外觀" : "純外觀 · To be continued")}</small></button>`;
  }).join("");
  host.querySelectorAll("[data-meta-skin]").forEach(button => button.addEventListener("click", () => {
    const skin = META_COSMETIC_SKINS.find(item => item.id === button.dataset.metaSkin);
    if (!skin) return;
    if (skin.type === "board") metaWorkshopBoard = skin.id;
    else metaWorkshopCard = skin.id;
    renderMetaWorkshop();
  }));
}

let metaTechSelected = "draw-base";
let metaTechBranch = "dispatch";
function createMetaTechLoadout() {
  const pure = metaProgression.pureChallenge;
  return { pure, ids: pure ? [] : [...metaProgression.techNodes] };
}

function metaTechHas(id, minDepth = 0) {
  const loadout = run.techLoadout;
  if (minDepth > 0 && !(run.metaDepth >= minDepth)) return false;
  return loadout ? !loadout.pure && loadout.ids.includes(id)
    : !metaProgression.pureChallenge && metaProgression.techNodes.includes(id);
}

function runHighStarChance() {
  return Math.min(100, rdiHighStarChance(currentRunRdi()) + (metaTechHas("econ-core") ? 5 : 0));
}

function metaTechGateLabel(node, english) {
  const difficulty = (english ? ["Standard", "Alert", "Abyss", "Final"] : ["標準", "警戒", "深淵", "終焉"])[metaTier(node.reqDepth)];
  return `${difficulty} D${node.reqDepth}+`;
}

function metaTechPurchaseStatus(node) {
  const { techNodes, bestDepth, totalClears, shards } = metaProgression;
  const unlocked = techNodes.includes(node.id);
  const prereqOk = node.prereqs.every(id => techNodes.includes(id));
  const depthOk = (totalClears > 0 || bestDepth > 0) && bestDepth >= node.reqDepth;
  const enoughShards = shards >= node.cost;
  return { unlocked, prereqOk, depthOk, enoughShards,
    canUnlock: !unlocked && prereqOk && depthOk && enoughShards };
}

function setMetaPureChallenge(enabled) {
  metaProgression.pureChallenge = !!enabled;
  saveMetaProgression();
  renderMetaTechTree();
  const button = document.getElementById("meta-pure-mode-btn");
  if (button) metaSetText(button, metaProgression.pureChallenge
    ? (metaIsEnglish() ? "Pure Challenge: ON" : "純淨挑戰：已開啟（點擊恢復科技）")
    : (metaIsEnglish() ? "Pure Challenge: OFF" : "純淨挑戰：關閉（科技加成生效）"));
}

function triggerFolderSlide(el) {
  if (!el || !el.classList) return;
  el.classList.remove("meta-folder-slide");
  if (el.offsetWidth !== undefined) void el.offsetWidth;
  el.classList.add("meta-folder-slide");
}

function metaTechTierLabel(node) {
  return node.tier === 2 ? "T2.5" : node.tier === 3 ? "T3" : node.tier === 4 ? "T4" : `T${node.tier + 1}`;
}

function renderMetaTechNodeCard(node, selectedId, lang, english) {
  if (!node) return "";
  const { unlocked, prereqOk, depthOk } = metaTechPurchaseStatus(node);
  const locked = !unlocked && (!prereqOk || !depthOk);
  const tierLabel = metaTechTierLabel(node);
  const stateCls = unlocked ? " unlocked" : locked ? " locked" : " ready";
  const badge = unlocked
    ? `<small class="meta-tech-node-badge">★ ${metaProgression.pureChallenge ? (english ? "PAUSED" : "暫停") : (english ? "LIT" : "已點亮")}</small>`
    : `<small class="meta-tech-node-badge">${node.cost} ${english ? "sh" : "晶"}</small>`;
  return `<button type="button" class="meta-tech-node${stateCls}${node.id === selectedId ? " selected" : ""}" data-tech-node="${node.id}">` +
    `<span class="meta-tech-node-top"><b>${node.name[lang]}</b><i>${tierLabel}</i></span>` +
    `<span class="meta-tech-node-bot"><span>${metaTechGateLabel(node, english)}</span>${badge}</span>` +
    `</button>`;
}

function renderMetaTechFork(litLeft, litRight) {
  const stemLit = litLeft || litRight;
  return `<div class="meta-tech-conn meta-tech-fork" aria-hidden="true">` +
    `<span class="meta-tech-v${stemLit ? " lit" : ""}"></span>` +
    `<span class="meta-tech-h${stemLit ? " lit" : ""}"></span>` +
    `<span class="meta-tech-split"><span class="meta-tech-v${litLeft ? " lit" : ""}"></span><span class="meta-tech-v${litRight ? " lit" : ""}"></span></span>` +
    `</div>`;
}

function renderMetaTechMerge(litLeft, litRight) {
  const stemLit = litLeft && litRight;
  return `<div class="meta-tech-conn meta-tech-merge" aria-hidden="true">` +
    `<span class="meta-tech-split"><span class="meta-tech-v${litLeft ? " lit" : ""}"></span><span class="meta-tech-v${litRight ? " lit" : ""}"></span></span>` +
    `<span class="meta-tech-h${stemLit ? " lit" : ""}"></span>` +
    `<span class="meta-tech-v${stemLit ? " lit" : ""}"></span>` +
    `</div>`;
}

function renderMetaTechTree(slideDetail = true) {
  const root = document.getElementById("meta-tech-modal");
  if (!root) return;
  const english = metaIsEnglish();
  const lang = english ? "en" : "zh";
  const rail = document.getElementById("meta-tech-branches");
  const tree = document.getElementById("meta-tech-nodes");
  const detail = document.getElementById("meta-tech-detail");
  if (!rail || !tree || !detail) return;
  rail.setAttribute("aria-label", english ? "Tech branches" : "科技路線");
  const intro = document.getElementById("meta-tech-intro-copy");
  if (intro) metaSetText(intro, english
    ? "Focus on draw flow, supplies, and defense. Prerequisites and depth gates apply."
    : "聚焦調度容錯・經濟補給・防禦底線；前置節點與歷練深度皆須達標。");
  const progress = document.getElementById("meta-tech-progress");
  if (progress) metaSetText(progress, english
    ? `Lit ${metaProgression.techNodes.length} / 20`
    : `已點亮 ${metaProgression.techNodes.length} / 20`);
  const shardEl = document.getElementById("meta-tech-shards");
  if (shardEl) metaSetText(shardEl, String(metaProgression.shards));

  rail.innerHTML = META_TECH_BRANCHES.map(branch => {
    const branchNodes = META_TECH_NODES.filter(item => item.branch === branch.id);
    const litCount = branchNodes.filter(item => metaProgression.techNodes.includes(item.id)).length;
    return `<button type="button" class="meta-tech-rail${branch.id === metaTechBranch ? " active" : ""}" data-tech-branch="${branch.id}">` +
      `<b>${branch.rail[lang]}</b><span>${litCount}/${branchNodes.length}</span></button>`;
  }).join("");
  rail.querySelectorAll("[data-tech-branch]").forEach(button => button.addEventListener("click", () => {
    if (typeof sfx !== "undefined" && sfx.play) sfx.play("ui");
    metaTechBranch = button.dataset.techBranch;
    metaTechSelected = META_TECH_NODES.find(node => node.branch === metaTechBranch).id;
    renderMetaTechTree(true);
  }));

  const nodes = META_TECH_NODES.filter(node => node.branch === metaTechBranch);
  const baseNode = nodes.find(n => n.prereqs.length === 0) || nodes[0];
  const fork1 = nodes.filter(n => n.prereqs.length === 1 && n.prereqs[0] === baseNode.id);
  const mergeNode = nodes.find(n => n.prereqs.length >= 2);
  const coreNode = mergeNode
    ? nodes.find(n => n.prereqs.length === 1 && n.prereqs[0] === mergeNode.id && nodes.some(c => c.prereqs.includes(n.id)))
    : null;
  const trunkTail = coreNode || mergeNode || baseNode;
  const apexNodes = nodes.filter(n => n.id !== baseNode.id && !fork1.includes(n) && n !== mergeNode && n !== coreNode);
  const baseLit = metaProgression.techNodes.includes(baseNode.id);
  const f1LeftLit = fork1[0] ? metaProgression.techNodes.includes(fork1[0].id) : false;
  const f1RightLit = fork1[1] ? metaProgression.techNodes.includes(fork1[1].id) : false;
  const mergeLit = mergeNode ? metaProgression.techNodes.includes(mergeNode.id) : false;
  const tailLit = metaProgression.techNodes.includes(trunkTail.id);

  tree.innerHTML =
    `<div class="meta-tech-trunk meta-tech-trunk-base">${renderMetaTechNodeCard(baseNode, metaTechSelected, lang, english)}</div>` +
    renderMetaTechFork(baseLit, baseLit) +
    `<div class="meta-tech-row-split">${fork1.map(n => renderMetaTechNodeCard(n, metaTechSelected, lang, english)).join("")}</div>` +
    (mergeNode ? (
      renderMetaTechMerge(f1LeftLit, f1RightLit) +
      `<div class="meta-tech-trunk">${renderMetaTechNodeCard(mergeNode, metaTechSelected, lang, english)}</div>`
    ) : "") +
    (coreNode ? (
      `<div class="meta-tech-conn" aria-hidden="true"><span class="meta-tech-v${mergeLit ? " lit" : ""}"></span></div>` +
      `<div class="meta-tech-trunk">${renderMetaTechNodeCard(coreNode, metaTechSelected, lang, english)}</div>`
    ) : "") +
    (apexNodes.length ? (
      renderMetaTechFork(tailLit, tailLit) +
      `<div class="meta-tech-row-split">${apexNodes.map(n => renderMetaTechNodeCard(n, metaTechSelected, lang, english)).join("")}</div>`
    ) : "");

  tree.querySelectorAll("[data-tech-node]").forEach(button => button.addEventListener("click", () => {
    if (typeof sfx !== "undefined" && sfx.play) sfx.play("ui");
    metaTechSelected = button.dataset.techNode;
    renderMetaTechTree(true);
  }));

  const node = META_TECH_NODES.find(item => item.id === metaTechSelected && item.branch === metaTechBranch) || baseNode;
  metaTechSelected = node.id;
  const { unlocked, prereqOk, depthOk, enoughShards, canUnlock } = metaTechPurchaseStatus(node);
  const gate = metaTechGateLabel(node, english);
  const prereqNodes = node.prereqs.map(id => META_TECH_NODES.find(item => item.id === id)).filter(Boolean);
  const statusBadge = unlocked
    ? `<span class="meta-tech-badge-pill lit">${metaProgression.pureChallenge ? (english ? "PAUSED" : "純淨暫停") : (english ? "★ UNLOCKED" : "★ 已解鎖")}</span>`
    : canUnlock
      ? `<span class="meta-tech-badge-pill ready">${english ? "READY" : "可點亮"}</span>`
      : `<span class="meta-tech-badge-pill locked">${english ? "LOCKED" : "鎖定中"}</span>`;
  const status = unlocked
    ? (metaProgression.pureChallenge ? (english ? "Unlocked; paused by Pure Challenge." : "已解鎖；純淨挑戰期間暫停生效。") : (english ? "Unlocked and active." : "已解鎖並生效。"))
    : !prereqOk ? (english ? `Unlock prerequisites first: ${prereqNodes.map(r => r.name[lang]).join(", ")}` : `請先解鎖前置：${prereqNodes.map(r => r.name[lang]).join("、")}`)
      : !depthOk ? (english ? `Clear ${gate} on the standard route first.` : `需先通關標準路線的${gate}。`)
        : !enoughShards ? (english ? `Need ${node.cost - metaProgression.shards} more shards.` : `碎晶不足（缺 ${node.cost - metaProgression.shards}）。`)
          : (english ? "Ready to unlock." : "條件達成，可立即點亮。");
  const prereqHtml = prereqNodes.length
    ? prereqNodes.map(r => {
      const done = metaProgression.techNodes.includes(r.id);
      return `<span class="${done ? "ok" : "wait"}">${done ? "✓" : "○"} ${r.name[lang]}</span>`;
    }).join(" ")
    : (english ? "None" : "無");

  detail.innerHTML = `<div class="meta-tech-detail-body${slideDetail ? " meta-folder-slide" : ""}">` +
    `<div class="meta-tech-detail-head"><span class="meta-tech-kicker">${META_TECH_BRANCHES.find(b => b.id === node.branch).label[lang]} · ${metaTechTierLabel(node)}</span>${statusBadge}</div>` +
    `<h3>${node.name[lang]}</h3><p>${node.desc[lang]}</p>` +
    `<div class="meta-tech-effect-box"><b>${english ? "Effect: " : "效果："}${node.effect[lang]}</b></div>` +
    `<div class="meta-tech-specs">` +
    `<div><span>${english ? "Required Clear" : "通關門檻"}</span><b>${depthOk ? "✓" : "○"} ${gate}</b></div>` +
    `<div><span>${english ? "Prerequisites" : "前置節點"}</span><span>${prereqHtml}</span></div>` +
    `</div>` +
    `<p class="meta-tech-status">${status}</p>` +
    `<button type="button" id="meta-tech-unlock" ${canUnlock ? "" : "disabled"}>` +
    `${unlocked ? (english ? "Completed" : "已完成點亮") : `${english ? "Unlock for" : "解鎖花費"} ${node.cost} ${english ? "shards" : "碎晶"}`}</button>` +
    `<div class="meta-tech-wallet">${english ? "Available Ember Shards" : "可用餘燼碎晶"}<strong>${metaProgression.shards}</strong></div></div>`;

  const unlock = document.getElementById("meta-tech-unlock");
  if (unlock && canUnlock) unlock.addEventListener("click", () => {
    if (!metaTechPurchaseStatus(node).canUnlock) return;
    if (typeof sfx !== "undefined" && sfx.play) sfx.play("tech");
    metaProgression.shards -= node.cost;
    metaProgression.techNodes.push(node.id);
    saveMetaProgression();
    renderMetaTechTree(false);
  });
  const pure = document.getElementById("meta-tech-pure-toggle");
  if (pure) {
    pure.setAttribute("aria-pressed", String(metaProgression.pureChallenge));
    metaSetText(pure, metaProgression.pureChallenge
      ? (english ? "Pure Challenge: ON" : "純淨挑戰：開")
      : (english ? "Pure Challenge: OFF" : "純淨挑戰：關"));
  }
}

/**
 * 購買餘燼工坊項目（卡包／解鎖券／永久祝福），扣款後立即寫入永久存檔並更新 HUD。
 */
function buyMetaWorkshopItem(id) {
  const prices = { overload: 60, glass: 60, vampire: 60, permit: 80, purse: 30, regular: 30, spare: 30 };
  const price = prices[id];
  if (!price || metaProgression.shards < price) return false;
  const blessing = id in metaProgression.blessings;
  if (blessing && metaProgression.blessings[id] >= 3) return false;
  if (!blessing && id !== "permit" && metaProgression.unlockedPacks.includes(id)) return false;
  metaProgression.shards -= price;
  if (blessing) metaProgression.blessings[id]++;
  else if (id === "permit") {
    metaProgression.permitCredits++;
    metaProgression.unlockedPermits = Math.max(
      metaProgression.unlockedPermits || 0,
      metaProgression.permitCredits + metaProgression.unlockedEdicts.length
    );
  } else {
    metaProgression.unlockedPacks.push(id);
  }
  saveMetaProgression();
  renderMetaWorkshop();
  metaLampLine(`已購買「${id}」，永久進度已儲存。`);
  return true;
}

/* ============================================================
 * 6. 深淵圖鑑（Codex）與標題 HUD 更新
 * ============================================================ */
const META_CODEX_ENTRIES = [
  { id: "STAMP-07", category: "stamp", name: "重裝堡壘騎士", tier: "終焉烙印", threshold: 25, lore: "以塔盾與聖光構築防線，於高壓戰局中守住每一回合。", note: "燈燈筆記：「站在這傢伙後面最安心啦！」" },
  { id: "STAMP-06", category: "stamp", name: "鍊金複製師", tier: "深淵烙印", threshold: 18, lore: "以複製與連鎖熔合擴張棋盤優勢，將每次抽牌化為新的組合。", note: "燈燈筆記：「一變二、二變四，棋盤都快放不下啦！」" },
  { id: "STAMP-04", category: "stamp", name: "極簡苦行者", tier: "深淵烙印", threshold: 15, lore: "精簡牌庫並專注循環，以少量核心卡構築穩定輸出。", note: "燈燈筆記：「別人狂買卡，他在商店狂刪卡！」" },
  { id: "STAMP-10", category: "stamp", name: "混沌變異體", tier: "未解鎖", threshold: 10, lore: "隨機改變手牌點數並強化熔合，考驗臨場應變。", note: "燈燈筆記：「看著手牌一直跳，我的燈火都要閃啦！」" },
  { id: "BOSS-05", category: "boss", name: "鐘樓核心・時序巨像", tier: "第 5 層首領", threshold: 5, lore: "齒輪巨像會封鎖棋盤並發動重擊，留意它的蓄力節奏。", note: "燈燈筆記：「趁它齒輪卡住時趕快蓄力！」" },
  { id: "BOSS-03", category: "boss", name: "熔爐監工・鐵腕", tier: "第 3 層首領", threshold: 3, lore: "中層守門者擅長施加破防，考驗攻守平衡。", note: "燈燈筆記：「被破防時先格擋，別硬拼！」" },
  { id: "RELIC-01", category: "relic", name: "旅人指南針", tier: "遠征聖物", threshold: 1, lore: "指引首場冒險的獎勵方向，幫助牌組建立核心。", note: "燈燈筆記：「迷路時看看指針，總能找到好卡！」" },
  { id: "RELIC-09", category: "relic", name: "貪婪天平", tier: "遠征聖物", threshold: 4, lore: "以金幣存量交換戰鬥優勢，在消費與蓄財間取捨。", note: "燈燈筆記：「金幣越響，打人越痛，真摳門！」" },
];
let metaCodexFilter = "all";
let metaCodexSelected = "STAMP-07";

function metaCodexUnlocked(entry) {
  return entry.category === "stamp"
    ? metaProgression.bestDepth >= entry.threshold
    : metaProgression.totalClears >= entry.threshold;
}

function renderMetaCodexDetails(entry, slide = true) {
  if (!entry) return;
  if (slide) triggerFolderSlide(document.getElementById("meta-codex-dossier-body"));
  const english = metaIsEnglish();
  const unlocked = metaCodexUnlocked(entry);
  const depth = metaProgression.bestDepth;
  const setText = (id, value) => {
    const el = document.getElementById(id);
    metaSetText(el, value);
  };
  setText("meta-codex-entry-title", metaTranslate(entry.name));
  setText("meta-codex-entry-sub", `${metaTranslate(entry.category === "stamp" ? "流派深淵烙印" : entry.category === "boss" ? "首領機密檔案" : "聖物圖鑑")} · ${metaTranslate(entry.tier)}`);
  setText("meta-codex-entry-code", entry.id);
  setText("meta-codex-entry-record", unlocked
    ? (english ? `Best trial depth ${depth} · ${metaProgression.totalClears} clears` : `最高試煉深度 ${depth} 階 · 冒險通關 ${metaProgression.totalClears} 次`)
    : (english ? `Unlock by reaching depth ${entry.threshold} or recording the required adventure.` : `尚未達成解鎖條件（需要深度 ${entry.threshold} 或相應冒險紀錄）`));
  setText("meta-codex-entry-status", english ? (unlocked ? "Decrypted" : "Classified") : (unlocked ? "已解密" : "機密鎖定"));
  setText("meta-codex-entry-lore", english
    ? (unlocked ? metaTranslate(entry.lore) : "This file is sealed. Complete more adventures to uncover its background.")
    : (unlocked ? entry.lore : "檔案仍受封存；完成更多冒險以解鎖背景資料。"));
  setText("meta-codex-entry-note", english
    ? (unlocked ? metaTranslate(entry.note) : "Lampy's note: \"Unlock it first, then I'll have something to say!\"")
    : (unlocked ? entry.note : "燈燈筆記：「等你解鎖後，本燈再來吐槽！」"));
}

function renderMetaCodex(slideDetail = true) {
  const host = document.getElementById("meta-codex-groups");
  if (!host) return;
  const stamps = META_CODEX_ENTRIES.filter(item => item.category === "stamp" && metaCodexUnlocked(item)).length;
  const archive = META_CODEX_ENTRIES.filter(item => item.category !== "stamp" && metaCodexUnlocked(item)).length;
  const depth = Math.max(0, Math.min(33, metaProgression.bestDepth));
  const setProgress = (valueId, fillId, value, max) => {
    const label = document.getElementById(valueId);
    const fill = document.getElementById(fillId);
    metaSetText(label, `${value} / ${max}`);
    if (fill) fill.style.width = `${Math.round(value / max * 100)}%`;
  };
  setProgress("meta-codex-stamps-value", "meta-codex-stamps-fill", stamps, 4);
  setProgress("meta-codex-depth-value", "meta-codex-depth-fill", depth, 33);
  setProgress("meta-codex-archive-value", "meta-codex-archive-fill", archive, 4);
  const entries = META_CODEX_ENTRIES.filter(item => metaCodexFilter === "all" || item.category === metaCodexFilter);
  host.innerHTML = entries.map(item => {
    const unlocked = metaCodexUnlocked(item);
    return `<button type="button" class="meta-codex-card${item.id === metaCodexSelected ? " active" : ""}${unlocked ? "" : " locked"}" data-meta-codex="${item.id}" aria-pressed="${item.id === metaCodexSelected}">` +
      `<small>${item.id} · ${unlocked ? metaTranslate(item.tier) : metaTranslate("未解鎖")}</small><b>${metaTranslate(item.name)}</b><span>${metaTranslate(item.category === "stamp" ? "流派烙印" : item.category === "boss" ? "首領檔案" : "聖物檔案")}</span></button>`;
  }).join("");
  host.querySelectorAll("[data-meta-codex]").forEach(button => button.addEventListener("click", () => {
    metaCodexSelected = button.dataset.metaCodex;
    renderMetaCodex(true);
  }));
  renderMetaCodexDetails(META_CODEX_ENTRIES.find(item => item.id === metaCodexSelected) || entries[0], slideDetail);
}

function renderMetaProgression() {
  const english = metaIsEnglish();
  const shards = document.getElementById("meta-shard-count");
  const best = document.getElementById("meta-best-depth");
  metaSetText(shards, String(metaProgression.shards));
  metaSetText(best, `${metaProgression.bestDepth} / 33`);
  const career = document.getElementById("meta-career");
  metaSetText(career, english
    ? `Clears ${metaProgression.totalClears} · Slain ${metaProgression.totalSlain} · Best fusion ${metaProgression.highestFusion}`
    : "通關 " + metaProgression.totalClears + " · 擊殺 " +
      metaProgression.totalSlain + " · 單次熔合 " + metaProgression.highestFusion);
  const setTitleValue = (id, value) => {
    const cell = document.getElementById("meta-title-" + id);
    metaSetText(cell, value);
  };
  setTitleValue("clears", english ? `${metaProgression.totalClears} clears` : metaProgression.totalClears + " 次");
  setTitleValue("endless", metaProgression.bestEndlessFloor
    ? (english ? `Floor ${metaProgression.bestEndlessFloor}` : "第 " + metaProgression.bestEndlessFloor + " 層")
    : (english ? "No record" : "尚無紀錄"));
  setTitleValue("crest", (english
    ? ["No Crest", "Alert Crest", "Abyss Crest", "Final Crest"]
    : ["尚無烙印", "警戒烙印", "深淵烙印", "終焉烙印"])[metaTier(metaProgression.bestDepth)]);
  const selectedDepth = metaDepth();
  const currentBounty = metaFirstClearBounty(selectedDepth);
  const bountyDue = Math.max(0, currentBounty - metaProgression.firstEdictBounty);
  setTitleValue("bounty-depth", `${selectedDepth} / 33`);
  setTitleValue("bounty", `${metaProgression.firstEdictBounty} / 55 ${english ? "shards" : "碎晶"}`);
  setTitleValue("bounty-due", `+${bountyDue} ${english ? "shards available" : "碎晶"}`);
  setTitleValue("bounty-tiers", english ? "I +20 / II +35 / III +55" : "Ⅰ +20／Ⅱ +35／Ⅲ +55");
  const notice = document.getElementById("meta-save-notice");
  const saveWarningEnglish = {
    "永久存檔來自較新版本，已保留原檔。": "The save is from a newer version; the original file was preserved.",
    "永久存檔校驗失敗，已保留可讀取的欄位。": "Save verification failed; readable fields were preserved.",
    "無法讀取永久存檔，目前使用預設進度。": "Could not read the save; default progression is in use.",
    "無法寫入永久存檔，這次變更僅保留在目前頁面。": "Could not write the save; this change remains available for this page only.",
  };
  metaSetText(notice, english ? (saveWarningEnglish[metaSaveWarning] || metaSaveWarning) : metaSaveWarning);
  if (notice) notice.hidden = !metaSaveWarning;
  const workshopBalance = document.getElementById("meta-workshop-shards");
  metaSetText(workshopBalance, String(metaProgression.shards));
  const pureButton = document.getElementById("meta-pure-mode-btn");
  if (pureButton) {
    metaSetText(pureButton, metaProgression.pureChallenge
      ? (english ? "Pure challenge: ON (tech paused)" : "純淨挑戰：已開啟（科技暫停）")
      : (english ? "Pure challenge: OFF (tech active)" : "純淨挑戰：關閉（科技加成生效）"));
  }
  const laneWall = document.getElementById("meta-lane-wall");
  if (laneWall) {
    const prevAccordion = laneWall.querySelector ? laneWall.querySelector(".meta-lane-accordion") : null;
    const wasOpen = !!(prevAccordion && (prevAccordion.open || (prevAccordion.classList && prevAccordion.classList.contains("open"))));
    const litCount = META_LANE_LOADOUTS.filter(([id]) => metaProgression.laneRecords[id].clears > 0).length;
    const renderGrid = () => META_LANE_LOADOUTS.map(([id, name], idx) => {
      const record = metaProgression.laneRecords[id];
      const lit = record.clears > 0;
      const status = lit
        ? (english ? `Crest · ${record.clears} wins` : "烙印 · " + record.clears + "勝")
        : (english ? "Locked" : "待點亮");
      const shownName = english && typeof LANG_EN !== "undefined" ? (LANG_EN.ui[name] || name) : name;
      return `<div class="meta-lane-stamp stamp-tile${lit ? " lit" : ""}" style="--tile-idx:${idx}">` +
        `<b>${id}</b><div class="stamp-meta"><span>${shownName}</span><small>${status}</small></div></div>`;
    }).join("");
    const titleCopy = english
      ? `Class crests ${litCount} / 10 · Any-depth clear unlocks a crest`
      : `流派烙印 ${litCount} / 10 · 任意深度通關即可點亮`;
    laneWall.innerHTML = `<div class="meta-lane-accordion${wasOpen ? " open" : ""}">` +
      `<button type="button" class="meta-lane-progress accordion-trigger" aria-expanded="${wasOpen}">` +
      `<span class="acc-text">${titleCopy}</span><span class="acc-sign" aria-hidden="true">${wasOpen ? "-" : "+"}</span>` +
      `</button>` +
      `<div class="accordion-drawer ${wasOpen ? "expanded" : "collapsed"}">` +
      `<div class="meta-lane-grid stamp-inner-box">${wasOpen ? renderGrid() : ""}</div>` +
      `</div></div>`;
    const accordion = laneWall.querySelector ? laneWall.querySelector(".meta-lane-accordion") : null;
    const trigger = laneWall.querySelector ? laneWall.querySelector(".accordion-trigger") : null;
    const sign = laneWall.querySelector ? laneWall.querySelector(".acc-sign") : null;
    const drawer = laneWall.querySelector ? laneWall.querySelector(".accordion-drawer") : null;
    const grid = laneWall.querySelector ? laneWall.querySelector(".meta-lane-grid") : null;
    if (accordion && trigger && drawer && grid) {
      if (wasOpen && drawer.scrollHeight) drawer.style.maxHeight = Math.max(drawer.scrollHeight + 16, 460) + "px";
      trigger.addEventListener("click", () => {
        const nextOpen = !accordion.classList.contains("open");
        if (drawer._closeTimer) {
          clearTimeout(drawer._closeTimer);
          drawer._closeTimer = null;
        }
        accordion.classList.toggle("open", nextOpen);
        trigger.setAttribute("aria-expanded", String(nextOpen));
        if (sign) sign.textContent = nextOpen ? "-" : "+";
        if (nextOpen) {
          grid.innerHTML = renderGrid();
          drawer.classList.remove("collapsed");
          drawer.classList.add("expanded");
          if (drawer.style) drawer.style.maxHeight = Math.max(drawer.scrollHeight || 0, 460) + "px";
        } else {
          drawer.classList.remove("expanded");
          drawer.classList.add("collapsed");
          if (drawer.style) drawer.style.maxHeight = "0px";
          drawer._closeTimer = setTimeout(() => {
            if (!accordion.classList.contains("open")) grid.innerHTML = "";
            drawer._closeTimer = null;
          }, 360);
        }
      });
    }
  }
}

/* ============================================================
 * 7. 局內收據、通關／無盡／陣亡結算
 * ============================================================ */
function metaRunReceipt(create = false) {
  if (!validRunSaveId(run.runId)) return null;
  if (metaProgression.runReceipt?.runId === run.runId) return metaProgression.runReceipt;
  if (!create) return null;
  return (metaProgression.runReceipt = {
    runId: run.runId, slainThrough: 0, standardOutcome: null, standardShards: 0,
    endlessCycle: 0, endlessLayer: -1, awardedShardsTotal: 0, ended: false,
  });
}

function metaRecordBattleWin() {
  const receipt = metaRunReceipt(true);
  if (!receipt || receipt.ended || run.slain <= receipt.slainThrough) return;
  metaProgression.totalSlain += run.slain - receipt.slainThrough;
  receipt.slainThrough = run.slain;
  saveMetaProgression();
}

function metaRecordFusion(groups) {
  if (!validRunSaveId(run.runId) || battle.tutorial || (typeof tutorial !== "undefined" && tutorial.active) ||
      groups <= metaProgression.highestFusion) return;
  metaProgression.highestFusion = groups;
  saveMetaProgression();
}

function metaAwardClear(baseClear, outcome = "exit") {
  const receipt = metaRunReceipt(true);
  if (receipt?.standardOutcome) return receipt.standardShards;
  if (receipt?.ended) return 0;
  const depth = Math.max(0, Math.min(33, Number(run.metaDepth) || 0));
  const base = Math.round((baseClear || 40) * (1 + depth * 0.25));
  const amount = base + (metaTechHas("econ-a") ? Math.floor(base / 10) : 0)
    + (metaTechHas("econ-apex-a", 25) ? 20 : 0);
  const bountyTarget = metaFirstClearBounty(depth);
  const bonus = Math.max(0, bountyTarget - metaProgression.firstEdictBounty);
  metaProgression.firstEdictBounty = Math.max(metaProgression.firstEdictBounty, bountyTarget);
  if (bonus) metaProgression.firstEdictClear = true;
  metaProgression.shards += amount + bonus;
  metaProgression.bestDepth = Math.max(metaProgression.bestDepth, depth);
  metaProgression.clearDepths.push(depth);
  metaProgression.totalClears++;
  const laneId = META_LANE_LOADOUTS.some(([id]) => id === run.loadoutId) ? run.loadoutId : "01";
  const laneRecord = metaProgression.laneRecords[laneId];
  laneRecord.clears++;
  laneRecord.bestDepth = Math.max(laneRecord.bestDepth, depth);
  if (receipt) {
    receipt.standardOutcome = outcome;
    receipt.standardShards = amount + bonus;
    receipt.awardedShardsTotal += amount + bonus;
    receipt.ended = outcome === "exit";
  }
  saveMetaProgression();
  renderMetaProgression();
  return amount + bonus;
}

function metaAwardEndlessNode(bonus) {
  const receipt = metaRunReceipt(true);
  if (receipt && (receipt.ended || run.cycle < receipt.endlessCycle ||
      (run.cycle === receipt.endlessCycle && run.layer <= receipt.endlessLayer))) return 0;
  if (metaTechHas("econ-a")) bonus += Math.floor(bonus / 10);
  metaProgression.shards += bonus;
  metaProgression.bestEndlessFloor = Math.max(metaProgression.bestEndlessFloor, run.cycle);
  run.awardedShards = (run.awardedShards || 0) + bonus;
  if (receipt) {
    receipt.endlessCycle = run.cycle;
    receipt.endlessLayer = run.layer;
    receipt.awardedShardsTotal += bonus;
  }
  saveMetaProgression();
  return bonus;
}

function metaAwardDeath() {
  const receipt = metaRunReceipt(true);
  if (receipt?.ended) return 0;
  const floor = Math.max(0, Number(run.layer) + 1);
  const depth = Math.max(0, Number(run.metaDepth) || 0);
  const amount = Math.max(0, Math.round(floor * 2 * (1 + depth * 0.25)));
  metaProgression.shards += amount;
  if (receipt) receipt.ended = true;
  saveMetaProgression();
  return amount;
}

function metaGetDefeatReview() {
  const hasEconomyEdict = ["g7", "g8"].some(groupId =>
    META_EDICT_GROUPS.find(group => group.id === groupId)?.tags.some(tag =>
      metaProgression.selectedByGroup[groupId] === tag.id));
  if (hasEconomyEdict && run.gold < 20) {
    return { title: "經濟戒律踩雷", advice: "燈燈復盤：賞金或黑市戒律正在擠壓資源，先保留金幣給必要補給，再挑戰高階戒律。" };
  }
  if (Array.isArray(run.deck) && run.deck.length >= 20) {
    return { title: "牌庫臃腫", advice: "燈燈復盤：牌庫太厚會讓核心牌更難上手，休息點優先淨化低效卡，讓戰術更集中。" };
  }
  return { title: "防禦空窗", advice: "燈燈復盤：這次倒下時缺少有效格擋；留意敵方攻勢提示，預留防禦牌處理重擊。" };
}

function metaMarkRunEnded() {
  const receipt = metaRunReceipt(true);
  if (!receipt || receipt.ended) return;
  receipt.ended = true;
  saveMetaProgression();
}

/* ============================================================
 * 8. 出征轉場、主畫面頁籤與初始化
 * ============================================================ */
let metaDepartureInProgress = false;

function playMetaDepartureTransition(depth, onComplete, onReady) {
  if (typeof __test !== "undefined" || typeof document === "undefined") {
    if (typeof onReady === "function") onReady();
    if (typeof onComplete === "function") onComplete();
    return;
  }
  const multiplier = (1 + depth * 0.25).toFixed(2);
  const overlay = document.createElement("div");
  overlay.className = "abyss-depth-transition";
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-live", "polite");

  const content = document.createElement("div");
  content.className = "abyss-depth-content";
  const gauge = document.createElement("div");
  gauge.className = "abyss-depth-gauge";
  const baseTier = document.createElement("div");
  baseTier.className = "abyss-depth-tier";
  baseTier.textContent = metaIsEnglish() ? "STANDARD ORDER" : "標準秩序";
  const number = document.createElement("div");
  number.className = "abyss-depth-number";
  number.textContent = "00 / 33";
  const hotRing = document.createElement("span");
  hotRing.className = "abyss-depth-hot-ring";
  gauge.appendChild(baseTier);
  gauge.appendChild(number);
  gauge.appendChild(hotRing);

  const terminal = document.createElement("div");
  terminal.className = "abyss-terminal-box";
  const header = document.createElement("div");
  header.textContent = "> APPLYING ABYSS EDICTS...";
  const depthLine = document.createElement("div");
  depthLine.className = "abyss-terminal-depth";
  depthLine.textContent = `> TRIAL_DEPTH: [ ${String(depth).padStart(2, "0")} / 33 ] · REWARD: [ ${multiplier}x ]`;
  const routeLine = document.createElement("div");
  routeLine.className = "abyss-terminal-route";
  routeLine.textContent = "> GENERATING FLOOR_01 ROUTE... OK";
  const progress = document.createElement("div");
  progress.className = "abyss-terminal-progress";
  terminal.appendChild(header);
  terminal.appendChild(depthLine);
  terminal.appendChild(routeLine);
  terminal.appendChild(progress);
  content.appendChild(gauge);
  content.appendChild(terminal);
  overlay.appendChild(content);
  document.body.appendChild(overlay);

  requestAnimationFrame(() => {
    overlay.classList.add("is-visible");
    if (typeof onReady === "function") setTimeout(onReady, 280);
    const started = performance.now();
    const rollDuration = 760;
    const tick = now => {
      const progressRatio = Math.min(1, (now - started) / rollDuration);
      const eased = 1 - Math.pow(1 - progressRatio, 3);
      const current = Math.round(eased * depth);
      number.textContent = `${String(current).padStart(2, "0")} / 33`;
      if (current >= 11) {
        gauge.classList.add("is-hot");
        baseTier.textContent = metaIsEnglish()
          ? "MID-DEPTH LOCKED"
          : "中段深度鎖定";
      } else if (current > 0) {
        baseTier.textContent = metaIsEnglish() ? "RISK RISING" : "警戒升溫";
      }
      if (progressRatio < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  setTimeout(() => {
    gauge.classList.add("is-leaving");
    terminal.classList.add("is-visible");
    progress.classList.add("is-running");
  }, 920);
  setTimeout(() => {
    overlay.classList.add("is-closing");
    setTimeout(() => {
      overlay.remove();
      if (typeof onComplete === "function") onComplete();
    }, 280);
  }, 1500);
}

function confirmMetaDeparture() {
  const prep = document.getElementById("meta-prep-modal");
  if (!prep || prep.classList.contains("hidden") || metaDepartureInProgress) return;
  metaDepartureInProgress = true;
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("depart");
  if (typeof materializeGameUI === "function") materializeGameUI();
  const depth = metaDepth();
  run.metaDepth = depth;
  run.metaEdicts = { ...metaProgression.selectedByGroup };
  run.rdi = computeRunRDI(run.metaEdicts);
  const prepBox = prep.querySelector(".meta-modal-box");
  if (prepBox) {
    prepBox.classList.remove("is-entering", "is-leaving");
    prepBox.classList.add("meta-prep-box-crt-off");
  }
  setTimeout(() => {
    let sequenceComplete = false;
    let runReady = false;
    const revealFirstFloor = () => {
      if (sequenceComplete && runReady && typeof showFirstFloorEntry === "function") {
        showFirstFloorEntry();
      }
    };
    try {
      const hidePrepNow = () => {
        closeMetaModal(prep, true);
        const metaTemplate = document.getElementById("deferred-meta-modals");
        if (metaTemplate && prep) {
          if (metaTemplate.content) metaTemplate.content.appendChild(prep);
          else metaTemplate.appendChild(prep);
        }
      };
      playMetaDepartureTransition(depth, () => {
        sequenceComplete = true;
        revealFirstFloor();
      }, hidePrepNow);
      newRun({
        choose: true,
        deferFirstFloorEntry: true,
        onStartedRun: () => {
          runReady = true;
          revealFirstFloor();
        },
      });
    } finally {
      if (prepBox) prepBox.classList.remove("meta-prep-box-crt-off");
      metaDepartureInProgress = false;
    }
  }, 280);
}

function initTitleCommandTabs() {
  const command = document.getElementById("title-command");
  const ids = ["stats", "bounty"];
  const tabs = ids.map(id => document.getElementById("title-" + id + "-tab"));
  const panels = ids.map(id => document.getElementById("title-" + id));
  if (!command || tabs.some(tab => !tab) || panels.some(panel => !panel)) return;
  const desktop = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 980px)") : null;
  function select(index, moveFocus = false) {
    const prev = command.dataset.panel;
    command.dataset.panel = ids[index];
    tabs.forEach((tab, n) => {
      tab.setAttribute("aria-selected", String(n === index));
      tab.tabIndex = n === index ? 0 : -1;
    });
    if (prev !== ids[index] && panels[index] && panels[index].classList) {
      panels[index].classList.remove("meta-folder-slide");
      void panels[index].offsetWidth;
      panels[index].classList.add("meta-folder-slide");
    }
    if (moveFocus) tabs[index].focus();
  }
  function syncPanelRoles() {
    panels.forEach((panel, n) => {
      if (desktop.matches) panel.removeAttribute("role");
      else panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", "title-" + ids[n] + (desktop.matches ? "-heading" : "-tab"));
    });
  }
  tabs.forEach((tab, n) => {
    tab.addEventListener("click", () => select(n));
    tab.addEventListener("keydown", event => {
      const next = { ArrowLeft: 1 - n, ArrowRight: 1 - n, Home: 0, End: 1 }[event.key];
      if (next !== 0 && next !== 1) return;
      event.preventDefault();
      select(next, true);
    });
  });
  if (desktop) {
    syncPanelRoles();
    desktop.addEventListener("change", syncPanelRoles);
  }
}

function initTitleEmbers() {
  const emberLayer = document.getElementById("title-embers");
  if (!emberLayer || emberLayer.children.length > 0) return;
  for (let i = 0; i < 18; i++) {
    const ember = document.createElement("span");
    ember.className = `title-ember${i % 3 === 0 ? " cyan" : ""}`;
    ember.style.left = `${Math.random() * 100}%`;
    ember.style.animationDuration = `${6 + Math.random() * 6}s`;
    ember.style.animationDelay = `${-Math.random() * 10}s`;
    emberLayer.appendChild(ember);
  }
}

function initMetaProgression() {
  initTitleCommandTabs();
  if (metaSaveNeedsRewrite) saveMetaProgression();
  else renderMetaProgression();
  initTitleEmbers();
  const prep = document.getElementById("meta-prep-modal");
  const workshop = document.getElementById("meta-workshop-modal");
  const codex = document.getElementById("meta-codex-modal");
  const tech = document.getElementById("meta-tech-modal");
  document.getElementById("meta-skin-filters")?.addEventListener("click", event => {
    const button = event.target.closest("[data-skin-filter]");
    if (!button) return;
    metaWorkshopFilter = button.dataset.skinFilter;
    document.querySelectorAll("#meta-skin-filters [data-skin-filter]").forEach(item =>
      item.classList.toggle("active", item === button));
    renderMetaWorkshop();
  });
  document.getElementById("meta-codex-filters")?.addEventListener("click", event => {
    const button = event.target.closest("[data-codex-filter]");
    if (!button) return;
    metaCodexFilter = button.dataset.codexFilter;
    document.querySelectorAll("#meta-codex-filters [data-codex-filter]").forEach(item =>
      item.classList.toggle("active", item === button));
    renderMetaCodex();
  });
  document.getElementById("meta-workshop-btn").addEventListener("click", () => {
    renderMetaWorkshop(); openMetaModal(workshop);
  });
  document.getElementById("meta-codex-btn").addEventListener("click", () => {
    renderMetaProgression();
    renderMetaCodex();
    openMetaModal(codex);
  });
  document.getElementById("meta-tech-btn").addEventListener("click", () => {
    renderMetaTechTree();
    openMetaModal(tech);
  });
  document.getElementById("meta-tech-pure-toggle").addEventListener("click", () =>
    setMetaPureChallenge(!metaProgression.pureChallenge));
  document.getElementById("meta-pure-mode-btn").addEventListener("click", () =>
    setMetaPureChallenge(!metaProgression.pureChallenge));
  document.getElementById("meta-prep-clear-edicts").addEventListener("click", () => {
    lastStampedTagId = null;
    lastStampedLevel = 0;
    setMetaPreset(0);
  });
  document.getElementById("meta-depart-btn").addEventListener("click", confirmMetaDeparture);
  document.querySelectorAll("[data-meta-close]").forEach(button =>
    button.addEventListener("click", () => closeMetaModal(document.getElementById(button.dataset.metaClose))));
  [prep, workshop, codex, tech].forEach(modal => modal.addEventListener("click", event => {
    if (event.target === modal) closeMetaModal(modal);
  }));
}

if (typeof document !== "undefined" && document) initMetaProgression();
