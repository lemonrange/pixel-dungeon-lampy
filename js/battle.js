"use strict";

/* ============================================================
 * 【戰鬥核心邏輯（battle.js）】
 *   1. 牌堆、抽牌、物品卡與防卡手保底
 *   2. 戰鬥初始化（startBattle）與血條／表情更新
 *   3. 多格卡形狀、放置檢查與棋盤操作（placeCardAt / removeFromCell / onDrop*）
 * ============================================================ */

/* ============================================================
 * 1. 牌堆、抽牌、物品卡與防卡手保底
 * ============================================================ */
// 抽到的單張卡進手牌前的共用處理：數字卡重擲數值＋過載冷卻結算
// （drawCards 正常抽牌與 ensureNumberCardFloor 保底補抽共用，行為必須一致）
function processDrawnCard(card) {
  if (card.type === "number") {
    card.value = rollCardValue(card);  // 抽到時重擲（幸運雙數骰只擲偶數）
    // 過載的冷卻：下一次抽到時數值減半（血怒魔導砲免疫；過載保險絲聖物直接吸收）
    if (battle.chilledUids && !(typeof hasRelic === "function" && hasRelic("fuse")) &&
        battle.chilledUids.has(card.uid) && card.dice !== "blood_cannon") {
      card.value = Math.max(1, Math.ceil(card.value / 2));
      battle.chilledUids.delete(card.uid);
    } else if (card.dice === "blood_cannon" && battle.chilledUids) {
      battle.chilledUids.delete(card.uid);
    }
  }
  return card;
}

function drawCards(n) {
  if (n > 0) battle.selectedHandIndex = -1;   // 手牌集合變動：舊的選取索引立即失效
  battle.pendingDeal = true;   // 讓 renderBattle 播放發牌動畫
  for (let i = 0; i < n; i++) {
    if (battle.drawPile.length === 0) {
      if (battle.discardPile.length === 0) break;   // 牌全在手上
      battle.drawPile = shuffle(battle.discardPile);
      battle.discardPile = [];
    }
    battle.hand.push(processDrawnCard(battle.drawPile.pop()));
  }
}

/* ============================================================
 * 【物品卡：獨立於抽牌】
 *   白色物品卡不進抽牌堆、也不佔抽牌名額：每回合開始把牌組中
 *   尚未使用的 func 卡複製一份直接放進手牌。
 *   未打出的物品卡會在下回合重新發回；已打出的卡在結算後從牌組永久移除。
 *   被戰地熔合當材料的卡依原熔合流程轉化為產物。
 * ============================================================ */
function refreshItemHand() {
  if (!battle.hand || !run.deck) return;
  for (const def of run.deck) {
    if (!def || def.type !== "func") continue;
    if (battle.hand.some(h => h.uid === def.uid)) continue;   // 本回合已經在手上
    const copy = { ...def };
    delete copy.consumed;
    delete copy.anchor;
    battle.hand.push(copy);
  }
}

/* ============================================================
 * 【防卡手保底】Number Card Guarantee（v1.6.x）
 *   後期牌組塞滿倍率／功能牌時，純隨機抽牌可能整手 0 張數字牌
 *   （有倍率無底數，只能空過回合被怪物打）。每回合發牌後呼叫本函式：
 *   手牌數字牌不足 CONFIG.numberCardFloor 時，優先從抽牌堆抽出數字牌補足；
 *   抽牌堆找不到（數字牌都沉在棄牌堆）→ 先把棄牌堆洗回抽牌堆再找。
 *   牌組本身的數字牌不足保底時，有幾張補幾張（不無中生有）。
 *   只在回合發牌（startBattle／新一輪開始）執行；回合中的效果抽牌
 *   （疾風／命運重擲／腎上腺素等）維持原本隨機行為，不受保底影響。
 * ============================================================ */
function ensureNumberCardFloor() {
  const floor = CONFIG.numberCardFloor || 2;
  const handNumbers = () => battle.hand.filter(c => c && c.type === "number").length;
  let drawn = 0;
  while (handNumbers() < floor) {
    let idx = battle.drawPile.findIndex(c => c && c.type === "number");
    if (idx < 0) {
      // 抽牌堆沒有數字牌：把棄牌堆洗回抽牌堆（連同剩餘抽牌堆一起洗）再找一次
      if (battle.discardPile.length === 0) break;   // 棄牌堆也空 → 數字牌全在手上或已用盡
      battle.drawPile = shuffle(battle.drawPile.concat(battle.discardPile));
      battle.discardPile = [];
      idx = battle.drawPile.findIndex(c => c && c.type === "number");
      if (idx < 0) break;   // 整個抽牌堆＋棄牌堆都沒有數字牌 → 牌組已無數字牌
    }
    const card = battle.drawPile.splice(idx, 1)[0];
    battle.hand.push(processDrawnCard(card));
    drawn++;
  }
  if (drawn > 0) {
    battle.pendingDeal = true;   // 保底補抽也播發牌動畫
    log(`🎴 基礎骰保底：補進 ${drawn} 張數字牌（手牌至少保 ${floor} 張基礎數字牌）`);
  }
}

/* ============================================================
 * 【機制卡保底】v1.9.x
 *   每回合常規發牌完成後，若整手都是純數字牌（含未打出的餘牌），
 *   從抽牌堆找 1 張機制卡（type !== "number"）補進手牌，並把手牌中
 *   隨機 1 張數字牌放回抽牌堆重新洗牌（維持手牌張數不變）。
 *   抽牌堆沒有、棄牌堆有 → 先重洗棄牌堆再找；整副牌都沒有機制卡
 *   （特殊純數字挑戰）→ 安全跳過。教學關的固定發牌腳本不介入。
 * ============================================================ */
function ensureMechCardFloor() {
  if (battle.tutorial) return;   // 新手教學固定發牌：不改寫腳本
  if (!battle.hand || !battle.drawPile) return;
  const hasMech = () => battle.hand.some(c => c && c.type !== "number");
  if (hasMech()) return;
  let idx = battle.drawPile.findIndex(c => c && c.type !== "number");
  if (idx < 0) {
    if (!battle.discardPile || !battle.discardPile.some(c => c && c.type !== "number")) return;
    battle.drawPile = shuffle(battle.drawPile.concat(battle.discardPile));
    battle.discardPile = [];
    idx = battle.drawPile.findIndex(c => c && c.type !== "number");
    if (idx < 0) return;   // 重洗後仍無機制卡：牌組本來就沒有，安全跳過
  }
  const mech = battle.drawPile.splice(idx, 1)[0];
  battle.hand.push(processDrawnCard(mech));
  // 隨機挑一張純數字牌回抽牌堆（先取索引再抽，避免換錯卡）
  const numberIdx = [];
  battle.hand.forEach((c, i) => { if (c && c.type === "number") numberIdx.push(i); });
  if (numberIdx.length) {
    const back = battle.hand.splice(numberIdx[rand(numberIdx.length)], 1)[0];
    battle.drawPile.push(back);
    battle.drawPile = shuffle(battle.drawPile);
  }
  battle.selectedHandIndex = -1;
  battle.pendingDeal = true;
  log("🎴 機制卡保底：本回合手牌至少保留 1 張機制／功能卡");
}

