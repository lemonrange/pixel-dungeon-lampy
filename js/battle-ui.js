"use strict";

let sideRelicsExpanded = false;
let lastRenderedBattleAlertId = null;

/* ============================================================
 * 【戰鬥介面與預覽（battle-ui.js）】
 *   1. 卡牌、骰子與機制徽章 HTML 建構
 *   2. 棋盤格建構、局部重繪與棋盤拿起／放下雙態
 *   3. 戰前預覽（熔合箭頭、放置預覽、敵方光環、真傷與乘區、可熔合提示）
 *   4. 戰鬥主畫面、戰情側欄、手牌與傷害面板
 *   5. 棋盤與怪物受擊／擊破視覺輔助
 * ============================================================ */

/* ============================================================
 * 1. 卡牌、骰子與機制徽章 HTML 建構
 * ============================================================ */
function diceHintParts(card) {
  const t = cardTrait(card);
  if (!t) return { famClass: "", iconHtml: "" };
  const famClass = t.family ? " fam-" + t.family : "";
  const iconHtml = t.icon ? `<span class="dice-icon">${pxSvg(t.icon)}</span>` : "";
  return { famClass, iconHtml };
}

function numberFaceHtml(card) {
  const face = numberFace(card);
  const shown = formatBoardNumber(face);
  const content = face === "🪞" ? pxInlineIcon("mirror") : shown;
  return fitNumberHtml(content, shown, 26, false, "number-face");
}

function fitNumberHtml(content, measureValue, baseSize, compact, className, onBoard = false) {
  const shown = compact ? formatBoardNumber(measureValue) : String(measureValue);
  const fontSize = onBoard ? fitBoardNumberFontSize(shown, baseSize) : fitNumberFontSize(shown, baseSize) + "px";
  return `<span class="${className}" style="font-size:${fontSize}">${content}</span>`;
}

function fitNumberFontSize(value, baseSize) {
  const shown = String(value);
  const length = Array.from(shown).length;
  return Math.max(8, Math.round(baseSize * Math.min(1, 4 / Math.max(4, length))));
}

function fitBoardNumberFontSize(value, baseSize = 22) {
  const ratio = (fitNumberFontSize(value, baseSize) / 22).toFixed(3);
  return `max(8px, calc(var(--board-number-size, 22px) * ${ratio}))`;
}

function formatBoardNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) < 1000) return String(value);
  const abs = Math.abs(number);
  const unit = abs >= 1000000 ? 1000000 : 1000;
  const suffix = unit === 1000000 ? "M" : "K";
  let scaled = Math.round(number / unit * 10) / 10;
  if (suffix === "K" && Math.abs(scaled) >= 1000) {
    scaled = Math.round(number / 1000000 * 10) / 10;
    return String(scaled) + "M";
  }
  return String(scaled) + suffix;
}

function _vecGlyph(kind) {
  return typeof vecBadgeGlyph === "function" ? vecBadgeGlyph(kind) : "";
}

function chargeTagHtml(card) {
  if (card.type !== "number" || card.dice !== "charge" || card.primed) return "";
  return `<span class="charge-tag">${_vecGlyph("charge")}${Math.min(2, card.chargeRounds || 0)}/2</span>`;
}

function mechBadgeText(card) {
  const lv = card.level || 0;
  const f = (n) => String(Math.round(n * 100) / 100);
  switch (card.mech) {
    case "berserk": return "×" + f(2 + lv);
    case "boost": return "+" + (3 + 2 * lv);
    case "chain": return "+" + (4 + 2 * lv);
    case "peak": return "MAX";
    case "corrode": return "+" + (60 + 20 * lv) + "%";
    case "spring": return "回" + (30 + 10 * lv) + "%";
    case "rowboost": return "列+" + (6 + 3 * lv);
    case "colossus": return "×" + f(3 + 0.5 * lv);
    case "bolt": return "+" + (15 + 5 * lv) + "擊";
    case "sacrifice": return "×" + f(2.5 + 0.25 * lv);
    case "parity": return "×" + f(2.5 + 0.4 * lv);
    case "crosshair": return "十+" + (6 + 3 * lv);
    case "lone_wolf": return "×" + f(4 + 0.5 * lv);
    case "devourer": return card.bonusBase > 0 ? "+" + card.bonusBase : "吞≤10";
    case "overclock": return "×" + f(2.4 + 0.3 * lv);
    case "altar": return "盾" + (60 + 20 * lv) + "%";
    case "railgun": return "+" + (10 + 4 * lv) + "/張";
    case "synergy_bridge": return "合併";
    case "amp_tower": return "全+" + (4 + 2 * lv);
    case "storm_matrix": return "+" + (8 + 2 * lv) + "/張";
    case "perfect_sync": return "同步";
    case "void_rift": return "×" + f(2.5 + 0.25 * lv);
    case "star_cannon": return "+" + (8 + 2 * lv);
    case "titan": return "×" + f(3.5 + 0.5 * lv);
    case "heaven_bolt": return "+" + (25 + 5 * lv);
    case "blood_altar": return "×" + f(3 + 0.25 * lv);
    case "absolute_order": return "×" + f(2.8 + 0.2 * lv);
    case "assassin_star": return "×" + f(3 + 0.5 * lv);
    case "abyss_maw": return card.bonusBase > 0 ? "+" + card.bonusBase : "吞×2";
    case "overclock_core": return "×" + f(2.8 + 0.3 * lv);
    case "holy_bastion": return "盾" + (100 + 10 * lv) + "%";
    case "rail_array": return "+" + (12 + 4 * lv) + "/張";
    case "infinite_loop": return "合併";
    case "perpetual_core": return "+" + (6 + 2 * lv);
    case "golden_idol": return "盾" + (80 + 10 * lv) + "%";
    case "soul_scythe": return card.bonusBase > 0 ? "+" + card.bonusBase : "魂25%";
    case "cornerstone": return "全+" + (5 + 3 * lv);
    case "fullhouse": return "列+" + (3 + lv);
    case "diagonal": return "×" + f(2 + 0.4 * lv);
    case "verdant": return "+" + (4 + 2 * lv);
    case "thorn": return "×" + f(2.2 + 0.2 * lv);
    case "clover": return "+" + (6 + 3 * lv);
    default: return "";
  }
}

function _mechBadgeSpan(t) {
  if (!t) return "";
  if (t.startsWith("盾")) {
    return `<span class="mech-badge sem-shield">${_vecGlyph("shield")}${t.slice(1)}</span>`;
  }
  if (t.startsWith("回")) {
    return `<span class="mech-badge sem-heal">${_vecGlyph("heal")}${t.slice(1)}</span>`;
  }
  return `<span class="mech-badge">${t}</span>`;
}

function mechBadgeHtml(card) {
  return _mechBadgeSpan(mechBadgeText(card));
}

// 棋盤／手牌機制卡：正面保留極簡大圖示與角標，背面 GPU 3D 翻轉顯示數值與名稱
function mechFlipInnerHtml(card, m) {
  const badge = mechBadgeText(card);
  const lvHtml = card.level > 0 ? `<span class="lvl">★${card.level}</span>` : "";
  const miniBadge = _mechBadgeSpan(badge);
  const name = (typeof I18N !== "undefined" && I18N.active && I18N.active()) ? I18N.t(m.name) : m.name;
  const backVal = badge || name;
  const backSub = name + (card.level > 0 ? ` ★${card.level}` : "");
  return `<div class="mech-flipper">` +
    `<div class="mech-face mech-front">${lvHtml}${pxSvg(m.icon)}${miniBadge}</div>` +
    `<div class="mech-face mech-back"><span class="mech-back-val">${backVal}</span><span class="mech-back-sub">${backSub}</span></div>` +
    `</div>`;
}

function cardHtml(card) {
  const lv = card.level ? `<span class="lvl">★${card.level}</span>` : "";
  if (card.type === "number") {
    const hint = diceHintParts(card);
    return `<div class="card number big${hint.famClass}">${numberFaceHtml(card)}${lv}${hint.iconHtml}${chargeTagHtml(card)}</div>`;
  }
  if (card.type === "curse") {
    return `<div class="card curse big">${pxInlineIcon("curse")}${lv}</div>`;
  }
  if (card.type === "mech") {
    const m = MECHANISMS[card.mech];
    const green = typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(card.mech) ? " green" : "";
    return `<div class="card mech big${green}">${pxSvg(m.icon)}${lv}${mechBadgeHtml(card)}<div class="card-name">${cardName(card, { source: true })}</div></div>`;
  }
  const f = FUNC_CARDS[card.func];
  return `<div class="card func big">${pxSvg(f.icon)}${lv}<div class="card-name">${cardName(card, { source: true })}</div></div>`;
}

// 戰鬥外展示印刷區間，而不是還沒擲出的本回合點數。
function cardPreviewHtml(card) {
  if (card.type !== "number") return cardHtml(card);
  const low = card.min ?? card.value ?? "?";
  const high = card.max ?? card.value ?? "?";
  const text = String(low === high ? low : `${low}~${high}`);
  const len = Array.from(text).length;
  const lv = card.level ? `<span class="lvl">★${card.level}</span>` : "";
  const hint = diceHintParts(card);
  const mirror = ["mirror", "omni_mirror", "dimension_mirror"].includes(card.dice);
  const content = mirror ? pxInlineIcon("mirror") : text;
  // 非升級畫面的後備字級（升級畫面由 style.css 的容器自適應 clamp 覆寫）
  const fallbackSize = fitNumberFontSize(text, 26);
  const charge = chargeTagHtml(card);
  const hasCorner = Boolean(lv || hint.iconHtml || charge);   // 有星級／骰圖示／蓄能才預留頂部安全區
  return `<div class="card number big preview-number${hint.famClass}${len >= 4 ? " preview-long" : ""}${hasCorner ? " has-corner" : ""}" data-len="${len}">` +
    `<span class="number-face preview-face" style="font-size:${fallbackSize}px">${content}</span>${lv}${hint.iconHtml}${charge}</div>`;
}

/* ============================================================
 * 2. 棋盤格建構、局部重繪與棋盤拿起／放下雙態
 * ============================================================ */
function isBoardDown() {
  const v = document.getElementById("battle-view");
  return !!(v && v.classList && v.classList.contains("is-gauntlet"));
}

function setBoardLift(lifted) {
  const v = document.getElementById("battle-view");
  if (!v || !v.classList) return;
  if (lifted) { v.classList.remove("is-gauntlet"); v.classList.remove("board-down"); }
  else { v.classList.add("is-gauntlet"); v.classList.add("board-down"); }
  const btn = document.getElementById("lift-btn");
  if (btn) {
    btn.textContent = lifted ? "放下棋盤" : "拿起棋盤";
    if (typeof btn.setAttribute === "function") {
      btn.setAttribute("aria-pressed", lifted ? "false" : "true");
    }
  }
}

