"use strict";

/* ============================================================
 * 【英文語言包】— 要移除英文：刪掉這個檔案，並把 index.html 裡的
 *   <script src="js/lang-en.js"></script> 那一行刪掉即可（遊戲自動回中文）。
 *
 * 三段結構：
 *   ui       ：靜態字串，key＝畫面上出現的中文原文（完整比對）
 *   patterns ：動態句模板（[RegExp, 英文replace]），數字用 $1、$2
 *   data     ：資料層（卡牌／骰子／怪物／節點／卡包）的名稱與描述
 * 想改翻譯直接改這裡，不用碰其他程式。
 * ============================================================ */
const LANG_EN = {
  name: "English",

  /* ── 靜態 UI：中文原文 → 英文 ───────────────────────────── */
  ui: {
    /* 標題畫面 */
    "▶　開始遊戲": "▶　Start Game",
    "開始遊戲": "Start Game",
    "肉鴿卡牌 · 無盡深淵": "Roguelike Deckbuilder · Endless Abyss",
    "我是燈燈！第一次來的話，我先帶你打一場練習戰。":
      "I'm Lampy! On your first visit, let me walk you through a practice fight.",
    "選擇路線、佈置陣型、擊敗怪物": "Pick a route, set your formation, slay the monsters",

    /* 地圖 */
    "選擇路線": "Choose a Route",
    "戰鬥　精英　鍛造爐　聖泉　競技場　休息　BOSS":
      "Battle  Elite  Forge  Shrine  Arena  Rest  BOSS",

    /* 戰鬥 */
    "玩家": "Player",
    "怪物": "Monster",
    "戰鬥日誌": "Battle Log",
    "等待攻擊": "Awaiting Attack",
    "確認攻擊": "Confirm Attack",
    "（每回合自動入手，放上棋盤結算一次，用完這回合就沒了）":
      " (comes to hand every turn; place it on the board to trigger it once)",
    "回到觀戰鏡頭": "Back to spectator view",
    "點手牌，再點棋盤放置；拖曳可換位、拖回手牌區收回":
      "Click a hand card, then a board cell. Drag to move; drag back to hand to return.",
    "回合合計": "Turn Total",
    "擊破！": "Defeated!",

    /* 戰後商店 */
    "🏆 戰後商店": "🏆 Post-Battle Shop",
    "挑一個卡包試試手氣（第 2 層起秘術包必定上架）":
      "Pick a pack and try your luck (the green Arcane pack is always in stock from Floor 2)",
    "結束購物，繼續冒險": "Done shopping — continue",
    "戰利品 ": "Spoils ",
    " 金幣 ／ 持有 ": " gold / You have ",

    /* 獎勵 */
    "戰鬥勝利！": "Victory!",
    "選擇一張卡加入牌組：": "Choose one card to add to your deck:",
    "改為升級現有卡": "Upgrade an existing card instead",

    /* 商店 */
    "商店": "Shop",
    "購買卡牌／服務／永久強化；錢太多就重新進貨或 ★+2 直升":
      "Buy cards / services / permanent upgrades. Flush with gold? Restock or take ★+2 instant upgrades.",
    "🔄 重新進貨（🪙 15）": "🔄 Restock (🪙 15)",
    "離開商店": "Leave Shop",

    /* 休息點 */
    "休息點": "Rest Site",
    "每個行動消耗 1 行動點；用完或按「出發」離開":
      "Each action costs 1 point. Leave with Depart when you're done.",
    "⬆️ 升級一張卡": "⬆️ Upgrade a Card",
    "🗑️ 刪除一張卡": "🗑️ Remove a Card",
    "🔗 熔合兩張卡": "🔗 Merge Two Cards",
    "🚶 出發（結束休息）": "🚶 Depart (End Rest)",

    /* 牌組 */
    "選擇要升級的卡": "Choose a Card to Upgrade",
    "取消": "Cancel",

    /* 輪次結算 */
    "選一項永久成長，接著進入下一輪：":
      "Choose a permanent growth, then start the next cycle:",
    "💗 最大行動值 +10（回滿）": "💗 Max AP +10 (fully healed)",
    "🃏 獲得 2 張隨機卡": "🃏 Gain 2 Random Cards",

    /* 結束 */
    "重新開始一局": "Start a New Run",

    /* 燈燈提示框 */
    "燈燈": "Lampy",
    "下一步": "Next",
    "跳過教學": "Skip Tutorial",

    /* 教學劇本（短句；長句由 tutorial.js 拼接，保留中文） */
    "嗨！我是燈燈，地牢裡的小提燈。先點一張藍色手牌——卡片上的數字就是它的傷害。":
      "Hi! I'm Lampy, a little lantern of the dungeon. First, click a blue hand card — its number is its damage.",
    "紅色是機制卡，不會自己打人，但會強化旁邊的數字卡。把「狂暴」放到數字卡旁邊，周圍數字 ×2。":
      "Red cards are Sigils. They don't attack, but they buff nearby dice. Place Berserk next to a dice card: adjacent dice ×2.",
    "白色是物品卡，每回合會自動回到手上，不佔抽牌名額——把它放到棋盤上，按「確認攻擊」時才會生效。點「狙擊」，本回合總傷害 ×1.5 且無視減傷；觸發一次後這一回合就用掉了，下一回合還會再發回手上。":
      "White cards are Items: they come back to your hand every turn without using your draw. Place one on the board and it triggers on Confirm Attack. Snipe: this turn's total damage ×1.5, ignoring damage reduction. A card triggers once per turn, then it is spent until the next turn.",
    "最後按「確認攻擊」，棋盤上的卡會一起打向怪物。超新星骰要貼著數字卡放——引爆波才掃得到旁邊的卡。":
      "Finally, hit Confirm Attack — every card on the board strikes the monster together. Place a Supernova Die right next to a dice card so the blast wave reaches it.",
    "不錯！怪物還沒倒下。把手上剩下的卡都放上棋盤（超新星骰貼著數字卡），再按一次「確認攻擊」看看連鎖引爆。":
      "Nice! The monster is still standing. Play your remaining cards (Supernova Die next to a dice card), then Confirm Attack again to watch the chain blast.",

    /* 選項面板 */
    "⚙ 選項": "⚙ Options",
    "設定會自動記住，下次開啟遊戲沿用。":
      "Settings are saved automatically and kept for next time.",
    "關閉": "Close",
    "語言 / Language": "Language",
    "中文": "中文",
    "English": "English",
    "繁體中文（預設）": "Traditional Chinese (default)",
    "切換後自動重新載入": "Reloads automatically after switching",
    "字體大小": "Font Size",
    "傷害呈現": "Damage Display",
    "結算方式": "Resolution Mode",
    "小": "Small",
    "中（預設）": "Medium (default)",
    "大": "Large",
    "標準大小：視窗夠大時最多放大到 1.6 倍":
      "Standard size: up to 1.6× when the window is large enough",
    "視窗夠大時放大上限提高到 2 倍，介面與文字一起變大":
      "Up to 2× when the window is large enough — UI and text grow together",
    "視窗夠大時放大上限提高到 2.4 倍，眼睛最輕鬆":
      "Up to 2.4× when the window is large enough — easiest on the eyes",
    "大字＋劃線原值": "Big + Strikethrough",
    "5 → 10 箭頭": "5 → 10 Arrows",
    "只顯示數字": "Numbers Only",
    "不預覽": "No Preview",
    "被強化的數字放大顯示，原本的數值用小字劃掉":
      "Buffed numbers shown enlarged with the original value struck through",
    "同一行顯示「原值→結算後」": "Shows \"before → after\" on one line",
    "不加任何標記，直接把格子換成結算後數值":
      "No markers — the cell simply becomes the resolved value",
    "棋盤保持原始數值，按確認攻擊才看到結果":
      "Board keeps raw values; results appear only on Confirm Attack",
    "逐張結算": "Per Card",
    "一次總結算": "Combined",
    "快速": "Quick",
    "每張數字卡各自飛一顆球、逐張扣血（預設）":
      "Each dice card fires its own orb and hits separately (default)",
    "機制動畫照播，最後合成一擊打出去（扣血只跳一次）":
      "Mechanics still animate, then one combined hit lands (damage ticks once)",
    "幾乎不播動畫，數字直接跳到結果":
      "Skip most animations — numbers jump straight to the result",

    /* 卡牌彈窗與通用詞 */
    "獲得卡牌": "Card Gained",
    "失去卡牌": "Card Lost",
    "收下": "Accept",
    "確定加入": "Add to Deck",
    "繼續": "Continue",
    "牌組": "Deck",
    "手牌": "Hand",
    "金幣": "Gold",
    "傷害": "Damage",
    "護盾": "Shield",
    "格擋": "Block",
    "行動值": "AP",
    "音效開關": "Toggle sound",
    "選項": "Options",
    "遊戲結束": "Run Over",
    "詛咒卡": "Curse Card",
    "臨時卡": "Temporary Card",

    /* 局內聖物（Run Relics） */
    "腎上腺素注射器": "Adrenaline Syringe",
    "受到怪物攻擊後，緊急抽 1 張牌（每回合限 1 次）": "After taking a monster hit, urgently draw 1 card (once per turn)",
    "吸血鬼懷錶": "Vampire Pocket Watch",
    "每次結算造成傷害後，回復總傷害 10% 的行動值": "After each damage resolution, restore AP equal to 10% of the total damage",
    "煉金術士坩堝": "Alchemist's Crucible",
    "每次融合成功獲得 8 金幣（戰地熔合／牌組熔合都算）": "Each successful fusion grants 8 gold (field fusion and deck fusion both count)",
    "超導線圈": "Superconductor Coil",
    "結算時場上每張機制卡追加 2 傷害": "On resolution, each mech card on the board adds 2 damage",
    "過載保險絲": "Overload Fuse",
    "「過載」的冷卻副作用不再觸發（受影響數字卡不會減半）": "Overload's cooldown side effect no longer triggers (affected number cards aren't halved)",
    "破冰重錘": "Icebreaker Hammer",
    "回合開始時敲碎所有凍結格（冰霜特性失效）": "At turn start, shatter all frozen cells (the Frost trait is nullified)",
    "尚無聖物（精英／BOSS 掉落；商店可購永久強化）": "No relics yet (dropped by Elites/Bosses; permanent upgrades purchasable in the shop)",
    /* 聖物三選一（v1.6.1）：精英／Boss 勝利掉落 */
    "💎 聖物三選一": "💎 Pick 1 Relic",
    "挑 1 個聖物帶走（也可跳過）": "Pick 1 relic to keep (or skip)",
    "跳過（不領取）": "Skip (leave it)",
    "💎 棄掉這次的聖物戰利品。": "💎 Relic loot skipped.",
    /* 熔合即時預覽 */
    "即時預覽（點擊副材料以確認熔合）": "Live preview (click the second material to confirm)",

    /* ── v1.5.6 同步：放下／拿起棋盤、融合預覽面板、教學文案（key 含 ** 高亮標記，EN 值保留） ── */
    "👁️ 放下棋盤": "👁️ Put Down Board",
    "✋ 拿起棋盤": "✋ Pick Up Board",
    "放下棋盤看交鋒／拿起棋盤佈陣": "Put the board down to engage / pick it up to arrange",
    "⚗️ 戰地熔合預覽（確認攻擊時自動合成）": "⚗️ Field Fusion Preview (auto-fuses on Confirm Attack)",
    "金幣不足": "Not enough gold",
    "行動值不足": "Not enough AP",
    "金幣／行動值不足": "Not enough gold / AP",
    "📍 放不下→手牌": "📍 No room → hand",
    "新": "NEW",

    "右側 **DAMAGE** 是總傷害，**日誌**記錄每一步。暗紅格＝**敵方棋子**，右下數字是牠的反擊傷害。":
      "The **DAMAGE** panel on the right is your total damage; the **log** records every step. Dark-red cells are **enemy pieces** — the lower-right number is their counterattack.",
    "暗紅格是**敵方棋子**，右下數字＝牠的反擊傷害；打倒全部棋子就贏。":
      "Dark-red cells are **enemy pieces**; the lower-right number = their counterattack. Beat every piece to win.",
    "點一張**藍色數字卡**——卡上的數字就是傷害。":
      "Click a **blue die card** — its number is its damage.",
    "點棋盤空位放牌（**紫卡**為**敵方佔位**）；拖曳可換位。":
      "Click an empty cell to place (**purple cards** are **enemy-occupied**); drag to swap positions.",
    "**紅色**是機制卡，強化相鄰數字卡。⚠️ **無差別光環**也會養大敵棋，放之前看清楚 6 → 12！":
      "**Red** cards are Sigils that empower adjacent dice. ⚠️ **Indiscriminate auras** also buff enemy pieces — watch that 6 → 12 before placing!",
    "**白色**是物品卡，放上**棋盤**生效、每回合自動回手。點「狙擊」本回合總傷 ×1.5。":
      "**White** cards are Items: place them on the **board** to activate; they return to your hand each turn. Click \"Snipe\" for ×1.5 total damage this turn.",
    "按「**確認攻擊**」放下棋盤交鋒。每張卡打最近的敵棋，溢出傷害流到下一顆。":
      "Press \"**Confirm Attack**\" to put the board down and engage. Each card hits the nearest enemy; overflow damage flows to the next one.",
    "敵棋還沒倒。把剩下的卡放上棋盤，再按「確認攻擊」看**連鎖引爆**。":
      "The enemy still stands. Place your remaining cards and Confirm Attack again to see **chain detonations**.",
    "**藍色**＝傷害、**紅色**＝強化周圍、**白色**＝物品卡。拖曳換位，**綠框**＝可放、紅框＝不行。":
      "**Blue** = damage, **Red** = empowers neighbors, **White** = items. Drag to reposition; **green outline** = placeable, red = not.",
    "左邊藍色長條＝**行動值（AP）**，歸零後還能打完這回合，但打不死就失敗。":
      "The blue bar on the left = **Action Points (AP)**. You can finish the turn at zero, but if the enemy survives, you lose.",
    "地圖八種地點：⚔️戰鬥、💀**精英**、🏪商店、🔥鍛造、⛲**聖泉**、🏟️競技、🏕️休息、👑BOSS。":
      "Eight map nodes: ⚔️ Battle, 💀 **Elite**, 🏪 Shop, 🔥 Forge, ⛲ **Shrine**, 🏟️ Arena, 🏕️ Rest, 👑 BOSS.",
  },

  /* ── 動態句模板：數字用 $1、$2 代入 ──────────────────────── */
  patterns: [
    [/^第 (\d+) 回合$/, "Turn $1"],
    [/^下回合: 攻擊 (\d+)$/, "Next turn: Attack $1"],
    [/^行動點：(\d+) \/ (\d+)$/, "Action Points: $1 / $2"],
    [/^🎁 (.+)開出：「(.+)」$/, "🎁 $1 opened: \"$2\""],
    [/^🎁 (.+)選購：「(.+)」$/, "🎁 $1 pick: \"$2\""],
    [/^金幣不夠（需要 (\d+)，持有 (\d+)）$/, "Not enough gold (need $1, have $2)"],
    [/^本店秘術卡包限購 1 包，下間店再碰運氣吧$/, "Limit 1 Arcane pack per shop — try again at the next one"],
    [/^(.+)進貨了：挑 1 張帶走（🪙 (\d+)，點卡結帳）$/,
      "$1 arrived: pick 1 to take (🪙 $2, click a card to pay)"],
    [/^🔗 偵測到可熔合：(.+)＋(.+) → (.+)（確認攻擊時自動合成，兩張材料會永久消失）$/,
      "🔗 Fusion detected: $1 + $2 → $3 (auto-fuses on Confirm Attack; both materials are consumed permanently)"],
    [/^⬆️ 偵測到同名融合：(.+)＋(.+)（確認攻擊時自動合成升級，兩張材料會永久消失）$/,
      "⬆️ Same-name fusion detected: $1 + $2 (auto-upgrades on Confirm Attack; both materials are consumed permanently)"],
    /* v1.5.6 同步：敵方紫卡說明、戰地熔合結算日誌 */
    [/^敵方數字卡：攻擊 (\d+)／血量 ([\d?？]+)（打倒全部敵棋獲勝）$/,
      "Enemy die card: ATK $1 / HP $2 (defeat all enemy pieces to win)"],
    [/^敵方數字卡：攻擊 (\d+)（含光環／敵方機制卡 (\d+)→(\d+)）／血量 ([\d?？]+)（打倒全部敵棋獲勝）$/,
      "Enemy die card: ATK $1 (aura $2→$3) / HP $4 (defeat all enemy pieces to win)"],
    [/^⚗️ 戰地熔合：(.+)＋(.+) → (.+)$/, "⚗️ Field fusion: $1 + $2 → $3"],
    [/^⚗️ 戰地熔合完成（(\d+\/\d+)）：(.+)$/, "⚗️ Field fusion done ($1): $2"],
    [/^⚗️ 戰地熔合完成：(.+)$/, "⚗️ Field fusion done: $1"],
    /* 聖物三選一（v1.6.1）：剩餘不足 3 個時的優雅降級副標＋領取日誌 */
    [/^可用聖物剩 (\d+) 個——挑 1 個帶走（也可跳過）$/, "Only $1 relic(s) left — pick 1 (or skip)"],
    [/^💎 拾獲聖物：(.+) (.+)——(.+)$/, "💎 Relic acquired: $2 ($1) — $3"],
  ],

  /* ── 資料層：卡牌／骰子／功能卡／怪物／節點／卡包 ────────── */
  data: {
    /* 機制卡（紅卡＋綠卡）42 張 */
    cards: {
      berserk:      { name: "Berserk", desc: "Adjacent dice ×2 (+1 mult per level)" },
      boost:        { name: "Amplify", desc: "Adjacent dice +3 (+2 per level)" },
      chain:        { name: "Chain", desc: "Adjacent dice +4 damage each (+2 per level); with 4 neighbors it becomes a blast source (50% aftershock)" },
      peak:         { name: "Pinnacle", desc: "All adjacent dice become the highest of them (+2 per level)" },
      corrode:      { name: "Corrode", desc: "Adjacent dice +60% (+20% per level)" },
      spring:       { name: "Lifespring", desc: "30% of adjacent dice total becomes healing (+10% per level)" },
      rowboost:     { name: "Row Boost", desc: "Dice in the same row +6 (+3 per level)" },
      colossus:     { name: "Colossus", desc: "Adjacent dice ×3 (+0.5 per level)" },
      bolt:         { name: "Thunderbolt", desc: "If another Sigil was played this turn, deal +15 damage (+5 per level); does nothing alone" },
      sacrifice:    { name: "Sacrifice", desc: "Adjacent dice ×2.5 (+0.25 per level)" },
      parity:       { name: "Parity Resonance", desc: "Adjacent dice all odd or all even: ×2.5; mixed: ×1.5 (+0.4 conditional mult per level)" },
      crosshair:    { name: "Crosshair", desc: "Only the 4 orthogonal neighbors +6 (+3 per level, no diagonals)" },
      lone_wolf:    { name: "Lone Wolf", desc: "1 adjacent dice card: ×4 (+0.5 per level); 2: ×2; 3+: no effect" },
      devourer:     { name: "Devourer", desc: "After resolution, permanently devours the dice below it (10 or less) and gains its value as base damage" },
      overclock:    { name: "Overclock", desc: "Adjacent dice ×2.4 (+0.3 per level); a kill removes the cooldown — only survivors get halved" },
      altar:        { name: "Radiant Altar", desc: "60% of adjacent dice total becomes Shield (+20% per level), absorbing monster attacks first" },
      railgun:      { name: "Rail Cannon", desc: "+10 piercing damage per dice card in its column (+4 per level); ×2 when the column is full", },
      synergy_bridge:{ name: "Twin Link", desc: "The two dice cards hugging its sides both become their sum (+3 per level)" },

      /* 融合產物 */
      amp_tower:    { name: "Amplifier Tower", desc: "All 8 neighbors +4 (+2 per level); orthogonal neighbors +4 more" },
      storm_matrix: { name: "Storm Matrix", desc: "+8 lightning piercing per adjacent dice card (+2 per level, no per-battle limit)" },
      perfect_sync: { name: "Perfect Sync", desc: "Adds the two side dice together, then sets all 8 neighbors to that total" },
      void_rift:    { name: "Void Rift", desc: "Adjacent dice ×2.5 (+0.25 per level); the lowest card becomes a temporary copy after resolution" },
      star_cannon:  { name: "Star Cannon", desc: "Same row and column dice +8 (+2 per level); the crossing card is ×2 extra" },
      titan:        { name: "Titan Idol", desc: "Adjacent dice ×3.5 (+0.5 per level), gaining an equal amount of Shield (no per-battle limit)" },
      heaven_bolt:  { name: "Heaven's Bolt", desc: "Deal +25 damage (+5 per level); +5 more per Sigil on the board" },
      blood_altar:  { name: "Blood Altar", desc: "Adjacent dice ×3 (+0.25 per level); heal 8 AP per devoured card" },
      absolute_order:{ name: "Absolute Order", desc: "First rounds adjacent dice up to even, then ×2.8 (+0.2 per level)" },
      assassin_star:{ name: "Assassin Star", desc: "With exactly 1 orthogonal dice card: that card +10 then ×3 (+0.5 per level)" },
      abyss_maw:    { name: "Abyss Maw", desc: "Devours the dice directly above and below, gaining double permanent base damage" },
      overclock_core:{ name: "Overclock Core", desc: "Adjacent dice ×2.8 (+0.3 per level); removes the \"halved on next draw\" side effect" },
      holy_bastion: { name: "Holy Bastion", desc: "100% of adjacent dice total becomes Shield (+10% per level); placeable anywhere" },
      rail_array:   { name: "Rail Array", desc: "+12 piercing per dice card in its column (+4 per level); ×2.5 when the column is full; any column" },
      infinite_loop:{ name: "Infinite Loop", desc: "Both side dice become their sum (+3 per level) and a temporary copy of that total goes to your hand" },
      perpetual_core:{ name: "Perpetual Core", desc: "+6 per adjacent dice card (+2 per level); automatically copies a temporary card to your hand each turn" },
      golden_idol:  { name: "Golden Idol", desc: "80% of adjacent dice total becomes Shield (+10% per level); on victory, gain gold equal to remaining Shield" },
      soul_scythe:  { name: "Soul Reaper", desc: "Devours the dice below into base damage; each turn converts 25% of total damage into permanent max AP" },
      cornerstone:  { name: "Cornerstone Throne", desc: "All dice on the board +5 (+3 per level)" },
      fullhouse:    { name: "Full House Drum", desc: "Dice in the same row +3 (+1 per level); ×1.5 extra for the whole row when it is full (4 cells, +0.25 per level)" },
      diagonal:     { name: "Prism", desc: "Dice on both diagonals ×2 (+0.4 per level)" },

      /* 綠色秘術卡 */
      verdant:      { name: "Emerald Vine", desc: "Adjacent dice +4 (+2 per level) and heal 4 AP (+2 per level)" },
      thorn:        { name: "Thornheart", desc: "Adjacent dice ×2.2 (+0.2 per level) and gains Shield equal to 25% of their total" },
      clover:       { name: "Lucky Clover", desc: "+6 damage per adjacent dice card (+3 per level), plus a flat +6 damage (+3 per level)" },
    },

    /* 功能卡（白卡）15 張 */
    funcs: {
      block:     { name: "Block", desc: "Block this turn's monster attack" },
      heal:      { name: "Heal", desc: "Restore 15 AP (+8 per level); at ≤30% AP the heal doubles and grants 10 Shield" },
      pierce:    { name: "Snipe", desc: "This turn's total damage ×1.5 (+0.2 per level), ignoring monster damage reduction" },
      haste:     { name: "Haste", desc: "Every item card resolves twice this turn (e.g. draw 4, double healing)" },
      lifesteal: { name: "Lifesteal", desc: "50% of this turn's damage becomes healing" },
      expose:    { name: "Expose", desc: "Monster attack this turn −50% and it takes +30% damage" },
      reroll:    { name: "Fate Reroll", desc: "Reroll all dice in hand and on the board, then draw 1 card (+1 per level, max 3)" },
      warp:      { name: "Space Fold", desc: "All Sigils judge the whole board this turn (+2 to all dice per level)" },
      alchemy:   { name: "Transmute", desc: "Permanently remove the lowest dice from your hand for gold equal to its value ×4 (+1× per level)" },
      absolute_counter: { name: "Absolute Counter", desc: "Fully block this turn's monster attack and reflect it back at the monster" },
      life_drain:       { name: "Life Drain", desc: "Restore 15 AP immediately; 50% of this turn's damage becomes healing (overheal becomes Shield)" },
      orbital_beacon:   { name: "Orbital Beacon", desc: "All dice on the board +8; all Sigils ignore range and judge the whole board this turn" },
      time_rewind:      { name: "Time Rewind", desc: "Reroll your entire hand and draw to full; every item card resolves twice this turn" },
      alchemy_compass:  { name: "Alchemy Compass", desc: "Reroll all dice in hand to their maximum, then gain gold equal to the total ×2" },
      midas_touch:      { name: "Midas Touch", desc: "Remove the lowest dice from your hand (or deck if none), gain 40 gold and restore 10 AP" },
    },

    /* 特殊骰 14 種 */
    dice: {
      twin:        { name: "Twin Die", desc: "On placement, copy a same-value temporary card into your hand if there is room (once per turn)" },
      charge:      { name: "Charge Die", desc: "Held in hand: +3 base value per turn. After 2 turns it overloads: ×3 when played or auto-detonated; being hit removes 1 charge layer (min 0)" },
      chaos:       { name: "Unstable Die", desc: "On resolution: odd values become 1 and you draw 1 extra card next turn; even values ×1.5" },
      mirror:      { name: "Mirror Die", desc: "On placement, copies the value of the dice card directly above (else 1)" },
      precise:     { name: "Precise Die", desc: "High-floor die with narrow variance — reliable trigger for mechanics" },
      heavy:       { name: "Heavy Die", desc: "High-floor main-damage die; pairs with Berserk / Colossus for steady heavy hits" },
      overlord:    { name: "Overlord Die", desc: "Highest base stat in the game — a single card can break 20 damage" },
      chaos_giant: { name: "Chaos Giant", desc: "On resolution: odd damage halved, even ×1.5" },
      kaleido:     { name: "Kaleidoscope Die", desc: "On placement, copies the highest-value hand card as a temporary copy (once per turn)" },
      supernova:   { name: "Supernova Die", desc: "Held in hand: +5 per turn. On resolution, splashes its value onto all 8 neighbors and detonates a chain wave" },
      lucky_even:  { name: "Even Luck Die", desc: "Rolls even numbers only — always triggers ×1.5" },
      omni_mirror: { name: "Omni Mirror", desc: "On placement, copies the highest dice card among its 4 orthogonal neighbors and +2" },
      dimension_mirror: { name: "Dimension Mirror", desc: "Copies the strongest stat among all visible dice" },
      blood_cannon:{ name: "Bloodrage Cannon", desc: "Pays 5 AP on placement, self-doubles its value, and ignores the Overclock halving" },
    },

    /* 怪物 8 種 */
    monsters: {
      slime:  { name: "Slime", desc: "Basic monster: no special mechanics" },
      frost:  { name: "Frost Mage", desc: "Freezes 1 board cell each turn — no cards can be placed there" },
      curse:  { name: "Curse Wizard", desc: "Adds 1 Curse Card to your hand each turn (blocks a slot, deals no damage)" },
      gargoyle:{ name: "Gargoyle", desc: "Every card deals −3 damage (minimum 1) — small dice suffer; lean on multipliers" },
      warden: { name: "Clockwarden", desc: "At most 3 cards can be placed per turn" },
      swarm:  { name: "Swarm", desc: "Its attack is split into 3 hits — Block stops only one of them" },
      poison: { name: "Toxic Slime", desc: "You take 3 poison damage each turn, ignoring Block and Shield" },
      void:   { name: "Void Gaze", desc: "Halves 1 random dice card in your hand each turn" },
    },

    /* 地圖節點 */
    nodes: {
      battle: "Battle",
      elite: "Elite",
      shop: "Shop",
      rest: "Rest",
      boss: "BOSS",
      forge: "Forge",
      shrine: "Shrine",
      arena: "Arena",
    },

    /* 戰後商店卡包 */
    packs: {
      blue:    { name: "Warrior Pack", desc: "Guaranteed special die — may roll Supernova / Heavy" },
      red:     { name: "Contraption Pack", desc: "Open 3 Sigil cards, keep 1 (precise building)" },
      green:   { name: "Arcane Pack", desc: "Green Arcane cards (always in stock from Floor 2; limit 1 per shop)",
                 tag: "Includes rare green cards: healing / shield / bonus damage" },
      rainbow: { name: "Miracle Pack", desc: "Full pool: special dice and fusion products included" },
      item:    { name: "Item Pack", desc: "Open 3 white item cards, keep 1 (limit 1 per shop)",
                 tag: "Healing / shield / bonus damage / control" },
    },

    /* 放置條件提示（共用） */
    reqTexts: {
      "旁邊要有數字卡": "Requires an adjacent dice card",
      "每場限 1 次": "Once per battle",
      "放置時扣 5 HP": "Costs 5 AP to place",
      "只能放在最左或最右行": "Edge columns only",
      "左右兩側都要有數字卡": "Needs dice cards on both sides",
      "只吞得下 ≤10 點的數字卡": "Only devours dice worth 10 or less",
      "只能放在四個角落": "Corners only",
      "只能放在棋盤正中央": "Center only",
    },
  },
};