function newBoard() {
  return Array.from({ length: CONFIG.gridSize }, () => Array(CONFIG.gridSize).fill(null));
}

// 目前的手牌上限：基礎 handSize，每完成一輪（打贏 BOSS）+1，無上限
// 永久被動「手牌上限」每買一次再 +1
function battleTechHas(id, minDepth = 0) {
  return !battle.tutorial && typeof metaTechHas === "function" && metaTechHas(id, minDepth);
}

function battleTechText(zh, en) {
  return typeof metaIsEnglish === "function" && metaIsEnglish() ? en : zh;
}

function isOpeningMulliganCard(card) {
  return card && !card.temp && (card.type === "number" || card.type === "mech");
}

function openingMulliganState() {
  const limit = battleTechHas("draw-a") ? (battleTechHas("draw-apex-a", 25) ? 2 : 1) : 0;
  const opening = Boolean(limit && battle.active && !battle.gameOver && battle.round === 0 && !battle.techOpeningClosed);
  const left = Math.max(0, limit - (battle.techMulligansUsed || 0));
  if (!opening) return { opening, left, ready: false };
  const target = battle.hand.filter(isOpeningMulliganCard).length;
  const available = battle.drawPile.filter(isOpeningMulliganCard).length + battle.discardPile.filter(isOpeningMulliganCard).length;
  return { opening, left, ready: left > 0 && !battle.animating && battle.phase === "PLANNING" && target > 0 && available >= target };
}

function refreshOpeningMulligan() {
  const btn = document.getElementById("tech-mulligan-btn");
  if (!btn) return;
  const { opening, left, ready } = openingMulliganState();
  btn.hidden = !opening;
  btn.disabled = !ready;
  if (!opening) return;
  delete btn.__zh;
  btn.textContent = battleTechText(`開局重抽（${left}）`, `Mulligan (${left})`);
  btn.title = battleTechText("重抽等量數字／機制牌，需有足夠的替換牌。", "Redraw the same number of cards, if enough replacements remain.");
}

function performOpeningMulligan() {
  if (!openingMulliganState().ready) return;
  const previous = battle.hand.filter(isOpeningMulliganCard);
  battle.hand = battle.hand.filter(card => !isOpeningMulliganCard(card));
  // 先抽等量替換牌，再將舊手牌放入棄牌堆；不會抽回同批，也不移動其他卡種。
  for (let i = 0; i < previous.length; i++) {
    let at = battle.drawPile.findLastIndex(isOpeningMulliganCard);
    if (at < 0) {
      battle.drawPile.push(...shuffle(battle.discardPile.filter(isOpeningMulliganCard)));
      battle.discardPile = battle.discardPile.filter(card => !isOpeningMulliganCard(card));
      at = battle.drawPile.length - 1;
    }
    battle.hand.push(processDrawnCard(battle.drawPile.splice(at, 1)[0]));
  }
  battle.discardPile.push(...previous);
  battle.techMulligansUsed = (battle.techMulligansUsed || 0) + 1;
  battle.selectedHandIndex = -1;
  battle.pendingDeal = true;
  log(battleTechText("燈火重整：已重抽開局手牌。", "Lampy Mulligan: opening hand redrawn."));
  renderBattle();
  if (typeof checkpointBattle === "function") checkpointBattle();
}

function currentHandSize() {
  return (run.handBase || CONFIG.handSize) + Math.max(0, (run.cycle || 1) - 1) +
    ((run.passives && run.passives.hand) || 0) + (battleTechHas("draw-relay") ? 1 : 0);
}

/* ============================================================
 * 2. 戰鬥初始化（startBattle）與血條／表情更新
 * ============================================================ */
function _buildBattleMonsterConfig(nodeType, shrine) {
  const cfg = { ...scaledMonsterConfig(nodeType, run.cycle || 1) };
  if (nodeType === "boss" && typeof bossBaseHpFor === "function") {
    cfg.hp = bossBaseHpFor(run.cycle || 1);
  }
  const shrineWeaken = Math.max(0, Math.min(CONFIG.shrineMaxWeaken, shrine.weaken || 0));
  if (shrineWeaken > 0) {
    cfg.hp = Math.max(1, Math.round(cfg.hp * (1 - shrineWeaken)));
    cfg.powerMul = Math.max(0.1, cfg.powerMul * (1 - shrineWeaken));
  }
  const pool = MONSTER_POOLS[nodeType] || MONSTER_POOLS.normal;
  battle.monsterType = pool[rand(pool.length)];
  const mdef = MONSTER_TYPES[battle.monsterType];
  const edicts = !battle.tutorial && typeof metaEdictCombatProfile === "function"
    ? metaEdictCombatProfile(run.metaEdicts, currentRunRdi(), metaEdictCycleStrength(run.cycle)) : null;
  cfg.abyssStrength = edicts?.strength || 0;
  if (cfg.abyssStrength > 0) {
    const hpMul = nodeType === "boss" ? edicts.bossHpMul : nodeType === "elite" ? edicts.eliteHpMul : edicts.normalHpMul;
    // 以秘壇減血並取整後的基準套用一次倍率，不再將兩種首領血量來源相乘。
    cfg.hp *= hpMul;
    cfg.powerMul *= edicts.atkMul;
    cfg.abyssRules = 1;
    cfg.abyssHpMul = hpMul;
    cfg.abyssAtkMul = edicts.atkMul;
    cfg.abyssArmor = edicts.armor;
  }
  const maxHp = Math.round(cfg.hp * (mdef.hpMul || 1));
  battle.monsterExtraTrait = null;
  if ((run.cycle || 1) >= 3) {
    const extras = ["frost", "curse", "poison", "void", "warden", "swarm", "gargoyle"]
      .filter(t => t !== mdef.trait);
    battle.monsterExtraTrait = extras[rand(extras.length)];
  }
  return { cfg, mdef, maxHp };
}

