"use strict";

/* ============================================================
 * 【敵方棋子】（v1.5.0）敵我共用 5×5 主棋盤
 *   舊制的怪物 3×3 陣型（battle.monsterBoard）整組廢除：
 *   怪物現在直接以「棋子」站在玩家同一張 5×5 棋盤的上排。
 *
 * 資料層設計（檔案隔離鐵則）：
 *   敵棋是「平行層」——不塞進 battle.board（那是玩家卡專用，
 *   AI 1 的局部重繪、AI 2 的熔合／物品卡結算都依賴 board 索引與
 *   footprint 語意）。佔格判定一律經過 enemyAt(r, c)，
 *   棋子物件自帶 owner: "enemy" 陣營屬性（空格＝null＝兩邊都沒佔）。
 *
 * 每顆棋子獨立血量（monsterMaxHp ÷ 棋子數），全部陣亡才算勝利；
 * battle.monsterHp／monsterMaxHp 保留為「聚合血量」＝各棋子加總，
 * 所以既有血條 UI、勝利判定、傷害面板完全不用改語意。
 * ============================================================ */

// 範圍型場地機制卡：光環敵我無差別（⚠️ 角標提示會波及敵棋）。
// 輔助／吞噬卡（生命之泉、聖光祭壇、獻祭、雙生連結…）僅限友軍。
// v1.5.6 我方機制卡敵我兩方生效：所有「對數字卡有加／乘」的光環機制一律波及敵方棋子。
// 排除（無敵方側語義）：spring／altar 系（回復／護盾）、bolt 系（直接追加總傷害）、
// devourer 系（吞噬）、peak／synergy_bridge 系（改寫數值來源）、railgun 系（直行穿透）。
const ENEMY_AURA_MECHS = [
  "boost", "berserk", "chain", "parity", "overclock", "amp_tower",
  "verdant", "thorn", "clover",
  "corrode", "rowboost", "colossus", "sacrifice", "crosshair", "lone_wolf",
  "void_rift", "star_cannon", "titan", "blood_altar", "absolute_order",
  "assassin_star", "overclock_core", "cornerstone", "fullhouse", "diagonal",
  "perpetual_core",
];

/* ============================================================
 * 【敵方紫色機制卡】（v1.6.0）
 *   敵棋分兩種類別（piece.kind）：
 *     "number"（預設）＝紫色點數卡，卡面中央是大號攻擊點數。
 *     "mech"          ＝紫色機制卡，卡面是圖示＋角標＋名稱，
 *                        結算時對「相鄰的敵方數字卡」施加真實的加法／乘法增益。
 *   增益一律走 enemyEffectiveAttack()：反擊、意圖列、拖曳預覽、鏡像骰讀值共用同一條算式，
 *   所以「敵方增幅 +3／敵方狂暴 ×1.5／冰霜凍結 +2」是真的會打到你身上的數字。
 * ============================================================ */
const ENEMY_MECHS = {
  boost: {
    name: "敵方增幅", icon: "boost", badge: "+3",
    kind: "add", amount: 3,
    desc: "相鄰的敵方數字卡攻擊 +3（與玩家增幅同語意，只是幫敵人）。",
  },
  berserk: {
    name: "敵方狂暴", icon: "berserk", badge: "×1.5",
    kind: "mult", amount: 1.5,
    desc: "相鄰的敵方數字卡攻擊 ×1.5（無條件進位）。",
  },
  frost: {
    name: "冰霜凍結", icon: "block", badge: "+2", badgeVec: "frost",
    kind: "add", amount: 2,
    desc: "凍結周圍的空氣：相鄰的敵方數字卡攻擊 +2，反擊時一起打回來。",
  },
};

// 生成順序（依層數輪替，讓不同場次看到的機制卡不一樣）
const ENEMY_MECH_ORDER = ["boost", "berserk", "frost"];

// 棋子類別（舊資料沒有 kind → 一律視為數字卡，測試輔助 setSoloPiece 也相容）
function enemyPieceKind(piece) {
  return (piece && piece.kind === "mech") ? "mech" : "number";
}

function enemyMechDef(piece) {
  if (enemyPieceKind(piece) !== "mech") return null;
  return ENEMY_MECHS[piece.mech] || ENEMY_MECHS.boost;
}

// 覆蓋這顆「敵方數字卡」的敵方機制卡（八鄰域；機制卡彼此不互相加成）
function enemyMechBuffs(piece) {
  const out = [];
  if (!piece || enemyPieceKind(piece) !== "number") return out;
  for (const other of (battle.enemyPieces || [])) {
    if (!other || !other.alive || other === piece) continue;
    const def = enemyMechDef(other);
    if (!def) continue;
    if (Math.abs(other.r - piece.r) > 1 || Math.abs(other.c - piece.c) > 1) continue;
    out.push({ piece: other, def });
  }
  return out;
}