function _enemyPawnTipGrid(epPiece, atk, auraHit, epCut, isLethal) {
  const hpNow = epPiece.hp != null ? epPiece.hp : "?";
  const hpMax = epPiece.maxHp != null ? epPiece.maxHp : hpNow;
  const name = epPiece.name || (epPiece.role === "boss" ? "首領棋子" : "敵方棋子");
  const hpText = epCut > 0 && typeof epPiece.hp === "number"
    ? `HP ${epPiece.hp} → ${Math.max(0, epPiece.hp - epCut)} (-${epCut})`
    : `HP ${hpNow} / ${hpMax}`;
  const stateText = isLethal ? "真傷斬殺" : (auraHit ? "受光環增傷" : "穩態（無光環）");
  const stateVec = isLethal ? "flame" : (auraHit ? "warn" : "");
  const stateHl = isLethal ? "hl-gold" : (auraHit ? "hl-red" : "");
  const stateCls = isLethal ? "gold" : (auraHit ? "red" : "");
  return JSON.stringify({
    tone: isLethal ? "is-lethal" : "is-enemy",
    cells: [
      { k: "敵方棋子", v: name, hl: isLethal ? "hl-red" : "hl-purple", cls: isLethal ? "red" : "purple" },
      { k: auraHit ? "光環後攻擊" : "反擊攻擊", v: "ATK " + atk, hl: auraHit ? "hl-red" : "", cls: auraHit ? "red" : "purple" },
      { k: epCut > 0 ? "真傷預扣" : "生命值", v: hpText },
      { k: isLethal ? "預判結果" : "棋子狀態", v: stateText, vec: stateVec, hl: stateHl, cls: stateCls },
    ],
  });
}

function _boardCardFuseProductName(card) {
  if (typeof fieldMergePreviewPairs !== "function" || !battle.board) return null;
  for (const p of fieldMergePreviewPairs()) {
    if (p.a === card || p.b === card) return cardName(p.res.card);
  }
  return null;
}

function _handCardTipSpec(card) {
  if (!card) return "";
  const lv = card.level ? ` ★${card.level}` : "";
  if (card.type === "curse") {
    return JSON.stringify({
      spec: true,
      titleName: "詛咒卡",
      titleMeta: lv,
      badgeVal: "負面",
      lines: [
        { k: "效果", v: "放上棋盤不造成傷害" },
        { k: "回合末", v: "進棄牌堆" },
      ],
    });
  }
  if (card.type === "number") {
    const t = cardTrait(card);
    const lo = card.min ?? card.value ?? "?";
    const hi = card.max ?? card.value ?? "?";
    let lines;
    if (card.dice === "charge") {
      lines = [
        { k: "留手", v: "每回合基礎 +3" },
        { k: "蓄滿 2 回", v: card.primed ? "已過載：打出／自爆 ×3" : "打出／自爆 ×3" },
        { k: "受擊", v: "蓄力 -1 層" },
      ];
    } else if (card.dice === "twin") {
      lines = [
        { k: "放上棋盤", v: "複製 1 張同值卡到手牌" },
        { k: "上限", v: "每回合最多 1 張" },
      ];
    } else if (card.dice === "chaos") {
      lines = [
        { k: "奇數", v: "變 1，下回多抽 1 張" },
        { k: "偶數", v: "數值 ×1.5" },
      ];
    } else if (card.dice === "mirror") {
      lines = [
        { k: "放上棋盤", v: "複製正上方數字卡數值" },
        { k: "無目標", v: "數值為 1" },
      ];
    } else if (t) {
      lines = [{ k: "特性", v: t.desc }];
    } else {
      lines = [{ k: "純數字骰", v: "拖曳或點擊放上棋盤" }];
    }
    return JSON.stringify({
      spec: true,
      titleName: t ? t.name : "數字骰",
      titleMeta: ` ${lo}~${hi}${lv}`,
      badgeKey: "本回",
      badgeVal: String(card.value ?? "-"),
      lines,
    });
  }
  if (card.type === "mech") {
    const m = MECHANISMS[card.mech];
    const lines = [{ k: "效果", v: m ? m.desc : "" }];
    if (m && ((m.w || 1) > 1 || (m.h || 1) > 1)) {
      lines.push({ k: "體積", v: `佔 ${m.w}×${m.h} 格` });
    }
    if (m && m.req && m.req.text) {
      lines.push({ k: "條件", v: m.req.text });
    }
    return JSON.stringify({
      spec: true,
      titleName: m ? m.name : "機制卡",
      titleMeta: lv,
      badgeVal: mechBadgeText(card) || "",
      lines,
    });
  }
  const f = FUNC_CARDS[card.func];
  return JSON.stringify({
    spec: true,
    titleName: f ? f.name : "物品卡",
    titleMeta: lv,
    badgeVal: "消耗品",
    lines: [
      { k: "效果", v: f ? f.desc : "" },
      { k: "機制", v: "打出後移除，不進棄牌堆" },
    ],
  });
}

function _playerCardTipGrid(card, r, c, effByCell) {
  const fuseTarget = _boardCardFuseProductName(card);
  const fuseCell = fuseTarget
    ? { k: "熔合狀態", v: "可合 → " + fuseTarget, vec: "charge", hl: "hl-gold", cls: "gold" }
    : { k: "熔合狀態", v: "未配對" };

  if (card.type === "number") {
    const p = effByCell[r + "," + c];
    const fallbackVal = Number.isFinite(Number(card.min)) ? Number(card.min) : 0;
    const raw = Math.round(Number.isFinite(Number(p ? p.raw : card.value)) ? Number(p ? p.raw : card.value) : fallbackVal);
    const shown = Math.round(Number.isFinite(Number(p ? p.value : card.value)) ? Number(p ? p.value : card.value) : raw);
    const buffed = !!(p && shown !== raw);
    const trait = cardTrait(card);
    const traitText = trait ? trait.name : (buffed ? "受機制加成" : "純數字骰");
    return JSON.stringify({
      tone: "",
      cells: [
        { k: "卡牌", v: cardName(card) },
        { k: "本回合點數", v: buffed ? `${raw} → ${shown}` : String(shown), hl: buffed ? "hl-green" : "", cls: buffed ? "green" : "" },
        { k: "特性／加成", v: traitText },
        fuseCell,
      ],
    });
  }

  if (card.type === "mech") {
    const m = MECHANISMS[card.mech];
    const scope = (typeof mechParams === "function" ? mechParams(card).scope : null) || "around";
    const scopeMap = { around: "周圍 8 格", cross: "正十字 4 格", row: "整橫列", col: "整直行", rowcol: "十字全列行", diag: "斜角", all: "全棋盤" };
    const auraHit = typeof mechAffectsEnemy === "function" && mechAffectsEnemy(card, r, c);
    const rightBottom = auraHit
      ? { k: "敵棋光環", v: "波及敵方棋子", vec: "warn", hl: "hl-red", cls: "red" }
      : fuseCell;
    return JSON.stringify({
      tone: "",
      cells: [
        { k: "機制卡", v: cardName(card) },
        { k: "效果", v: mechBadgeText(card) || (m ? m.name : "機制"), cls: "red" },
        { k: "作用範圍", v: scopeMap[scope] || "周圍 8 格" },
        rightBottom,
      ],
    });
  }

  if (card.type === "func") {
    const f = FUNC_CARDS[card.func];
    return JSON.stringify({
      tone: "",
      cells: [
        { k: "物品卡", v: cardName(card) },
        { k: "效果", v: f ? f.name : "一次性道具", cls: "purple" },
        { k: "使用時機", v: "確認攻擊後消耗" },
        fuseCell,
      ],
    });
  }

  return JSON.stringify({
    tone: "is-enemy",
    cells: [
      { k: "狀態卡", v: "詛咒卡", hl: "hl-purple", cls: "purple" },
      { k: "本回合點數", v: "0" },
      { k: "效果", v: "佔位、無傷害" },
      { k: "狀態", v: "回合結束進棄牌" },
    ],
  });
}

function _populateEnemyPawnCell(cell, epPiece, r, c) {
  cell.className += " enemy-pawn";
  const isLethal = !!(truePreviewCache && truePreviewCache.lethalPieces &&
      !battle.animating && battle.phase !== "SETTLING" &&
      truePreviewCache.lethalPieces.indexOf(epPiece) >= 0);
  if (isLethal) {
    cell.className += " true-lethal";
  }
  const eff = (typeof enemyEffectiveAttack === "function") ? enemyEffectiveAttack(epPiece) : epPiece.attack;
  const playerAura = (typeof enemyAuraList === "function") ? enemyAuraList(epPiece) : [];
  const auraHit = playerAura.length > 0 && eff != null && epPiece.attack != null && eff !== epPiece.attack;
  if (auraHit) cell.className += " aura-hit";
  const atk = auraHit
    ? `${formatBoardNumber(epPiece.attack)}→${formatBoardNumber(eff)}`
    : (epPiece.attack != null ? formatBoardNumber(epPiece.attack) : "?");

  if (cell.style && cell.style.setProperty) {
    cell.style.setProperty("--r", r);
    cell.style.setProperty("--c", c);
    const alive = (typeof aliveEnemyPieces === "function") ? aliveEnemyPieces().slice() : [];
    alive.sort((a, b) => (a.c - b.c) || (a.r - b.r));
    const enemyIndex = Math.max(0, alive.indexOf(epPiece));
    _setEnemyWingPlacement(cell, c, enemyIndex, alive.length);
  }

  const epCut = (truePreviewCache && truePreviewCache.splashEach > 0 &&
    !battle.animating && battle.phase !== "SETTLING")
    ? Math.min(epPiece.hp || 0, truePreviewCache.splashEach) : 0;
  const epCutText = epCut > 0
    ? ` ／ 預計真傷 -${epCut} → 剩 ${Math.max(0, (epPiece.hp || 0) - epCut)}`
    : "";
  cell.innerHTML = (typeof enemyPieceInnerHtml === "function")
    ? enemyPieceInnerHtml(epPiece, { trueCut: epCut })
    : `<span class="ep-fig">${pxSvg(epPiece.icon || "monster")}<span class="enemy-atk">${atk}</span></span>`;
  cell.setAttribute("data-desc",
    ((typeof enemyPieceDesc === "function")
      ? enemyPieceDesc(epPiece)
      : `敵方棋子：攻擊力 ${atk}${auraHit ? "（受範圍機制卡光環波及）" : ""}／血量 ${epPiece.hp != null ? epPiece.hp : "?"}（打倒全部棋子獲勝）`) + epCutText);
  cell.setAttribute("data-tip-grid", _enemyPawnTipGrid(epPiece, atk, auraHit, epCut, isLethal));
}

function _setEnemyWingPlacement(cell, c, index, count = 1) {
  if (!cell || !cell.classList || !cell.style || !cell.style.setProperty) return;
  const total = Math.max(1, count);
  const slot = Math.min(total - 1, Math.max(0, Number(index) || 0));
  const offset = 2 - c + (slot - (total - 1) / 2) * (5 / total);
  cell.classList.add(total === 1 ? "ep-wing-left" : "ep-stage-row");
  if (total > 1) cell.classList.add("ep-spread");
  cell.style.setProperty("--ep-dx",
    `calc(${offset} * (100% + 6px + var(--battle-board-gap)))`);
  cell.style.setProperty("--ep-mobile-center-dx",
    `calc((2 - ${c}) * (100% + 6px + var(--battle-board-gap)))`);
}