function _resetBattleStateForStart(nodeType, cfg, maxHp, shrine) {
  battle.lastStandUsed = false;
  battle.lastStand = false;
  updateHud();
  document.getElementById("confirm-btn").disabled = false;
  battle.active = true;
  battle.nodeType = nodeType;
  battle.monsterConfig = cfg;
  battle.monsterMaxHp = maxHp;
  battle.monsterHp = maxHp;
  battle.frozenCells = new Set();
  battle.placedThisRound = 0; battle.wardenPlacedUids = []; battle.crucibleUsed = false; battle.hourglassUsed = false;
  battle.techMulligansUsed = 0;
  battle.techOpeningClosed = false;
  battle.techFusionUsed = false;
  battle.techGridReliefUsed = false;
  battle.techBulwarkUsed = false;
  battle.techLastEmberActive = false;
  battle.board = newBoard();
  battle.hand = [];
  battle.discardPile = [];
  battle.drawPile = shuffle(run.deck.filter(c => c.type !== "func").map(c => ({ ...c })));
  battle.roundPierceMult = 1;
  battle.roundItemDouble = false;
  battle.roundBlock = false;
  battle.roundLifesteal = false;
  battle.roundExpose = false;
  battle.shield = (battle.shield || 0) +
    (run.passives && run.passives.shield ? run.passives.shield * 5 : 0) +
    Math.max(0, shrine.shield || 0);
  if (battle.shield > 0) {
    addShieldAura();
    log(`🛡️ 永久被動：開場護盾 ${battle.shield}`);
  }
  battle.warpActive = false;
  battle.warpAdd = 0;
  battle.chilledUids = new Set();
  battle.roundBerserkStack = false;
  battle.fieldMergeUsed = false;
  battle.pendingMergeFx = null;
  battle.pendingOverload = false;
  battle.fusionMult = 1;
  battle.shrineRetainedFusions = Math.max(0, shrine.retainedFusions || 0);
  battle.shrineFusionJump = Math.max(0, shrine.fusionJump || 0);
  battle.shrineFusionJumpUsed = false;
  battle.shrineTrialReward = Math.max(0, shrine.trialReward || 0);
  if (typeof announcedFusionPairs !== "undefined") announcedFusionPairs = new Set();
  battle.twinSpawnsThisRound = 0;
  battle.kaleidoSpawnsThisRound = 0;
  battle.relicAdrenalineUsed = false;
  battle.chaosDrawPending = 0;
  battle.selectedHandIndex = -1;
  clearRoundMarks();
  clearMonsterDeathMarks();
  removeShieldAura();
  if (typeof clearBattleFx === "function") clearBattleFx({ resetFlip: true });
  battle.round = 0;
  battle.animating = false;
  setResolving(false);
  battle.phase = "PLANNING";
  battle.animGen = (battle.animGen || 0) + 1;
  battle.gameOver = false;
  battle.damageShown = 0;
  battle.damageNote = "等待攻擊";
}