// 給 UI／data-desc 用的完整說明（拿起狀態滑過或點擊就看得到）
function enemyPieceDesc(piece) {
  if (!piece) return "";
  const eff = (typeof enemyEffectiveAttack === "function") ? enemyEffectiveAttack(piece) : piece.attack;
  const def = enemyMechDef(piece);
  if (def) {
    return `${def.name}（敵方機制卡）｜${def.desc}　血量 ${piece.hp != null ? piece.hp : "?"}`;
  }
  const buffed = eff !== piece.attack ? `（含光環／敵方機制卡 ${piece.attack}→${eff}）` : "";
  return `敵方數字卡：攻擊 ${eff}${buffed}／血量 ${piece.hp != null ? piece.hp : "?"}（打倒全部敵棋獲勝）`;
}

/* 敵棋在格子裡的完整內容：紫色卡面（拿起）＋立繪（放下）。
 *   兩者同時存在，由 css/enemy-cards.css 依 #battle-view.is-gauntlet / .board-down 決定顯示哪一個；
 *   opts.warnAtk 帶入時（拖曳光環預覽）兩個面都會顯示「old→new」紅字。 */
function enemyPieceInnerHtml(piece, opts) {
  const o = opts || {};
  const def = enemyMechDef(piece);
  const eff = (typeof enemyEffectiveAttack === "function") ? enemyEffectiveAttack(piece) : piece.attack;
  const changed = !def && eff != null && piece.attack != null && eff !== piece.attack;
  const faceValue = def ? def.badge : (changed ? String(eff) : String(piece.attack));
  const warnText = o.warnAtk != null ? String(o.warnAtk) : null;
  // v1.5.5 上下雙層主從排版：中央主數字（加成後最終值）＋ 正下方小號原值對照＋右上角變化角標，
  // 徹底取代橫向「6→12」串接（大字體模式下會被格子左右裁切）。
  // 拖曳光環預覽可帶 warnFrom（原值）／warnDelta（角標文字）覆蓋預設對照。
  const previewFrom = o.warnFrom != null ? String(o.warnFrom)
    : (!def && changed && piece.attack != null) ? String(piece.attack) : null;
  const shown = warnText != null ? warnText : (o.shownValue != null ? String(o.shownValue) : faceValue);
  const fromNum = Number(previewFrom);
  const toNum = Number(shown);
  const comparable = previewFrom != null && Number.isFinite(fromNum) && Number.isFinite(toNum);
  const cls = comparable ? (toNum > fromNum ? " up" : (toNum < fromNum ? " down" : "")) : "";
  const fmt = (v) => (typeof formatBoardNumber === "function" ? formatBoardNumber(v) : String(v));
  const shownText = fmt(shown);
  const fromText = previewFrom != null ? fmt(previewFrom) : null;
  const fitAttackSize = (text, base) => typeof fitNumberFontSize === "function"
    ? fitNumberFontSize(text, base)
    : Math.max(8, Math.round(base * Math.min(1, 4 / Math.max(4, Array.from(String(text)).length))));
  const mainSize = fitAttackSize(shownText, 22);
  const baseSize = fromText != null ? fitAttackSize(fromText, 9) : 9;
  const stackInner = fromText != null
    ? `<span class="ep-atk-main${cls}" style="font-size:${mainSize}px">${shownText}</span>` +
      `<span class="ep-atk-base" style="font-size:${baseSize}px">${fromText}</span>`
    : shownText;
  const figureInner = `<span class="ep-atk-main${cls}" style="font-size:${mainSize}px">${shownText}</span>` +
    (fromText != null ? `<span class="ep-atk-base" style="font-size:${baseSize}px">${fromText}</span>` : "");
  const warnCls = warnText != null ? " warn" : "";
  const svg = (key) => (typeof pxSvg === "function" ? pxSvg(key) : "");
  const T = (text) => typeof I18N !== "undefined" && I18N ? I18N.t(text) : text;
  const effects = enemyMechBuffs(piece);
  const statusTypes = [...new Set(effects.map(b => b.piece.mech))];
  const vec = (key) => (typeof vecBadgeGlyph === "function" ? vecBadgeGlyph(key) : "");
  const statusNames = { boost: "增幅", berserk: "狂暴", frost: "冰霜" };
  const statusIcons = { boost: vec("plus") || "+", berserk: vec("flame"), frost: vec("frost") };
  const statusTags = statusTypes.slice(0, 2).map(kind => {
    const sources = effects.filter(b => b.piece.mech === kind);
    const count = sources.length > 1 ? ` ×${sources.length}` : "";
    return `<span class="ep-status-tag ep-status-${kind}" title="${T(statusNames[kind] || kind)}${count}：${T(sources[0].def.desc)}"><span class="ep-status-icon">${statusIcons[kind] || "+"}</span><span class="ep-status-text">${T(statusNames[kind] || kind)}${count}</span></span>`;
  }).join("");
  const overflowTag = statusTypes.length > 2
    ? `<span class="ep-status-more" title="${effects.map(b => T(b.def.name) + " " + b.def.badge).join(" / ")}">+${statusTypes.length - 2}</span>` : "";
  const cardStatusHtml = statusTypes.length
    ? `<span class="ep-status-stack">${statusTags}</span>${overflowTag}` : "";
  const statusHtml = statusTypes.length
    ? `<span class="ep-status">${statusTags}${overflowTag}</span>`
    : "";
  const figureHtml = `<span class="ep-fig">${statusHtml}${svg(piece.icon || "monster")}` +
    `<span class="enemy-atk${warnCls}">${figureInner}</span><span class="ep-shadow"></span></span>`;
  if (def) {
    // 敵方紫色機制卡：圖示＋角標＋名稱（角標＝增益內容，滑過可看說明）
    const badgeInner = def.badgeVec ? `${vec(def.badgeVec)}${def.badge}` : def.badge;
    const badgeCls = def.badgeVec ? ` ep-vec-${def.badgeVec}` : "";
    return `<span class="ep-card ep-card-mech" data-kind="mech">` +
      `<span class="ep-mech-icon">${svg(def.icon)}</span>` +
      `<span class="ep-mech-badge${badgeCls}">${badgeInner}</span>` +
      `<span class="ep-mech-name">${def.name}</span>` +
      `<span class="ep-card-corner"></span>` +
      `</span>` +
      figureHtml;
  }
  return `<span class="ep-card ep-card-num${statusTypes.length ? " has-status" : ""}" data-kind="number">` +
    cardStatusHtml +
    `<span class="ep-num-value" style="font-size:${mainSize}px">${stackInner}</span>` +
    `<span class="ep-card-corner"></span>` +
    `</span>` +
    figureHtml;
}


