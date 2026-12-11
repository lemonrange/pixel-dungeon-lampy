"use strict";


/* ============================================================
 * 【卡牌工具】
 * ============================================================ */
function makeCard(tpl, level = 0) {
  return { uid: uidSeq++, level, ...tpl };
}

// 數字卡在卡面上要顯示的內容（鏡像系骰放置前尚未定值）
function numberFace(card) {
  if (["mirror", "omni_mirror", "dimension_mirror"].includes(card.dice)) return "🪞";
  return card.value ?? "?";
}

// 特殊骰（藍色數字卡的被動特性），普通骰回傳 null
function cardTrait(card) {
  return card && card.type === "number" && card.dice ? DICE_TRAITS[card.dice] : null;
}

// DOM 文字可取資料的中文原文，讓同一個畫面切回繁中時不用重建。
function cardTextData(group, key, current, source) {
  return (source && typeof I18N !== "undefined" && I18N.sourceData(group, key)) || current;
}

function cardName(card, { source = false } = {}) {
  if (card.type === "curse") return "詛咒卡";
  if (card.type === "number") {
    const t = cardTextData("dice", card.dice, cardTrait(card), source);
    return `${t ? t.name : "骰子"} ${card.min ?? card.value ?? "?"}~${card.max ?? card.value ?? "?"}`;
  }
  if (card.type === "mech") return cardTextData("cards", card.mech, MECHANISMS[card.mech], source).name;
  return cardTextData("funcs", card.func, FUNC_CARDS[card.func], source).name;
}

function cardPreviewName(card) {
  if (card.type === "number" && numberFace(card) === "🪞") {
    return cardTextData("dice", card.dice, cardTrait(card), true).name;
  }
  return cardName(card, { source: true });
}

// 牌組、商店與獎勵使用卡牌本身的效果，不顯示本回合擲骰結果。
function cardPreviewDesc(card) {
  if (card.type === "curse") return cardDesc(card);
  const level = card.level ? `（★${card.level}）` : "";
  const parts = [cardPreviewName(card) + level];
  if (card.type === "number") {
    const t = cardTextData("dice", card.dice, cardTrait(card), true);
    parts.push(t ? t.desc : "抽到時重新擲出數值");
  } else if (card.type === "mech") {
    const m = MECHANISMS[card.mech];
    const data = cardTextData("cards", card.mech, m, true);
    const w = m.w || 1, h = m.h || 1;
    const req = data.reqText ?? m.req?.text;
    parts.push(data.desc);
    if (w > 1 || h > 1) parts.push(`佔 ${w}×${h} 格`);
    if (req) parts.push(`限制：${req}`);
    if (card.bonusBase > 0) parts.push(`已累積基礎傷害 +${card.bonusBase}`);
  } else {
    parts.push(cardTextData("funcs", card.func, FUNC_CARDS[card.func], true).desc, "打出後移除，不進棄牌堆");
  }
  return parts.join(" ／ ");
}

function cardDesc(card) {
  const lv = card.level ? `（★${card.level}）` : "";
  if (card.type === "curse") {
    return "詛咒卡：放上棋盤不會造成傷害，只會佔用格子；回合結束後進棄牌堆";
  }
  if (card.type === "number") {
    const t = cardTrait(card);
    // 防禦：漏帶 min/max 的卡（如怪物場上的數字卡）以當前擲出值顯示
    const lo = card.min ?? card.value ?? "?";
    const hi = card.max ?? card.value ?? "?";
    const head = `${t ? t.name : "骰子"} ${lo}~${hi}${lv}：本回合數值 ${card.value ?? "-"}`;
    return t ? `${head} ／ ${t.desc}` : head;
  }
  if (card.type === "mech") {
    const m = MECHANISMS[card.mech];
    const shape = (m.w || 1) > 1 || (m.h || 1) > 1 ? ` ／ 佔 ${m.w}×${m.h} 格` : "";
    const req = m.req && m.req.text ? ` ／ 限制：${m.req.text}` : "";
    const base = card.bonusBase > 0 ? ` ／ 已累積基礎傷害 +${card.bonusBase}` : "";
    return `${m.name}${lv}：${m.desc}${shape}${req}${base}`;
  }
  const f = FUNC_CARDS[card.func];
  return `${f.name}${lv}：${f.desc}（消耗：打出後移除，不進棄牌堆）`;
}