function _populatePlayerCell(cell, card, r, c, isAnchor, cellHint, effByCell, displayMode) {
  let liveDesc = "";
  if (cell.style) cell.style.fontSize = "";
  if (isAnchor) {
    if (card.type === "number") {
      const p = effByCell[r + "," + c];
      const fallbackVal = Number.isFinite(Number(card.min)) ? Number(card.min) : 0;
      const rawCandidate = p ? p.raw : card.value;
      const shownCandidate = p ? p.value : card.value;
      const raw = Math.round(Number.isFinite(Number(rawCandidate)) ? Number(rawCandidate) : fallbackVal);
      const shown = Math.round(Number.isFinite(Number(shownCandidate)) ? Number(shownCandidate) : raw);
      if (p && shown !== raw) {
        cell.classList.add("buffed");
        if (displayMode === "arrow") {
          const arrowValue = formatBoardNumber(raw) + "→" + formatBoardNumber(shown);
          cell.innerHTML = cellHint.iconHtml + `<span class="val-arrow">${fitNumberHtml(arrowValue, arrowValue, 15, false, "val-arrow-text", true)}</span>`;
        } else if (displayMode === "plain") {
          cell.style.fontSize = fitBoardNumberFontSize(formatBoardNumber(shown));
          if (cellHint.iconHtml) cell.innerHTML = cellHint.iconHtml + formatBoardNumber(shown);
          else cell.textContent = formatBoardNumber(shown);
        } else {
          cell.innerHTML = cellHint.iconHtml + `<span class="val-eff">${fitNumberHtml(formatBoardNumber(shown), shown, 22, true, "board-number", true)}</span><span class="val-raw">${fitNumberHtml(formatBoardNumber(raw), raw, 9, true, "board-number", true)}</span>`;
        }
        liveDesc = ` ／ 本回合實際 ${shown}`;
      } else {
        cell.style.fontSize = fitBoardNumberFontSize(formatBoardNumber(shown));
        if (cellHint.iconHtml) cell.innerHTML = cellHint.iconHtml + formatBoardNumber(shown);
        else cell.textContent = formatBoardNumber(shown);
      }
    } else if (card.type === "curse") {
      cell.classList.add("curse-cell");
      cell.innerHTML = pxInlineIcon("curse");
    } else {
      cell.innerHTML = (card.type === "mech"
        ? mechFlipInnerHtml(card, MECHANISMS[card.mech])
        : pxSvg(FUNC_CARDS[card.func].icon));
      if (card.type === "mech" && typeof mechAffectsEnemy === "function" &&
          mechAffectsEnemy(card, r, c)) {
        cell.classList.add("aura-danger");
      }
    }
    if (card.level > 0 && card.type !== "curse" && card.type !== "mech") {
      const lvEl = document.createElement("span");
      lvEl.className = "lvl";
      lvEl.textContent = "★" + card.level;
      cell.appendChild(lvEl);
    }
  } else {
    cell.classList.add("multi-body");
  }
  cell.setAttribute("data-desc", cardDesc(card) + liveDesc);
  cell.setAttribute("data-tip-grid", _playerCardTipGrid(card, r, c, effByCell));
}

function buildBoardCell(r, c, effByCell, displayMode) {
  const cell = document.createElement("div");
  const card = battle.board[r][c];
  const shape = card ? cardShape(card) : null;
  const isMulti = !!shape && (shape.w > 1 || shape.h > 1);
  const isAnchor = !card ? false : !isMulti || (card.anchor && card.anchor.r === r && card.anchor.c === c);
  const cellHint = (card && card.type === "number") ? diceHintParts(card) : { famClass: "", iconHtml: "" };
  cell.className = "cell" + (card ? " filled" : "") + (isMulti ? " multi" : "") +
    (card && card.type === "mech" ? " mech" : "") +
    (card && card.type === "func" ? " func" : "") +
    (card && card.type === "mech" && typeof GREEN_MECHS !== "undefined" && GREEN_MECHS.includes(card.mech) ? " green" : "") +
    cellHint.famClass;

  if (card && fuseReadyCache && fuseReadyCache.has(r + "," + c)) {
    cell.classList.add("fuse-ready");
    if (fuseAnchorCache && fuseAnchorCache.has(r + "," + c)) cell.classList.add("fuse-anchor");
  }
  if (!card && battle.selectedHandIndex >= 0) cell.classList.add("targetable");
  if (!card && battle.frozenCells && battle.frozenCells.has(r + "," + c)) {
    cell.classList.add("frozen");
    cell.innerHTML = pxSvg("ui_ice_crystal");
    cell.setAttribute("data-desc", "被冰霜法師凍結：本回合不能放卡");
  }

  const epPiece = (!card && typeof enemyAt === "function") ? enemyAt(r, c) : null;
  if (epPiece) {
    _populateEnemyPawnCell(cell, epPiece, r, c);
    return cell;
  }
  if (card && card.owner === "enemy") {
    cell.className += " enemy-pawn";
    const atk = card.value != null ? formatBoardNumber(card.value) : "?";
    if (cell.style && cell.style.setProperty) {
      cell.style.setProperty("--r", r);
      cell.style.setProperty("--c", c);
      _setEnemyWingPlacement(cell, c, c < 2 ? 0 : 1);
    }
    cell.innerHTML = `<span class="ep-fig">${pxSvg(card.icon || "monster")}<span class="enemy-atk">${atk}</span></span>`;
    cell.setAttribute("data-desc",
      `${card.name || "敵方棋子"}：攻擊力 ${atk}（受機制卡無差別光環波及時數值會變）`);
    cell.setAttribute("data-tip-grid", _enemyPawnTipGrid(card, atk, false, 0, false));
    return cell;
  }
  if (card) _populatePlayerCell(cell, card, r, c, isAnchor, cellHint, effByCell, displayMode);

  setupPointerDrag(cell, card ? { from: "board", r, c } : null, card,
    () => { if (battle.board[r][c]) removeFromCell(r, c); else placeOnCell(r, c); });
  cell.addEventListener("mouseenter", (e) => {
    if (battle.animating || battle.gameOver || battle.phase === "SETTLING") return;
    if (battle.selectedHandIndex < 0 || battle.board[r][c]) return;
    const sel = battle.hand[battle.selectedHandIndex];
    if (!sel) return;
    showFieldFusePreview(sel, r, c, e.clientX, e.clientY);
    showEnemyAuraPreview(sel, r, c);
  });
  cell.addEventListener("mouseleave", () => { hideFieldFusePreview(); hideEnemyAuraPreview(); });
  return cell;
}

function renderBoardCellsAt(cells) {
  const list = [];
  if (Array.isArray(cells)) list.push(...cells);
  else if (cells && cells.forEach) cells.forEach(v => list.push(v));
  if (!list.length) return;
  const boardEl = document.getElementById("board");
  if (!boardEl) return;
  const displayMode = (typeof OPTIONS !== "undefined" ? OPTIONS.display : "buffed");
  const preview = displayMode === "off" ? null : previewDamage();
  const effByCell = {};
  if (preview) preview.numbers.forEach(n => { effByCell[n.r + "," + n.c] = n; });
  refreshFuseReadyCells();
  const seen = new Set();
  for (const item of list) {
    const key = (typeof item === "string") ? item : item.r + "," + item.c;
    if (seen.has(key)) continue;
    seen.add(key);
    const parts = key.split(",");
    const r = Number(parts[0]), c = Number(parts[1]);
    if (!(r >= 0 && r < CONFIG.gridSize && c >= 0 && c < CONFIG.gridSize)) continue;
    const idx = r * CONFIG.gridSize + c;
    if (idx >= boardEl.children.length) continue;
    const fresh = buildBoardCell(r, c, effByCell, displayMode);
    const old = boardEl.children[idx];
    if (old && old.classList && typeof old.classList.contains === "function") {
      ["glow", "pop", "bounce", "merge-pulse"].forEach(cls => {
        if (old.classList.contains(cls)) fresh.classList.add(cls);
      });
    }
    if (Array.isArray(boardEl.children)) {
      boardEl.children[idx] = fresh;
    } else {
      boardEl.removeChild(old);
      if (boardEl.children.length === idx) boardEl.appendChild(fresh);
      else boardEl.insertBefore(fresh, boardEl.children[idx]);
    }
  }
  refreshFuseArrows();
}

function refreshTargetableCells() {
  const boardEl = document.getElementById("board");
  if (!boardEl || !boardEl.children) return;
  const picked = battle.selectedHandIndex >= 0;
  for (let r = 0; r < CONFIG.gridSize; r++) {
    for (let c = 0; c < CONFIG.gridSize; c++) {
      const el = boardEl.children[r * CONFIG.gridSize + c];
      if (!el || !el.classList) continue;
      if (!battle.board[r][c] && picked) el.classList.add("targetable");
      else el.classList.remove("targetable");
    }
  }
}

/* ============================================================
 * 3. 戰前預覽（熔合箭頭、放置預覽、敵方光環、真傷與乘區、可熔合提示）
 * ============================================================ */
let fuseReadyCache = new Set();
let fuseAnchorCache = new Set();
let fuseArrowEls = [];
let enemyWarnCells = [];
let fieldFusePreviewEl = null;
let fieldFuseCells = [];
let fieldFusePreviewKey = "";
let fusionHintsRaf = 0;
let battlePaintRaf = 0;
let truePreviewCache = null;
let handElByIndex = {};
let fuseHintGlowEls = [];
let fuseHintPinEls = [];
const FUSE_HINT_MAX = 12;

function refreshFuseReadyCells() {
  fuseReadyCache = (typeof fuseReadyCells === "function") ? fuseReadyCells() : new Set();
  fuseAnchorCache = new Set();
  if (!fuseReadyCache.size || typeof fieldMergePreviewPairs !== "function" ||
      typeof footprintOf !== "function" || !battle.board) return;
  for (const p of fieldMergePreviewPairs()) {
    footprintOf(battle.board, p.a).forEach(cl => fuseAnchorCache.add(cl.r + "," + cl.c));
  }
}

function clearFuseArrows() {
  fuseArrowEls.forEach(el => { if (el && el.remove) el.remove(); });
  fuseArrowEls = [];
}

function refreshFuseArrows() {
  clearFuseArrows();
  if (!battle.board || battle.fieldMergeUsed || battle.animating ||
      battle.gameOver || battle.phase === "SETTLING") return;
  if (typeof fieldMergePreviewPairs !== "function") return;
  const boardEl = document.getElementById("board");
  const stage = document.getElementById("board-stage") || (boardEl && boardEl.parentNode);
  if (!stage || !stage.appendChild) return;
  const N = CONFIG.gridSize;
  for (const p of fieldMergePreviewPairs()) {
    const el = document.createElement("div");
    el.className = "fuse-arrow";
    const dir = p.dr === 1 ? "⬆" : "⬅";
    el.innerHTML = `<span class="fa-dir">${dir}</span>`;
    el.style.left = ((p.c + p.c2 + 1) / 2 / N * 100) + "%";
    el.style.top = ((p.r + p.r2 + 1) / 2 / N * 100) + "%";
    stage.appendChild(el);
    fuseArrowEls.push(el);
  }
}

function hideEnemyAuraPreview() {
  enemyWarnCells.forEach(({ el, prevHtml }) => {
    if (!el) return;
    if (el.classList) el.classList.remove("enemy-warning");
    el.innerHTML = prevHtml;
  });
  enemyWarnCells = [];
}