/* 【v1.6.1 戰術干擾陣型】敵棋不再只塞 row 0，改滲透中腹（row 1~3）。
 *   每種陣型都有明確戰術意圖，slot 順序＝干擾力強到弱（顆數少時先佔中腹）；
 *   row 4 永遠不排（玩家安全起手區），最後再由 safetyGuard 驗一次。 */
const ENEMY_FORMATIONS = [
  {
    id: "plum", name: "梅花釘子陣",
    // 交錯插釘：打斷 2×2 巨像與 1×3 軌道砲，逼玩家繞道佈陣
    slots: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 0]],
  },
  {
    id: "cross", name: "中路封鎖陣",
    // 沿中線縱向排開，把棋盤切成左右兩半；中央那顆餵上下兩側數字卡
    slots: [[2, 2], [1, 2], [3, 2], [0, 2], [2, 0]],
  },
  {
    id: "wings", name: "雙翼夾擊陣",
    // 左右錯位卡邊，剋「邊緣限定卡（邊緣增幅／側翼狙擊）」
    slots: [[1, 0], [2, 4], [3, 1], [1, 4], [3, 3]],
  },
  {
    id: "guard", name: "前哨護衛陣",
    // 機制卡核心：中央機制卡四周緊貼數字卡，玩家得決定「反向利用」或「點殺」
    slots: [[1, 2], [2, 2], [2, 1], [2, 3], [3, 2]],
  },
  {
    id: "checker", name: "錯位棋盤格陣",
    // 奇偶座標錯落分布（row 0~3），保留最底排給玩家起手
    slots: [[1, 2], [0, 1], [3, 2], [2, 1], [1, 0]],
  },
];

// 依怪物類型＋層數抽選陣型（免 RNG，同一場次可重現，測試好驗）
function enemyFormationFor(nodeType, monsterType) {
  const key = String(monsterType || "slime");
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 997;
  const idx = (h + (run.layer || 0) + (nodeType === "boss" ? 2 : 0)) % ENEMY_FORMATIONS.length;
  return ENEMY_FORMATIONS[idx];
}

/* 盤面安全檢查（防卡死）：
 *   - 可用空格 ≥ 18（敵棋最多 5 顆）
 *   - 至少 1 組相鄰空格（才能戰地熔合）
 *   - 玩家牌庫有 2×2 多格卡時，至少留 1 塊完整 2×2 空區
 *   - row 4 至少整排不排敵棋（玩家安全起手區） */
