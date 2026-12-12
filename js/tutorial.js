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
  board: "第二步：點 **空格** 放牌（**紫格**是敵人，現在放牌不會被偷襲）。" +
    "按攻擊前都能隨時拖曳換位，或拖回下方手牌區收回！",
  mech: "點選發光的 **紅色輔助卡**（放到棋盤才能繼續下一步）！它會讓 **上下左右** 相鄰的卡片傷害變高。",
  mechBoard: "把 **紅色輔助卡** 放到藍卡 **上下左右** 相鄰的 **空格**（注意：它也會強化旁邊的敵人，請遠離 **紫格敵人**）！",
  item: "點選發光的 **白色「狙擊」物品卡**（放到棋盤才能繼續下一步）！放上場這回合全場總傷變 **×1.5**。",
  itemBoard: "點棋盤任何 **空格** 放下「狙擊」物品卡（結算後會消耗並從牌組移除）！",
  confirm: "準備好了就按「**確認攻擊**」！每張卡會自動打離它最近的敵人，" +
    "多出來的傷害會當場轉彎打下一隻怪！",
  repeat: "敵人還沒死！把剩下的手牌補上去（兩張可**熔合**的卡放**上下左右**相鄰會合體變強，" +
    "配方看左上角），再按「**確認攻擊**」！已使用的物品卡不會回到手牌。",
  // v1.7.8：兩場漸進式教學——第一戰三色＋HP，第二戰專攻熔合
  stage2Bridge: "第一戰過關！接下來進入**第二場教學戰**，燈燈教你把兩張卡**熔合**成更強的新卡！",
  s2Fuse1: "先看左上角！這裡會列出手牌的**可熔合配方**：兩張 **「7」** 相鄰就會合體升級！",
  s2Pick1: "先點選（或拖曳）發光的 **「7」數字卡**（本關先放這兩張可熔合卡）！",
  s2Board1: "把第一張 **「7」卡** 放到棋盤任何 **空格**！",
  s2Pick2: "再點選（或拖曳）第二張 **「7」卡**，準備放到剛才那張 **上下左右** 相鄰格！",
  s2Fuse2: "放到第一張「7」卡 **上下左右** 相鄰的 **空格**，看到合體預覽線就代表排對位置囉！",
  s2Fuse3: "排好就按「**確認攻擊**」！結算時兩張卡先**熔合升級**，對敵方全體打出**合體瞬發濺射**（下限和＋樓層輪次微加成），再補超高傷害！",
  s2Repeat: "敵人還沒倒！把剩下的卡補上棋盤，再按一次「**確認攻擊**」收尾！",
  fuseHint: "左上角亮起**可熔合配方**囉！把這兩張卡放在**上下左右**相鄰格，" +
    "按「**確認攻擊**」就會合體變強！",
  mapIntro: "歡迎來到地城地圖！點選相鄰節點前進：戰鬥、**精英**、商店、鍛造、" +
    "**聖泉**、競技、休息，最後挑戰 **BOSS**！",
};

/* v1.8.0：雙端自適應——有精準游標（桌機滑鼠）沿用原版文案；
 *   無游標（手機／平板觸控）改寫成「輕點」動詞與頂部狀態欄／抽屜方位，
 *   避免「拖曳」等無法用手指完成的指令。 */
function tutorialHasFinePointer() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  try {
    return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  } catch (_) {
    return true;
  }
}

/* 觸控版僅列出與原版不同的步驟；未列出的（過場、地圖導覽、放白卡等）兩端一致。 */
const TUTORIAL_TEXT_TOUCH = {
  stageTour: "頂部狀態欄會顯示本回合總傷，點上方紅色「乘區·戰報」抽屜可回顧戰況。" +
    "場上的藍、紅卡會**留在原地**，也能和相鄰新卡**熔合**升級！",
  pick: "第一步：輕點下方發光的 **藍色數字卡**，卡上的數字就是傷害！",
  board: "第二步：點棋盤上的 **空格** 放牌（**紫格**是敵人，現在放牌不會被偷襲）。" +
    "按攻擊前點已放卡牌可選取換位，或點手牌區收回！",
  mech: "輕點下方發光的 **紅色輔助卡**（放到棋盤才能繼續下一步）！它會讓 **上下左右** 相鄰的卡片傷害變高。",
  mechBoard: "點選藍卡 **上下左右** 相鄰的 **空格** 放下紅色輔助卡（注意：它也會強化旁邊的敵人，請遠離 **紫格敵人**）！",
  item: "輕點下方發光的 **白色「狙擊」物品卡**（放到棋盤才能繼續下一步）！放上場這回合全場總傷變 **×1.5**。",
  confirm: "準備好了就點右下角「**確認攻擊**」！每張卡會自動打離它最近的敵人，" +
    "多出來的傷害會當場轉彎打下一隻怪！",
  repeat: "敵人還沒死！把剩下的手牌補上去（兩張可**熔合**的卡放**上下左右**相鄰會合體變強，" +
    "點上方「熔合」抽屜可看配方），再點「**確認攻擊**」！已使用的物品卡不會回到手牌。",
  s2Fuse1: "先看上方紅色「熔合」抽屜！這裡會列出手牌的**可熔合配方**：兩張 **「7」** 相鄰就會合體升級！",
  s2Pick1: "先輕點下方發光的 **「7」數字卡**（本關先放這兩張可熔合卡）！",
  s2Board1: "點棋盤任何 **空格**，放下第一張 **「7」卡**！",
  s2Pick2: "再輕點下方第二張 **「7」卡**，準備放到剛才那張 **上下左右** 相鄰格！",
  s2Fuse2: "點第一張「7」卡 **上下左右** 相鄰的 **空格**，看到合體預覽線就代表排對位置囉！",
  s2Fuse3: "排好就點「**確認攻擊**」！結算時兩張卡先**熔合升級**，對敵方全體打出**合體瞬發濺射**（下限和＋樓層輪次微加成），再補超高傷害！",
  s2Repeat: "敵人還沒倒！把剩下的卡補上棋盤，再點一次「**確認攻擊**」收尾！",
  fuseHint: "上方「熔合」抽屜亮起**可熔合配方**囉！把這兩張卡放在**上下左右**相鄰格，" +
    "點「**確認攻擊**」就會合體變強！",
};