function startBattle(nodeType) {
  if (nodeType === "boss" && typeof sfx !== "undefined" && sfx.play) sfx.play("bell");
  const monsterHpWrap = document.getElementById("monster-hp-wrap");
  if (monsterHpWrap && monsterHpWrap.classList) monsterHpWrap.classList.add("hp-reset");
  const shrine = run.shrineNextBattle || createShrinePending();
  run.shrineNextBattle = createShrinePending();
  const { cfg, mdef, maxHp } = _buildBattleMonsterConfig(nodeType, shrine);
  _resetBattleStateForStart(nodeType, cfg, maxHp, shrine);
  spawnEnemyPieces(cfg, nodeType);
  battle.enemyAuraPreview = null;
  if (shrine.trialDamage > 0) {
    run.act = Math.max(0, run.act - shrine.trialDamage);
    updateHud();
  }
  drawCards(currentHandSize());
  refreshItemHand();
  ensureNumberCardFloor();
  ensureMechCardFloor();
  document.getElementById("log").innerHTML = "";
  const itemCount = battle.hand.filter(c => c.type === "func").length;
  log(`⚔️ 戰鬥開始！（${NODE_NAMES[nodeType === "normal" ? "battle" : nodeType]}）手牌上限 ${currentHandSize()}` +
    (itemCount ? `＋${itemCount} 張一次性物品卡` : ""));
  log(`👹 ${mdef.name}：${mdef.desc}`);
  if (cfg.abyssRules === 1) log(metaEdictBattleLabel(cfg));
  if (shrine.trialDamage > 0) {
    log(`🌓 雙面泉水反噬：開局先承受 ${shrine.trialDamage} 點考驗；戰勝獲得 ${battle.shrineTrialReward} 金幣。`);
  }
  applyMonsterRoundStart();
  relicsOnTurnStart();
  cancelDefeatMotion();
  const battleView = document.getElementById("battle-view");
  const animateBattleEntry = typeof __test === "undefined" && screenTransitionEnabled();
  if (battleView && battleView.classList) {
    battleView.classList.remove("battle-pending", "battle-arrive", "core-boss-arrive");
    if (animateBattleEntry) battleView.classList.add("battle-pending");
  }
  showScreen("battle");
  setBattleView("play", { silent: true });
  renderBattle();
  const releaseMonsterHpReset = () => {
    if (monsterHpWrap && monsterHpWrap.classList) monsterHpWrap.classList.remove("hp-reset");
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(releaseMonsterHpReset);
  else setTimeout(releaseMonsterHpReset, 0);
  const introGen = battle.animGen;
  const currentIntro = () => battle.animGen === introGen && battle.active &&
    !battle.gameOver && document.getElementById("screen-battle")?.classList.contains("active");
  const playBattleIntro = () => {
    if (animateBattleEntry && !currentIntro()) return;
    if (animateBattleEntry && battleView && battleView.classList) {
      battleView.classList.remove("battle-pending");
      battleView.classList.add("battle-arrive");
      setTimeout(() => {
        if (battleView.classList) battleView.classList.remove("battle-arrive");
        settleLiftPace();
      }, 420);
    } else {
      settleLiftPace();
    }
    const onRoundOneDone = () => {
      if (typeof onTutorialIntroDone === "function" && currentIntro()) onTutorialIntroDone();
    };
    if (nodeType !== "boss" || battle.tutorial || !animateBattleEntry || !battleView) {
      showBattleStartBanner(() => showRoundBanner(1, onRoundOneDone));
    } else {
      showBossEntrance(battleView, currentIntro, () => showRoundBanner(1, onRoundOneDone));
    }
  };
  if (transitionRunning()) transitionDone().then(playBattleIntro);
  else playBattleIntro();
}

// 目前怪物的機制 key（"none" 表示沒有特殊機制）
function monsterTrait() {
  const def = MONSTER_TYPES[battle.monsterType];
  return def ? def.trait : "none";
}

// 怪物是否帶有某特性（雙特性：主特性跟隨種類，副特性存 battle.monsterExtraTrait）
function hasMonsterTrait(t) {
  if (monsterTrait() === t) return true;
  return battle.monsterExtraTrait === t;
}

function updateBattleBars() {
  const isMonsterDead = battle.monsterHp <= 0;
  const mPct = battle.monsterMaxHp > 0
    ? Math.max(0, Math.min(100, (battle.monsterHp / battle.monsterMaxHp) * 100))
    : 0;
  const baseMax = run.maxAct || CONFIG.playerMaxAct || 50;
  const hpVal = Math.max(0, run.act || 0);
  const shieldVal = Math.max(0, battle.shield || 0);
  const hpPct = Math.min(100, (hpVal / Math.max(baseMax, hpVal, 1)) * 100);
  const shieldPct = Math.min(100, (shieldVal / Math.max(baseMax, shieldVal, 1)) * 100);
  const rawHpPct = (hpVal / Math.max(baseMax, 1)) * 100;
  document.getElementById("monster-hp").style.width = mPct + "%";
  document.getElementById("player-hp").style.height = hpPct + "%";   // 左側直條 1：生命值比例
  const shieldBar = document.getElementById("player-shield-bar");
  if (shieldBar) {
    shieldBar.style.bottom = "0";
    shieldBar.style.height = shieldPct + "%";                       // 左側直條 2：護盾比例
    if (shieldBar.classList) shieldBar.classList.toggle("is-active", shieldVal > 0);
  }
  const sWrap = document.getElementById("player-shield-wrap");
  if (sWrap && sWrap.classList) sWrap.classList.toggle("is-active", shieldVal > 0);
  // 敵我對比橫條：同步玩家行動值與護盾（只動 transform，維持 GPU 合成）。
  const dualHpEl = document.getElementById("dual-player-hp-fill");
  if (dualHpEl) dualHpEl.style.transform = "scaleX(" + Math.max(0, Math.min(1, hpPct / 100)) + ")";
  const dualShieldEl = document.getElementById("dual-player-shield-fill");
  if (dualShieldEl) dualShieldEl.style.transform = "scaleX(" + Math.max(0, Math.min(1, shieldPct / 100)) + ")";
  const dualNumEl = document.getElementById("dual-player-hp-num");
  if (dualNumEl) dualNumEl.textContent = shieldVal > 0 ? hpVal + "+" + shieldVal : String(hpVal);
  // 玩家行動值偏低（<=30%）：行動值條紅色脈衝警告（歸零也亮：最後一擊狀態）
  const pBar = document.getElementById("player-hp");
  if (pBar && pBar.classList) pBar.classList.toggle("low", rawHpPct <= 30);
  // 延遲殘影血條：主條瞬間下降，殘影 0.3 秒後才跟上（怪物歸零時即時收掉殘影，不留假血條）
  const ghostM = document.getElementById("monster-hp-ghost");
  if (ghostM) ghostM.style.width = mPct + "%";
  const mWrap = document.getElementById("monster-hp-wrap");
  if (mWrap && mWrap.classList) mWrap.classList.toggle("is-zero", isMonsterDead);
  if (isMonsterDead) {
    const bvMonster = mWrap && mWrap.closest ? mWrap.closest(".bv-monster") : null;
    if (bvMonster && bvMonster.classList) bvMonster.classList.remove("hud-death-prepared");
    const trueBar = document.getElementById("monster-hp-true");
    if (trueBar && trueBar.classList) {
      trueBar.classList.add("hidden");
      trueBar.classList.remove("is-full");
    }
    const trueTag = document.getElementById("monster-hp-true-tag");
    if (trueTag && trueTag.classList) {
      trueTag.classList.add("hidden");
      trueTag.innerHTML = "";
    }
  }
  const ghostP = document.getElementById("player-hp-ghost");
  if (ghostP) ghostP.style.height = hpPct + "%";
  document.getElementById("monster-hp-label").textContent =
    `👹 ${battle.monsterHp} / ${battle.monsterMaxHp}`;
  // v1.5.0 意圖列：反擊總和＝各存活棋子攻擊（含無差別光環加成）加總，打一顆少一顆
  const alivePieces = (typeof aliveEnemyPieces === "function") ? aliveEnemyPieces() : [];
  const nextAtk = alivePieces.length
    ? alivePieces.reduce((s, p) => s + enemyEffectiveAttack(p), 0)
    : ((battle.monsterIntent && battle.monsterIntent.value) || 0);
  document.getElementById("monster-hp-text").textContent =
    alivePieces.length ? `下回合：攻擊 ${nextAtk}` : "";
  // 意圖高危警示：怪物下回合攻擊 ≥ 剩餘行動值（會被打到歸零）→ 亮紅脈衝
  const intentEl = document.getElementById("monster-hp-text");
  if (intentEl && intentEl.classList) {
    const deadly = nextAtk > 0 && nextAtk >= run.act && run.act > 0;
    intentEl.classList.toggle("intent-danger", deadly);
  }
  // 不屈發動中：行動值條紅光脈衝，血量膠囊亮紅與 🔥
  const pWrap = document.getElementById("player-hp-wrap");
  if (pWrap && pWrap.classList) pWrap.classList.toggle("last-stand", !!battle.lastStand);
  const hpLabel = document.getElementById("player-hp-label");
  if (hpLabel) {
    hpLabel.textContent = (battle.lastStand ? "🔥 " : "") + `${run.act}`;
    if (hpLabel.classList) hpLabel.classList.toggle("low", !!battle.lastStand);
  }
  const shieldLabel = document.getElementById("player-shield-label");
  if (shieldLabel) {
    const shieldVal = Math.max(0, battle.shield || 0);
    shieldLabel.textContent = shieldVal > 0 ? `🛡️ ${shieldVal}` : "";
    if (shieldLabel.classList) shieldLabel.classList.toggle("hidden", shieldVal <= 0);
  }
  document.getElementById("player-hp-text").textContent = `第 ${battle.round + 1} 回合`;
  updateMonsterMood();
}

/* ============================================================
 * 【怪物／玩家表情與危險提示】
 * ============================================================ */
function setMoodMark(avatar, emoji) {
  if (!avatar) return;
  let mark = null;
  if (avatar.children) {
    mark = [...avatar.children].find(c => c && c.className === "mood-mark") || null;
  }
  if (!emoji) {
    if (mark && mark.remove) mark.remove();
    return;
  }
  if (!mark) {
    mark = document.createElement("span");
    mark.className = "mood-mark";
    if (avatar.appendChild) avatar.appendChild(mark);
  }
  mark.textContent = emoji;
}

function updateMonsterMood() {
  const mAv = document.getElementById("monster-avatar");
  const mPct = battle.monsterMaxHp > 0 ? battle.monsterHp / battle.monsterMaxHp : 1;
  const mHurt = mPct > 0 && mPct <= 0.3;
  if (mAv && mAv.classList) mAv.classList.toggle("dying", mHurt);
  setMoodMark(mAv, mHurt ? "💢" : "");

  const pAv = document.getElementById("player-avatar");
  if (pAv && pAv.classList) pAv.classList.toggle("dying", run.act <= (CONFIG.playerMaxAct || 50) * 0.3);   // 歸零也套用：最後一擊狀態

  // 下一擊超過玩家目前行動值一半 → 敵方頭像區紅色脈衝警告
  // （v1.5.0 舊 3×3 陣型已移除，危險脈衝改掛敵方頭像霓虹框）
  const totalNext = aliveEnemyPieces().reduce((s, p) => s + enemyEffectiveAttack(p), 0) ||
    (battle.monsterDmg || 0);
  const danger = totalNext > 0 && totalNext * 2 >= run.act;
  const enemyBox = document.getElementById("stage-enemy-box");
  if (enemyBox && enemyBox.classList) enemyBox.classList.toggle("danger-pulse", danger);
}

/* ============================================================
 * 【多格強力卡：形狀、限制、放置】
 * ============================================================ */
// 卡的佔格尺寸（單格卡 = 1×1）
function cardShape(card) {
  const def = card && card.type === "mech" ? MECHANISMS[card.mech] : null;
  return { w: (def && def.w) || 1, h: (def && def.h) || 1 };
}

// 以 (r, c) 為左上角展開佔用的座標
function shapeCells(card, r, c) {
  const { w, h } = cardShape(card);
  const out = [];
  for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) out.push({ r: r + dr, c: c + dc });
  return out;
}