// 升級一張卡：特殊骰依各自的成長值，其餘數字卡 +2/+2
function upgradeCard(card) {
  card.level = (card.level || 0) + 1;
  if (card.type === "number") {
    const t = cardTrait(card);
    const g = (t && t.grow) || { min: 2, max: 2 };
    card.min += g.min;
    card.max += g.max;
  }
}

// v1.7.9：把「等級」換算成數字卡面板成長（純數值，不動 level 本身）
function applyLevelGrowth(card, levels) {
  if (!card || card.type !== "number" || !levels) return card;
  const t = cardTrait(card);
  const g = (t && t.grow) || { min: 2, max: 2 };
  card.min += g.min * levels;
  card.max += g.max * levels;
  return card;
}

/* ============================================================
 * 【融合】依設計稿配方表（FUSION_RECIPES，見 config.js）
 *   1. 同一張卡（同名同類）→ ★+1 升級
 *   2. 不同名同類／跨界材料 → 查配方表產出進階卡（可帶金幣／HP 代價）
 *   3. 同類型但查無配方 → 通用融合：取較強的一張升 ★1（牌組瘦身用）
 *   4. 不同類型且查無配方 → 無法融合
 * findMerge 回傳 { ok, card, cost, kind }；mergeCardPair 只回傳卡
 * ============================================================ */
function sameCardKind(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === "number") {
    return (a.dice || null) === (b.dice || null) && a.min === b.min && a.max === b.max;
  }
  if (a.type === "mech") return a.mech === b.mech;
  return a.func === b.func;
}

// 通用融合的「較強」判定：數字卡比上限 → 下限 → 等級；機制／功能卡只比等級
function cardStrength(card) {
  if (card.type === "number") return [card.max || 0, card.min || 0, card.level || 0];
  return [card.level || 0];
}

function strongerCard(a, b) {
  const sa = cardStrength(a), sb = cardStrength(b);
  for (let i = 0; i < Math.max(sa.length, sb.length); i++) {
    const x = sa[i] || 0, y = sb[i] || 0;
    if (x !== y) return x > y ? a : b;
  }
  return a;   // 同強度：保留先選的那張
}

// 材料是否符合配方條件（見 FUSION_RECIPES 註解）
function matchMaterial(card, m) {
  if (!card || !m || card.type !== m.type) return false;
  if (card.type === "number") {
    if (m.dice !== undefined && (card.dice || null) !== (m.dice || null)) return false;
    if (m.min !== undefined && card.min !== m.min) return false;
    if (m.max !== undefined && card.max !== m.max) return false;
    if (m.basic && card.dice) return false;
    if (m.minAtLeast !== undefined && (card.min == null || card.min < m.minAtLeast)) return false;
  }
  if (card.type === "mech" && m.mech !== undefined && card.mech !== m.mech) return false;
  if (card.type === "func" && m.func !== undefined && card.func !== m.func) return false;
  return true;
}

// 融合產物星等（適用同名升級／配方融合／通用融合）：含 0 星則相加後 +1，皆非 0 星直接相加
function mergedStarLevel(a, b) {
  const la = Math.max(0, (a && a.level) || 0);
  const lb = Math.max(0, (b && b.level) || 0);
  return (la === 0 || lb === 0) ? (la + lb + 1) : (la + lb);
}