function tutText(key) {
  if (!tutorialHasFinePointer() && typeof TUTORIAL_TEXT_TOUCH[key] === "string") {
    return TUTORIAL_TEXT_TOUCH[key];
  }
  return TUTORIAL_TEXT[key];
}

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
    textTouch: "頂部狀態欄紅心數字＝**HP（生命值）**，放牌不扣 HP，按確認結算與挨打才會扣；歸零前清場即過關！",
    focus: "player-hp-wrap",
  },
];

const tutorial = {
  active: false,
  stage: 1,           // v1.7.8：1＝三色基礎戰、2＝熔合專場
  s2Placed: 0,        // 第二戰已放上棋盤的卡數（驅動 3 步引導）
  s2RecipeAck: false, // 第二戰開局配方面板導覽已點擊確認
  step: 0,
  done: false,
  confirmed: false,   // 按過至少一次「確認攻擊」（提示改用 repeat 文字）
  stageTourDone: false, // 結算後第一次觀戰鏡頭的畫面導覽已播過
  introWait: false,     // 等待「戰鬥開始」與「第 1 回合」彈窗播完再顯示提示框
  tapAdvance: null,     // 非動作步驟的「點擊任意處繼續」回呼
  tapReady: false,
  tapArmTimer: null,
  summaryIndex: 0,    // 勝利後總結頁的頁碼
  flags: { number: false, mech: false, item: false },
  saved: null,
  _savedSnapshot: null,
  focusEl: null,
};

// Replay isolation only snapshots gameplay data; preserve Set/Map, prototypes,
// repeated references and cycles without serializing through JSON.
function tutorialCloneState(value, seen = new WeakMap()) {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  if (value instanceof Date) {
    const copy = new Date(value.getTime());
    seen.set(value, copy);
    return copy;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    value.forEach(item => copy.add(tutorialCloneState(item, seen)));
    return copy;
  }
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);
    value.forEach((item, key) => copy.set(tutorialCloneState(key, seen), tutorialCloneState(item, seen)));
    return copy;
  }
  const copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  Reflect.ownKeys(value).forEach(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      descriptor.value = tutorialCloneState(descriptor.value, seen);
    }
    if (descriptor) Object.defineProperty(copy, key, descriptor);
  });
  return copy;
}

function tutorialTakeSnapshot(mode) {
  const gameplay = tutorialCloneState({ run, battle });
  const screen = typeof SCREENS !== "undefined"
    ? SCREENS.find(name => document.getElementById("screen-" + name)?.classList.contains("active"))
    : null;
  const logEl = document.getElementById("log");
  return {
    mode,
    run: gameplay.run,
    battle: gameplay.battle,
    uidSeq,
    screen: screen || "title",
    boardDown: !!document.getElementById("battle-view")?.classList.contains("is-gauntlet"),
    logHtml: logEl ? logEl.innerHTML : "",
  };
}

function tutorialRestoreSnapshot(snapshot) {
  if (!snapshot || !snapshot.run || !snapshot.battle) return false;
  if (typeof pendingConfirmWait !== "undefined" && pendingConfirmWait) {
    pendingConfirmWait.cancel();
    pendingConfirmWait = null;
  }
  if (typeof battleStartTimer !== "undefined" && battleStartTimer) {
    clearTimeout(battleStartTimer);
    battleStartTimer = null;
  }
  if (typeof roundBannerTimer !== "undefined" && roundBannerTimer) {
    clearTimeout(roundBannerTimer);
    roundBannerTimer = null;
  }
  hideGuide();
  if (typeof clearBattleFx === "function") clearBattleFx({ resetFlip: true });
  const nextAnimGen = Math.max(battle.animGen || 0, snapshot.battle.animGen || 0) + 1;
  const nextFuseFxGen = Math.max(battle.fuseFxGen || 0, snapshot.battle.fuseFxGen || 0) + 1;
  const gameplay = tutorialCloneState({ run: snapshot.run, battle: snapshot.battle });
  const restoreObject = (target, source) => {
    Reflect.ownKeys(target).forEach(key => { delete target[key]; });
    Reflect.ownKeys(source).forEach(key => {
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (descriptor) Object.defineProperty(target, key, descriptor);
    });
  };
  restoreObject(run, gameplay.run);
  restoreObject(battle, gameplay.battle);
  battle.animGen = nextAnimGen;
  battle.fuseFxGen = nextFuseFxGen;
  uidSeq = Math.max(uidSeq, snapshot.uidSeq || 1);
  tutorial.active = false;
  tutorial.introWait = false;
  tutorial.done = false;
  tutorial.tapAdvance = null;
  tutorial.tapReady = false;
  if (tutorial.tapArmTimer) clearTimeout(tutorial.tapArmTimer);
  tutorial.tapArmTimer = null;
  if (typeof activateScreen === "function") activateScreen(snapshot.screen);
  if (snapshot.screen === "battle" && battle.active) {
    if (typeof setBattleView === "function") setBattleView(battle.view || "play", { silent: true });
    if (typeof renderBattle === "function") renderBattle();
    if (typeof updateBattleBars === "function") updateBattleBars();
    if (snapshot.boardDown && typeof setBoardLift === "function") setBoardLift(false);
  } else if (snapshot.screen === "map" && typeof renderMap === "function") {
    renderMap();
  }
  if (typeof updateHud === "function") updateHud();
  if (typeof renderMetaProgression === "function") renderMetaProgression();
  const logEl = document.getElementById("log");
  if (logEl) logEl.innerHTML = snapshot.logHtml || "";
  return true;
}

