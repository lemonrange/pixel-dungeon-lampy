"use strict";

/* ============================================================
 * 【教學關卡】吉祥物「燈燈」帶玩家打第一場戰鬥
 *   實作階段（動作驅動）：藍色數字卡 → 紅色機制卡 → 白色物品卡 → 確認攻擊
 *   結算後第一次停在觀戰鏡頭：導覽 DAMAGE 面板／戰鬥日誌／怪物陣型
 *   勝利後：多頁總結（三色卡＋拖曳回顧 → 行動值 → 地圖節點），按「下一步」翻頁
 *   每個步驟都會用金框（guide-focus）＋呼吸箭頭（#guide-arrow）標註正在說明的元素
 *
 *   startTutorial()     主畫面「開始遊戲」→ 教學戰鬥
 *   tutorialEvent(name, card)  戰鬥流程回報事件 select / place / item / confirm
 *   tutorialVictory()   教學戰鬥勝利（不發金幣、不進獎勵畫面）
 *   tutorialNext()     總結翻頁；最後一頁按鈕＝結束教學
 *   finishTutorial()    收尾：還原正式牌組與地圖，回到地圖畫面
 * ============================================================ */

const TUTORIAL_TEXT = {
  stageTour: "剛剛那一擊的總傷害顯示在右邊的 DAMAGE 面板；右上的戰鬥日誌記錄每一步結算。" +
    "怪物頭像下的小盤面是它的「攻擊陣型」——上面的卡會算成它下回合扣你行動值的傷害。" +
    "點一下躺在地上的棋盤，回到出牌畫面繼續。",
  stage: "怪物頭像下的小盤面是它的「攻擊陣型」——上面的卡會算成它打你的傷害。" +
    "點一下躺在地上的棋盤，回到出牌畫面繼續。",
  pick: "嗨！我是燈燈，地牢裡的小提燈。先點一張藍色手牌——卡片上的數字就是它的傷害。",
  board: "點棋盤上任何一格，把它放下。之後想換位置，直接拖曳就能換位；拖回手牌區可以收回。" +
    "放卡前會先預覽：綠框＝可放、紅框＝不行。",
  mech: "紅色是機制卡，不會自己打人，但會強化旁邊的數字卡。把「狂暴」放到數字卡旁邊，周圍數字 ×2。",
  item: "白色是物品卡，每回合會自動回到手上，不佔抽牌名額——把它放到棋盤上，按「確認攻擊」時才會生效。點「狙擊」，本回合總傷害 ×1.5 且無視減傷；觸發一次後這一回合就用掉了，下一回合還會再發回手上。",
  confirm: "最後按「確認攻擊」，棋盤上的卡會一起打向怪物。超新星骰要貼著數字卡放——引爆波才掃得到旁邊的卡。",
  repeat: "不錯！怪物還沒倒下。把手上剩下的卡都放上棋盤（超新星骰貼著數字卡），再按一次「確認攻擊」看看連鎖引爆。",
};

/* 勝利後的總結頁（按「下一步」翻頁；最後一頁按鈕＝完成教學） */
const TUTORIAL_SUMMARY = [
  {
    text: "打倒了！複習一下：藍色＝傷害、紅色＝強化周圍的卡、白色＝物品卡（每回合自動入手，放上棋盤生效一次，回合結束收回）。" +
      "拖曳可以換位置、拖回手牌區可以收回；放置前的綠框＝可放、紅框＝不行；星號閃爍＝這格會被機制影響。" +
      "結算時每張卡落地會累積「連鎖 ×N」、音調越來越高；超新星骰貼著數字卡放，會引爆周圍追射一輪——盤面炸開就是這款遊戲的爽感來源。" +
      "出牌時右側的 👁 按鈕可以隨時回到觀戰鏡頭看怪物陣型。",
    focus: null,
  },
  {
    text: "畫面左邊那條藍色長條是你的「行動值」（AP）：怪物每回合攻擊會扣它，水位下降就是行動值變少。" +
      "歸零之後你還能把那個回合打完——但如果那一擊打不死怪物，就會失敗。" +
      "每打贏一場都會恢復行動值，擊倒愈多怪物、恢復愈多。",
    focus: "player-hp-wrap",
  },
  {
    text: "地圖上有七種地點：⚔️ 戰鬥／💀 精英（更強、獎勵更好）／🔥 鍛造爐（融合卡牌）／⛲ 聖泉（恢復行動值）／" +
      "🏟️ 競技場（高風險高報酬）／🏕️ 休息（升級・刪牌・熔合卡牌）／👑 BOSS。" +
      "沿著路線往上走，打倒每輪最後的 BOSS 就進入下一輪，怪物會愈來愈強。",
    focus: null,
  },
];