function findMerge(a, b) {
  if (!a || !b) return { ok: false, reason: "缺少卡牌" };
  if (a.uid != null && a.uid === b.uid) return { ok: false, reason: "同一張卡不能自我融合" };
  const targetLevel = mergedStarLevel(a, b);
  // 1) 同名同類 → 依融合星等公式升級
  if (sameCardKind(a, b)) {
    const tpl = {};
    for (const k of Object.keys(a)) {
      if (k === "uid" || k === "level" || k === "anchor" || k === "temp" || k === "devoured") continue;
      tpl[k] = a[k];
    }
    const merged = makeCard(tpl);
    const totalBonusBase = (a.bonusBase || 0) + (b.bonusBase || 0);
    if (totalBonusBase > 0) merged.bonusBase = totalBonusBase;
    const baseLv = Math.max(0, a.level || 0);
    merged.level = targetLevel;
    applyLevelGrowth(merged, Math.max(0, targetLevel - baseLv));
    return { ok: true, card: merged, cost: null, kind: "upgrade" };
  }
  // 2) 配方：先正序（a 為主材料）再反序
  for (const pass of [0, 1]) {
    const ma = pass === 0 ? a : b;
    const mb = pass === 0 ? b : a;
    for (const r of FUSION_RECIPES) {
      if (!matchMaterial(ma, r.a) || !matchMaterial(mb, r.b)) continue;
      const tpl = { ...r.out };
      delete tpl.level;
      const merged = makeCard(tpl);
      const totalBonusBase = (ma.bonusBase || 0) + (mb.bonusBase || 0);
      if (totalBonusBase > 0) merged.bonusBase = totalBonusBase;
      merged.level = targetLevel;
      applyLevelGrowth(merged, targetLevel);
      // 合體必須比兩張單卡更強：下限保底＝材料下限之和
      const floorSum = Math.max(0, (ma.min || 0) + (mb.min || 0));
      if (merged.min < floorSum) {
        merged.min = floorSum;
        if (merged.max < merged.min) merged.max = merged.min;
      }
      return { ok: true, card: merged, cost: r.cost || null, kind: "recipe" };
    }
  }
  // 3) 同類型通用融合：取較強的一張並套用融合星等公式（避免同色卡互相卡死）
  if (a.type === b.type) {
    const pick = strongerCard(a, b);
    const tpl = {};
    for (const k of Object.keys(pick)) {
      if (k === "uid" || k === "level" || k === "anchor" || k === "temp" || k === "devoured") continue;
      tpl[k] = pick[k];
    }
    const merged = makeCard(tpl);
    const totalBonusBase = (a.bonusBase || 0) + (b.bonusBase || 0);
    if (totalBonusBase > 0) merged.bonusBase = totalBonusBase;
    const baseLv = Math.max(0, pick.level || 0);
    merged.level = targetLevel;
    applyLevelGrowth(merged, Math.max(0, targetLevel - baseLv));
    return { ok: true, card: merged, cost: null, kind: "generic" };
  }
  // 4) 不同類型且無配方
  return { ok: false, reason: "不同類型且沒有對應配方" };
}

function mergeCardPair(a, b) {
  const res = findMerge(a, b);
  return res.ok ? res.card : null;
}

/* ============================================================
 * 【機制卡參數】依等級給出效果，並標明結算階段
 * 階段順序：add（加）→ mult（乘）→ special（特殊）
 * scope：around（周圍 8 格，預設）/ cross（正上下左右）/ row（同橫列）/ col（同直行）
 * ============================================================ */