function showEnemyAuraPreview(card, r, c, opts) {
  hideEnemyAuraPreview();
  if (!card || !battle.board || card.type !== "mech") return 0;
  if (battle.animating || battle.gameOver || battle.phase === "SETTLING") return 0;
  const boardEl = document.getElementById("board");
  if (!boardEl || !boardEl.children) return 0;
  const N = CONFIG.gridSize;
  const useCore = (typeof aliveEnemyPieces === "function" && typeof enemyEffectiveAttack === "function");
  const extra = { card, r, c };
  const valueAt = (opts && typeof opts.enemyValueAt === "function") ? opts.enemyValueAt : null;
  let warned = 0;

  const handle = (piece, rr, cc) => {
    const el = boardEl.children[rr * N + cc];
    if (!el) return;
    const prevHtml = el.innerHTML;
    if (el.classList) el.classList.add("enemy-warning");
    let next = valueAt ? valueAt(rr, cc) : null;
    if (next == null && useCore) next = enemyEffectiveAttack(piece, extra);
    if (next != null) {
      const cur = piece.attack != null ? piece.attack : piece.value;
      el.innerHTML = (typeof enemyPieceInnerHtml === "function")
        ? enemyPieceInnerHtml(piece, { warnAtk: String(next), warnFrom: String(cur) })
        : `${pxSvg(piece.icon || "monster")}<span class="enemy-atk warn">${formatBoardNumber(next)}</span>`;
    }
    enemyWarnCells.push({ el, prevHtml });
    warned++;
  };

  if (useCore) {
    for (const p of aliveEnemyPieces()) {
      const affected = (typeof enemyAuraList === "function")
        ? enemyAuraList(p, extra).some(m => m.card === card)
        : false;
      if (affected) handle(p, p.r, p.c);
    }
    return warned;
  }

  const scope = (mechParams(card).scope) || "around";
  const cells = shapeCells(card, r, c);
  for (let rr = 0; rr < N; rr++) {
    for (let cc = 0; cc < N; cc++) {
      const cd = battle.board[rr][cc];
      if (!cd || cd.owner !== "enemy") continue;
      const hit = cells.some(p => {
        if (scope === "row") return p.r === rr;
        if (scope === "col") return p.c === cc;
        if (scope === "rowcol") return p.r === rr || p.c === cc;
        if (scope === "cross") return Math.abs(p.r - rr) + Math.abs(p.c - cc) === 1;
        if (scope === "diag") return Math.abs(p.r - rr) === Math.abs(p.c - cc);
        if (scope === "all") return true;
        return Math.abs(p.r - rr) <= 1 && Math.abs(p.c - cc) <= 1;
      });
      if (hit) handle(cd, rr, cc);
    }
  }
  return warned;
}

function hideFieldFusePreview() {
  fieldFusePreviewKey = "";
  if (fieldFusePreviewEl && fieldFusePreviewEl.remove) fieldFusePreviewEl.remove();
  fieldFusePreviewEl = null;
  for (let i = 0; i < fieldFuseCells.length; i++) {
    const el = fieldFuseCells[i];
    if (el && el.classList) el.classList.remove("preview-fuse");
  }
  fieldFuseCells = [];
}

function positionFieldFusePreview(x, y) {
  const panel = fieldFusePreviewEl;
  if (!panel || !panel.style) return;
  const px = (typeof x === "number") ? x : 0;
  const py = (typeof y === "number") ? y : 0;
  const vw = (typeof window !== "undefined" && window.innerWidth) || 1280;
  const vh = (typeof window !== "undefined" && window.innerHeight) || 900;
  const left = (px + 22 + 300 > vw ? Math.max(8, px - 320) : px + 22);
  const top = Math.max(8, Math.min(py - 24, vh - 150));
  if (panel.style.left !== undefined) { panel.style.left = "0px"; panel.style.top = "0px"; }
  panel.style.transform = "translate3d(" + left + "px, " + top + "px, 0)";
}

function showFieldFusePreview(card, r, c, x, y, base) {
  if (battle.animating || battle.gameOver) { hideFieldFusePreview(); return; }
  const info = previewFieldFusionAt(card, r, c, base);
  if (!info) { hideFieldFusePreview(); return; }
  const key = r + "," + c + "|" + cardDesc(info.a) + "→" + cardDesc(info.res.card);
  if (fieldFusePreviewEl && fieldFusePreviewKey === key) {
    positionFieldFusePreview(x, y);
    return;
  }
  hideFieldFusePreview();
  const boardEl = document.getElementById("board");
  (info.partnerCells || []).forEach(p => {
    const el = boardEl && boardEl.children && boardEl.children[p.r * CONFIG.gridSize + p.c];
    if (el && el.classList) { el.classList.add("preview-fuse"); fieldFuseCells.push(el); }
  });
  const panel = document.createElement("div");
  panel.id = "field-fuse-preview";
  panel.className = "merge-preview field-fuse-preview";
  const title = document.createElement("p");
  title.className = "mp-title";
  title.innerHTML = `${pxInlineIcon("ui_alembic")} 戰地熔合預覽（確認攻擊時自動合成）`;
  panel.appendChild(title);
  const row = document.createElement("div");
  row.className = "mp-row";
  const mkSlot = (cd, tag) => {
    const slot = document.createElement("div");
    slot.className = "mp-slot";
    const tagEl = document.createElement("div");
    tagEl.className = "mp-tag";
    tagEl.textContent = tag;
    slot.appendChild(tagEl);
    const box = document.createElement("div");
    box.innerHTML = cardHtml(cd);
    slot.appendChild(box);
    return slot;
  };
  row.appendChild(mkSlot(info.a, "材料"));
  const plus = document.createElement("div");
  plus.className = "mp-op";
  plus.textContent = "＋";
  row.appendChild(plus);
  row.appendChild(mkSlot(info.b, "材料"));
  const arrow = document.createElement("div");
  arrow.className = "mp-op";
  arrow.textContent = "→";
  row.appendChild(arrow);
  const out = document.createElement("div");
  out.className = "mp-out";
  out.innerHTML = cardHtml(info.res.card);
  row.appendChild(out);
  panel.appendChild(row);
  const note = document.createElement("p");
  note.className = "mp-note";
  note.textContent = "兩張材料會永久消失（盤面上每組相鄰配方都會自動合成）" +
    (info.res.cost ? "，代價" + mergeCostText(info.res.cost) : "") + "。";
  panel.appendChild(note);
  document.body.appendChild(panel);
  if (typeof I18N !== "undefined" && typeof I18N.apply === "function") I18N.apply(panel);
  fieldFusePreviewEl = panel;
  fieldFusePreviewKey = key;
  positionFieldFusePreview(x, y);
}

function previewDamage() {
  const res = calculateDamage(battle.board, {
    warp: battle.warpActive,
    warpAdd: battle.warpAdd || 0,
  });
  const mult = Math.max(battle.roundPierceMult > 1 ? battle.roundPierceMult : 1,
    typeof boardItemPierceMult === "function" ? boardItemPierceMult() : 1);
  const pierce = mult > 1;
  const exposed = battle.roundExpose === true ||
    (typeof boardItemHas === "function" && boardItemHas("expose"));
  const reduction = (hasMonsterTrait("gargoyle") && !pierce) ? 3 : 0;
  const numbers = res.numbers.map(n => ({
    r: n.r,
    c: n.c,
    raw: n.raw,
    value: Math.max(1, Math.round(n.value) - reduction),
  }));
  const base = numbers.reduce((s, n) => s + n.value, 0) + (res.bonus || 0);
  const pierceBonus = pierce && base > 0 ? Math.max(1, Math.round(base * (mult - 1))) : 0;
  const afterPierce = base + pierceBonus;
  const vulnerable = (exposed && afterPierce > 0) ? Math.max(1, Math.round(afterPierce * 0.3)) : 0;
  const itemBonus = pierceBonus + vulnerable;
  return { numbers, base, itemBonus, total: base + itemBonus, shield: res.shield };
}

function computeTruePreview() {
  return (typeof fusionTruePreview === "function") ? fusionTruePreview() : null;
}

function boardFuncCard(funcName) {
  if (!battle.board) return null;
  for (const row of battle.board) {
    for (const card of row) {
      if (card && card.type === "func" && card.func === funcName) return card;
    }
  }
  return null;
}

function activeMultZones() {
  const out = [];
  if (!battle || battle.gameOver) return out;
  let fusion = battle.fusionMult || 1;
  if (typeof fusionTruePreview === "function") {
    const tp = fusionTruePreview();
    if (tp && tp.groups > 0) {
      const pred = Math.round((1 + 0.2 * tp.groups) * 100) / 100;
      if (pred > fusion) fusion = pred;
    }
  }
  if (fusion > 1) out.push({ label: "共鳴", val: "×" + fusion });
  let pierce = battle.roundPierceMult || 1;
  if (!(pierce > 1)) {
    const pc = boardFuncCard("pierce");
    if (pc) pierce = Math.round((1.5 + 0.2 * (pc.level || 0)) * 10) / 10;
  }
  if (pierce > 1) out.push({ label: "狙擊", val: "×" + pierce });
  if (battle.roundExpose || boardFuncCard("expose")) out.push({ label: "破防", val: "+30%" });
  const act = (typeof run !== "undefined" && run) ? run.act : null;
  if (act != null && act <= (CONFIG.desperActLow || 15)) {
    out.push({ label: "不屈", val: act <= 8 ? "×2" : "×1.5" });
  }
  return out;
}

function paintMultZone() {
  const bar = document.getElementById("mult-zone-bar");
  if (!bar || !bar.classList) return;
  const T = (text) => typeof I18N !== "undefined" && I18N ? I18N.t(text) : text;
  bar.classList.remove("hidden");
  const chips = document.getElementById("mult-zone-chips");
  const list = document.getElementById("mult-zone-chip-list");
  if (!chips || !list) return;
  const zones = activeMultZones();
  const markup = zones.length
    ? zones.map(z => `<span class="mult-chip is-on">${T(z.label)} <b>${z.val}</b></span>`).join("")
    : `<span class="mult-chip">${T("無乘區")}</span>`;
  if (list.innerHTML !== markup) list.innerHTML = markup;
  // 常駐展開：不再有開關狀態，明細永遠完整呈現
  chips.classList.remove("collapsed");
  chips.classList.add("expanded");
  chips.removeAttribute("inert");
  chips.setAttribute("aria-hidden", "false");
}

function paintPreBattleZones() {
  const tp = computeTruePreview();
  truePreviewCache = tp;
  const bar = document.getElementById("monster-hp-true");
  const maxHp = Math.max(1, battle.monsterMaxHp || 0);
  const curHp = Math.min(maxHp, Math.max(0, battle.monsterHp || 0));
  const roundTrue = (tp && tp.total) || 0;
  const cut = roundTrue > 0 ? Math.min(curHp, roundTrue) : 0;
  if (bar && bar.classList) {
    if (!roundTrue || curHp <= 0) {
      bar.classList.add("hidden");
      bar.classList.remove("is-full");
    } else {
      bar.classList.remove("hidden");
      const round1 = (v) => Math.round(v * 10) / 10;
      const remainPct = round1(Math.max(0, Math.min(100, ((curHp - cut) / maxHp) * 100)));
      const fillPct = round1(Math.max(0, Math.min(100, (cut / maxHp) * 100)));
      bar.style.left = remainPct + "%";
      bar.style.width = fillPct + "%";
      if (cut >= curHp) bar.classList.add("is-full");
      else bar.classList.remove("is-full");
    }
  }
  const tag = document.getElementById("monster-hp-true-tag");
  if (tag && tag.classList) {
    if (!roundTrue || curHp <= 0) {
      tag.classList.add("hidden");
      tag.innerHTML = "";
    } else {
      tag.classList.remove("hidden");
      tag.textContent = `-${cut}`;
      tag.setAttribute("title", `回合真傷 ${roundTrue}／打掉後剩 ${Math.max(0, curHp - cut)}`);
    }
  }
  const strip = document.getElementById("splash-breakdown");
  if (strip && strip.classList) {
    if (!tp || tp.splashEach <= 0 || tp.groups <= 0) {
      strip.classList.add("hidden");
      strip.innerHTML = "";
    } else {
      strip.classList.remove("hidden");
      strip.innerHTML =
        `<span class="sb-row">真傷濺射 <b>${tp.groups}</b> 組</span>` +
        `<span class="sb-row">每敵棋 <b class="sb-true">${tp.splashEach}</b></span>` +
        `<span class="sb-row sb-base">基礎 ${tp.base} ＋ 成長/連動 +${tp.bonus}${tp.relicBonus > 0 ? ` ＋ 聖物 +${tp.relicBonus}` : ""}</span>`;
    }
  }
  paintMultZone();
}