// 這張卡在棋盤上實際佔用的所有格（以 uid 比對）
function footprintOf(board, card) {
  const out = [];
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board.length; c++) {
      const cell = board[r][c];
      if (!cell || !card) continue;
      // 多格卡的多個格子指向同一個物件；怪物卡沒有 uid，用身分比對
      if (cell === card || (cell.uid != null && cell.uid === card.uid)) out.push({ r, c });
    }
  }
  return out;
}

// 佔用格旁邊（含斜角）是否有數字卡
function adjacentNumberExists(card, r, c) {
  const cells = shapeCells(card, r, c);
  for (let rr = 0; rr < CONFIG.gridSize; rr++) {
    for (let cc = 0; cc < CONFIG.gridSize; cc++) {
      const cell = battle.board[rr][cc];
      if (!cell || cell.type !== "number") continue;
      if (cells.some(p => Math.abs(p.r - rr) <= 1 && Math.abs(p.c - cc) <= 1)) return true;
    }
  }
  return false;
}

// 棋盤上是否已放著同一種「每場限 1 次」的卡
function sameOnceMechOnBoard(card) {
  for (let r = 0; r < CONFIG.gridSize; r++) {
    for (let c = 0; c < CONFIG.gridSize; c++) {
      const cell = battle.board[r][c];
      if (cell && cell.type === "mech" && cell.mech === card.mech) return true;
    }
  }
  return false;
}

// 檢查能不能放（回傳 { ok, msg }）
function isWardenCardLimitReached() {
  return hasMonsterTrait("warden") &&
    (battle.wardenPlacedUids?.length ?? (battle.placedThisRound || 0)) >= MONSTER_TYPES.warden.cardLimit;
}

function canPlaceAt(card, r, c) {
  if (!card) return { ok: false, msg: "沒有選擇卡牌" };
  if (isWardenCardLimitReached()) {
    const warden = MONSTER_TYPES.warden;
    return { ok: false, msg: `${warden.name}：${warden.desc}` };
  }
  if (typeof tutorialAllowHandCard === "function" && !tutorialAllowHandCard(card)) {
    return { ok: false, msg: "請先把兩張「7」卡放到棋盤相鄰格進行熔合！" };
  }
  if (typeof tutorial !== "undefined" && tutorial.active && tutorial.stage === 2 &&
      !tutorial.confirmed && (tutorial.s2Placed || 0) === 1 &&
      typeof tutorialStage2AnchorCell === "function") {
    const anchor = tutorialStage2AnchorCell();
    if (anchor && Math.abs(r - anchor.r) + Math.abs(c - anchor.c) !== 1) {
      return { ok: false, msg: "請放到第一張「7」卡上下左右相鄰的空格才能熔合！" };
    }
  }
  const { w, h } = cardShape(card);
  if (r < 0 || c < 0 || r + h > CONFIG.gridSize || c + w > CONFIG.gridSize) {
    return { ok: false, msg: `「${cardName(card)}」需要 ${w}×${h} 格，這裡放不下` };
  }
  for (const p of shapeCells(card, r, c)) {
    if (battle.board[p.r][p.c]) {
      return { ok: false, msg: `${w}×${h} 的卡需要空出 ${w * h} 格，這裡有卡` };
    }
    // v1.5.0 敵方棋子佔據的格子不能放卡（與凍結格同等限制）
    if (typeof enemyAt === "function" && enemyAt(p.r, p.c)) {
      return { ok: false, msg: "敵方棋子佔據這一格，不能放卡" };
    }
    if (battle.frozenCells && battle.frozenCells.has(p.r + "," + p.c)) {
      return { ok: false, msg: "這個格子被冰霜法師凍結了，本回合不能放卡" };
    }
  }
  const def = card.type === "mech" ? MECHANISMS[card.mech] : null;
  const req = (def && def.req) || {};
  if (req.oncePerBattle && sameOnceMechOnBoard(card)) {
    return { ok: false, msg: `「${def.name}」每場戰鬥只能放 1 次` };
  }
  if (req.adjacentNumber && !adjacentNumberExists(card, r, c)) {
    return { ok: false, msg: `「${def.name}」必須緊貼（含斜角）一張數字卡` };
  }
  if (req.cost && run.act <= req.cost) {
    return { ok: false, msg: `「${def.name}」要付出 ${req.cost} 行動值，行動值不足` };
  }
  // 吞噬者防呆：正下方的數字卡太大吃不下（保護主力核彈不被手滑餵掉）
  if (req.devourMax) {
    const below = r + h < CONFIG.gridSize ? battle.board[r + h][c] : null;
    if (below && below.type === "number" && (below.value || 0) > req.devourMax) {
      return { ok: false, msg: `「${def.name}」吃不下 ${below.value} 點的卡（上限 ${req.devourMax}）` };
    }
  }
  // 只能放在最左或最右的行
  if (req.edgeCol && !(c === 0 || c + w === CONFIG.gridSize)) {
    return { ok: false, msg: `「${def.name}」只能放在最左或最右行` };
  }
  // 只能放在四個角落（角岩王座）
  if (req.corner) {
    const cornerOk = (r === 0 || r + h === CONFIG.gridSize) && (c === 0 || c + w === CONFIG.gridSize);
    if (!cornerOk) return { ok: false, msg: `「${def.name}」只能放在四個角落` };
  }
  // 左右兩側都必須有數字卡
  if (req.bothSides) {
    const leftCard = c > 0 ? battle.board[r][c - 1] : null;
    const rightCard = c + w < CONFIG.gridSize ? battle.board[r][c + w] : null;
    if (!leftCard || leftCard.type !== "number" || !rightCard || rightCard.type !== "number") {
      return { ok: false, msg: `「${def.name}」左右兩側都要有數字卡` };
    }
  }
  return { ok: true };
}