function mechParams(card) {
  const lvl = card.level || 0;
  switch (card.mech) {
    case "boost":   return { phase: "add", add: 3 + 2 * lvl };
    case "berserk": return { phase: "mult", mult: 2 + lvl };
    case "corrode": return { phase: "mult", mult: Math.round((1.6 + 0.2 * lvl) * 10) / 10 };
    case "spring":  return { phase: "special", healRate: 0.3 + 0.1 * lvl };
    // 綠色特殊卡（戰後商店卡包獨家）
    case "verdant": return { phase: "add", add: 4 + 2 * lvl, healFlat: 4 + 2 * lvl };
    case "thorn":   return { phase: "mult", mult: Math.round((2.2 + 0.2 * lvl) * 10) / 10, shieldRate: 0.25 };
    case "clover":  return { phase: "special", perCard: 6 + 3 * lvl, flat: 6 + 3 * lvl };
    case "peak":    return { phase: "special", setToMax: true, plus: 2 * lvl };
    case "chain":   return { phase: "special", perCard: 4 + 2 * lvl, chainWave: true };
    // 多格強力卡（第一批）
    case "rowboost":  return { phase: "add", add: 6 + 3 * lvl, scope: "row" };
    case "colossus":  return { phase: "mult", mult: 3 + 0.5 * lvl, scope: "around" };
    case "bolt":      return { phase: "special", flat: 15 + 5 * lvl, firstMech: true };
    case "sacrifice": return { phase: "mult", mult: 2.5 + 0.25 * lvl, scope: "around" };
    // 條件型 / 幾何型機制卡
    case "parity":    return { phase: "mult", mult: Math.round((2.5 + 0.4 * lvl) * 10) / 10, fallback: 1.5, parity: true };
    case "crosshair": return { phase: "add", add: 6 + 3 * lvl, scope: "cross" };
    case "lone_wolf": return { phase: "mult", mult: 4 + 0.5 * lvl, duoMult: 2, loneOnly: true };
    case "devourer":  return { phase: "special", flat: card.bonusBase || 0, devour: true, devourMax: 10 };
    case "overclock": return { phase: "mult", mult: Math.round((2.4 + 0.3 * lvl) * 10) / 10, chill: true };
    // 多格強力卡（第二批）
    case "altar":          return { phase: "special", shieldRate: 0.6 + 0.2 * lvl };
    case "railgun":        return { phase: "special", colPer: 10 + 4 * lvl, scope: "col" };
    case "synergy_bridge": return { phase: "add", combineLR: true, plus: 3 * lvl };
    // 融合產物：複合機制卡（設計稿 sheet3）
    case "amp_tower":      return { phase: "add", add: 4 + 2 * lvl, crossAdd: 4, scope: "around" };
    case "storm_matrix":   return { phase: "special", perCard: 8 + 2 * lvl, scope: "around" };
    case "perfect_sync":   return { phase: "special", syncSides: true, plus: 2 * lvl };
    case "void_rift":      return { phase: "mult", mult: Math.round((2.5 + 0.25 * lvl) * 100) / 100, scope: "around", cloneLowest: true };
    case "star_cannon":    return { phase: "add", add: 8 + 2 * lvl, scope: "rowcol", crossMult: 2 };
    case "titan":          return { phase: "mult", mult: 3.5 + 0.5 * lvl, scope: "around", shieldEqual: true };
    case "heaven_bolt":    return { phase: "special", flat: 25 + 5 * lvl, plusPerMech: 5 };
    case "blood_altar":    return { phase: "mult", mult: Math.round((3 + 0.25 * lvl) * 100) / 100, scope: "around", healOnDevour: 8 };
    case "absolute_order": return { phase: "mult", mult: Math.round((2.8 + 0.2 * lvl) * 10) / 10, scope: "around", evenize: true };
    case "assassin_star":  return { phase: "special", singleAdd: 10, singleMult: 3 + 0.5 * lvl, scope: "cross" };
    case "abyss_maw":      return { phase: "special", flat: card.bonusBase || 0, devour: true, devourBoth: true };
    case "overclock_core": return { phase: "mult", mult: Math.round((2.8 + 0.3 * lvl) * 10) / 10, scope: "around" };
    case "holy_bastion":   return { phase: "special", shieldRate: 1.0 + 0.1 * lvl };
    case "rail_array":     return { phase: "special", colPer: 12 + 4 * lvl, scope: "col", fullMult: 2.5 };
    case "infinite_loop":  return { phase: "add", combineLR: true, plus: 3 * lvl, copySum: true };
    case "perpetual_core": return { phase: "special", perCard: 6 + 2 * lvl, scope: "around" };
    case "golden_idol":    return { phase: "special", shieldRate: 0.8 + 0.1 * lvl };
    case "soul_scythe":    return { phase: "special", flat: card.bonusBase || 0, devour: true, lifestealMax: 0.25 };
    // 幾何型機制卡（v1.3.0 空間策略強化）
    case "cornerstone": return { phase: "add", add: 5 + 3 * lvl, scope: "all" };
    case "fullhouse":   return { phase: "add", add: 3 + lvl, scope: "row", rowFillMult: Math.round((1.5 + 0.25 * lvl) * 100) / 100 };
    case "diagonal":    return { phase: "mult", mult: Math.round((2 + 0.4 * lvl) * 10) / 10, scope: "diag" };
    default:        return { phase: "special" };
  }
}

/* ============================================================
 * 【傷害結算】順序：① 加 → ② 乘 → ③ 特殊 → ④ 引爆波（玩家與怪物共用）
 * opts.warp / opts.warpAdd：空間摺疊道具（全場範圍＋額外加值）
 * 回傳 numbers / mechs 供動畫播放，以及結算後要處理的副作用：
 *   shield（護盾）、devour（永久刪牌）、chill（下回合數值減半）
 * ============================================================ */