const GRID_N = 5;
function occupiedSet(positions) {
  const set = new Set();
  for (const [r, c] of positions) set.add(r * GRID_N + c);
  return set;
}
function boardSafetyReport(positions) {
  const occ = occupiedSet(positions);
  let emptyCount = 0;
  let hasAdjacentPair = false;
  let hasBlock2x2 = false;
  for (let r = 0; r < GRID_N; r++) {
    for (let c = 0; c < GRID_N; c++) {
      if (occ.has(r * GRID_N + c)) continue;
      emptyCount++;
      if (c + 1 < GRID_N && !occ.has(r * GRID_N + c + 1)) hasAdjacentPair = true;
      if (r + 1 < GRID_N && c + 1 < GRID_N &&
          !occ.has(r * GRID_N + c + 1) &&
          !occ.has((r + 1) * GRID_N + c) &&
          !occ.has((r + 1) * GRID_N + c + 1)) {
        hasBlock2x2 = true;
      }
    }
  }
  const row4Free = !positions.some(([r]) => r >= 4);
  return { emptyCount, hasAdjacentPair, hasBlock2x2, row4Free };
}

// 牌庫是否含 2×2 多格卡（有的話必須留完整 2×2 空區）
function deckHasBlock2x2() {
  const deck = (run && run.deck) || [];
  return deck.some(c => c && ((c.w === 2 && c.h === 2) ||
    (Array.isArray(c.cells) && c.cells.length >= 4)));
}

function safetyOk(positions, need2x2) {
  const rep = boardSafetyReport(positions);
  if (rep.emptyCount < 18) return false;
  if (!rep.hasAdjacentPair) return false;
  if (!rep.row4Free) return false;
  if (need2x2 && !rep.hasBlock2x2) return false;
  return true;
}

/* 生成座標：照陣型 slot 取前 count 個（失敗就退回上排保底陣，必過安全檢查）。 */
function planEnemySlots(count, formation, need2x2) {
  const fallback = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]];
  for (const base of [formation.slots, fallback]) {
    const pos = [];
    for (const [r, c] of base.slice(0, count)) {
      if (r < 4 && !pos.some(([pr, pc]) => pr === r && pc === c)) pos.push([r, c]);
    }
    while (pos.length < count) {
      for (let c = 0; c < GRID_N && pos.length < count; c++) {
        if (!pos.some(([pr, pc]) => pr === 0 && pc === c)) pos.push([0, c]);
      }
    }
    if (safetyOk(pos, need2x2)) return pos;
  }
  return fallback.slice(0, count);
}

// 棋子數量：第 1 層 1 顆起跳，每深入一層 +1，上限 5（BOSS 恆 5 顆）
function enemyPieceCount(nodeType) {
  if (nodeType === "boss") return 5;
  return Math.min(5, 1 + Math.max(0, run.layer || 0));
}

// 該格是否被「存活」的敵方棋子佔據（唯一佔格判定入口）
function enemyAt(r, c) {
  const list = battle.enemyPieces;
  if (!list) return null;
  for (const p of list) {
    if (p && p.alive && p.r === r && p.c === c) return p;
  }
  return null;
}

function aliveEnemyPieces() {
  return (battle.enemyPieces || []).filter(p => p && p.alive);
}

// 聚合血量：battle.monsterHp ＝ 存活棋子血量加總（血條／勝負判定照舊讀聚合值）
function syncMonsterHpFromPieces() {
  battle.monsterHp = Math.max(0, aliveEnemyPieces().reduce((s, p) => s + Math.max(0, p.hp), 0));
  return battle.monsterHp;
}

// 只記錄把 HP 打到 0 的來源，供延後播放的擊倒演出使用。
const enemyTrueDamageFinishers = new WeakSet();

function applyEnemyHpLoss(piece, damage, isTrueDamage = false) {
  const before = piece.hp || 0;
  piece.hp = Math.max(0, before - damage);
  if (before > 0 && piece.hp === 0) {
    if (isTrueDamage) enemyTrueDamageFinishers.add(piece);
    else enemyTrueDamageFinishers.delete(piece);
  }
}