function scheduleFusionHints() {
  if (typeof __test !== "undefined" || typeof requestAnimationFrame !== "function") {
    paintBattlePreviews();
    return;
  }
  if (fusionHintsRaf) return;
  fusionHintsRaf = requestAnimationFrame(() => {
    fusionHintsRaf = 0;
    paintBattlePreviews();
  });
}

function cancelScheduledFusionHints() {
  if (!fusionHintsRaf) return;
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(fusionHintsRaf);
  fusionHintsRaf = 0;
}

function scheduleBattlePaint() {
  if (typeof __test !== "undefined" || typeof requestAnimationFrame !== "function") {
    paintBattlePreviews();
    updateBattleBars();
    return;
  }
  if (battlePaintRaf) return;
  battlePaintRaf = requestAnimationFrame(() => {
    battlePaintRaf = 0;
    paintBattlePreviews();
    updateBattleBars();
  });
}

function paintBattlePreviews() {
  renderFusionHints();
  paintPreBattleZones();
}

function fuseHintAffordable(cost) {
  if (!cost) return true;
  if (cost.gold && run.gold < cost.gold) return false;
  if (cost.act && run.act <= cost.act) return false;
  return true;
}

function fuseHintLackText(cost) {
  if (!cost) return "";
  const noGold = cost.gold && run.gold < cost.gold;
  const noAct = cost.act && run.act <= cost.act;
  if (noGold && noAct) return "金幣／行動值不足";
  if (noGold) return "金幣不足";
  if (noAct) return "行動值不足";
  return "";
}

function fusionHintEntries() {
  const out = [];
  if (!battle.board) return out;
  const N = CONFIG.gridSize;
  const pool = (battle.hand || []).map((h, idx) => ({ card: h, ref: { src: "hand", index: idx } }));
  const byObj = new Set();
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const cd = battle.board[r][c];
      if (!cd || byObj.has(cd)) continue;
      byObj.add(cd);
      const an = (cd.anchor && cd.anchor.r >= 0 && cd.anchor.c >= 0) ? cd.anchor : { r, c };
      pool.push({ card: cd, ref: { src: "board", r: an.r, c: an.c }, cells: shapeCells(cd, an.r, an.c) });
    }
  }
  const seen = new Map();
  const add = (x, y, res, auto) => {
    const sig = cardName(res.card) + "＜" + cardName(x.card) + "＋" + cardName(y.card);
    const entry = {
      a: x.card, aRef: x.ref, b: y.card, bRef: y.ref,
      product: res.card,
      cost: res.cost || null,
      kind: res.kind,
      affordable: fuseHintAffordable(res.cost),
      auto: !!auto,
    };
    const prev = seen.get(sig);
    if (prev) {
      if (auto && !prev.auto) {
        out.splice(out.indexOf(prev), 1, entry);
        seen.set(sig, entry);
      }
      return;
    }
    seen.set(sig, entry);
    out.push(entry);
  };
  const crossAdj = (p, q) =>
    (p.r === q.r && Math.abs(p.c - q.c) === 1) || (p.c === q.c && Math.abs(p.r - q.r) === 1);
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const x = pool[i], y = pool[j];
      if (!x.card || !y.card || x.card === y.card) continue;
      if (x.card.owner === "enemy" || y.card.owner === "enemy") continue;
      const isAuto = x.ref.src === "board" && y.ref.src === "board" && x.cells && y.cells &&
        x.cells.some(px => y.cells.some(py => crossAdj(px, py)));
      const fwd = findMerge(x.card, y.card);
      if (fwd.ok && (fwd.kind === "recipe" || fwd.kind === "upgrade")) add(x, y, fwd, isAuto);
      const bwd = findMerge(y.card, x.card);
      if (bwd.ok && (bwd.kind === "recipe" || bwd.kind === "upgrade") &&
          (!fwd.ok || fwd.kind === "generic" || cardName(bwd.card) !== cardName(fwd.card))) {
        add(y, x, bwd, isAuto);
      }
    }
  }
  return out.sort((p, q) => (q.auto ? 1 : 0) - (p.auto ? 1 : 0));
}

function fuseHintChipHtml(card) {
  const cls = card.type === "mech" ? "mech"
    : card.type === "func" ? "func"
      : card.type === "curse" ? "curse" : "num";
  return `<span class="fh-chip ${cls}">${cardName(card)}</span>`;
}

function fuseLandingPlan(entries) {
  const N = CONFIG.gridSize;
  const grid = [];
  for (let r = 0; r < N; r++) {
    const row = [];
    for (let c = 0; c < N; c++) row.push(battle.board[r][c] || null);
    grid.push(row);
  }
  const anchorOf = (card, ref) =>
    (card && card.anchor && card.anchor.r >= 0 && card.anchor.c >= 0) ? card.anchor
      : (ref && ref.src === "board" ? { r: ref.r, c: ref.c } : null);
  const autos = entries.map((e, i) => ({ e, i })).filter(x => x.e.auto)
    .sort((x, y) => ((y.e.kind === "recipe") ? 1 : 0) - ((x.e.kind === "recipe") ? 1 : 0));
  const landings = entries.map(() => null);
  for (const item of autos) {
    const e = item.e;
    const anA = anchorOf(e.a, e.aRef);
    const anB = anchorOf(e.b, e.bRef);
    const cellsA = anA ? shapeCells(e.a, anA.r, anA.c) : [];
    const cellsB = anB ? shapeCells(e.b, anB.r, anB.c) : [];
    const free = (r, c) => {
      if (!(r >= 0 && c >= 0 && r < N && c < N)) return false;
      const cd = grid[r][c];
      return !cd || cd === e.a || cd === e.b;
    };
    const fit = (r, c) => {
      const cells = shapeCells(e.product, r, c);
      return cells.every(p => free(p.r, p.c)) ? cells : null;
    };
    let cells = null;
    let anchor = anA || anB;
    if (anchor) cells = fit(anchor.r, anchor.c);
    if (!cells) {
      outer: for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const tryCells = fit(r, c);
          if (tryCells) { cells = tryCells; anchor = { r, c }; break outer; }
        }
      }
    }
    if (cells) {
      cellsA.concat(cellsB).forEach(p => { if (grid[p.r]) grid[p.r][p.c] = null; });
      cells.forEach(p => { if (grid[p.r]) grid[p.r][p.c] = e.product; });
      landings[item.i] = { r: anchor.r, c: anchor.c, cells };
    }
  }
  return landings;
}

function fuseHintCostHtml(cost) {
  if (!cost) return "";
  const parts = [];
  if (cost.gold) parts.push(cost.gold + "G");
  if (cost.act) parts.push(cost.act + " AP");
  return parts.length ? `<span class="fh-cost">${parts.join(" ")}</span>` : "";
}

const fuseHintReticles = new Map();
let fuseHintLeaveFrame = 0;

function cancelFuseHintLeave() {
  if (fuseHintLeaveFrame) cancelAnimationFrame(fuseHintLeaveFrame);
  fuseHintLeaveFrame = 0;
}

function clearFuseHintBoardGlow() {
  fuseHintGlowEls.forEach(el => {
    if (el && el.classList) el.classList.remove("fuse-hint-glow", "fuse-land-glow");
  });
  fuseHintGlowEls = [];
  fuseHintPinEls.forEach(pin => { if (pin && typeof pin.remove === "function") pin.remove(); });
  fuseHintPinEls = [];
}

function syncFuseHintReticles(matches, animate) {
  const motion = animate && (typeof feedbackMotionOff !== "function" || !feedbackMotionOff()) &&
    (typeof matchMedia !== "function" || !matchMedia("(prefers-reduced-motion: reduce)").matches);
  for (const [card, layer] of fuseHintReticles) {
    const matched = matches.has(card);
    const exiting = layer.classList.contains("reticle-exiting");
    if (matched && !exiting) {
      if (!motion) layer.classList.remove("reticle-entering");
      continue;
    }
    card.classList.remove("fusion-mat-highlight");
    if (!motion || matched) {
      layer.remove();
      fuseHintReticles.delete(card);
    } else if (!exiting) {
      const finish = event => {
        if (event.animationName !== "reticleExpandOut" || fuseHintReticles.get(card) !== layer) return;
        layer.remove();
        fuseHintReticles.delete(card);
      };
      layer.addEventListener("animationend", finish);
      layer.addEventListener("animationcancel", finish);
      layer.className = "reticle-corners reticle-exiting";
    }
  }
  for (const card of matches) {
    if (fuseHintReticles.has(card)) continue;
    const layer = document.createElement("span");
    layer.className = motion ? "reticle-corners reticle-entering" : "reticle-corners";
    layer.setAttribute("aria-hidden", "true");
    card.classList.add("fusion-mat-highlight");
    card.appendChild(layer);
    fuseHintReticles.set(card, layer);
  }
}

function clearFuseHintGlow(animate = false) {
  cancelFuseHintLeave();
  clearFuseHintBoardGlow();
  syncFuseHintReticles(new Set(), animate);
}

function highlightFuseHint(entry) {
  cancelFuseHintLeave();
  clearFuseHintBoardGlow();
  const matches = new Set();
  [entry.aRef, entry.bRef].forEach(ref => {
    if (!ref) return;
    const el = ref.src === "board" ? cellEl(ref.r, ref.c) : handElByIndex[ref.index];
    if (!el || !el.classList) return;
    if (ref.src === "board") {
      el.classList.add("fuse-hint-glow");
      fuseHintGlowEls.push(el);
    } else {
      matches.add(el);
    }
  });
  syncFuseHintReticles(matches, true);
  if (!entry.auto || !entry.landing) return;
  const land = entry.landing;
  const el = cellEl(land.r, land.c);
  if (!el) return;
  const onMaterial = [entry.aRef, entry.bRef].some(ref =>
    ref && ref.src === "board" && ref.r === land.r && ref.c === land.c);
  if (!onMaterial && el.classList) {
    el.classList.add("fuse-land-glow");
    fuseHintGlowEls.push(el);
  }
  if (el.appendChild) {
    const pin = document.createElement("span");
    pin.className = "fuse-land-pin";
    pin.innerHTML = pxInlineIcon("ui_fuse_pin");
    el.appendChild(pin);
    fuseHintPinEls.push(pin);
  }
}