function _collectBoardNumbers(board) {
  const N = board.length;
  const numbers = [];
  let chaosLucky = 0;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const cell = board[r][c];
      if (!cell || cell.type !== "number") continue;
      const fallbackVal = Number.isFinite(Number(cell.min)) ? Number(cell.min) : 1;
      const raw = Number.isFinite(Number(cell.value)) ? Number(cell.value) : fallbackVal;
      let eff = raw;
      if (cell.dice === "chaos") {
        if (raw % 2 === 0) eff = Math.round(raw * 1.5);
        else { eff = 1; chaosLucky++; }
      } else if (cell.dice === "chaos_giant") {
        eff = raw % 2 === 0 ? Math.round(raw * 1.5) : Math.floor(raw / 2);
      } else if (cell.dice === "lucky_even") {
        eff = Math.round(raw * 1.5);
      }
      numbers.push({ r, c, uid: cell.uid, dice: cell.dice || null, primed: !!cell.primed, raw, base: eff, value: eff });
    }
  }
  for (const n of numbers) {
    if (n.dice !== "supernova") continue;
    for (const t of numbers) {
      if (t !== n && Math.abs(t.r - n.r) <= 1 && Math.abs(t.c - n.c) <= 1) {
        t.value = Math.round(t.value + n.base);
      }
    }
  }
  return { numbers, chaosLucky };
}

function _collectBoardMechs(board, numbers, warp) {
  const N = board.length;
  const mechs = [];
  const seenMechs = new Set();
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const cell = board[r][c];
      if (!cell || cell.type !== "mech" || seenMechs.has(cell)) continue;
      seenMechs.add(cell);
      const params = mechParams(cell);
      const cells = footprintOf(board, cell);
      const own = (n) => cells.some(p => p.r === n.r && p.c === n.c);
      const scope = warp ? "all" : (params.scope || "around");
      const inRange = (n) => {
        if (own(n)) return false;
        if (scope === "all") return true;
        if (scope === "row") return cells.some(p => p.r === n.r);
        if (scope === "col") return cells.some(p => p.c === n.c);
        if (scope === "rowcol") return cells.some(p => p.r === n.r || p.c === n.c);
        if (scope === "cross") return cells.some(p => Math.abs(p.r - n.r) + Math.abs(p.c - n.c) === 1);
        if (scope === "diag") return cells.some(p => Math.abs(p.r - n.r) === Math.abs(p.c - n.c));
        return cells.some(p => Math.abs(p.r - n.r) <= 1 && Math.abs(p.c - n.c) <= 1);
      };
      mechs.push({
        r, c, key: cell.mech, phase: params.phase, params, mult: params.mult || 1,
        affected: numbers.filter(inRange), cells, bonus: 0, note: "", card: cell,
      });
    }
  }
  return mechs;
}

function _applyChillEffect(m, chill) {
  if (!m.params.chill) return;
  if (typeof hasRelic === "function" && hasRelic("fuse")) {
    m.note = "保險絲吸收冷卻";
  } else {
    m.affected.forEach(n => { if (n.uid != null) chill.push(n.uid); });
    m.note = `周圍 ${m.affected.length} 張將冷卻`;
  }
}

function _applyAddPhase(board, numbers, mechs, opts, tempCards) {
  const N = board.length;
  let heal = 0;
  const inCross = (m, n) => m.cells.some(p => Math.abs(p.r - n.r) + Math.abs(p.c - n.c) === 1);
  for (const m of mechs) {
    if (m.phase !== "add") continue;
    if (m.params.combineLR) {
      const cols = m.cells.map(p => p.c).sort((a, b) => a - b);
      const left = numbers.find(n => n.r === m.r && n.c === cols[0] - 1);
      const right = numbers.find(n => n.r === m.r && n.c === cols[cols.length - 1] + 1);
      if (left && right) {
        const sum = Math.round(left.value + right.value) + (m.params.plus || 0);
        left.value = sum;
        right.value = sum;
        m.note = `左右合併 → ${sum}`;
        if (m.params.copySum) {
          tempCards.push({ type: "number", min: sum, max: sum, value: sum, level: 0, temp: true });
          m.note += `，複製臨時卡 ${sum}`;
        }
      } else {
        m.note = "左右缺數字卡";
      }
      continue;
    }
    if (m.params.add) {
      for (const a of m.affected) {
        let add = m.params.add;
        if (m.params.crossAdd && inCross(m, a)) add += m.params.crossAdd;
        a.value = Math.round(a.value + add);
      }
      if (m.params.crossMult) {
        for (const a of m.affected) {
          if (inCross(m, a)) a.value = Math.round(a.value * m.params.crossMult);
        }
      }
      if (m.params.rowFillMult) {
        let filled = 0;
        for (let c2 = 0; c2 < N; c2++) if (board[m.r][c2]) filled++;
        if (filled >= N) {
          m.rowFilled = true;
          for (const a of m.affected) a.value = Math.round(a.value * m.params.rowFillMult);
          m.note = `+${m.params.add}，橫列補滿再 ×${m.params.rowFillMult}`;
        } else {
          m.note = `+${m.params.add}（橫列 ${filled}/${N}，補滿再 ×${m.params.rowFillMult}）`;
        }
      }
      if (!m.note) m.note = `+${m.params.add}${m.params.crossAdd ? `（十字再 +${m.params.crossAdd}）` : ""}${m.params.crossMult ? `（交點 ×${m.params.crossMult}）` : ""}`;
    }
    if (m.params.healFlat && m.affected.length) {
      heal += m.params.healFlat;
      m.note = (m.note ? m.note + "，" : "") + `回復 ${m.params.healFlat} HP`;
    }
  }
  if (opts.warp && opts.warpAdd) numbers.forEach(n => { n.value = Math.round(n.value + opts.warpAdd); });
  return heal;
}

