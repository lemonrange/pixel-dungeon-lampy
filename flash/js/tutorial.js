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

/* v1.5.5：文案極簡化——「動作指令＋核心重點」，每句 ≤ 25 字、每步 1～2 句。
 *   **關鍵字** 會在提示框內渲染成亮色粗體（guideMarkup），玩家掃一眼就懂。 */
const TUTORIAL_TEXT = {
  // v1.7.5：白話動作導向版——每步先講「做什麼」，再補規則與原因；名詞統一「暗紅敵棋／敵人」
  stageTour: "右側 **DAMAGE** 是本回合總傷，右上**戰報**可往下滑回顧。" +
    "場上的藍、紅卡會**留在原地**，也能和相鄰新卡**熔合**升級！",
  pick: "第一步：點擊發光的 **藍色數字卡**，卡上的數字就是傷害！",
  board: "第二步：點 **白色空格** 放牌（**紫格**是敵人，現在放牌不會被偷襲）。" +
    "按攻擊前都能隨時拖曳換位，或拖回下方手牌區收回！",
  mech: "**紅色**是輔助卡，會讓 **上下左右** 相鄰的卡片傷害變高。" +
    "注意：它也會強化旁邊的敵人，請放在藍卡旁邊並遠離敵人！",
  item: "**白色**是「狙擊」物品卡，放上棋盤任何空格，這回合全場總傷變 **×1.5**！" +
    "結算後會消耗並從牌組移除，不進棄牌堆。",
  confirm: "準備好了就按「**確認攻擊**」！每張卡會自動打離它最近的敵人，" +
    "多出來的傷害會當場轉彎打下一隻怪！",
  repeat: "敵人還沒死！把剩下的手牌補上去（兩張可**熔合**的卡放**上下左右**相鄰會合體變強，" +
    "配方看左上角），再按「**確認攻擊**」！已使用的物品卡不會回到手牌。",
  // v1.7.8：兩場漸進式教學——第一戰三色＋HP，第二戰專攻熔合
  stage2Bridge: "第一戰過關！接下來進入**第二場教學戰**，燈燈教你把兩張卡**熔合**成更強的新卡！",
  s2Fuse1: "先看左上角！這裡會列出目前手牌的**可熔合配方**，兩張合起來會變成更強的新卡！",
  s2Fuse2: "把這兩張可熔合的卡放到棋盤**上下左右**相鄰格，看到合體預覽線就代表排對位置囉！",
  s2Fuse3: "排好就按「**確認攻擊**」！結算時兩張卡先**熔合升級**，對敵方全體打出**合體瞬發濺射**（下限和＋樓層輪次微加成），再補超高傷害！",
  s2Repeat: "敵人還沒倒！把剩下的卡補上棋盤，再按一次「**確認攻擊**」收尾！",
  fuseHint: "左上角亮起**可熔合配方**囉！把這兩張卡放在**上下左右**相鄰格，" +
    "按「**確認攻擊**」就會合體變強！",
  mapIntro: "歡迎來到地城地圖！點選相鄰節點前進：戰鬥、**精英**、商店、鍛造、" +
    "**聖泉**、競技、休息，最後挑戰 **BOSS**！",
};

/* 提示框高亮：**關鍵字** → 亮色粗體；textContent 同步寫純文字當降級路徑 */
function guidePlain(text) {
  return String(text).replace(/\*\*/g, "");
}
function guideMarkup(text) {
  // 內嵌樣式：高亮不依賴 style.css（共用工作樹中 CSS 常被其他 session 重寫）
  return String(text).replace(/\*\*(.+?)\*\*/g, '<b class="hl" style="color:#d6253d;font-weight:bold">$1</b>');
}

/* 勝利後的總結頁（按「下一步」翻頁；最後一頁按鈕＝完成教學）
 *   v1.5.5：同樣壓到 1～2 句，並改寫成 5×5 共用棋盤的現行規則
 *   （舊版 4×4 佈局、休息點手動熔合等過時說明已刪除）。 */