function tutorialUseIsolatedRun() {
  if (!tutorial._savedSnapshot) return;
  run.act = CONFIG.playerMaxAct;
  run.slain = 0;
  run.gold = 0;
  run.cycle = 1;
  run.passives = { hand: 0, recover: 0, shield: 0 };
  run.relics = [];
  run.shrineNextBattle = createShrinePending();
  run.handBase = CONFIG.handSize;
  run.playLimit = null;
  run.layer = -1;
  run.nodeIndex = -1;
  run.path = [];
  run.reachable = [];
  run.metaDepth = 0;
  run.metaEdicts = [];
  battle.shield = 0;
}

function tutorialSetFixedHand(stage) {
  const deck = run.deck || [];
  const used = new Set();
  const take = predicate => {
    const card = deck.find(candidate => !used.has(candidate.uid) && predicate(candidate));
    if (!card) return null;
    used.add(card.uid);
    const copy = { ...card };
    return copy.type === "number" && typeof processDrawnCard === "function"
      ? processDrawnCard(copy) : copy;
  };
  const opening = stage === 2
    ? [take(c => c.type === "number" && c.min === 7), take(c => c.type === "number" && c.min === 7), take(c => c.type === "number" && c.min === 6)]
    : [take(c => c.type === "number" && c.min === 5), take(c => c.type === "number" && c.min === 6),
      take(c => c.type === "number" && c.dice === "supernova"), take(c => c.type === "mech" && c.mech === "berserk"),
      take(c => c.type === "func" && c.func === "pierce")];
  battle.hand = opening.filter(Boolean);
  battle.drawPile = deck.filter(c => c.type === "number" && !used.has(c.uid)).map(c => ({ ...c }));
  battle.discardPile = [];
  battle.selectedHandIndex = -1;
  battle.pendingDeal = true;
}

function startTutorial() {
  if (!tutorial._savedSnapshot) tutorial._savedSnapshot = tutorialTakeSnapshot("initial");
  tutorial.active = true;
  tutorial.stage = 1;
  tutorial.s2Placed = 0;
  tutorial.s2RecipeAck = false;
  battle.tutorialStage = 1;   // v1.7.8：第 1 戰（三色基礎）
  tutorial.step = 0;
  tutorial.done = false;
  tutorial.confirmed = false;
  tutorial.stageTourDone = false;
  tutorial.introWait = (typeof __test === "undefined");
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
  tutorialUseIsolatedRun();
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
  tutorialSetFixedHand(1);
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
  if (tutorial.introWait) hideGuide();
  else refreshGuide();
}

function onTutorialIntroDone() {
  if (!tutorial.active || battle.gameOver) return;
  tutorial.introWait = false;
  refreshGuide();
}

// 依目前的完成度決定提示內容（順序不拘，玩家先做哪個都可以）
function refreshGuide() {
  if (tutorial.introWait) return;
  const selCard = battle.hand && battle.selectedHandIndex >= 0
    ? battle.hand[battle.selectedHandIndex] : null;
  // v1.7.8：第二戰只教熔合——先配方面板（點擊任意處繼續） → 選兩張「7」卡相鄰擺放 → 確認攻擊
  if (tutorial.active && tutorial.stage === 2 && !battle.gameOver) {
    tutorial.step = 10 + Math.min(2, tutorial.s2Placed || 0);
    const pickedS2 = !!(selCard && tutorialAllowHandCard(selCard));
    if (tutorial.confirmed) {
      showGuide(tutText("s2Repeat"), "hand");
    } else if ((tutorial.s2Placed || 0) <= 0 && !tutorial.s2RecipeAck) {
      showGuide(tutText("s2Fuse1"), "battle-fusion-hints", "點擊任意處繼續", () => {
        tutorial.s2RecipeAck = true;
        refreshGuide();
      });
    } else if ((tutorial.s2Placed || 0) <= 0) {
      showGuide(pickedS2 ? tutText("s2Board1") : tutText("s2Pick1"),
        pickedS2 ? "board" : "hand-s2");
    } else if ((tutorial.s2Placed || 0) === 1) {
      showGuide(pickedS2 ? tutText("s2Fuse2") : tutText("s2Pick2"),
        pickedS2 ? "board" : "hand-s2");
    } else {
      showGuide(tutText("s2Fuse3"), "confirm-btn");
    }
    return;
  }
  if (!tutorial.active || battle.gameOver) return;
  const f = tutorial.flags;
  // v1.5.0 一鏡到底：結算後第一次回到主戰場 → 導覽 DAMAGE 面板／敵方棋子（純介紹，點擊任意處繼續）
  if (battle.round > 0 && !tutorial.stageTourDone) {
    tutorial.stageTourDone = true;
    showGuide(tutText("stageTour"), "damage-panel", "點擊任意處繼續", () => refreshGuide());
    return;
  }
  if (!f.number) {
    const picked = battle.selectedHandIndex >= 0;
    tutorial.step = picked ? 1 : 0;
    // 正在說明的是「藍色數字卡」→ 金框＋箭頭對準藍色那排
    showGuide(picked ? tutText("board") : tutText("pick"), picked ? "board" : "hand-blue");
  } else if (!f.mech) {
    const pickedMech = !!(selCard && selCard.type === "mech");
    tutorial.step = 2;
    // 先聚焦紅色機制卡本身；點選後切到棋盤＋綠色可放格，引導放進棋盤
    showGuide(pickedMech ? tutText("mechBoard") : tutText("mech"),
      pickedMech ? "board" : "hand-mech");
  } else if (!f.item) {
    const pickedItem = !!(selCard && selCard.type === "func");
    tutorial.step = 3;
    // 先聚焦白色物品卡本身；點選後切到棋盤＋綠色可放格，引導放進棋盤
    showGuide(pickedItem ? tutText("itemBoard") : tutText("item"),
      pickedItem ? "board" : "hand-item");
  } else {
    tutorial.step = 4;
    // v1.7.7：按過一次確認後，若盤面上真的有可熔合配對 → 先把焦點帶到左上角配方面板；
    //   沒有配對就維持原本的補牌提示（絕不講不存在的配方）。
    const hasPair = (typeof fuseReadyCells === "function") &&
      !battle.fieldMergeUsed && fuseReadyCells().size > 0;
    if (tutorial.confirmed && hasPair) {
      showGuide(tutText("fuseHint"), "battle-fusion-hints");
    } else {
      showGuide(tutorial.confirmed ? tutText("repeat") : tutText("confirm"),
        tutorial.confirmed ? "hand" : "confirm-btn");
    }
  }
}