// Sum the Rage bonuses for each number card before walking the multiplier phase.
function _groupBerserkEffects(mechs) {
  const layers = new Map();
  for (const m of mechs) {
    if (m.key !== "berserk" || m.phase !== "mult") continue;
    for (const card of new Set(m.affected)) {
      let layer = layers.get(card);
      if (!layer) layers.set(card, layer = { count: 0, bonus: 0, applied: false });
      layer.count++;
      layer.bonus += m.mult - 1;
    }
  }
  return layers;
}

function _applyBerserkEffect(m, layers) {
  const factors = new Set();
  for (const card of m.affected) {
    const layer = layers.get(card);
    // An overlap earns +1× once, not +1× for every source.
    const factor = layer.count > 1 ? Math.min(12, 2 + layer.bonus) : m.mult;
    if (!layer.applied) {
      card.value = Math.round(card.value * factor);
      layer.applied = true;
    }
    factors.add("×" + factor);
  }
  m.note = factors.size ? "狂暴 " + [...factors].join("／") + "（重疊加算，上限 ×12）" : "狂暴：無作用目標";
}

function _applyMultPhase(mechs, tempCards, chill) {
  let shield = 0;
  const berserkLayers = mechs.filter(m => m.key === "berserk").length >= 2
    ? _groupBerserkEffects(mechs)
    : null;
  // Backlash requires multiple Berserk sources on the same number card.
  const berserkStacked = berserkLayers !== null && [...berserkLayers.values()].some(layer => layer.count >= 2);
  for (const m of mechs) {
    if (m.phase !== "mult") continue;
    if (m.key === "berserk" && berserkLayers) {
      _applyBerserkEffect(m, berserkLayers);
      continue;
    }
    if (m.params.parity) {
      const allOdd = m.affected.length > 0 && m.affected.every(n => n.value % 2 === 1);
      const allEven = m.affected.length > 0 && m.affected.every(n => n.value % 2 === 0);
      m.mult = (allOdd || allEven) ? m.params.mult : m.params.fallback;
      m.note = allOdd ? "全奇數" : allEven ? "全偶數" : "奇偶混雜";
    } else if (m.params.loneOnly) {
      if (m.affected.length === 1) {
        m.mult = m.params.mult;
        m.note = "單核觸發";
      } else if (m.affected.length === 2) {
        m.mult = m.params.duoMult || 2;
        m.note = `雙核妥協 ×${m.mult}`;
      } else {
        m.mult = 1;
        m.note = `周圍 ${m.affected.length} 張，無效`;
      }

    } else {
      m.note = `×${m.mult}`;
    }
    if (m.params.evenize) {
      for (const a of m.affected) if (a.value % 2 === 1) a.value += 1;
      m.note = `歸正為偶數 ×${m.mult}`;
    }
    for (const a of m.affected) a.value = Math.round(a.value * m.mult);
    if (m.params.shieldEqual) {
      const got = Math.round(m.affected.reduce((s, n) => s + n.value, 0));
      shield += got;
      m.note = `×${m.mult}，獲得 ${got} 護盾`;
    }
    if (m.params.shieldRate) {
      const got = Math.round(m.affected.reduce((s, n) => s + n.value, 0) * m.params.shieldRate);
      if (got > 0) {
        shield += got;
        m.note = (m.note ? m.note + "，" : "") + `獲得 ${got} 護盾`;
      }
    }
    if (m.params.cloneLowest && m.affected.length) {
      const low = m.affected.reduce((best, a) => (a.value < best.value ? a : best), m.affected[0]);
      tempCards.push({ type: "number", min: low.value, max: low.value, value: low.value, level: 0, temp: true });
      m.note += `，複製最低點臨時卡 ${low.value}`;
    }
    _applyChillEffect(m, chill);
  }
  return { shield, berserkStacked };
}