const tutorial = {
  active: false,
  step: 0,
  done: false,
  confirmed: false,   // 按過至少一次「確認攻擊」（提示改用 repeat 文字）
  stageTourDone: false, // 結算後第一次觀戰鏡頭的畫面導覽已播過
  summaryIndex: 0,    // 勝利後總結頁的頁碼
  flags: { number: false, mech: false, item: false },
  saved: null,
  focusEl: null,
};

function startTutorial() {
  tutorial.active = true;
  tutorial.step = 0;
  tutorial.done = false;
  tutorial.confirmed = false;
  tutorial.stageTourDone = false;
  tutorial.summaryIndex = 0;
  tutorial.flags = { number: false, mech: false, item: false };
  // 記下正式開局的狀態，教學結束後原樣還原
  tutorial.saved = {
    deck: run.deck.map(c => ({ ...c })),
    act: run.act,
    slain: run.slain,
    gold: run.gold,
    cycle: run.cycle,
    layer: run.layer,
    nodeIndex: run.nodeIndex,
    reachable: run.reachable.map(n => ({ ...n })),
    map: run.map,
  };
  // 教學牌組：兩張數字（藍）、一張機制（紅）、一張道具（白）＋超新星骰（名場面用）
  // 最後一擊的劇本：超新星骰貼著數字卡 → 齊射＋連鎖計數＋音調遞升＋引爆波收尾
  run.deck = [
    makeCard({ type: "number", min: 5, max: 5 }),
    makeCard({ type: "number", min: 6, max: 6 }),
    makeCard({ type: "number", min: 3, max: 3, dice: "supernova" }),
    makeCard({ type: "mech", mech: "berserk" }),
    makeCard({ type: "func", func: "pierce" }),
  ];
  battle.tutorial = true;
  startBattle("normal");
  // 教學怪物：弱化史萊姆（12 HP、每回合只打 2），照著指示打一定贏
  battle.monsterType = "slime";
  buildMonsterFormation({ cardsMin: 1, cardsMax: 2, diceMax: 2, mechChance: 0 });
  battle.monsterMaxHp = 12;
  battle.monsterHp = 12;
  battle.monsterDmg = 2;
  battle.monsterIntent = { icon: "🗡️", name: "攻擊", value: 2 };
  updateBattleBars();
  renderBattle();
  document.getElementById("log").innerHTML = "";
  log("🎓 教學關卡：照著燈燈的指示操作吧！");
  const mdef = MONSTER_TYPES[battle.monsterType];
  log(`👹 ${mdef.name}：攻擊陣型下回合造成 ${battle.monsterDmg} 傷害`);
  refreshGuide();
}