function clearGuideTapAdvance() {
  if (tutorial.tapArmTimer) {
    clearTimeout(tutorial.tapArmTimer);
    tutorial.tapArmTimer = null;
  }
  tutorial.tapAdvance = null;
  tutorial.tapReady = false;
  const box = document.getElementById("guide");
  if (box && box.classList) box.classList.remove("is-tap-advance");
  if (typeof document !== "undefined" && document.body && document.body.classList) {
    document.body.classList.remove("is-tut-tap");
  }
}

function triggerGuideTapAdvance() {
  const fn = tutorial.tapAdvance;
  if (typeof fn === "function") {
    clearGuideTapAdvance();
    fn();
    return true;
  }
  if (tutorial.active && tutorial.done) {
    tutorialNext();
    return true;
  }
  return false;
}

(function bindGuideTapAdvance() {
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
  document.addEventListener("click", (e) => {
    if (!tutorial.active || typeof tutorial.tapAdvance !== "function" || !tutorial.tapReady) return;
    const t = e && e.target;
    if (t && t.id === "guide-skip") return;
    if (t && t.closest && t.closest("#guide-skip, #options-modal, #confirm-modal")) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    triggerGuideTapAdvance();
  }, true);
})();

let guideTextSource = null;

function renderGuideText() {
  if (guideTextSource == null) return;
  const txt = document.getElementById("guide-text");
  if (!txt) return;
  // 先翻譯含 ** 標記的整句，再產生高亮，避免被拆成多個文字節點。
  const text = typeof I18N !== "undefined" && I18N.active() ? I18N.t(guideTextSource) : guideTextSource;
  txt.textContent = guidePlain(text);
  if ("innerHTML" in txt) txt.innerHTML = guideMarkup(text);
}

// 顯示提示框；btnText 為空時不顯示按鈕（靠玩家動作推進）；onTapAdvance 有值時點擊任意處即可進入下一步
function showGuide(text, focusId, btnText, onTapAdvance) {
  const box = document.getElementById("guide");
  if (!box) return;
  clearGuideTapAdvance();
  if (typeof onTapAdvance === "function") {
    tutorial.tapAdvance = onTapAdvance;
    if (box.classList) box.classList.add("is-tap-advance");
    if (typeof document !== "undefined" && document.body && document.body.classList) {
      document.body.classList.add("is-tut-tap");
    }
    if (typeof setTimeout === "function") {
      tutorial.tapArmTimer = setTimeout(() => {
        tutorial.tapArmTimer = null;
        if (tutorial.tapAdvance === onTapAdvance) tutorial.tapReady = true;
      }, 0);
    } else {
      tutorial.tapReady = true;
    }
  }
  const wasHidden = box.classList && (box.classList.contains("hidden") ||
    (typeof isDeckDrawerPopupClosing === "function" && isDeckDrawerPopupClosing(box)));
  if (wasHidden && typeof openDeckDrawerPopup === "function") {
    openDeckDrawerPopup(box, box, { backdrop: false });
  } else {
    box.classList.remove("hidden");
  }
  guideTextSource = text;
  renderGuideText();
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
  guideTextSource = null;
  clearGuideTapAdvance();
  const box = document.getElementById("guide");
  if (box) {
    const isVisible = box.classList && !box.classList.contains("hidden");
    if (isVisible && typeof closeDeckDrawerPopup === "function") {
      closeDeckDrawerPopup(box, box, null, { backdrop: false });
    } else {
      box.classList.add("hidden");
    }
  }
  setGuideFocus(null);   // 內含清除聚光燈與解鎖手機分頁抽屜
  const boxEl = document.getElementById("guide");
  if (boxEl && boxEl.style) boxEl.style.top = "";
  setTutDropHints(false);   // v1.7.6：收起提示時一併關掉綠色可放格
}