// 棋子陣亡：標記＋清空佔格（格子立即變回可放置的空格——打倒敵棋會騰出空間）
function killEnemyPiece(piece) {
  const newlyKilled = piece.alive !== false;
  const trueDamageFinisher = newlyKilled && piece.hp === 0 && enemyTrueDamageFinishers.delete(piece);
  piece.alive = false;
  piece.hp = 0;
  piece.cleared = true;   // v1.5.1：佔位已從棋盤陣列釋放（演出層據此移除棋子圖示）
  syncMonsterHpFromPieces();
  const crystalPlayed = trueDamageFinisher && typeof playEnemyCrystalShatter === "function" && playEnemyCrystalShatter(piece);
  if (newlyKilled && !crystalPlayed && typeof playEnemyKillBoardFx === "function") {
    playEnemyKillBoardFx(battle.nodeType === "boss");
  }
  if (!crystalPlayed && typeof floatBoardBadge === "function") {
    floatBoardBadge(piece.r, piece.c, "💀", "debuff");
  }
  if (trueDamageFinisher) log("◆ 真傷擊倒！");
  const alive = aliveEnemyPieces().length;
  if (alive > 0) {
    log(`💀 敵方棋子碎裂！剩 ${alive} 顆（怪物總血量 ${battle.monsterHp}）`);
  }
}

/* ------------------------------------------------------------
 * 【開戰生成】取代舊 buildMonsterFormation：
 *   總攻擊沿用舊陣型的擲骰分布（cardsMin～cardsMax 張、每張 1～diceMax × powerMul），
 *   再平均拆到每顆棋子——反擊總和與舊制同水位，只是改由存活棋子逐顆出手。
 *   血量：平均分配 monsterMaxHp，餘數逐顆補上，保持總血量不變；全滅才算勝利。
 * ------------------------------------------------------------ */
/* 首領基準血量：L1/L3/L5 校準為 150/340/820，其餘輪次幾何內插縮放 */
const BOSS_BASE_HP = Object.freeze({ 1: 150, 3: 340, 5: 820 });
function bossBaseHpFor(cycle) {
  const c = Math.max(1, Math.round(Number(cycle) || 1));
  if (c <= 1) return BOSS_BASE_HP[1];
  if (c <= 3) return Math.round(BOSS_BASE_HP[1] * Math.pow(BOSS_BASE_HP[3] / BOSS_BASE_HP[1], (c - 1) / 2));
  if (c <= 5) return Math.round(BOSS_BASE_HP[3] * Math.pow(BOSS_BASE_HP[5] / BOSS_BASE_HP[3], (c - 3) / 2));
  return Math.round(BOSS_BASE_HP[5] * Math.pow(1.6, c - 5));
}
// 高深度壓力改走對數：33 階滿戒律（RDI 964）對數項約 +82%（×1.82），避免無限血牛
function abyssRdiHpFactor(rdi) {
  return 1 + 0.36 * Math.log(Math.max(100, Number(rdi) || 100) / 100);
}
function abyssBossHp(cycle, rdi) {
  return Math.max(1, Math.round(bossBaseHpFor(cycle) * abyssRdiHpFactor(rdi)));
}