// 依目前的完成度決定提示內容（順序不拘，玩家先做哪個都可以）
function refreshGuide() {
  if (!tutorial.active || battle.gameOver) return;
  const f = tutorial.flags;
  // 觀戰鏡頭（結算完／玩家自己切回來）：手牌與按鈕在這個鏡頭看不到，
  // 一律先請玩家點棋盤回出牌畫面，順便解釋眼前看得到的怪物陣型
  if (battle.view === "stage") {
    tutorial.step = 0;
    // 結算後第一次停在觀戰鏡頭：導覽 DAMAGE 面板／戰鬥日誌（箭頭指向面板）；之後回短提示
    if (battle.round > 0 && !tutorial.stageTourDone) {
      tutorial.stageTourDone = true;
      showGuide(TUTORIAL_TEXT.stageTour, "damage-panel");
    } else {
      showGuide(TUTORIAL_TEXT.stage, "monster-board");
    }
    return;
  }
  if (!f.number) {
    const picked = battle.selectedHandIndex >= 0;
    tutorial.step = picked ? 1 : 0;
    // 正在說明的是「藍色數字卡」→ 金框＋箭頭對準藍色那排
    showGuide(picked ? TUTORIAL_TEXT.board : TUTORIAL_TEXT.pick, picked ? "board" : "hand-blue");
  } else if (!f.mech) {
    tutorial.step = 2;
    // 正在說明的是「紅色機制卡」→ 對準紅色那排
    showGuide(TUTORIAL_TEXT.mech, "hand-red");
  } else if (!f.item) {
    tutorial.step = 3;
    // 物品卡跟機制卡一起躺在紅色那排，直接對準手牌區
    showGuide(TUTORIAL_TEXT.item, "hand-red");
  } else {
    tutorial.step = 4;
    // 按過一次確認後提示改為 repeat：怪物還沒倒，繼續放卡再打
    showGuide(tutorial.confirmed ? TUTORIAL_TEXT.repeat : TUTORIAL_TEXT.confirm,
      tutorial.confirmed ? "hand" : "confirm-btn");
  }
}

// 顯示提示框；btnText 為空時不顯示按鈕（靠玩家動作推進）
function showGuide(text, focusId, btnText) {
  const box = document.getElementById("guide");
  if (!box) return;
  box.classList.remove("hidden");
  document.getElementById("guide-text").textContent = text;
  const btn = document.getElementById("guide-btn");
  if (btn) {
    if (btnText) {
      btn.textContent = btnText;
      btn.classList.remove("hidden");
    } else {
      btn.classList.add("hidden");
    }
  }
  setGuideFocus(focusId);
}

function hideGuide() {
  const box = document.getElementById("guide");
  if (box) box.classList.add("hidden");
  setGuideFocus(null);
}

// 高亮目前該操作的區塊（粗金框 + 呼吸動畫），並把箭頭移到該元素旁
function setGuideFocus(id) {
  if (tutorial.focusEl && tutorial.focusEl.classList) {
    tutorial.focusEl.classList.remove("guide-focus");
  }
  tutorial.focusEl = id ? document.getElementById(id) : null;
  if (tutorial.focusEl && tutorial.focusEl.classList) {
    tutorial.focusEl.classList.add("guide-focus");
  }
  updateGuideArrow();
}

// 呼吸箭頭：標註「正在說明的那個東西」
// 位置用視覺座標（getBoundingClientRect）換算回 #app 本地座標——
// #app 有 fitScale 的 transform: scale，#guide-arrow 也掛在 #app 內，兩邊同一套座標
function updateGuideArrow() {
  const arrow = document.getElementById("guide-arrow");
  if (!arrow || !arrow.classList) return;
  const el = tutorial.focusEl;
  const app = document.getElementById("app");
  if (!el || !app || !el.getBoundingClientRect || !app.getBoundingClientRect ||
      (el.classList && el.classList.contains("hidden"))) {
    arrow.classList.add("hidden");
    return;
  }
  const appRect = app.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  // 元素不可見（display:none 或量不到大小）→ 藏箭頭
  if (!elRect || (elRect.width === 0 && elRect.height === 0)) {
    arrow.classList.add("hidden");
    return;
  }
  const s = (typeof lastScale === "number" && lastScale > 0) ? lastScale : 1;
  const left = (elRect.left - appRect.left) / s;
  const top = (elRect.top - appRect.top) / s;
  const w = elRect.width / s, h = elRect.height / s;
  arrow.classList.remove("point-down", "point-left");
  if (left >= 170) {
    // 一般情況：箭頭貼在元素左側，指向右
    arrow.style.left = Math.max(4, left - 22) + "px";
    arrow.style.top = (top + h / 2 - 9) + "px";
  } else if (h > w) {
    // 細長元素貼著畫面左邊（行動值長條）：箭頭移到元素右側，指向左
    arrow.classList.add("point-left");
    arrow.style.left = (left + w + 8) + "px";
    arrow.style.top = (top + h / 2 - 9) + "px";
  } else {
    // 元素太靠左（貼著提示框）：箭頭改到元素上方，指向下
    arrow.classList.add("point-down");
    arrow.style.left = (left + w / 2 - 9) + "px";
    arrow.style.top = Math.max(4, top - 22) + "px";
  }
  arrow.classList.remove("hidden");
}