// 實際放置（限制請先用 canPlaceAt 檢查）
function placeCardAt(card, r, c) {
  if (isWardenCardLimitReached()) return false;
  if (battle.phase === "SETTLING") return;   // 結算中：棋盤歸結算管線所有，拒絕落子
  battle.techOpeningClosed = true;
  if (card.type === "number" && !Number.isFinite(card.value) &&
      !["mirror", "omni_mirror", "dimension_mirror"].includes(card.dice)) {
    card.value = rollCardValue(card);
  }
  shapeCells(card, r, c).forEach(p => { battle.board[p.r][p.c] = card; });
  card.anchor = { r, c };
  // 鏡像系骰依落點取值，先結算，讓後續複製拿到實際點數。
  if (card.type === "number" && card.dice === "mirror") {
    const upPiece = r > 0 && typeof enemyAt === "function" ? enemyAt(r - 1, c) : null;
    const up = r > 0 ? battle.board[r - 1][c] : null;
    // v1.6.0：敵方紫色數字卡吃得到相鄰機制卡增益 → 鏡像骰讀「實際攻擊」而不是原始值
    const srcRaw = upPiece
      ? ((typeof enemyEffectiveAttack === "function") ? enemyEffectiveAttack(upPiece) : upPiece.attack)
      : (up && up.type === "number" ? up.value : 1);
    const src = Number.isFinite(srcRaw) ? srcRaw : 1;
    card.value = Math.round(src) + (DICE_TRAITS.mirror.addPerLevel || 2) * (card.level || 0) + (card.level || 0);
    log(`🪞 鏡像骰：複製正上方${upPiece ? "敵棋攻擊" : "數值"} ${src} → ${card.value}`);
  }
  if (card.type === "number" && card.dice === "omni_mirror") {
    // 全向鏡像：複製上下左右 4 格中最高數字卡的數值
    let best = null;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= CONFIG.gridSize || cc >= CONFIG.gridSize) continue;
      const el = battle.board[rr][cc];
      if (el && el.type === "number" && Number.isFinite(el.value)) {
        best = Math.max(best == null ? -Infinity : best, el.value);
      }
    }
    const safeBest = (best != null && Number.isFinite(best)) ? best : 1;
    card.value = Math.round(safeBest) + (DICE_TRAITS.omni_mirror.addPerLevel || 2) * (card.level || 0) + (card.level || 0);
    log(`🪞 全向鏡像骰：複製周圍最高 ${safeBest} → ${card.value}`);
  }
  if (card.type === "number" && card.dice === "dimension_mirror") {
    // 次元魔鏡：複製全棋盤最高數字（v1.5.0 敵方棋子的攻擊點數也算「全場最高」）
    let best = null;
    for (const row of battle.board) for (const el of row) {
      if (el && el !== card && el.type === "number" && Number.isFinite(el.value)) {
        best = Math.max(best == null ? -Infinity : best, el.value);
      }
    }
    if (typeof aliveEnemyPieces === "function") {
      for (const piece of aliveEnemyPieces()) {
        // v1.6.0：讀含敵方機制卡增益後的實際攻擊
        const atk = (typeof enemyEffectiveAttack === "function") ? enemyEffectiveAttack(piece) : (piece.attack || 0);
        if (Number.isFinite(Number(atk))) best = Math.max(best == null ? -Infinity : best, Number(atk));
      }
    }
    const safeBest = (best != null && Number.isFinite(best)) ? best : 1;
    card.value = Math.round(safeBest) + (DICE_TRAITS.dimension_mirror.addPerLevel || 5) * (card.level || 0) + (card.level || 0);
    log(`🪞 次元魔鏡：複製全場最高 ${safeBest} → ${card.value}`);
  }
  // 時鐘守衛只計算仍在盤上的本回合出牌，收牌回手牌時會釋放。
  if (hasMonsterTrait("warden")) {
    battle.wardenPlacedUids ??= Array(battle.placedThisRound || 0).fill(null);
    battle.wardenPlacedUids.push(card.uid);
  }
  // 累計本回合打出張數；收回手牌不退計數，供裂隙沙漏判定使用。
  battle.placedThisRound = (battle.placedThisRound || 0) + 1;
  // v1.8.x 起手聖物：雙生坩堝（每回合首張數字牌複製）＋裂隙沙漏（第 4 張起追加融合判定）
  if (typeof hasRelic === "function") {
    if (hasRelic("crucible_twin") && card.type === "number" && !battle.crucibleUsed) {
      battle.crucibleUsed = true;
      // 一般骰的本回合點數已就緒；鏡像骰也已在上方取值。
      battle.hand.push(makeCard({ type: "number", min: card.min, max: card.max, dice: card.dice, value: card.value, temp: true }, card.level || 0));
      log("⚗️ 雙生坩堝：複製 1 張同點數字卡到手牌");
    }
    if (hasRelic("hourglass") && battle.placedThisRound >= 4 && !battle.hourglassUsed) {
      battle.hourglassUsed = true;
      log("⏳ 裂隙沙漏：單回合打出第 4 張牌，追加一次融合判定");
      if (typeof tryFieldMerge === "function") tryFieldMerge();
    }
  }
  const def = card.type === "mech" ? MECHANISMS[card.mech] : null;
  const req = (def && def.req) || {};
  if (req.cost) {
    const before = run.act;
    run.act = Math.max(1, run.act - req.cost);
    updateHud();
    updateBattleBars();
    floatNumber("player-avatar", "-" + (before - run.act), "hit");
    log(`🩸 ${def.name}：付出 ${before - run.act} 行動值`);
  }
  if (card.type === "number" && card.dice === "blood_cannon") {
    // 血怒魔導砲：放置扣 5 行動值，本卡點數 ×2
    const before = run.act;
    run.act = Math.max(1, run.act - 5);
    card.value = Math.round((card.value || 0) * 2);
    updateHud();
    updateBattleBars();
    floatNumber("player-avatar", "-" + (before - run.act), "hit");
    log(`🩸 血怒魔導砲：付出 ${before - run.act} 行動值，點數 ×2 → ${card.value}`);
  }
  if (card.type === "number" && card.dice === "kaleido") {
    // 萬花筒：複製手牌中點數最高卡的臨時複製品（每回合限生 1 張，防連鎖無限複製）
    if ((battle.kaleidoSpawnsThisRound || 0) >= 1) {
      log("🎆 萬花筒骰：本回合的複製次數已用完");
    } else if (battle.hand.length < currentHandSize()) {
      let bestCard = null;
      battle.hand.forEach(hc => {
        if (hc.type === "number" && (!bestCard || (hc.value || 0) > (bestCard.value || 0))) bestCard = hc;
      });
      if (bestCard) {
        battle.hand.push({ ...bestCard, uid: uidSeq++, temp: true });
        battle.kaleidoSpawnsThisRound = 1;
        log(`🎆 萬花筒骰：複製手牌最高點數卡（${bestCard.value}）的臨時複製品（每回合限 1 張）`);
      }
    }
  }
  // 雙子骰：複製一張同值臨時卡到手牌（每回合限生 1 張——
  // 複製品也帶雙子特性，不限次的話會「放複製品→再複製」無限循環）
  if (card.type === "number" && card.dice === "twin") {
    if ((battle.twinSpawnsThisRound || 0) >= 1) {
      log("👯 雙子骰：本回合的複製次數已用完");
    } else if (battle.hand.length < currentHandSize()) {
      battle.hand.push({ ...card, uid: uidSeq++, temp: true });
      battle.twinSpawnsThisRound = 1;
      log("👯 雙子骰：複製一張同值臨時卡到手牌（每回合限 1 張）");
    }
  }
  // 過載蓄力骰（primed）：打出即引爆——數值 ×3，並成為引爆波的波源
  if (card.type === "number" && card.dice === "charge" && card.primed) {
    card.value = Math.round((card.value || 0) * 3);
    log(`💥 過載蓄力骰引爆：數值 ×3 → ${card.value}`);
    shockwave(cellEl(r, c), "berserk", 220);
  }
  sfx.play("place");
  // v1.4.x 熔合預告：放卡後掃描相鄰組合，確認攻擊會自動合成的先講一聲
  if (typeof previewFieldMerge === "function") previewFieldMerge();
}