function renderFusionHints() {
  const list = document.getElementById("fusion-hint-list");
  const empty = document.getElementById("fusion-hint-empty");
  if (!list) return;
  clearFuseHintGlow();
  refreshFuseArrows();
  const entries = (battle.phase === "SETTLING" || battle.gameOver) ? [] : fusionHintEntries();
  list.innerHTML = "";
  const shown = entries.slice(0, FUSE_HINT_MAX);
  const landings = fuseLandingPlan(shown);
  shown.forEach((entry, idx) => {
    entry.landing = landings[idx];
    const row = document.createElement("div");
    row.className = "fh-row" + (entry.auto ? " auto" : "") +
      (entry.affordable === false ? " unaffordable" : "");
    if (entry.auto) row.classList.add("auto");
    if (entry.affordable === false) row.classList.add("unaffordable");
    const fromHand = entry.aRef.src === "hand" || entry.bRef.src === "hand";
    const fusionPlus = typeof I18N !== "undefined" && I18N && I18N.active() ? "+" : "＋";
    const landingHtml = entry.auto
      ? (entry.landing
        ? `<span class="fh-land">${pxInlineIcon("ui_fuse_pin")} 第${entry.landing.r + 1}列第${entry.landing.c + 1}行</span>`
        : `<span class="fh-land">${pxInlineIcon("ui_fuse_pin")} 放不下→手牌</span>`)
      : "";
    row.innerHTML =
      fuseHintChipHtml(entry.a) +
      `<span class="fh-arrow">${fusionPlus}</span>` +
      fuseHintChipHtml(entry.b) +
      `<span class="fh-arrow">→</span>` +
      `<span class="fh-out">${cardName(entry.product)}</span>` +
      landingHtml +
      fuseHintCostHtml(entry.cost) +
      (entry.affordable === false ? `<span class="fh-lack">${fuseHintLackText(entry.cost)}</span>` : "") +
      (fromHand ? `<span class="fh-hand-tag">${pxInlineIcon("ui_hand_plus")} 手牌</span>` : "");
    row.addEventListener("mouseenter", () => highlightFuseHint(entry));
    row.addEventListener("mouseleave", () => {
      clearFuseHintBoardGlow();
      cancelFuseHintLeave();
      fuseHintLeaveFrame = requestAnimationFrame(() => clearFuseHintGlow(true));
    });
    row.addEventListener("click", () => {
      const wasActive = !!(row.classList && row.classList.contains("active"));
      const kids = list.children || [];
      for (let i = 0; i < kids.length; i++) {
        if (kids[i] && kids[i].classList) kids[i].classList.remove("active");
      }
      if (wasActive) { clearFuseHintGlow(true); return; }
      if (row.classList) row.classList.add("active");
      highlightFuseHint(entry);
    });
    list.appendChild(row);
  });
  if (empty) empty.classList.toggle("hidden", entries.length > 0);
}

/* ============================================================
 * 4. 戰鬥主畫面、戰情側欄、手牌與傷害面板
 * ============================================================ */
const MONSTER_TRAIT_CARD_COPY = {
  slime: ["無特殊機制", "按一般流程安排輸出與格擋。", ""],
  frost: ["每回合凍結 1 格", "凍結格不能放牌；為熔合或連鎖預留備用落點。", "frost"],
  curse: ["每回合塞入 1 張詛咒卡", "詛咒會佔用手牌且不造成傷害；優先安排主力牌。", "curse"],
  gargoyle: ["全卡傷害 -3（最低 1）", "優先用高點數與倍率加成，少依賴低點數骰子。", "nerf"],
  warden: ["每回合最多放 3 張牌", "優先打出高收益的牌或可以組成連鎖的組合。", "warden"],
  swarm: ["攻擊分成 3 段", "格擋只擋一段；其餘攻擊用護盾吸收。", "swarm"],
  poison: ["每回合 3 點毒傷", "毒傷無視格擋與護盾，宜速戰或保留行動值。", "poison"],
  void: ["每回合隨機減半 1 張骰子牌", "預留第二張輸出牌，別把傷害全押在一張骰子。", "void"],
};

function renderMonsterTraitBoard(preview) {
  const boards = {
    nerf: [["4", "number"], ["1", "nerf"], ["5", "number"], ["2", "nerf"]],
    frost: [["4", "number"], ["", "frost"], ["", ""], ["5", "number"]],
    poison: [["", "poison-mist"], ["-3", "poison-damage"], ["", ""], ["", "poison-mist"]],
    void: [["6", "number"], ['<span class="trait-void-full">6</span><span class="trait-void-half">3</span>', "void"], ["", ""], ["", ""]],
    warden: [["4", "warden-filled"], ["5", "warden-filled"], ["6", "warden-filled"], ["×", "warden-blocked"]],
    swarm: [["", "swarm"], ["", "swarm"], ["", "swarm"], ["", ""]],
  };
  const tiles = preview === "curse"
    ? [["6", "number"], [pxSvg("curse"), "curse"], ["", ""], ["", ""]]
    : boards[preview] || [["4", "number"], ["", ""], ["", ""], ["5", "number"]];
  return tiles.map(([content, state]) => '<span class="trait-mini-cell' +
    (state ? ' trait-mini-' + state : '') + '">' + content + '</span>').join("");
}

function updateMonsterTraitHint(el) {
  const title = document.querySelector("#side-trait-card .side-title");
  if (!title) return;
  let hint = title.querySelector(".trait-tap-hint");
  if (!hint) {
    hint = document.createElement("span");
    hint.className = "trait-tap-hint";
    title.appendChild(hint);
  }
  const hasTips = !!(el && el.querySelector(".trait-board-row button.trait-row-head"));
  hint.hidden = !hasTips;
  hint.textContent = hasTips && el.querySelector(".trait-board-row.expanded")
    ? "[點擊卡片收合對策]"
    : "[點擊卡片展開對策]";
  if (typeof I18N !== "undefined" && I18N.apply) I18N.apply(hint);
}

function renderMonsterTrait(el, types) {
  el.classList.toggle("trait-motion-off", typeof feedbackMotionOff === "function" && feedbackMotionOff());
  updateMonsterTraitHint(el);
  const signature = [run.cycle, run.layer, ...types].join("/");
  const current = el._monsterTraitLayout;
  if (current && current.run === run && current.battle === battle && current.signature === signature) return;

  const content = document.createDocumentFragment();
  types.forEach((type, index) => {
    const [rule, advice, preview] = MONSTER_TRAIT_CARD_COPY[type] || [MONSTER_TYPES[type].desc, "", ""];
    const row = document.createElement("span");
    row.className = "trait-board-row";
    const head = document.createElement(advice ? "button" : "span");
    head.className = "trait-row-head";
    head.innerHTML = '<span class="trait-mini-board" aria-hidden="true">' + renderMonsterTraitBoard(preview) +
      '</span><span class="trait-head-line"></span>';
    head.lastElementChild.textContent = rule;
    row.appendChild(head);
    if (advice) {
      const tip = document.createElement("span");
      tip.className = "trait-tip-line";
      tip.id = "monster-trait-tip-" + index;
      tip.textContent = advice;
      tip.hidden = true;
      const caret = document.createElement("span");
      caret.className = "trait-caret";
      caret.setAttribute("aria-hidden", "true");
      caret.textContent = "▶";
      head.appendChild(caret);
      head.type = "button";
      head.setAttribute("aria-expanded", "false");
      head.setAttribute("aria-controls", tip.id);
      row.appendChild(tip);
      row.onclick = () => {
        const expanded = row.classList.toggle("expanded");
        head.setAttribute("aria-expanded", String(expanded));
        caret.textContent = expanded ? "▼" : "▶";
        tip.hidden = !expanded;
        updateMonsterTraitHint(el);
      };
    }
    content.appendChild(row);
  });
  el.replaceChildren(content);
  el._monsterTraitLayout = { run, battle, signature };
  if (typeof I18N !== "undefined" && I18N.apply) I18N.apply(el);
}

function renderMonsterInfo() {
  if (battle.monsterHp > 0 && monsterHudDeath) clearMonsterDeathMarks();
  const def = MONSTER_TYPES[battle.monsterType];
  if (!def) return;
  const types = [battle.monsterType];
  const seen = new Set([def.trait]);
  const extra = battle.monsterExtraTrait;
  for (const entry of Array.isArray(extra) ? extra : [extra]) {
    for (const part of String(entry || "").split(/[／/]/)) {
      const key = part.trim();
      if (!key || seen.has(key)) continue;
      const type = Object.keys(MONSTER_TYPES).find(k => MONSTER_TYPES[k].trait === key);
      if (!type) continue;
      seen.add(key);
      types.push(type);
    }
  }
  const shown = types.map(type => MONSTER_TYPES[type]);
  const nameEl = document.getElementById("monster-name");
  if (nameEl) {
    const shownName = shown.map(d => d.name).join(" × ");
    const shownDesc = shown.map(d => d.desc).join("／");
    nameEl.textContent = shownName;
    nameEl.setAttribute("data-desc", shownDesc);
  }
  const av = document.getElementById("monster-avatar");
  if (av) av.innerHTML = pxSvg(def.icon);
  const traitEl = document.getElementById("monster-trait");
  if (traitEl) renderMonsterTrait(traitEl, types);
}

function _relicDisplayState(id, relic, ctx) {
  const { numberCards, mechCards, deckSize, maxAct, T } = ctx;
  const pending = (status, formula, active) => ({ status, formula, active: !!active });
  switch (id) {
    case "adrenaline":
      return pending(battle.relicAdrenalineUsed ? "本回合已觸發" : "待受擊",
        "受擊後抽 1 張牌；每回合限 1 次", battle.relicAdrenalineUsed);
    case "vampire_clock":
      return pending("傷害後回復 10%", "每次造成傷害後，回復總傷害的 10% 行動值", false);
    case "crucible":
      return pending("常駐 +8G", "每次融合成功獲得 8 金幣", true);
    case "supercoil":
      return pending("目前 +" + (mechCards * 2), "每張場上機制卡，結算傷害 +2", mechCards > 0);
    case "fuse":
      return pending("常駐免疫", "抵銷過載冷卻；受影響數字牌不減半", true);
    case "ice_hammer": {
      const frozen = (battle.frozenCells && battle.frozenCells.size) || 0;
      return pending(frozen ? "可清除 " + frozen + " 格" : "待凍結",
        "回合開始時清除所有凍結格", frozen > 0);
    }
    case "compass":
      return pending(run.pendingForge ? "強化已備妥" :
        (run.layer === 0 && !run.compassUsed ? "首勝待觸發" : "首勝已過"),
      "首場戰鬥勝利時，額外獲得 1 張自選強化卡", !!run.pendingForge);
    case "tongs":
      return pending("常駐 +2", "每次戰地熔合的真傷濺射額外 +2", true);
    case "scope":
      return pending(battle.roundPierceMult > 1 ? "已觸發 ×1.5" :
        (numberCards === 1 ? "可觸發 ×1.5" : "需 1 張數字牌"),
      "當回合只打 1 張數字牌時，傷害 ×1.5", battle.roundPierceMult > 1 || numberCards === 1);
    case "beads":
      return pending(deckSize <= 10 ? "生效 ×1.25" : "未達標 " + deckSize + " 張",
        "牌庫 ≤ 10 張時，所有傷害 ×1.25", deckSize <= 10);
    case "shard": {
      const active = run.act <= maxAct * 0.5;
      return pending(active ? "生效 ×1.5" :
        "未達標 " + Math.floor(run.act / maxAct * 100) + "%",
      "行動值 ≤ 50% 時，傷害 ×1.5；勝利不回血", active);
    }
    case "crucible_twin":
      return pending(battle.crucibleUsed ? "本回合已複製" : "待首張數字牌",
        "每回合首張數字牌複製 1 張同點卡到手牌", battle.crucibleUsed);
    case "bulwark": {
      const reflect = battle.roundBlock && battle.shield > 0 ? Math.floor(battle.shield / 2) : 0;
      return pending(reflect > 0 ? "反彈 +" + reflect : "待格擋",
        "回合格擋時保留 50% 剩餘護盾並反彈等量傷害", reflect > 0);
    }
    case "hourglass": {
      if (!run.playLimit) return pending("未配置", "單回合放滿上限張牌時，額外判定融合", false);
      const remaining = Math.max(0, (run.playLimit || 0) - (battle.placedThisRound || 0));
      const ready = !!run.playLimit && remaining === 0 && !battle.hourglassUsed;
      return pending(battle.hourglassUsed ? "本回合已觸發" :
        (ready ? "達標待觸發" : "還差 " + remaining + " 張"),
      "單回合放滿 " + (run.playLimit || 0) + " 張牌時，額外判定融合", ready || battle.hourglassUsed);
    }
    case "scale": {
      const perHit = Math.min(6, Math.floor((run.gold || 0) / 50));
      return pending("目前 +" + perHit + "／擊",
        "每持有 50G，每擊 +1 基礎點數（上限 +6）", perHit > 0);
    }
    case "cube":
      return pending("常駐 ±2／+4", "回合開始手牌隨機 ±2；熔合真傷額外 +4", true);
    default:
      return pending("常駐", T(relic.desc || ""), true);
  }
}