function _applySpecialPhase(board, numbers, mechs, chill) {
  const N = board.length;
  const mechCount = mechs.length;
  let shield = 0, heal = 0, soulStealMax = 0;
  const devour = [];
  for (const m of mechs) {
    if (m.phase !== "special") continue;
    if (m.params.setToMax) {
      const top = Math.round(m.affected.reduce((best, a) => Math.max(best, a.value), 0) + (m.params.plus || 0));
      for (const a of m.affected) a.value = top;
      m.note = `周圍全部變為 ${top}`;
    }
    if (m.params.syncSides) {
      const cols = m.cells.map(p => p.c).sort((a, b) => a - b);
      const left = numbers.find(n => n.r === m.r && n.c === cols[0] - 1);
      const right = numbers.find(n => n.r === m.r && n.c === cols[cols.length - 1] + 1);
      if (left && right) {
        const sum = Math.round(left.value + right.value) + (m.params.plus || 0);
        for (const a of m.affected) a.value = sum;
        left.value = sum;
        right.value = sum;
        m.note = `左右合併 ${sum} → 周圍同步`;
      } else {
        m.note = "左右缺數字卡";
      }
    }
    if (m.params.flat) {
      if (m.params.firstMech) {
        if (mechs.some(x => x !== m)) {
          m.bonus += m.params.flat;
          m.note = `機制卡共鳴 → +${m.params.flat}`;
        } else {
          m.note = "本回合沒有其他機制卡，未點燃";
        }
      } else {
        m.bonus += m.params.flat;
        m.note = m.note || `直接 +${m.params.flat}`;
      }
    }
    if (m.params.plusPerMech) {
      const add = m.params.plusPerMech * mechCount;
      m.bonus += add;
      m.note = `${m.note || ""}（場上 ${mechCount} 張機制卡 +${add}）`;
    }
    if (m.params.perCard) {
      m.bonus += m.params.perCard * m.affected.length;
      m.note = `周圍 ${m.affected.length} 張，額外 +${m.params.perCard * m.affected.length}`;
    }
    if (m.params.colPer) {
      const col = m.cells[0].c;
      let filled = 0;
      for (let r2 = 0; r2 < N; r2++) if (board[r2][col]) filled++;
      const fullMult = m.params.fullMult || 2;
      const add = Math.round(m.affected.length * m.params.colPer * (filled >= N ? fullMult : 1));
      m.bonus += add;
      m.note = `直行 ${m.affected.length} 張數字卡，+${add}${filled >= N ? `（直行已滿 ×${fullMult}）` : ""}`;
    }
    if (m.params.shieldRate) {
      const sum = m.affected.reduce((s, n) => s + n.value, 0);
      const got = Math.round(sum * m.params.shieldRate);
      shield += got;
      m.note = `數字總和 ${sum} → 護盾 ${got}`;
    }
    if (m.params.healRate) {
      const sum = m.affected.reduce((s, n) => s + n.value, 0);
      const got = Math.round(sum * m.params.healRate);
      if (got > 0) { heal += got; m.note = `數字總和 ${sum} → 回復 ${got} HP`; }
      else m.note = "周圍沒有數字卡";
    }
    if (m.params.singleAdd) {
      if (m.affected.length === 1) {
        const a = m.affected[0];
        a.value = Math.round((a.value + m.params.singleAdd) * m.params.singleMult);
        m.note = `單核：+${m.params.singleAdd} 再 ×${m.params.singleMult}`;
      } else {
        m.note = `正十字 ${m.affected.length} 張，無效`;
      }
    }
    if (m.params.devour) {
      const targets = [];
      const cap = m.params.devourMax || Infinity;
      const below = board[m.r + 1] ? board[m.r + 1][m.c] : null;
      if (below && below.type === "number" && Math.round(below.value) <= cap) targets.push({ r: m.r + 1, c: m.c, card: below });
      if (m.params.devourBoth) {
        const above = board[m.r - 1] ? board[m.r - 1][m.c] : null;
        if (above && above.type === "number" && Math.round(above.value) <= cap) targets.push({ r: m.r - 1, c: m.c, card: above });
      }
      for (const t of targets) {
        devour.push({ r: t.r, c: t.c, card: t.card, value: Math.round(t.card.value), double: !!m.params.devourBoth, ownerCard: m.card });
      }
      const basePrefix = m.params.flat > 0 ? `已累積 +${m.params.flat}；` : "";
      m.note = basePrefix + (targets.length
        ? `吞噬 ${targets.length} 張數字卡（${targets.map(t => Math.round(t.card.value)).join("＋")}）`
        : below && below.type === "number" && Math.round(below.value) > cap
          ? `下方的 ${below.value} 點卡太大，吃不下`
          : "沒有可吞噬的數字卡");
    }
    if (m.params.lifestealMax) {
      soulStealMax = Math.max(soulStealMax, m.params.lifestealMax);
      m.note = m.note || "總傷害 25% 轉永久最大生命";
    }
    _applyChillEffect(m, chill);
  }
  // 血魔祭壇為 phase: "mult"，且需在所有吞噬結算完成後才統計 devour.length
  if (devour.length > 0) {
    for (const m of mechs) {
      if (!m.params.healOnDevour) continue;
      const healed = m.params.healOnDevour * devour.length;
      heal += healed;
      m.note = (m.note ? m.note + "，" : "") + `吞噬回復 ${healed} HP`;
    }
  }
  return { shield, heal, soulStealMax, devour };
}