// 高亮目前該操作的區塊（粗金框 + 呼吸動畫），並把箭頭移到該元素旁
// v1.7.4：焦點解析——"hand-item" 指向手牌裡那張白色物品卡（找不到才退回紅色那排）
function resolveFocusEl(id) {
  if (!id) return null;
  // 窄螢幕左欄 .player-vitals-rails 與 .player-vital-stack 都是 display:none，
  // 改用「哪個 HP 節點真的看得見」來決定（規格 D）：桌面 → 左欄 HP 膠囊；
  // 平板／手機 → 敵我對比橫條的數字 #dual-player-hp-num。
  if (id === "player-hp-wrap") {
    const visible = (el) => !!(el && el.offsetParent !== null &&
      !(el.classList && el.classList.contains("hidden")));
    const dual = document.getElementById("dual-player-hp-num");
    // 無游標觸控端（手機／平板）：HP 顯示在頂部對比橫條，優先指向該紅心數字
    if (!tutorialHasFinePointer() && visible(dual)) return dual;
    const label = document.getElementById("player-hp-label");
    if (visible(label)) return label;
    if (visible(dual)) return dual;
    return document.getElementById("player-hp-wrap");
  }
  if (id === "hand-blue") {
    const cardEl = (typeof document.querySelector === "function")
      ? (document.querySelector("#hand .card.number:not(.tut-locked)") || document.querySelector("#hand .card.number")) : null;
    if (cardEl && cardEl.classList && cardEl.classList.contains("card")) return cardEl;
    return document.getElementById("hand");
  }
  if (id === "hand-s2") {
    const cardEl = (typeof document.querySelector === "function")
      ? document.querySelector("#hand .card.number:not(.tut-locked)") : null;
    if (cardEl && cardEl.classList && cardEl.classList.contains("card")) return cardEl;
    return document.getElementById("hand");
  }
  if (id === "hand-mech") {
    const cardEl = (typeof document.querySelector === "function")
      ? document.querySelector("#hand .card.mech") : null;
    if (cardEl && cardEl.classList && cardEl.classList.contains("card")) return cardEl;
    return document.getElementById("hand");
  }
  if (id === "hand-item") {
    const cardEl = (typeof document.querySelector === "function")
      ? document.querySelector("#hand .card.func") : null;
    // 只認真正的手牌卡節點（測試/空畫面會回傳空殼元素）
    if (cardEl && cardEl.classList && cardEl.classList.contains("card")) return cardEl;
    return document.getElementById("hand");
  }
  // 手機／平板觸控端：DAMAGE 總傷在「乘區·戰報」分頁抽屜內，展開後直接指向總傷面板；
  // 面板仍量不到尺寸（抽屜被關）時退回該分頁鈕；桌機一律維持直接指向 #damage-panel。
  if (id === "damage-panel" && (isTutorialNarrow() || !tutorialHasFinePointer())) {
    const panel = document.getElementById("damage-panel");
    if (panel && panel.offsetParent !== null) return panel;
    const tabBtn = (typeof document.querySelector === "function")
      ? document.querySelector('#battle-mobile-tabs [data-mtab="mult"]') : null;
    if (tabBtn && tabBtn.offsetParent !== null) return tabBtn;
    return panel;
  }
  return document.getElementById(id);
}

// 教學關卡限制：第二戰放滿兩張「7」卡前鎖住非熔合卡「6」，確保玩家確實完成熔合
function tutorialAllowHandCard(card) {
  if (!tutorial.active || battle.gameOver) return true;
  if (tutorial.stage === 2 && !tutorial.confirmed && (tutorial.s2Placed || 0) < 2) {
    return !!(card && card.type === "number" && card.min === 7 && card.max === 7);
  }
  return true;
}

// 找出第二戰已放在棋盤上的第一張「7」卡位置
function tutorialStage2AnchorCell() {
  if (!battle.board) return null;
  for (let r = 0; r < battle.board.length; r++) {
    for (let c = 0; c < battle.board[r].length; c++) {
      const cell = battle.board[r][c];
      if (cell && cell.type === "number" && cell.min === 7 && cell.max === 7) {
        return { r, c };
      }
    }
  }
  return null;
}

// 檢查確認攻擊前是否已完成本關教學規定動作，避免一回合直接打死怪物而跳過提示
function tutorialCanConfirm() {
  if (!tutorial.active || battle.gameOver) return { ok: true };
  if (tutorial.stage === 1) {
    const f = tutorial.flags;
    if (!f.number || !f.mech || !f.item) {
      return { ok: false, msg: "請先跟著燈燈把藍色、紅色、白色三種卡都放到棋盤上，再按確認攻擊！" };
    }
  } else if (tutorial.stage === 2 && !tutorial.confirmed) {
    const hasPair = (typeof fuseReadyCells === "function") && fuseReadyCells().size > 0;
    if ((tutorial.s2Placed || 0) < 2 || !hasPair) {
      return { ok: false, msg: "請先把兩張「7」卡放在棋盤上下左右相鄰格進行熔合，再按確認攻擊！" };
    }
  }
  return { ok: true };
}

// v1.7.6：焦點視覺升級——除了舊的 .guide-focus（測試契約），再掛 .tut-focus
//   （4px 亮紅外框＋金黃光暈呼吸），並在 board 階段把可放的空格標成綠色虛線。
function setTutDropHints(on) {
  const boardEl = document.getElementById("board");
  if (!boardEl || !boardEl.classList) return;
  boardEl.classList.toggle("tut-drop-hint", !!on);
  const s2AdjOnly = !!(on && tutorial.active && tutorial.stage === 2 &&
    !tutorial.confirmed && (tutorial.s2Placed || 0) === 1);
  const anchor = s2AdjOnly ? tutorialStage2AnchorCell() : null;
  boardEl.classList.toggle("tut-s2-only-adj", !!(s2AdjOnly && anchor));
  if (boardEl.children && boardEl.children.length) {
    const cols = (typeof CONFIG !== "undefined" && CONFIG.gridSize) ? CONFIG.gridSize : 5;
    for (let i = 0; i < boardEl.children.length; i++) {
      const cellEl = boardEl.children[i];
      if (!cellEl || !cellEl.classList) continue;
      if (s2AdjOnly && anchor) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const isAdj = Math.abs(r - anchor.r) + Math.abs(c - anchor.c) === 1;
        cellEl.classList.toggle("tut-s2-adj", isAdj);
      } else {
        cellEl.classList.remove("tut-s2-adj");
      }
    }
  }
}

// 手機版（嚴格 < 768px）：只有此斷點套用方案 4（深藍緊湊氣泡＋內嵌聚光燈＋上下避讓，
//   以及把 HP／DAMAGE／熔合目標改指到手機分頁抽屜內看得見的節點）。
//   平板（768～1023px）與電腦（>= 1024px）一律維持原本的桌面級教學對話框與高亮目標。
function isTutorialNarrow() {
  return typeof window !== "undefined" && window.innerWidth < 768;
}

function clearTutSpotlights() {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
  for (const el of document.querySelectorAll(".tutorial-spotlight")) {
    if (el.classList) el.classList.remove("tutorial-spotlight");
  }
}