const TUTORIAL_SUMMARY = [
  {
    text: "**藍色**＝留場攻擊、**紅色**＝強化上下左右（小心照到敵人）、**白色**＝放盤生效後永久移除；" +
      "相鄰同類卡放一起還能**熔合**變強！",
    focus: null,
  },
  {
    text: "左上角數字＝**HP（生命值）**，放牌不扣 HP，按確認結算與挨打才會扣；歸零前清場即過關！",
    focus: "player-hp-wrap",
  },
];

const tutorial = {
  active: false,
  stage: 1,           // v1.7.8：1＝三色基礎戰、2＝熔合專場
  s2Placed: 0,        // 第二戰已放上棋盤的卡數（驅動 3 步引導）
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
  tutorialForcedThisPage = true;   // 本次開頁的教學已經播過
  tutorial.active = true;
  tutorial.stage = 1;
  tutorial.s2Placed = 0;
  battle.tutorialStage = 1;   // v1.7.8：第 1 戰（三色基礎）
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
  // v1.7.7：牌組尾端補「一組可熔合卡」（兩張同點 4 卡）——
  //   第一輪照舊只教三色卡，第二輪抽到第二張 4 就能在左上角面板真實看到亮起的配方。
  run.deck = [
    makeCard({ type: "number", min: 5, max: 5 }),
    makeCard({ type: "number", min: 6, max: 6 }),
    makeCard({ type: "number", min: 3, max: 3, dice: "supernova" }),
    makeCard({ type: "mech", mech: "berserk" }),
    makeCard({ type: "func", func: "pierce" }),
    makeCard({ type: "number", min: 4, max: 4 }),
    makeCard({ type: "number", min: 4, max: 4 }),
  ];
  battle.tutorial = true;
  startBattle("normal");
  // 教學怪物：弱化史萊姆——1 顆棋子站上排中央（12 血、攻擊 2），照著指示打一定贏
  battle.monsterType = "slime";
  battle.enemyPieces = [{
    id: "ep0", owner: "enemy", r: 0, c: 2,
    attack: 2, hp: 12, maxHp: 12, icon: "monster", alive: true,   // icon 走 PX_GRIDS 的怪物 key（"slime" 不存在 → 教學怪會空白）
  }];
  battle.monsterMaxHp = 12;
  battle.monsterHp = 12;
  battle.monsterDmg = 2;
  battle.monsterIntent = { icon: "🗡️", name: "攻擊", value: 2 };
  updateBattleBars();
  renderBattle();
  document.getElementById("log").innerHTML = "";
  log(guideMarkup(`教學關卡：跟著燈燈排陣吧！左上角 **${run.act}** 是你的 **HP（生命值）**，歸零前清光敵人就贏了！`));
  const mdef = MONSTER_TYPES[battle.monsterType];
  log(guideMarkup(`${mdef.name}（**紫色敵棋**）站在棋盤最上面了！回合結束時牠會反擊，這隻會打你 **${battle.monsterDmg}** 點。`));
  refreshGuide();
}