function spawnEnemyPieces(cfg, nodeType) {
  const count = enemyPieceCount(nodeType);
  const formation = enemyFormationFor(nodeType, battle.monsterType);
  const pattern = planEnemySlots(count, formation, deckHasBlock2x2());
  const icon = (MONSTER_TYPES && MONSTER_TYPES[battle.monsterType]) ? MONSTER_TYPES[battle.monsterType].icon : "slime";

  // 總攻擊：照舊陣型擲骰（cardsMin～cardsMax 顆骰，各 1～diceMax × powerMul）
  const rollCount = Math.max(1, randBetween(cfg.cardsMin || 1, cfg.cardsMax || count));
  let totalAttack = 0;
  for (let i = 0; i < rollCount; i++) {
    totalAttack += Math.max(1, Math.round(randBetween(1, cfg.diceMax || 6) * (cfg.powerMul || 1)));
  }
  // 平均拆分：每顆 ceil，餘數給前面的棋子（保證加總 ≥ totalAttack，至少 1）
  const baseAtk = Math.max(1, Math.ceil(totalAttack / count));
  const perPiece = [];
  for (let i = 0; i < count; i++) perPiece.push(baseAtk);
  let remainder = Math.max(0, totalAttack - baseAtk * count);
  // 若 ceil 拆分超出總攻擊，不回收（寬鬆上界）——只處理「不足」的補貼
  for (let i = 0; i < count && remainder > 0; i++) { perPiece[i] += 1; remainder -= 1; }

  const totalHp = Math.max(count, Math.round(battle.monsterMaxHp || cfg.hp || 12));
  const baseHp = Math.floor(totalHp / count);
  let extraHp = totalHp - baseHp * count;
  const pieceMaxHp = Array.from({ length: count }, () => baseHp + (extraHp-- > 0 ? 1 : 0));
  battle.enemyPieces = pattern.map(([r, c], i) => ({
    id: "ep" + i,
    owner: "enemy",       // 陣營屬性：player 卡／enemy 棋（空格兩邊都沒有）
    r, c,
    kind: "number",       // v1.6.0：預設紫色點數卡；下面再依層數改派機制卡
    attack: perPiece[i],
    hp: pieceMaxHp[i],
    maxHp: pieceMaxHp[i],
    icon,
    alive: true,
    cleared: false,   // v1.5.1：擊殺時才轉 true（佔位釋放的狀態標記）
  }));
  // v1.6.0：敵方紫色機制卡配發——第 2 層起 1 張、BOSS 2 張（第 1 場教學維持全數字卡）。
  //   改派只換卡面類別與增益來源，不增不減敵棋數量與總攻擊水位。
  const mechCount = nodeType === "boss" ? 2 : ((run.layer || 0) >= 2 ? 1 : 0);
  for (let i = 0; i < mechCount && i < battle.enemyPieces.length; i++) {
    // 挑「四周敵棋數字卡最多」的那顆當機制卡核心（中央發光環，兩側數字卡吃增益）
    const pool = battle.enemyPieces.filter(p => p.kind !== "mech");
    let best = null, bestScore = -Infinity;
    for (const p of pool) {
      const near = pool.filter(o => o !== p &&
        Math.abs(o.r - p.r) <= 1 && Math.abs(o.c - p.c) <= 1).length;
      const score = near * 10 - p.r;   // 同分時偏上排，避免卡住玩家起手區
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (!best) continue;
    best.kind = "mech";
    best.mech = ENEMY_MECH_ORDER[((run.layer || 0) + i) % ENEMY_MECH_ORDER.length];
  }
  // 聚合值：血條／意圖／危險判定都吃這兩個（語意與舊制完全一致）
  battle.monsterMaxHp = battle.enemyPieces.reduce((s, p) => s + p.maxHp, 0);
  battle.monsterDmg = battle.enemyPieces.reduce((s, p) => s + p.attack, 0);
  battle.monsterIntent = { icon: "🗡️", name: "攻擊", value: battle.monsterDmg };
  syncMonsterHpFromPieces();
  const midCount = battle.enemyPieces.filter(p => p.r >= 1).length;
  log(`👾 ${formation.name}：敵方棋子 ${count} 顆（中腹 ${midCount} 顆）進駐，總血量 ${battle.monsterMaxHp}／反擊逐顆出手`);
}

/* ------------------------------------------------------------
 * 【無差別光環】範圍型機制卡同時對敵棋生效（與玩家卡同倍率）。
 *   把敵棋視為「站在該格的一張數字卡」套用機制參數：
 *     boost／amp_tower：加法（amp_tower 正上下左右再 +crossAdd）
 *     chain：周圍每張 +4 → 對敵棋一律 +perCard（它就是那「一張」）
 *     parity：敵棋沒有奇偶群組 → 套「混雜」倍率 ×1.5
 *     berserk／overclock：乘法 ×(2+lvl)／×(2.4+0.3lvl)
 * ------------------------------------------------------------ */
// 收集覆蓋此棋子的無差別機制卡；extra = { card, r, c } 為「假想放置」（拖曳預覽用）
// v1.5.6 各機制對敵方棋子的覆蓋判定：預設八鄰域；幾何型機制照玩家側 scope 對應
function enemyAuraCovers(piece, mech, mr, mc) {
  const dr = piece.r - mr, dc = piece.c - mc;
  switch (mech) {
    case "rowboost":          // 同一橫列（2×1 本體同列，不限距離）
    case "fullhouse":
      return dr === 0;
    case "crosshair":         // 正上下左右，不含斜角
    case "assassin_star":
      return Math.abs(dr) + Math.abs(dc) === 1;
    case "diagonal":          // ↘↗ 兩條對角線
      return dr !== 0 && Math.abs(dr) === Math.abs(dc);
    case "star_cannon":       // 同橫列或同直行
      return dr === 0 || dc === 0;
    case "cornerstone":       // 全場所有數字卡
      return true;
    default:
      return Math.abs(dr) <= 1 && Math.abs(dc) <= 1;
  }
}

// 周圍 8 格的玩家數字卡數（lone_wolf／assassin_star 條件用）
function countBoardNumbers(r, c, crossOnly) {
  let n = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      if (crossOnly && Math.abs(dr) + Math.abs(dc) !== 1) continue;
      const row = battle.board[r + dr];
      const card = row ? row[c + dc] : null;
      if (card && card.owner !== "enemy" && card.type === "number") n++;
    }
  }
  return n;
}