// 抽牌／重擲時決定數字卡的數值（幸運雙數骰只擲偶數）
function rollCardValue(card) {
  const minV = Number.isFinite(Number(card && card.min)) ? Number(card.min) : 1;
  const maxV = Number.isFinite(Number(card && card.max)) ? Math.max(minV, Number(card.max)) : minV;
  if (card && card.dice === "lucky_even") {
    const lo = Math.max(2, Math.ceil((minV || 2) / 2) * 2);
    const hi = Math.max(lo, Math.floor((maxV || 12) / 2) * 2);
    const evens = [];
    for (let v = lo; v <= hi; v += 2) evens.push(v);
    return evens.length ? evens[rand(evens.length)] : lo;
  }
  return randBetween(minV, maxV);
}

// 清掉某格上的卡（多格卡會整張一起移除）
function clearCardAt(r, c) {
  const card = battle.board[r][c];
  if (!card) return null;
  footprintOf(battle.board, card).forEach(p => { battle.board[p.r][p.c] = null; });
  card.anchor = null;
  return card;
}

// 收牌回手牌時釋放時鐘守衛的本回合名額，讓限制重新判定。
function releaseWardenPlacement(card) {
  if (!card || !hasMonsterTrait("warden")) return;
  const index = battle.wardenPlacedUids ? battle.wardenPlacedUids.indexOf(card.uid) : -1;
  if (index >= 0) battle.wardenPlacedUids.splice(index, 1);
}

/* ============================================================
 * 【戰鬥：玩家操作】
 * ============================================================ */
function selectHandCard(i) {
  // 手牌可能在渲染後被抽牌／融合／回手改動 → 索引失效時直接清空選取，
  // 絕不能「將錯就錯」選到另一張卡（否則下一次點棋盤會放下玩家沒選的卡）
  // v1.7.24：選取只動手牌高亮＋空白格 .targetable，棋盤不重建（handOnly）
  if (!(i >= 0 && i < battle.hand.length)) {
    battle.selectedHandIndex = -1;
    renderBattle({ handOnly: true, deferHints: true });
    return;
  }
  const pickedCard = battle.hand[i];
  if (typeof tutorialAllowHandCard === "function" && pickedCard && !tutorialAllowHandCard(pickedCard)) {
    log("請先把兩張「7」卡放到棋盤相鄰格進行熔合！");
    if (typeof errorShake === "function" && typeof handEl === "function") errorShake(handEl(i));
    return;
  }
  battle.selectedHandIndex = (battle.selectedHandIndex === i) ? -1 : i;
  renderBattle({ handOnly: true, deferHints: true });
  tutorialEvent("select", battle.hand[battle.selectedHandIndex]);
}

function placeOnCell(r, c) {
  if (battle.animating) return;
  const card = battle.hand[battle.selectedHandIndex];
  if (battle.selectedHandIndex < 0 || !card) {
    battle.selectedHandIndex = -1;
    log("請先點選手牌，再點空格放置。");
    renderBattle();
    return;
  }
  const chk = canPlaceAt(card, r, c);
  if (!chk.ok) {
    log(chk.msg);
    errorShake(cellEl(r, c));   // 非法位置：格子紅閃抖動
    return;
  }
  const handIdx = battle.hand.indexOf(card);
  battle.hand.splice(handIdx, 1);
  battle.selectedHandIndex = -1;
  if (placeCardAt(card, r, c) === false) {
    battle.hand.splice(handIdx, 0, card);   // 結算鎖擋下：卡片原封不動退回手牌
    renderBattle();
    return;
  }
  // v1.7.23：只重建這張卡的佔格＋八鄰域，其餘格與手牌照舊
  renderBattle({ deferHints: true });
  if (typeof checkpointBattle === "function") checkpointBattle();
  popCell(r, c);
  tutorialEvent("place", card);
}

function removeFromCell(r, c) {
  if (battle.animating) return;
  const card = clearCardAt(r, c);
  if (!card) return;
  battle.hand.push(card);
  releaseWardenPlacement(card);
  if (typeof tutorial !== "undefined" && tutorial.active && tutorial.stage === 2 &&
      !tutorial.confirmed && card && card.min === 7 && card.max === 7) {
    tutorial.s2Placed = Math.max(0, (tutorial.s2Placed || 0) - 1);
  }
  battle.selectedHandIndex = battle.hand.length - 1;
  // v1.7.23：這張卡空出來的格＋八鄰域（預覽數字／可熔合高光都可能變）
  renderBattle({ deferHints: true });
  if (typeof refreshGuide === "function" && typeof tutorial !== "undefined" && tutorial.active) refreshGuide();
  if (typeof checkpointBattle === "function") checkpointBattle();
}