// 窄螢幕量測：戰鬥時 #app 是 position:fixed inset:0 且 transform:none，
//   直接用視口像素即可；不再除以 lastScale（那正是手機「下偏半格」的來源）。
function tutViewRect(el) {
  if (!el || typeof el.getBoundingClientRect !== "function") return null;
  const r = el.getBoundingClientRect();
  if (!r || (r.width === 0 && r.height === 0)) return null;
  return r;
}

// 氣泡避讓（依規格 B）：目標在下半部 → 貼戰鬥舞台頂；目標在上半部／中央 → 貼手牌托盤上方。
function placeGuideBubble() {
  const box = document.getElementById("guide");
  if (!box || !box.style) return;
  // 只有戰鬥畫面 #app 是 fixed inset:0、未縮放，視口像素才等於 #guide 的 top 單位；
  // 其他畫面（地圖／總結）維持 CSS 預設位置。
  const battleActive = typeof document !== "undefined" &&
    document.getElementById("screen-battle")?.classList?.contains("active");
  if (!isTutorialNarrow() || !battleActive) {
    box.style.top = "";
    return;
  }
  const app = document.getElementById("app");
  const target = measureFocusInApp(tutorial.focusEl, app);
  if (!target) {
    box.style.top = "8px";
    return;
  }
  if ((tutorial.focusEl && tutorial.focusEl.id === "board") ||
      target.top + target.h / 2 > target.appH * 0.55) {
    // 目標為棋盤或下半部（手牌／底部按鈕）→ 氣泡停靠在棋盤上方（敵方血條與分頁區），確保 5×5 棋盤 100% 露出
    box.style.top = "8px";
    return;
  }
  // 目標在上半部／中央（棋盤、熔合抽屜、HP）→ 氣泡貼手牌托盤上方，不遮棋盤與抽屜
  const boxH = box.offsetHeight || 0;
  const tray = measureFocusInApp(document.getElementById("play-tray") || document.getElementById("hand"), app);
  const top = tray ? Math.round(tray.top - boxH - 8) : 8;
  box.style.top = Math.max(8, Math.min(top, target.appH - boxH - 8)) + "px";
}

// 熔合配方在手機版收在頂部 [熔合] 分頁抽屜內、DAMAGE 總傷收在 [乘區·戰報] 抽屜內，
//   未展開時量不到尺寸，因此手機版需要先切到該分頁，高光框才貼得到目標；
//   平板／電腦完全不動分頁狀態，維持原本桌面左欄常駐的可熔合配方面板。
function tutSyncMobileTab(tab) {
  if (typeof battle === "undefined") return;
  if (!isTutorialNarrow()) {
    // 桌機／平板：不接管分頁，僅在離開時解除先前的鎖定
    battle.tutorialHoldTab = null;
    return;
  }
  const view = document.getElementById("battle-view");
  const canApply = typeof battle.mobileTabApply === "function";
  if (!tab) {
    battle.tutorialHoldTab = null;
    if (battle.tutorialTabOpened && canApply && view && view.classList &&
        view.classList.contains("mtab-open")) {
      battle.mobileTabApply(null);
    }
    battle.tutorialTabOpened = false;
    return;
  }
  battle.tutorialHoldTab = tab;
  if (!canApply || !view || !view.classList) return;
  if (view.classList.contains("mtab-" + tab)) return;   // 玩家自己開的，不搶也不記帳
  battle.mobileTabApply(tab);
  battle.tutorialTabOpened = true;
}

function tutSyncMobileFusion(needFusion) {
  tutSyncMobileTab(needFusion ? "fuse" : null);
}

function setGuideFocus(id) {
  if (tutorial.focusEl && tutorial.focusEl.classList) {
    tutorial.focusEl.classList.remove("guide-focus", "tut-focus");
  }
  // 觸控端：配方導覽自動展開上方紅色［熔合］抽屜；總傷導覽自動展開［乘區·戰報］抽屜
  tutSyncMobileTab(id === "battle-fusion-hints" ? "fuse"
    : id === "damage-panel" ? "mult" : null);
  tutorial.focusEl = resolveFocusEl(id);
  if (tutorial.focusEl && tutorial.focusEl.classList) {
    tutorial.focusEl.classList.add("guide-focus");
    tutorial.focusEl.classList.add("tut-focus");
  }
  setTutDropHints(id === "board");
  updateGuideArrow();
  updateGuideSpotlight();
  syncTutSpotlight();
}

// 窄螢幕改用內嵌聚光燈：清掉舊目標、掛到新目標上，並把氣泡擺到避讓位置
function syncTutSpotlight() {
  clearTutSpotlights();
  const box = document.getElementById("guide");
  if (!isTutorialNarrow()) {
    // 回到桌面寬度：清掉手機版寫入的行內 top，還原 CSS 定位
    if (box && box.style) box.style.top = "";
    return;
  }
  if (!box || box.classList.contains("hidden")) return;
  const el = tutorial.focusEl;
  if (!el || !el.classList || el.id === "screen-map") return;
  el.classList.add("tutorial-spotlight");
  placeGuideBubble();
}

// 手機網址列伸縮只會觸發 resize——氣泡與聚光燈靠即時量測重擺，不做座標快取
(function bindTutSpotlightViewport() {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  let raf = 0;
  const sync = () => {
    syncTutSpotlight();
    const box = document.getElementById("guide");
    if (!box || box.classList.contains("hidden")) return;
    updateGuideArrow();
    updateGuideSpotlight();
  };
  const resync = () => {
    if (typeof requestAnimationFrame !== "function") { sync(); return; }
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; sync(); });
  };
  window.addEventListener("resize", resync);
  window.addEventListener("orientationchange", resync);
})();