function enemyAuraList(piece, extra) {
  const list = [];
  const seen = new Set();
  const scan = (card, mr, mc, force) => {
    if (!card || card.type !== "mech" || !ENEMY_AURA_MECHS.includes(card.mech)) return;
    if (!force && !enemyAuraCovers(piece, card.mech, mr, mc)) return;
    list.push({ card, r: mr, c: mc, params: mechParams(card) });
  };
  for (let r = 0; r < CONFIG.gridSize; r++) {
    for (let c = 0; c < CONFIG.gridSize; c++) {
      const card = battle.board[r][c];
      if (!card || seen.has(card)) continue;
      seen.add(card);
      scan(card, r, c);
    }
  }
  if (extra && extra.card) {
    // 假想放置：以「卡的完整佔格」檢查覆蓋（1×1 機制卡等於錨點；多格光環卡直接支援）
    const cells = (typeof shapeCells === "function")
      ? shapeCells(extra.card, extra.r, extra.c)
      : [{ r: extra.r, c: extra.c }];
    const covers = cells.some(p => enemyAuraCovers(piece, extra.card.mech, p.r, p.c));
    if (covers) scan(extra.card, extra.r, extra.c, true);
  }
  return list;
}

// 棋子的實際攻擊（含光環加成）：反擊結算與 UI 徽章共用同一條算式
function enemyEffectiveAttack(piece, extra) {
  let val = piece.attack;
  for (const m of enemyAuraList(piece, extra)) {
    const params = m.params;
    if (m.card.mech === "fullhouse") {
      // 滿員戰鼓：同列 +N；該列補滿 5 格時整列再 ×1.5（與玩家側 filled >= N 一致）
      val += params.add;
      const rowFilled = (battle.board[m.r] || []).filter(Boolean).length;
      if (rowFilled >= CONFIG.gridSize) val = Math.round(val * params.rowFillMult);
    } else if (params.add) {
      val += params.add;
      if (params.crossAdd && Math.abs(m.r - piece.r) + Math.abs(m.c - piece.c) === 1) val += params.crossAdd;
    } else if (m.card.mech === "chain" || m.card.mech === "clover" || m.card.mech === "perpetual_core") {
      val += params.perCard || 4;   // 每張數字卡 +N：敵方棋子視同「那張數字卡」
    } else if (m.card.mech === "lone_wolf") {
      // 孤狼：周圍 1 張數字卡 ×4；2 張 ×2；3 張以上無效（條件照樣數盤面上的玩家數字卡）
      const n = countBoardNumbers(m.r, m.c, false);
      if (n === 1) val = Math.round(val * params.mult);
      else if (n === 2) val = Math.round(val * params.duoMult);
    } else if (m.card.mech === "assassin_star") {
      // 暗殺星：正上下左右僅 1 張數字卡 → 先 +10 再 ×3
      if (countBoardNumbers(m.r, m.c, true) === 1) {
        val = Math.round((val + params.singleAdd) * params.singleMult);
      }
    } else if (m.card.mech === "absolute_order") {
      // 絕對秩序：先調整為全偶數（奇數 +1）再乘
      if (val % 2 !== 0) val += 1;
      val = Math.round(val * params.mult);
    } else if (m.card.mech === "parity") {
      val = Math.round(val * 1.5);   // 敵棋無奇偶群組 → 混雜倍率
    } else if (params.mult) {
      val = Math.round(val * params.mult);
    }
  }
  // v1.6.0：相鄰的敵方紫色機制卡（敵方增幅／敵方狂暴／冰霜凍結）—只作用在數字卡上
  for (const b of enemyMechBuffs(piece)) {
    if (b.def.kind === "add") val += b.def.amount;
    else if (b.def.kind === "mult") val = Math.round(val * b.def.amount);
  }
  // 佈陣顯示的是即將結算的一輪；結算已先遞增 round。
  const turn = battle.round + (battle.phase === "SETTLING" ? 0 : 1);
  if (turn >= 7 && typeof metaBattleEdictAmount === "function") val += metaBattleEdictAmount(10);
  return Math.max(1, Math.round(val));
}

// 這張機制卡放在 (r, c) 是否會波及任何存活敵棋（⚠️ 角標判定）
function mechAffectsEnemy(card, r, c) {
  if (!card || card.type !== "mech" || !ENEMY_AURA_MECHS.includes(card.mech)) return false;
  return aliveEnemyPieces().some(p => enemyAuraCovers(p, card.mech, r, c));
}