// 依目前的完成度決定提示內容（順序不拘，玩家先做哪個都可以）
function refreshGuide() {
  // v1.7.8：第二戰只教熔合——先配方面板 → 相鄰擺放 → 確認攻擊
  if (tutorial.active && tutorial.stage === 2 && !battle.gameOver) {
    tutorial.step = 10 + Math.min(2, tutorial.s2Placed || 0);
    if (tutorial.confirmed) {
      showGuide(TUTORIAL_TEXT.s2Repeat, "hand");
    } else if ((tutorial.s2Placed || 0) <= 0) {
      showGuide(TUTORIAL_TEXT.s2Fuse1, "battle-fusion-hints");
    } else if ((tutorial.s2Placed || 0) === 1) {
      showGuide(TUTORIAL_TEXT.s2Fuse2, "board");
    } else {
      showGuide(TUTORIAL_TEXT.s2Fuse3, "confirm-btn");
    }
    return;
  }
  if (!tutorial.active || battle.gameOver) return;
  const f = tutorial.flags;
  // v1.5.0 一鏡到底：結算後第一次回到主戰場 → 導覽 DAMAGE 面板／敵方棋子（只播一次）
  if (battle.round > 0 && !tutorial.stageTourDone) {
    tutorial.stageTourDone = true;
    showGuide(TUTORIAL_TEXT.stageTour, "damage-panel");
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
    // v1.7.4：白色物品卡獨立聚焦（不再與紅色機制卡共用同一排金框）
    showGuide(TUTORIAL_TEXT.item, "hand-item");
  } else {
    tutorial.step = 4;
    // v1.7.7：按過一次確認後，若盤面上真的有可熔合配對 → 先把焦點帶到左上角配方面板；
    //   沒有配對就維持原本的補牌提示（絕不講不存在的配方）。
    const hasPair = (typeof fuseReadyCells === "function") &&
      !battle.fieldMergeUsed && fuseReadyCells().size > 0;
    if (tutorial.confirmed && hasPair) {
      showGuide(TUTORIAL_TEXT.fuseHint, "battle-fusion-hints");
    } else {
      showGuide(tutorial.confirmed ? TUTORIAL_TEXT.repeat : TUTORIAL_TEXT.confirm,
        tutorial.confirmed ? "hand" : "confirm-btn");
    }
  }
}

// 顯示提示框；btnText 為空時不顯示按鈕（靠玩家動作推進）
function showGuide(text, focusId, btnText) {
  // v1.5.6：英文模式把教學文案（含 ** 高亮標記的 key）換成 EN，guideMarkup 照常渲染紅色粗體
  if (typeof I18N !== "undefined" && I18N.active && I18N.active()) text = I18N.t(text);
  const box = document.getElementById("guide");
  if (!box) return;
  const wasHidden = box.classList && (box.classList.contains("hidden") ||
    (typeof isDeckDrawerPopupClosing === "function" && isDeckDrawerPopupClosing(box)));
  if (wasHidden && typeof openDeckDrawerPopup === "function") {
    openDeckDrawerPopup(box, box, { backdrop: false });
  } else {
    box.classList.remove("hidden");
  }
  const txt = document.getElementById("guide-text");
  if (txt) {
    // 先寫純文字（無 innerHTML 的環境／測試可讀），再渲染亮色粗體高亮
    txt.textContent = guidePlain(text);
    if (typeof txt.innerHTML === "string" || "innerHTML" in txt) {
      txt.innerHTML = guideMarkup(text);
    }
  }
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
  if (box) {
    const isVisible = box.classList && !box.classList.contains("hidden");
    if (isVisible && typeof closeDeckDrawerPopup === "function") {
      closeDeckDrawerPopup(box, box, null, { backdrop: false });
    } else {
      box.classList.add("hidden");
    }
  }
  setGuideFocus(null);
  setTutDropHints(false);   // v1.7.6：收起提示時一併關掉綠色可放格
}

// 高亮目前該操作的區塊（粗金框 + 呼吸動畫），並把箭頭移到該元素旁
// v1.7.4：焦點解析——"hand-item" 指向手牌裡那張白色物品卡（找不到才退回紅色那排）
function resolveFocusEl(id) {
  if (!id) return null;
  if (id === "hand-item") {
    const cardEl = (typeof document.querySelector === "function")
      ? document.querySelector("#hand .card.func") : null;
    // 只認真正的手牌卡節點（測試/空畫面會回傳空殼元素）
    if (cardEl && cardEl.classList && cardEl.classList.contains("card")) return cardEl;
    return document.getElementById("hand-red") || document.getElementById("hand");
  }
  return document.getElementById(id);
}