function renderBattleSide() {
  const relicEl = document.getElementById("side-relic-body");
  if (!relicEl) return;
  const T = (s) => (typeof I18N !== "undefined" && I18N ? I18N.t(s) : s);
  const colon = typeof I18N !== "undefined" && I18N && I18N.active() ? ": " : "：";
  const board = (battle.board || []).flat().filter(Boolean);
  const ctx = {
    numberCards: board.filter(c => c.type === "number").length,
    mechCards: board.filter(c => c.type === "mech").length,
    deckSize: (run.deck || []).length,
    maxAct: run.maxAct || CONFIG.playerMaxAct || 50,
    T,
  };
  const rows = [];
  for (const id of (run.relics || [])) {
    const r = (typeof RELICS !== "undefined") ? (RELICS[id] || (typeof STARTER_RELICS !== "undefined" ? STARTER_RELICS[id] : null)) : null;
    if (!r) continue;
    const state = _relicDisplayState(id, r, ctx);
    rows.push(`<div class="relic-row" title="${T(r.name)}${colon}${T(r.desc)}">` +
      `<div class="relic-top"><span class="relic-name-wrap"><span class="relic-icon px-inline-icon" aria-hidden="true">${getRelicIconSvg(id)}</span><span>${T(r.name)}</span></span>` +
      `<span class="state-pill${state.active ? " active" : ""}">${T(state.status)}</span></div>` +
      `<div class="sub-formula">${T(state.formula)}</div></div>`);
  }
  const passiveRows = [];
  for (const g of (typeof PASSIVE_GOODS !== "undefined" ? PASSIVE_GOODS : [])) {
    const n = (run.passives && run.passives[g.key]) || 0;
    if (n <= 0) continue;
    const status = g.key === "hand" ? "常駐 +" + n + " 張"
      : (g.key === "recover" ? "常駐 +" + (n * 3) : "開局 +" + (n * 5));
    const formula = g.key === "hand" ? "每回合多抽 1 張 ×" + n
      : (g.key === "recover" ? "每次戰勝後恢復 +3 行動值 ×" + n
        : "每場戰鬥開場護盾 +5 ×" + n);
    passiveRows.push(`<div class="relic-row" title="${T(g.desc)}">` +
      `<div class="relic-top"><span class="relic-name-wrap"><span class="relic-icon">${g.icon}</span>${T(g.name)} ×${n}</span>` +
      `<span class="state-pill active">${T(status)}</span></div>` +
      `<div class="sub-formula">${T(formula)}</div></div>`);
  }
  const all = rows.concat(passiveRows);
  const alert = typeof getLampBattleAlert === "function" ? getLampBattleAlert() : null;
  const animateLethalAlert = !!alert && alert.id === "lethal-attack" &&
    lastRenderedBattleAlertId !== "lethal-attack";
  lastRenderedBattleAlertId = alert ? alert.id : null;
  const alertMarkup = typeof lampBattleAlertMarkup === "function"
    ? lampBattleAlertMarkup(alert, animateLethalAlert) : "";
  const relicRows = all.length
    ? all.join("")
    : `<p class="relic-row relic-none">${T("尚無聖物（精英／BOSS 掉落；商店可購永久強化）")}</p>`;
  // Keep the list and toggle nodes alive between battle redraws. Replacing the
  // whole body here can remove the button between pointerdown and click, making
  // an occasional user click disappear during a redraw.
  let alertEl = relicEl.querySelector && relicEl.querySelector(".lamp-battle-alert");
  const prevAlertMarkup = relicEl.dataset ? relicEl.dataset.lastAlertMarkup : undefined;
  if (prevAlertMarkup !== alertMarkup) {
    if (relicEl.dataset) relicEl.dataset.lastAlertMarkup = alertMarkup;
    if (alertMarkup) {
      const holder = document.createElement("div");
      holder.innerHTML = alertMarkup;
      const nextAlert = holder.firstElementChild;
      if (nextAlert) {
        if (alertEl) alertEl.replaceWith(nextAlert);
        else relicEl.insertBefore(nextAlert, relicEl.firstChild);
      }
    } else if (alertEl) {
      alertEl.remove();
    }
  }

  let list = relicEl.querySelector && relicEl.querySelector(".side-relic-list");
  if (!list) {
    list = document.createElement("div");
    list.className = "side-relic-list";
    list.id = "side-relic-list";
    relicEl.appendChild(list);
  }
  const prevRelicMarkup = list.dataset ? list.dataset.lastMarkup : undefined;
  if (prevRelicMarkup !== relicRows) {
    list.innerHTML = relicRows;
    if (list.dataset) list.dataset.lastMarkup = relicRows;
  }
  list.classList.toggle("expanded", sideRelicsExpanded);
  list.classList.toggle("collapsed", !sideRelicsExpanded);

  let toggle = relicEl.querySelector && relicEl.querySelector(".side-relic-toggle");
  if (all.length > 1) {
    if (!toggle) {
      toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "side-relic-toggle";
      toggle.id = "side-relic-toggle";
      toggle.setAttribute("aria-controls", "side-relic-list");
      toggle.onclick = (event) => {
        if (event && event.preventDefault) event.preventDefault();
        if (event && event.stopPropagation) event.stopPropagation();
        sideRelicsExpanded = !sideRelicsExpanded;
        const currentList = relicEl.querySelector(".side-relic-list");
        const currentToggle = relicEl.querySelector(".side-relic-toggle");
        if (currentList) {
          currentList.classList.toggle("expanded", sideRelicsExpanded);
          currentList.classList.toggle("collapsed", !sideRelicsExpanded);
        }
        if (currentToggle) {
          const translate = (s) => (typeof I18N !== "undefined" && I18N ? I18N.t(s) : s);
          const remaining = Number(currentToggle.dataset.remaining || 0);
          currentToggle.setAttribute("aria-expanded", sideRelicsExpanded ? "true" : "false");
          currentToggle.textContent = translate(sideRelicsExpanded
            ? "▲ 收起聖物"
            : `▼ 展開剩餘聖物（${remaining}）`);
        }
      };
    }
    toggle.dataset.remaining = String(all.length - 1);
    toggle.setAttribute("aria-expanded", sideRelicsExpanded ? "true" : "false");
    toggle.textContent = T(sideRelicsExpanded
      ? "▲ 收起聖物"
      : `▼ 展開剩餘聖物（${all.length - 1}）`);
    if (toggle.parentNode !== relicEl) relicEl.appendChild(toggle);
  } else if (toggle) {
    toggle.remove();
  }
}

function _renderHandCards() {
  const blueRow = document.getElementById("hand-blue");
  const redRow = document.getElementById("hand-red");
  if (blueRow) blueRow.innerHTML = "";
  if (redRow) redRow.innerHTML = "";
  handElByIndex = {};
  const totalSlots = Math.max(10, Math.ceil(battle.hand.length / 5) * 5);
  battle.hand.forEach((card, i) => {
    const div = document.createElement("div");
    div.className = "hand-slot";
    const lv = card.level ? `<span class="lvl">★${card.level}</span>` : "";
    if (card.type === "number") {
      const hint = diceHintParts(card);
      div.innerHTML = `<div class="card number ${i === battle.selectedHandIndex ? "selected" : ""} ${card.primed ? "primed" : ""}${hint.famClass}" data-desc="${cardDesc(card)}${card.primed ? " ／ 過載：打出或自動引爆時 ×3" : ""}">${numberFaceHtml(card)}${lv}${hint.iconHtml}${chargeTagHtml(card)}${card.primed ? `<span class="primed-tag">${_vecGlyph("charge")}×3</span>` : ""}</div>`;
    } else if (card.type === "curse") {
      div.innerHTML = `<div class="card curse ${i === battle.selectedHandIndex ? "selected" : ""}" data-desc="${cardDesc(card)}">${pxInlineIcon("curse")}${lv}</div>`;
    } else if (card.type === "mech") {
      const m = MECHANISMS[card.mech];
      div.innerHTML = `<div class="card mech ${card.mech && GREEN_MECHS && GREEN_MECHS.includes(card.mech) ? "green" : ""} ${i === battle.selectedHandIndex ? "selected" : ""}" data-desc="${cardDesc(card)}">${mechFlipInnerHtml(card, m)}</div>`;
    } else {
      const f = FUNC_CARDS[card.func];
      div.innerHTML = `<div class="card func ${i === battle.selectedHandIndex ? "selected" : ""}" data-desc="${cardDesc(card)}">${pxSvg(f.icon)}${lv}<div class="card-name">${f.name}</div></div>`;
    }
    const el = div.firstChild;
    if (el && el.setAttribute) el.setAttribute("data-tip-grid", _handCardTipSpec(card));
    if (el && el.classList && typeof tutorialAllowHandCard === "function" && !tutorialAllowHandCard(card)) {
      el.classList.add("tut-locked");
    }
    handElByIndex[i] = el;
    if (battle.pendingDeal) {
      el.classList.add("deal");
      el.style.animationDelay = (i * 60) + "ms";
    }
    setupPointerDrag(el, { from: "hand", index: i }, card, () => selectHandCard(i));
    const row = card.type === "number" ? blueRow : redRow;
    if (row) row.appendChild(div);
  });
  const slotHost = redRow || document.getElementById("hand");
  for (let i = battle.hand.length; slotHost && i < totalSlots; i++) {
    const slot = document.createElement("div");
    slot.className = "empty-slot";
    slot.setAttribute("aria-hidden", "true");
    slotHost.appendChild(slot);
  }
  battle.pendingDeal = false;
  if (typeof updateHudDeck === "function") updateHudDeck();
}

function renderBattle(opts) {
  refreshOpeningMulligan();
  const o = opts || {};
  hideFieldFusePreview();
  if (!battle.animating && battle.phase !== "SETTLING" && isBoardDown()) setBoardLift(true);
  renderMonsterInfo();
  const displayMode = (typeof OPTIONS !== "undefined" ? OPTIONS.display : "buffed");
  const boardEl = document.getElementById("board");
  if (o.handOnly) {
    refreshTargetableCells();
  } else {
    truePreviewCache = computeTruePreview();
    const preview = displayMode === "off" ? null : previewDamage();
    const effByCell = {};
    if (preview) preview.numbers.forEach(n => { effByCell[n.r + "," + n.c] = n; });
    refreshFuseReadyCells();
    const canFragment = typeof document !== "undefined" && document &&
      typeof document.createDocumentFragment === "function";
    const frag = canFragment ? document.createDocumentFragment() : null;
    if (boardEl) {
      boardEl.innerHTML = "";
      for (let r = 0; r < CONFIG.gridSize; r++) {
        for (let c = 0; c < CONFIG.gridSize; c++) {
          const cellEl = buildBoardCell(r, c, effByCell, displayMode);
          if (frag) frag.appendChild(cellEl);
          else boardEl.appendChild(cellEl);
        }
      }
      if (frag) boardEl.appendChild(frag);
      refreshFuseArrows();
    }
  }
  _renderHandCards();
  renderBattleSide();
  if (o.deferHints) {
    scheduleBattlePaint();
  } else {
    cancelScheduledFusionHints();
    paintBattlePreviews();
    updateBattleBars();
  }
}