function tutorialEvent(name, card) {
  if (!tutorial.active || battle.gameOver) return;
  if (name === "place" && card) {
    if (card.type === "number") tutorial.flags.number = true;
    else if (card.type === "mech") tutorial.flags.mech = true;
    else if (card.type === "func") tutorial.flags.item = true;   // 物品卡放到棋盤上才算學會
  } else if (name === "item") {
    tutorial.flags.item = true;
  } else if (name === "confirm") {
    tutorial.confirmed = true;
    hideGuide();
    waitSettlementDone(() => {
      if (!tutorial.active || battle.gameOver) return;   // 勝利由 tutorialVictory 接手
      refreshGuide();   // 結算停在觀戰鏡頭 → 提示點棋盤回出牌畫面；已教完 → repeat 文字
    });
    return;
  }
  refreshGuide();
}

// 等結算動畫結束（動畫期間不跳提示，避免擋住畫面）
function waitSettlementDone(done) {
  if (typeof setTimeout !== "function") return;
  const tick = () => {
    if (battle.animating) { setTimeout(tick, 120); return; }
    done();
  };
  setTimeout(tick, 120);
}

function tutorialVictory() {
  battle.active = false;
  battle.gameOver = true;
  tutorial.done = true;
  tutorial.step = 5;
  sfx.play("victory");
  victoryConfetti(24);
  showSummaryPage(0);   // 勝利後總結：第 1 頁（三色卡＋拖曳回顧）
}

// 顯示勝利後的總結頁；最後一頁的按鈕＝完成教學
function showSummaryPage(i) {
  tutorial.summaryIndex = i;
  const last = TUTORIAL_SUMMARY.length - 1;
  const page = TUTORIAL_SUMMARY[i] || TUTORIAL_SUMMARY[last];
  showGuide(page.text, page.focus, i >= last ? "完成教學，前往地圖" : "下一步");
}

// 總結翻頁（guide-btn 綁定在 main.js）：還沒翻完 → 下一頁；翻完 → 結束教學
function tutorialNext() {
  if (!tutorial.active || !tutorial.done) return;
  if ((tutorial.summaryIndex || 0) < TUTORIAL_SUMMARY.length - 1) {
    showSummaryPage((tutorial.summaryIndex || 0) + 1);
  } else {
    finishTutorial();
  }
}

function finishTutorial() {
  if (!tutorial.active) return;
  tutorial.active = false;
  battle.tutorial = false;
  hideGuide();
  const saved = tutorial.saved;
  tutorial.saved = null;
  if (saved) {
    run.deck = saved.deck;
    run.act = saved.act;
    run.slain = saved.slain;
    run.gold = saved.gold;
    run.cycle = saved.cycle;
    run.layer = saved.layer;
    run.nodeIndex = saved.nodeIndex;
    run.reachable = saved.reachable;
    run.map = saved.map;
  }
  battle.active = false;
  battle.gameOver = false;
  updateHud();
  renderMap();
  showScreen("map");
}