// v1.7.6：焦點視覺升級——除了舊的 .guide-focus（測試契約），再掛 .tut-focus
//   （4px 亮紅外框＋金黃光暈呼吸），並在 board 階段把可放的空格標成綠色虛線。
function setTutDropHints(on) {
  const boardEl = document.getElementById("board");
  if (!boardEl || !boardEl.classList) return;
  boardEl.classList.toggle("tut-drop-hint", !!on);
}

function setGuideFocus(id) {
  if (tutorial.focusEl && tutorial.focusEl.classList) {
    tutorial.focusEl.classList.remove("guide-focus", "tut-focus");
  }
  tutorial.focusEl = resolveFocusEl(id);
  if (tutorial.focusEl && tutorial.focusEl.classList) {
    tutorial.focusEl.classList.add("guide-focus");
    tutorial.focusEl.classList.add("tut-focus");
  }
  setTutDropHints(id === "board");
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
  if (tutorial.stage === 2) {
    if (name === "place" && card) tutorial.s2Placed = (tutorial.s2Placed || 0) + 1;
    else if (name === "confirm") {
      tutorial.confirmed = true;
      hideGuide();
      waitSettlementDone(() => {
        if (!tutorial.active || battle.gameOver) return;
        refreshGuide();
      });
      return;
    }
    refreshGuide();
    return;
  }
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
  sfx.play("victory");
  victoryConfetti(24);
  if (tutorial.stage === 1) {
    // v1.7.8：第一戰只給過場，不跳總結——按鈕進第二戰（熔合專場）
    tutorial.step = 5;
    showGuide(TUTORIAL_TEXT.stage2Bridge, null, "進入第二戰：學習熔合");
    return;
  }
  tutorial.step = 6;
  showSummaryPage(0);   // 兩戰都過：正式 2 頁勝利總結
}

/* ============================================================
 * 【教學第二戰：熔合專場】（v1.7.8）
 *   牌組刻意給「兩張同點 7 卡」＋一張 6 卡：開局左上角面板就會亮起
 *   可熔合的升級配方；敵棋 18 HP／反擊 2：濺射 14 後還留 4 血，讓合體產物補上最後一擊。
 * ============================================================ */
function startTutorialStage2() {
  tutorial.stage = 2;
  battle.tutorialStage = 2;
  tutorial.s2Placed = 0;
  tutorial.step = 10;
  tutorial.done = false;
  tutorial.confirmed = false;
  tutorial.flags = { number: false, mech: false, item: false };
  run.deck = [
    makeCard({ type: "number", min: 7, max: 7 }),
    makeCard({ type: "number", min: 7, max: 7 }),
    makeCard({ type: "number", min: 6, max: 6 }),
  ];
  battle.tutorial = true;
  startBattle("normal");
  battle.monsterType = "slime";
  battle.enemyPieces = [{
    id: "ep0", owner: "enemy", r: 0, c: 2,
    attack: 2, hp: 18, maxHp: 18, icon: "monster", alive: true,
  }];
  battle.monsterMaxHp = 18;
  battle.monsterHp = 18;
  battle.monsterDmg = 2;
  battle.monsterIntent = { icon: "🗡️", name: "攻擊", value: 2 };
  updateBattleBars();
  renderBattle();
  document.getElementById("log").innerHTML = "";
  log(guideMarkup("教學第二戰：左上角亮起**可熔合配方**了！試著把兩張卡合體成更強的新卡吧！"));
  log("🎓 教學第二戰：把兩張同點卡放**上下左右**相鄰格，按確認攻擊就會熔合！");
  refreshGuide();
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
  if (tutorial.stage === 1) { startTutorialStage2(); return; }   // v1.7.8：過場 → 第二戰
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
  markTutorialSeen();   // 跳過或完成都算看過：下次開啟不再自動彈出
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
  if (typeof clearBattleFx === "function") clearBattleFx();
  updateHud();
  if (typeof renderMetaProgression === "function") renderMetaProgression();
  if (typeof metaLampLine === "function") {
    const quotes = [
      "教學完成！點「開始冒險」選擇標準模式或深淵戒律，再正式出征。",
      "歡迎回來！燈燈已準備好，去選擇你的下一場挑戰吧。",
    ];
    metaLampLine(quotes[Math.floor(Math.random() * quotes.length)]);
  }
  if (typeof cleanupReturnToTitle === "function") cleanupReturnToTitle();
  showScreen("title");
}