function setBattleView(view, opts) {
  const next = "play";
  const changed = battle.view !== next;
  battle.view = next;
  const host = document.getElementById("battle-view");
  if (host && host.classList) {
    host.classList.remove("view-stage");
    host.classList.add("view-play");
  }
  if (changed) {
    if (!(opts && opts.silent) && typeof sfx !== "undefined") sfx.play("pickup");
    if (typeof tutorial !== "undefined" && tutorial.active) refreshGuide();
  }
  if (!battle.animating) clearBattleFx();
  if (!battle.animating) renderFusionHints();
  renderDamagePanel();
}

function renderDamagePanel() {
  const total = document.getElementById("damage-total");
  const note = document.getElementById("damage-note");
  if (total) total.textContent = String(battle.damageShown || 0);
  if (note) {
    note.textContent = battle.damageNote || (battle.damageShown ? "本回合累計" : "等待攻擊");
  }
}

function addDamageShown(amount, noteText) {
  battle.damageShown = Math.round((battle.damageShown || 0) + (amount || 0));
  if (noteText) battle.damageNote = noteText;
  renderDamagePanel();
  const total = document.getElementById("damage-total");
  if (!total || !total.classList) return;
  total.classList.remove("bump");
  // 快速結算：只更新數字，不播 bump（低動效模式）
  const quick = typeof OPTIONS !== "undefined" && OPTIONS.settlement === "quick";
  if (typeof total.animate === "function" && !quick) {
    if (total._bumpAnim) total._bumpAnim.cancel();   // 可取消的 transform 動畫：不再 void offsetWidth 強制重排
    total._bumpAnim = total.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.22)", color: "#d6253d", offset: 0.45 }, { transform: "scale(1)" }],
      { duration: 220, easing: "ease-out" }
    );
  } else if (!quick) {
    void total.offsetWidth;   // 舊瀏覽器後備：維持原 .bump class 行為
    total.classList.add("bump");
  }
}

function resetDamageShown(noteText) {
  battle.damageShown = 0;
  battle.damageNote = noteText || "等待攻擊";
  renderDamagePanel();
}

/* ============================================================
 * 5. 棋盤與怪物受擊／擊破視覺輔助
 * ============================================================ */
let boardKillFxTimers = [];
let boardKillFxLayers = [];
let boardKillFxGeneration = 0;
let boardKillFxMode = null;
const BOARD_KILL_WAVE_CLASSES = ["board-wave-gold", "board-wave-red", "board-wave-boss-surge"];
let monsterHudDeath = null;

function clearBoardKillFx() {
  boardKillFxGeneration++;
  boardKillFxTimers.forEach(timer => clearTimeout(timer));
  boardKillFxTimers = [];
  boardKillFxLayers.forEach(({ cell, layer }) => {
    if (cell && cell.classList) cell.classList.remove(...BOARD_KILL_WAVE_CLASSES);
    if (layer && layer.remove) layer.remove();
  });
  boardKillFxLayers = [];
  boardKillFxMode = null;
  const board = (typeof document !== "undefined" && document) ? document.getElementById("board") : null;
  const stage = (typeof document !== "undefined" && document) ? document.getElementById("board-stage") : null;
  if (board && board.classList) board.classList.remove("shock-ring-outer", "shock-ring-boss");
  if (stage && stage.classList) stage.classList.remove("board-kill-flash", "board-kill-boss");
}

function replaceBoardKillWave(cells, phase, generation) {
  if (generation !== boardKillFxGeneration) return;
  cells.forEach(cell => {
    if (cell.classList) cell.classList.remove(...BOARD_KILL_WAVE_CLASSES);
    for (let i = boardKillFxLayers.length - 1; i >= 0; i--) {
      if (boardKillFxLayers[i].cell !== cell) continue;
      const oldLayer = boardKillFxLayers[i].layer;
      if (oldLayer && oldLayer.remove) oldLayer.remove();
      boardKillFxLayers.splice(i, 1);
    }
    if (!phase) return;
    if (cell.classList) cell.classList.add(phase);
    const layer = document.createElement("div");
    layer.className = "board-wave-layer " + phase;
    cell.appendChild(layer);
    boardKillFxLayers.push({ cell, layer });
  });
}

function scheduleBoardKillFx(delay, callback, generation) {
  const timer = setTimeout(() => {
    if (generation === boardKillFxGeneration) callback();
  }, delay);
  boardKillFxTimers.push(timer);
}

function playEnemyKillBoardFx(isBoss) {
  if (typeof feedbackMotionOff === "function" && feedbackMotionOff()) {
    clearBoardKillFx();
    return false;
  }
  const board = document.getElementById("board");
  const stage = document.getElementById("board-stage") || (board && board.parentNode);
  const size = CONFIG.gridSize || 5;
  const cells = board && board.children
    ? Array.from(board.children).filter(cell =>
      cell.classList && cell.classList.contains("cell")).slice(0, size * size)
    : [];
  if (!board || !stage || cells.length < size * size) return false;
  if (boardKillFxMode === "boss" || (boardKillFxMode === "normal" && !isBoss)) return true;

  clearBoardKillFx();
  const generation = boardKillFxGeneration;
  const boss = !!isBoss;
  const stepMs = boss ? 55 : 75;
  const finishMs = boss ? 880 : 560;
  boardKillFxMode = boss ? "boss" : "normal";
  board.classList.add("shock-ring-outer");
  if (boss) board.classList.add("shock-ring-boss");
  stage.classList.add("board-kill-flash");
  if (boss) stage.classList.add("board-kill-boss");

  const center = Math.floor(size / 2);
  const rings = new Map();
  cells.forEach((cell, index) => {
    const r = Math.floor(index / size);
    const c = index % size;
    const distance = Math.hypot(r - center, c - center);
    const key = distance.toFixed(3);
    if (!rings.has(key)) rings.set(key, { distance, cells: [] });
    rings.get(key).cells.push(cell);
  });
  rings.forEach(ring => {
    const delay = Math.round(ring.distance * stepMs);
    const playGold = () => replaceBoardKillWave(ring.cells, "board-wave-gold", generation);
    if (delay === 0) playGold();
    else scheduleBoardKillFx(delay, playGold, generation);
    scheduleBoardKillFx(delay + 140, () =>
      replaceBoardKillWave(ring.cells, "board-wave-red", generation), generation);
    if (boss) {
      scheduleBoardKillFx(delay + 210, () =>
        replaceBoardKillWave(ring.cells, "board-wave-boss-surge", generation), generation);
      scheduleBoardKillFx(delay + 420, () =>
        replaceBoardKillWave(ring.cells, null, generation), generation);
    } else {
      scheduleBoardKillFx(delay + 290, () =>
        replaceBoardKillWave(ring.cells, null, generation), generation);
    }
  });
  scheduleBoardKillFx(finishMs, clearBoardKillFx, generation);
  return true;
}

function popCell(r, c) {
  const boardEl = document.getElementById("board");
  const cell = boardEl && boardEl.children ? boardEl.children[r * CONFIG.gridSize + c] : null;
  if (cell && cell.classList) cell.classList.add("pop");
}

function addShieldAura() {
  const av = document.getElementById("player-avatar");
  if (!av || !av.appendChild) return;
  removeShieldAura();
  const s = document.createElement("span");
  s.className = "shield-aura";
  av.appendChild(s);
}

function breakShieldAura() {
  const av = document.getElementById("player-avatar");
  if (!av || !av.children) return removeShieldAura();
  const aura = [...av.children].find(c => c && c.className === "shield-aura");
  if (!aura) return;
  if (aura.classList) aura.classList.add("shield-break");
  setTimeout(() => { if (aura.remove) aura.remove(); }, 460);
}

function removeShieldAura() {
  const av = document.getElementById("player-avatar");
  if (!av || !av.children) return;
  [...av.children].forEach(child => {
    if (child.className === "shield-aura" && child.remove) child.remove();
  });
}

function addExposeMark() {
  const av = document.getElementById("monster-avatar");
  if (av && av.appendChild) {
    removeExposeMark();
    const mark = document.createElement("span");
    mark.className = "expose-mark";
    mark.innerHTML = pxInlineIcon("ui_vuln_down");
    av.appendChild(mark);
  }
  const wrap = document.getElementById("monster-hp-wrap");
  if (wrap && wrap.classList) wrap.classList.add("exposed");
}

function removeExposeMark() {
  const av = document.getElementById("monster-avatar");
  if (av && av.children) {
    [...av.children].forEach(c => {
      if (c && c.className === "expose-mark" && c.remove) c.remove();
    });
  }
  const wrap = document.getElementById("monster-hp-wrap");
  if (wrap && wrap.classList) wrap.classList.remove("exposed");
}

function clearRoundMarks() {
  removeExposeMark();
}

function getMonsterDeathHud() {
  const hud = document.getElementById("monster-hp-wrap")?.closest?.(".bv-monster");
  return hud?.classList && hud.style && typeof hud.addEventListener === "function" ? hud : null;
}

function prepareMonsterDeathHud(hud) {
  monsterHudDeath = { hud, finish: null, playing: null };
}

function rememberLethalMonsterHud(hpBefore) {
  if (monsterHudDeath || !(hpBefore > 0 && battle.monsterHp <= 0) || feedbackMotionOff()) return;
  const hud = getMonsterDeathHud();
  if (hud) prepareMonsterDeathHud(hud);
}

function clearMonsterDeathMarks() {
  const effect = monsterHudDeath;
  monsterHudDeath = null;
  if (effect) {
    effect.hud.classList.remove("hud-death-prepared", "hud-death-glitch");
    effect.hud.style.removeProperty("--hud-death-from");
    effect.finish?.();
  }
  const mWrap = document.getElementById("monster-hp-wrap");
  mWrap?.classList?.toggle("is-zero", battle.monsterHp <= 0);
  const avatar = document.getElementById("monster-avatar");
  avatar?.classList?.remove("monster-death");
  const scene = document.getElementById("stage-scene");
  scene?.classList?.remove("stage-dark");
}

async function playMonsterDeath() {
  if (!(battle.monsterHp <= 0)) return;
  if (monsterHudDeath?.playing) return monsterHudDeath.playing;
  const def = typeof MONSTER_TYPES !== "undefined" ? MONSTER_TYPES[battle.monsterType] : null;
  if (typeof sfx !== "undefined") sfx.play("slay");
  battle.damageNote = "擊破！";
  renderDamagePanel();
  log(`${def ? def.name : "怪物"} 被擊破，倒下！`);

  const hud = feedbackMotionOff() ? null : getMonsterDeathHud();
  const fill = document.getElementById("monster-hp");
  const label = document.getElementById("monster-hp-label");
  if (!hud || !fill || !label) { clearMonsterDeathMarks(); return; }
  if (monsterHudDeath?.hud !== hud) {
    clearMonsterDeathMarks();
    const width = fill.style?.width || "";
    const percent = width.endsWith("%") ? parseFloat(width) : 0;
    prepareMonsterDeathHud(hud, percent || 0);
  }
  const scene = document.getElementById("stage-scene");
  scene?.classList?.add("stage-dark");
  const effect = monsterHudDeath;
  effect.playing = new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      hud.removeEventListener("animationend", onEnd);
      effect.finish = null;
      resolve();
    };
    const onEnd = e => {
      if (e.target === hud && e.animationName === "hudGlitchKill") finish();
    };
    const timer = setTimeout(finish, 550);
    effect.finish = finish;
    hud.addEventListener("animationend", onEnd);
    hud.classList.add("hud-death-glitch");
  });
  return effect.playing;
}

function flashHpGreen() {
  const bar = document.getElementById("player-hp");
  if (!bar || !bar.classList) return;
  bar.classList.remove("hp-flash-green");
  void bar.offsetWidth;
  bar.classList.add("hp-flash-green");
}