function onDropCell(r, c, src) {
  if (!src || battle.animating) return;
  if (src.from === "hand") {
    // 以「被拖的那張卡」為準：DOM 上的 index 可能在拖曳途中因抽牌／融合／回手而位移，
    // 用舊 index 取牌會放下玩家根本沒選的另一張卡
    const card = (src.card && battle.hand.indexOf(src.card) >= 0) ? src.card : null;
    if (!card) {
      log("這張卡已經不在手牌裡，請重新拖曳。");
      errorShake(cellEl(r, c));
      return;
    }
    const chk = canPlaceAt(card, r, c);
    if (!chk.ok) {
      log(chk.msg);
      errorShake(cellEl(r, c));
      return;
    }
    const handIdx = battle.hand.indexOf(card);
    battle.hand.splice(handIdx, 1);
    battle.selectedHandIndex = -1;
    if (placeCardAt(card, r, c) === false) {
      battle.hand.splice(handIdx, 0, card);   // 結算鎖擋下：卡片原封不動退回手牌
      renderBattle();
      return;
    }
    // v1.7.23：只重建這張卡的佔格＋八鄰域，其餘格與手牌照舊
    renderBattle({ deferHints: true });
    if (typeof checkpointBattle === "function") checkpointBattle();
    popCell(r, c);
    tutorialEvent("place", card);
  } else {
    const { r: sr, c: sc } = src;
    if (sr === r && sc === c) return;
    const moving = battle.board[sr][sc];
    const target = battle.board[r][c];
    if (!moving) return;
    if (battle.frozenCells && (battle.frozenCells.has(sr + "," + sc) || battle.frozenCells.has(r + "," + c))) {
      log("凍結的格子不能換位。");
      errorShake(cellEl(r, c));
      return;
    }
    // v1.5.0 敵方棋子格不能被換位佔用（敵棋不在 battle.board 裡，必須單獨擋）
    if (typeof enemyAt === "function" && enemyAt(r, c)) {
      log("敵方棋子佔據這一格，不能把卡換過去。");
      errorShake(cellEl(r, c));
      return;
    }
    // 多格卡不做交換（形狀會重疊），請先拖回手牌
    const ms = cardShape(moving);
    const ts = target ? cardShape(target) : { w: 1, h: 1 };
    if (ms.w > 1 || ms.h > 1 || ts.w > 1 || ts.h > 1) {
      log("多格卡不能交換位置，請先拖回手牌再放置。");
      errorShake(cellEl(r, c));
      return;
    }
    battle.board[r][c] = moving;
    battle.board[sr][sc] = target;
    battle.board[r][c].anchor = { r, c };
    if (target) battle.board[sr][sc].anchor = { r: sr, c: sc };
    renderBattle({ deferHints: true });   // v1.7.24：換位回到全量重建（格層增量會漏格）
    if (typeof checkpointBattle === "function") checkpointBattle();
  }
}

function onDropHand(src) {
  if (!src || src.from !== "board") return;
  const card = clearCardAt(src.r, src.c);
  if (card) {
    battle.hand.push(card);
    releaseWardenPlacement(card);
    renderBattle({ deferHints: true });
    if (typeof checkpointBattle === "function") checkpointBattle();
  }
}

/* 小螢幕情報分頁：面板統一移入分頁列正下方的懸浮抽屜；桌面自動移回原位。 */
(function bindBattleMobileTabs() {
  if (typeof document === "undefined") return;
  const tabs = document.getElementById("battle-mobile-tabs");
  const drawer = document.getElementById("battle-mobile-drawer");
  const view = document.getElementById("battle-view");
  const fuse = document.getElementById("battle-fusion-hints");
  const side = document.getElementById("battle-side");
  if (!tabs || !drawer || !view || !fuse || !side) return;
  const left = fuse.parentNode;
  const right = side.parentNode;
  const shell = tabs.parentNode;
  const center = view.querySelector(".battle-center-col");
  const compactTurn = view.querySelector(".battle-compact-turn");
  const turn = left.querySelector(".player-turn-banner");
  const actions = right.querySelector(".battle-mobile-actions");
  const mq = typeof window.matchMedia === "function" ? window.matchMedia("(width < 1024px)") : null;
  const buttons = Array.from(tabs.querySelectorAll("[data-mtab]"));
  const relicCard = document.getElementById("side-relic-card");
  const damagePanel = document.getElementById("damage-panel");
  let activeTab = null;
  const syncPlacement = () => {
    if (!mq || mq.matches) {
      if (turn && compactTurn && turn.parentNode !== compactTurn) compactTurn.appendChild(turn);
      if (fuse.parentNode !== drawer) drawer.appendChild(fuse);
      // 窄螢幕：聖物卡留在右側容器（整個容器移入抽屜），分頁機制完全照舊
      if (relicCard && side && relicCard.parentNode !== side) {
        side.insertBefore(relicCard, damagePanel && damagePanel.parentNode === side ? damagePanel : null);
      }
      if (side.parentNode !== drawer) drawer.appendChild(side);
      if (actions && center && actions.parentNode !== center) center.appendChild(actions);
    } else {
      if (turn && turn.parentNode !== left) left.prepend(turn);
      if (fuse.parentNode !== left) left.appendChild(fuse);
      // 桌機：聖物卡移到左欄「本回合可熔合」正下方
      if (relicCard && left && relicCard.parentNode !== left) left.appendChild(relicCard);
      if (side.parentNode !== right) right.prepend(side);
      if (actions && actions.parentNode !== right) right.appendChild(actions);
    }
  };
  const apply = (tab) => {
    activeTab = tab;
    for (const button of buttons) {
      const key = button.getAttribute("data-mtab");
      view.classList.toggle("mtab-" + key, key === tab);
      button.setAttribute("aria-expanded", String(key === tab));
    }
    view.classList.toggle("mtab-open", Boolean(tab));
    // 離開「乘區·戰報」或收合抽屜時，強制收合戰鬥日誌，避免殘留在其他分頁。
    if (tab !== "mult") {
      const logWrap = document.getElementById("log-wrap");
      const logBtn = document.getElementById("log-btn");
      if (logWrap) {
        logWrap.classList.remove("open", "is-closing");
        logWrap.classList.add("collapsed");
        logWrap.inert = true;
        logWrap.setAttribute("aria-hidden", "true");
      }
      if (logBtn) logBtn.setAttribute("aria-expanded", "false");
    }
  };
  tabs.addEventListener("click", (event) => {
    const button = event.target && event.target.closest ? event.target.closest("[data-mtab]") : null;
    if (!button) return;
    const tab = button.getAttribute("data-mtab");
    // 教學鎖定的分頁（battle.tutorialHoldTab）不接受「再點一次收合」，避免高亮目標消失
    if (activeTab === tab && battle.tutorialHoldTab === tab) return;
    battle.tutorialTabOpened = false;   // 玩家親自操作後，抽屜改回玩家掌控
    apply(activeTab === tab ? null : tab);   // 再點同一分頁即收合
  });
  document.addEventListener("pointerdown", event => {
    // 教學把某個分頁鎖住時（battle.tutorialHoldTab），點擊抽屜外不自動收合，
    // 否則玩家一碰棋盤，教學高亮的配方就被收起來。
    if (battle.tutorialHoldTab && activeTab === battle.tutorialHoldTab) return;
    if (activeTab && !shell.contains(event.target)) apply(null);
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !activeTab) return;
    if (battle.tutorialHoldTab === activeTab) return;   // 教學鎖定中，Esc 也不收合
    const opener = buttons.find(button => button.getAttribute("data-mtab") === activeTab);
    apply(null);
    if (opener && view.getClientRects().length) opener.focus({ preventScroll: true });
  });
  syncPlacement();
  apply(null);
  // 教學（js/tutorial.js）在窄螢幕需要真的切到 [熔合] 分頁，才能高亮抽屜內的配方
  battle.mobileTabApply = apply;
  if (mq && mq.addEventListener) {
    mq.addEventListener("change", () => { syncPlacement(); apply(null); });
  }
})();