/* ============================================================
 * 【地圖首入導覽】（v1.7.4）教學結束、第一次踏上地城地圖時，
 *   由燈燈介紹一次八種節點圖示；點任何地方或 8 秒後自動收起。
 *   只在真實瀏覽器排程（測試沙盒沒有 rAF），不干擾既有斷言。
 * ============================================================ */
let mapIntroShown = false;
let mapIntroTimer = null;

function scheduleMapIntro() {
  if (mapIntroShown || typeof requestAnimationFrame !== "function") return;
  mapIntroShown = true;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (tutorial.active) return;   // 又進了教學：不要疊提示
    showGuide(TUTORIAL_TEXT.mapIntro, "screen-map");
    const dismiss = () => {
      if (mapIntroTimer) clearTimeout(mapIntroTimer);
      mapIntroTimer = null;
      hideGuide();
    };
    if (typeof document.addEventListener === "function") {
      // 等這一輪點擊（完成教學）冒泡完再掛，避免立刻被自己收掉
      setTimeout(() => document.addEventListener("click", dismiss, { once: true }), 0);
    }
    if (typeof setTimeout === "function") mapIntroTimer = setTimeout(dismiss, 8000);
  }));
}

/* ===== v1.5.5：「跳過教學」記憶與「重看新手教學」入口 =====
 *   tutorialSeenKey 寫入 localStorage：玩家按過「跳過教學」或走完總結，
 *   下次開遊戲就不再強制播教學（選項面板可按「重看新手教學」重播）。
 *   localStorage 不存在（無痕／測試環境）時一律視為「沒看過」，功能不報錯。 */
/* ===== v1.5.6：修復「一進遊戲直接跳過新手教學」 =====
 *   舊 key `pixelDungeon.tutorialSeen` 在 v1.5.5 上線後被任何一次「跳過」永久寫入，
 *   且之後玩家點「開始遊戲」就再也看不到教學（含全新一輪、清進度重玩都一樣）——這是回歸 bug。
 *   改版成帶版本號的 key：舊殘留值一律視為「沒看過」，所有玩家至少恢復一次教學；
 *   新 key 只由本版 finishTutorial()（跳過／走完總結）寫入，行為語意維持「看過就不再自動彈」。 */
const TUTORIAL_SEEN_KEY = "pixelDungeon.tutorialSeen.v156";

// 每次「重新開啟頁面」的第一場一律播教學：localStorage 只在同一次開頁的第二次之後生效，
// 避免玩家（或舊版殘留）標記過一次後，教學就永遠不再出現。
let tutorialForcedThisPage = false;

function tutorialShouldAutoStart() {
  if (!tutorialForcedThisPage) return true;   // 本次開頁第一場：無條件播
  try {
    if (typeof localStorage === "undefined" || !localStorage) return true;
    return localStorage.getItem(TUTORIAL_SEEN_KEY) !== "1";
  } catch (e) {
    return true;
  }
}

function markTutorialSeen() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return;
    localStorage.setItem(TUTORIAL_SEEN_KEY, "1");
  } catch (e) { /* 私密模式／額度滿：忽略，不影響遊戲 */ }
}

// 選項面板的「重看新手教學」：清掉記憶並立刻重播（正式進度由 startTutorial 存檔還原）
function replayTutorial() {
  try {
    if (typeof localStorage !== "undefined" && localStorage) {
      localStorage.removeItem(TUTORIAL_SEEN_KEY);
    }
  } catch (e) { /* 忽略 */ }
  if (typeof closeOptions === "function") closeOptions();
  if (tutorial.active) return;   // 已經在教學中就不要再疊一層
  startTutorial();
}