function _computeDetonationWaves(numbers, mechs) {
  const detonations = [];
  const echoed = new Set();
  let front = numbers.filter(n => n.value > 0 &&
    (n.dice === "supernova" || (n.dice === "charge" && n.primed)));
  for (const m of mechs) {
    if (m.params.chainWave && m.affected.length >= 4) {
      front.push({ r: m.r, c: m.c, value: 0, dice: "chain" });
    }
  }
  for (let wave = 1; wave <= 3 && front.length; wave++) {
    const targets = [];
    const next = [];
    for (const src of front) {
      for (const t of numbers) {
        if (t === src || t.value <= 0) continue;
        if (Math.abs(t.r - src.r) > 1 || Math.abs(t.c - src.c) > 1) continue;
        const key = t.r * 100 + t.c;
        if (echoed.has(key)) continue;
        echoed.add(key);
        targets.push({ r: t.r, c: t.c, value: Math.max(1, Math.round(t.value * 0.5)), dice: t.dice || null });
        next.push(t);
      }
    }
    if (targets.length) {
      detonations.push({
        wave,
        sources: front.map(s => ({ r: s.r, c: s.c, value: s.value, dice: s.dice || null })),
        targets,
      });
    }
    front = next;
  }
  const detonationDamage = detonations.reduce(
    (s, d) => s + d.targets.reduce((x, t) => x + t.value, 0), 0);
  return { detonations, detonationDamage };
}

function calculateDamage(board, opts) {
  const o = opts || {};
  const { numbers, chaosLucky } = _collectBoardNumbers(board);
  const mechs = _collectBoardMechs(board, numbers, o.warp);
  const tempCards = [];
  const chill = [];

  const addHeal = _applyAddPhase(board, numbers, mechs, o, tempCards);
  const { shield: multShield, berserkStacked } = _applyMultPhase(mechs, tempCards, chill);
  const { shield: specShield, heal: specHeal, soulStealMax, devour } = _applySpecialPhase(board, numbers, mechs, chill);

  numbers.forEach(n => { n.value = Math.round(n.value); });
  const { detonations, detonationDamage } = _computeDetonationWaves(numbers, mechs);

  const bonus = mechs.reduce((s, m) => s + m.bonus, 0);
  const total = Math.round(numbers.reduce((s, n) => s + n.value, 0) + bonus + detonationDamage);
  return {
    total, bonus, numbers, mechs,
    shield: multShield + specShield,
    devour, chill,
    heal: addHeal + specHeal,
    tempCards, soulStealMax,
    detonations, detonationDamage, berserkStacked, chaosLucky,
  };
}