// 共用座標換算：將目標元素的外框從視口座標換算回 #app 本地設計座標
//   transform:none 的戰鬥畫面直接使用像素差；其他畫面依實際縮放換算，
//   避免 offsetWidth 的整數取整造成高光框隨距離累積偏移。
function measureFocusInApp(el, app) {
  if (!el || !app || !el.getBoundingClientRect || !app.getBoundingClientRect) return null;
  if (el.classList && el.classList.contains("hidden")) return null;
  const appRect = app.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  if (!appRect || !elRect || (elRect.width === 0 && elRect.height === 0)) return null;
  const transform = typeof getComputedStyle === "function" ? getComputedStyle(app).transform : null;
  const untransformed = transform === "none";
  const baseW = app.offsetWidth || 0;
  let s = untransformed ? 1 : (baseW > 0 ? appRect.width / baseW : 1);
  if (!Number.isFinite(s) || s <= 0) s = 1;
  return {
    left: (elRect.left - appRect.left) / s,
    top: (elRect.top - appRect.top) / s,
    w: elRect.width / s,
    h: elRect.height / s,
    appW: appRect.width / s,
    appH: appRect.height / s,
    appLeft: appRect.left,
    appTop: appRect.top,
    scale: s,
    untransformed,
  };
}

// 四片式幕簾聚光燈：暗幕鋪滿整個瀏覽器視窗（依視窗與 fitScale 自適應），全部走 GPU transform/opacity
function updateGuideSpotlight() {
  const spot = document.getElementById("guide-spotlight");
  if (!spot || !spot.classList) return;
  const hideSpot = () => spot.classList.add("hidden");

  const guideBox = document.getElementById("guide");
  if (guideBox && guideBox.classList && guideBox.classList.contains("hidden")) {
    hideSpot();
    return;
  }
  const el = tutorial.focusEl;
  const app = document.getElementById("app");
  if (!el || el.id === "screen-map") {
    hideSpot();
    return;
  }
  const m = measureFocusInApp(el, app);
  if (!m || m.appW <= 0 || m.appH <= 0 || (m.w >= m.appW - 16 && m.h >= m.appH - 16)) {
    hideSpot();
    return;
  }
  if (typeof spot.querySelector !== "function") {
    hideSpot();
    return;
  }

  const topC = spot.querySelector('[data-curtain="top"]');
  const botC = spot.querySelector('[data-curtain="bottom"]');
  const leftC = spot.querySelector('[data-curtain="left"]');
  const rightC = spot.querySelector('[data-curtain="right"]');
  const edgeT = spot.querySelector('[data-spot-edge="t"]');
  const edgeB = spot.querySelector('[data-spot-edge="b"]');
  const edgeL = spot.querySelector('[data-spot-edge="l"]');
  const edgeR = spot.querySelector('[data-spot-edge="r"]');
  const pulse = document.getElementById("guide-spotlight-pulse");
  if (!topC || !botC || !leftC || !rightC || !edgeT || !edgeB || !edgeL || !edgeR || !pulse) {
    hideSpot();
    return;
  }

  const vpW = (typeof window !== "undefined" && window.innerWidth) ? window.innerWidth : m.appW * m.scale;
  const vpH = (typeof window !== "undefined" && window.innerHeight) ? window.innerHeight : m.appH * m.scale;
  // 未縮放時 fixed 幕布以視窗為定位基準，不受戰鬥 #app 的 overflow:hidden 截斷。
  // 縮放畫面仍留在 app 本地座標，與原版對話框保持相同縮放及層級。
  spot.style.position = m.untransformed ? "fixed" : "absolute";
  spot.style.width = m.untransformed ? "100vw" : "0px";
  spot.style.height = m.untransformed ? "100vh" : "0px";
  const originX = m.untransformed ? m.appLeft : 0;
  const originY = m.untransformed ? m.appTop : 0;
  const bleed = 6;
  const vx0 = (originX - m.appLeft) / m.scale - bleed;
  const vy0 = (originY - m.appTop) / m.scale - bleed;
  const vx1 = (vpW + originX - m.appLeft) / m.scale + bleed;
  const vy1 = (vpH + originY - m.appTop) / m.scale + bleed;
  const vw = Math.max(2, vx1 - vx0);
  const vh = Math.max(2, vy1 - vy0);

  const pad = 6;
  const x = Math.max(vx0, m.left + originX - pad);
  const y = Math.max(vy0, m.top + originY - pad);
  const x2 = Math.min(vx1, m.left + originX + m.w + pad);
  const y2 = Math.min(vy1, m.top + originY + m.h + pad);
  const w = Math.max(2, x2 - x);
  const h = Math.max(2, y2 - y);

  const wasHidden = spot.classList.contains("hidden");
  if (wasHidden) {
    spot.classList.add("is-instant");
    spot.classList.remove("hidden");
  }

  topC.style.transform = `translate3d(${vx0}px, ${vy0}px, 0) scale(${vw / 100}, ${Math.max(0.0001, (y - vy0) / 100)})`;
  botC.style.transform = `translate3d(${vx0}px, ${y2}px, 0) scale(${vw / 100}, ${Math.max(0.0001, (vy1 - y2) / 100)})`;
  leftC.style.transform = `translate3d(${vx0}px, ${y}px, 0) scale(${Math.max(0.0001, (x - vx0) / 100)}, ${Math.max(0.0001, h / 100)})`;
  rightC.style.transform = `translate3d(${x2}px, ${y}px, 0) scale(${Math.max(0.0001, (vx1 - x2) / 100)}, ${Math.max(0.0001, h / 100)})`;

  edgeT.style.transform = `translate3d(${x}px, ${y}px, 0) scaleX(${w / 100})`;
  edgeB.style.transform = `translate3d(${x}px, ${Math.max(vy0, y2 - 3)}px, 0) scaleX(${w / 100})`;
  edgeL.style.transform = `translate3d(${x}px, ${y}px, 0) scaleY(${h / 100})`;
  edgeR.style.transform = `translate3d(${Math.max(vx0, x2 - 3)}px, ${y}px, 0) scaleY(${h / 100})`;

  pulse.style.width = `${w + 10}px`;
  pulse.style.height = `${h + 10}px`;
  pulse.style.transform = `translate3d(${x - 5}px, ${y - 5}px, 0)`;

  if (wasHidden && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (spot.classList) spot.classList.remove("is-instant");
    }));
  } else if (wasHidden) {
    spot.classList.remove("is-instant");
  }
}