/* ------------------------------------------------------------
 * 【演出數據接口】（v1.5.1，給 AI 1 的「棋盤拿起／放下」演出）
 *   ① 放下狀態：enemyOccupancy() 提供敵棋佔位快照——位置整場固定，
 *      只有被擊殺（killEnemyPiece → alive=false → cleared=true）才离开棋盤陣列。
 *   ② 拿起狀態：拖曳帶 ⚠️ 光環的機制卡滑過棋盤格時，enemyAuraPreviewAt()
 *      即時回傳受波及座標與攻擊力變化 { row, col, oldAtk, newAtk }，
 *      供 AI 1 渲染紅色警告邊框與數字跳變（同 enemyEffectiveAttack 算式，與結算一致）。
 *   ③ battle.enemyAuraPreview 狀態標記：拿起＝{ cardUid, mech, anchor:{r,c}, affected:[...] }，
 *      放下／取消＝null（startBattle 也會防禦性清空）。
 * ------------------------------------------------------------ */

// ① 佔位快照（可含已陣亡的墓碑，cleared=true 代表該格已釋放）
function enemyOccupancy() {
  return (battle.enemyPieces || []).map(p => ({
    id: p.id,
    row: p.r,
    col: p.c,
    icon: p.icon,
    alive: !!p.alive,
    cleared: !p.alive,
    hp: Math.max(0, Math.ceil(p.hp)),
    maxHp: p.maxHp,
    atk: p.attack,
    effectiveAtk: p.alive ? enemyEffectiveAttack(p) : 0,
  }));
}

// ② 拿起狀態的拖曳預覽：受波及敵棋座標＋攻擊力變化（無變化＝未受影響）
function enemyAuraPreviewAt(card, r, c) {
  const out = [];
  if (!card || card.type !== "mech" || !ENEMY_AURA_MECHS.includes(card.mech)) return out;
  if (battle.animating || battle.gameOver || battle.phase === "SETTLING") return out;
  for (const piece of aliveEnemyPieces()) {
    const oldAtk = enemyEffectiveAttack(piece);            // 目前盤面（含已放置光環）
    const newAtk = enemyEffectiveAttack(piece, { card, r, c });   // 假想到這格之後
    if (newAtk === oldAtk) continue;
    out.push({ id: piece.id, row: piece.r, col: piece.c, oldAtk, newAtk });
  }
  return out;
}

// ③ 狀態標記：拿起＝寫入 battle.enemyAuraPreview；放下／取消＝清空
function setEnemyAuraPreviewState(card, r, c) {
  const affected = enemyAuraPreviewAt(card, r, c);
  battle.enemyAuraPreview = affected.length
    ? {
      cardUid: card.uid != null ? card.uid : null,
      mech: card.mech,
      anchor: { r, c },
      affected,
    }
    : null;
  return affected;
}

function clearEnemyAuraPreviewState() {
  battle.enemyAuraPreview = null;
}

/* ------------------------------------------------------------
 * 【逐卡指向敵棋】傷害分配（v1.5.0 玩家結算核心）：
 *   每個傷害源打「曼哈頓距離最近的存活敵棋」（同距離取列小、再行小），
 *   單顆吃不下就溢出流到下一顆。結算前靜態規劃、動畫照規劃播——
 *   不會出現「動畫打到 A、扣血扣到 B」的分裂狀態。
 * ------------------------------------------------------------ */
function planPieceHits(sources) {
  // sources: [{ r, c, dmg }]（dmg 已扣完減傷）；r/c = 傷害源出發格
  const hits = [];   // { pieceId, r, c, dmg, srcR, srcC }
  const hp = new Map(aliveEnemyPieces().map(p => [p.id, p.hp]));
  for (const s of sources) {
    let dmg = Math.max(0, Math.round(s.dmg));
    while (dmg > 0) {
      const alive = aliveEnemyPieces().filter(p => (hp.get(p.id) || 0) > 0);
      if (!alive.length) break;
      alive.sort((a, b) => {
        const da = Math.abs(a.r - s.r) + Math.abs(a.c - s.c);
        const db = Math.abs(b.r - s.r) + Math.abs(b.c - s.c);
        if (da !== db) return da - db;
        return (a.r - b.r) || (a.c - b.c);
      });
      const target = alive[0];
      const rem = hp.get(target.id);
      const applied = Math.min(dmg, rem);
      hp.set(target.id, rem - applied);
      hits.push({ pieceId: target.id, r: target.r, c: target.c, dmg: applied, srcR: s.r, srcC: s.c });
      dmg -= applied;
    }
  }
  return hits;
}

// 套用規劃到的傷害：扣每顆血、陣亡標記、聚合同步；回傳本波陣亡的棋子
function applyPieceHits(hits) {
  const fallen = [];
  for (const h of hits) {
    const piece = (battle.enemyPieces || []).find(p => p.id === h.pieceId);
    if (!piece || !piece.alive) continue;
    applyEnemyHpLoss(piece, h.dmg);
    if (piece.hp <= 0) {
      killEnemyPiece(piece);
      fallen.push(piece);
    }
  }
  syncMonsterHpFromPieces();
  return fallen;
}