// 呼吸箭頭：標註「正在說明的那個東西」
// 位置用視覺座標（getBoundingClientRect）換算回 #app 本地座標——
// #app 有 fitScale 的 transform: scale，#guide-arrow 也掛在 #app 內，兩邊同一套座標
function updateGuideArrow() {
  const arrow = document.getElementById("guide-arrow");
  if (!arrow || !arrow.classList) return;
  // 窄螢幕的標註改由內嵌金框負責，箭頭不參與
  if (isTutorialNarrow()) {
    arrow.classList.add("hidden");
    return;
  }
  const m = measureFocusInApp(tutorial.focusEl, document.getElementById("app"));
  if (!m) {
    arrow.classList.add("hidden");
    return;
  }
  const { left, top, w, h } = m;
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
  tutorial.introWait = false;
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
    // v1.7.8：第一戰若一回合直接擊殺，先補播 DAMAGE／戰報導覽（stageTour），再進第二戰過場
    tutorial.step = 5;
    const showBridge = () => {
      showGuide(TUTORIAL_TEXT.stage2Bridge, null, "進入第二戰：學習熔合", () => tutorialNext());
    };
    if (!tutorial.stageTourDone && typeof __test === "undefined") {
      tutorial.stageTourDone = true;
      showGuide(tutText("stageTour"), "damage-panel", "點擊任意處繼續", showBridge);
      return;
    }
    showBridge();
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
  tutorial.s2RecipeAck = false;
  tutorial.step = 10;
  tutorial.done = false;
  tutorial.confirmed = false;
  tutorial.introWait = (typeof __test === "undefined");
  tutorial.flags = { number: false, mech: false, item: false };
  run.deck = [
    makeCard({ type: "number", min: 7, max: 7 }),
    makeCard({ type: "number", min: 7, max: 7 }),
    makeCard({ type: "number", min: 6, max: 6 }),
  ];
  battle.tutorial = true;
  startBattle("normal");
  tutorialSetFixedHand(2);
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
  if (tutorial.introWait) hideGuide();
  else refreshGuide();
}

// 顯示勝利後的總結頁；最後一頁的按鈕＝完成教學
function showSummaryPage(i) {
  tutorial.summaryIndex = i;
  const last = TUTORIAL_SUMMARY.length - 1;
  const page = TUTORIAL_SUMMARY[i] || TUTORIAL_SUMMARY[last];
  const text = (!tutorialHasFinePointer() && page.textTouch) ? page.textTouch : page.text;
  showGuide(text, page.focus, i >= last ? "完成教學，返回主畫面" : "下一步", () => tutorialNext());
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
  tutorial.introWait = false;
  battle.tutorial = false;
  hideGuide();
  markTutorialSeen();   // 跳過或完成都算看過：下次開啟不再自動彈出
  const savedSnapshot = tutorial._savedSnapshot;
  tutorial._savedSnapshot = null;
  if (savedSnapshot && tutorialRestoreSnapshot(savedSnapshot)) {
    tutorial.saved = null;
    if (savedSnapshot.mode === "initial" && typeof metaLampLine === "function") {
      const quotes = [
        "教學完成！點「開始冒險」選擇標準模式或深淵戒律，再正式出征。",
        "歡迎回來！燈燈已準備好，去選擇你的下一場挑戰吧。",
      ];
      metaLampLine(quotes[Math.floor(Math.random() * quotes.length)]);
    }
    return;
  }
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
  if (typeof clearBattleFx === "function") clearBattleFx({ resetFlip: true });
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

/* 新手教學只在尚未看過時自動播放；選項面板仍可手動重看。 */
const TUTORIAL_SEEN_KEY = "pixelDungeon.tutorialSeen.v156";
let tutorialSeenThisPage = false;

function tutorialShouldAutoStart() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return !tutorialSeenThisPage;
    const seen = localStorage.getItem(TUTORIAL_SEEN_KEY) === "1";
    if (seen) tutorialSeenThisPage = true;
    return !seen;
  } catch (e) {
    return !tutorialSeenThisPage;
  }
}

function markTutorialSeen() {
  tutorialSeenThisPage = true;
  try {
    if (typeof localStorage === "undefined" || !localStorage) return;
    localStorage.setItem(TUTORIAL_SEEN_KEY, "1");
  } catch (e) { /* 私密模式／額度滿：忽略，不影響遊戲 */ }
}

// 選項面板的「重看新手教學」：清掉記憶並立刻重播（正式進度由 startTutorial 存檔還原）
function replayTutorial() {
  if (tutorial.active) return;   // 已經在教學中就不要再疊一層
  if (battle.active && (battle.animating || battle.phase === "SETTLING")) {
    if (typeof log === "function") log("戰鬥正在結算，請稍後再重看教學。");
    return;
  }
  tutorial._savedSnapshot = tutorialTakeSnapshot("replay");
  tutorialSeenThisPage = false;
  try {
    if (typeof localStorage !== "undefined" && localStorage) {
      localStorage.removeItem(TUTORIAL_SEEN_KEY);
    }
  } catch (e) { /* 忽略 */ }
  if (typeof closeOptions === "function") closeOptions();
  try {
    startTutorial();
  } catch (err) {
    const snapshot = tutorial._savedSnapshot;
    tutorial._savedSnapshot = null;
    tutorial.active = false;
    tutorialRestoreSnapshot(snapshot);
    throw err;
  }
}
