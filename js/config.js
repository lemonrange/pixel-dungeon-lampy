"use strict";


/* ============================================================
 * 【設定區】
 * ============================================================ */
const CONFIG = {
  gridSize: 5,            // 玩家棋盤 5x5（25 格，v1.5.0 擴充）
  handSize: 6,            // 每回合抽 6 張手牌
  playerMaxAct: 50,       // 行動值「血條參考刻度」：開局行動值＝此值，也是體力條滿格代表值（行動值本身無上限）
  actRecoverBase: 10,      // 戰鬥勝利後恢復的行動值基礎量
  actRecoverPerSlain: 2,   // 每打倒一隻怪物，之後每場戰後恢復量 +2（隨擊殺數成長）
  // v1.4.6：行動值無上限 → 戰後恢復不再封頂（原 actRecoverCapRatio 已移除）
  desperActLow: 15,        // 不屈共鳴：行動值 ≤ 15 → 全體 ×1.5
  desperActCritical: 8,    // 不屈共鳴：行動值 ≤ 8  → 全體 ×2
  // 商店金幣回收站：後期錢多時的消耗出口
  shopRefreshBase: 15,     // 「重新進貨」首次價格（本店每次 +10 遞增，無上限）
  shopRefreshStep: 10,
  starUpgradePrice: 70,    // 「★+2 直升」服務：挑一張卡直接升 2 級（可重複買，不限次數）
  shopPassiveStep: 25,      // 永久被動每次回購的漲價幅度
  // v1.5.0 敵方棋子（enemy-board.js）：棋子數＝min(5, 1+層數)（BOSS 恆 5），
  //   站位模板集中在列 0～1，列 2～4 恆淨空保證 2×2 空間（防卡死多格卡與熔合）
  mapLayout: [3, 3, 4, 3, 1],   // 每層節點數（最後一層為 Boss）
  animStepMs: 650,        // 結算動畫每步間隔
  animHitMs: 800,         // 傷害數字停留時間
  animDeathMs: 720,       // 怪物被擊破的死亡演出時間
  // 無盡模式難度成長（每輪 Boss 後 +1 輪）
  // 血量成長見 screens.js：普怪／菁英固定曲線，並與上級怪物的血量下界保持間距。
  shrineMaxWeaken: 0.35,      // 聖泉下一戰弱化上限；血量分級也使用相同上限
  standardClearCycle: 5,      // 標準通關終點：擊敗第 5 層（第 5 輪）最終首領
  standardClearShardsBase: 40,// 標準通關基礎餘燼碎晶
  endlessLayerBonusShards: 20,// 無盡模式（第 6 層＋）每推進 1 層額外追加碎晶
  endlessDiceGrowth: 1,       // 每輪怪物骰子上限 +1
  endlessCardGrowth: 2,       // 每幾輪怪物多擺 1 張卡
  endlessGoldGrowth: 0.08,    // 每輪金幣掉落 +8%（經濟降溫：回收站接手後期消耗）
  // 商店服務與牌組保護
  minDeckSize: 4,             // 刪牌服務至少保留的牌組張數
  numberCardFloor: 2,         // 防卡手保底：每回合發牌後手牌至少保有的數字牌張數
  minNumberCards: 3,          // 刪牌保護：牌組數字牌 ≤ 此數時，剩餘數字牌鎖為「核心底牌」不可移除
  shopRemovePrice: 30,        // 商店「刪牌」服務基礎價格（本店每刪 1 次 +shopRemoveStep）
  shopRemoveStep: 10,         // v1.6.1：刪牌服務的每店遞增價
  shopMergePrice: 45,         // 商店「熔合」服務價格
  greenPackChance: 50,        // 戰後商店「秘術包（綠卡）」上架機率（%）：僅第 1 層適用（第 2 層起必定上架）
  greenPackFromLayer: 1,      // v1.4.x 綠卡前期管道：從此層（0 起算，1＝第 2 層）起秘術包必定上架、精英獎勵有機率含綠卡
  eliteGreenChance: 35,       // 第 2 層起精英三選一「整組含至少 1 張綠卡」的機率（%）
  rainbowGreenChance: 50,     // 彩虹包（60G）開出「綠卡或融合產物」的保底機率（%），沒中才走全池
  restActionPoints: 2,        // 每次造訪休息點可執行的行動數
  screenTransition: true,     // 過場動畫（地圖／戰鬥電梯急升，其餘雙閘）：v1.7.19 起預設開啟；關閉則立即切換
};

/* ============================================================
 * 【卡牌定義區】
 * ============================================================ */
const MECHANISMS = {
  berserk: { icon: "berserk", name: "狂暴", desc: "周圍數字卡 ×2（每級 +1 倍率）；重疊增幅加算，額外 +1 倍，上限 ×12。至少 2 張狂暴作用於同一張數字卡時，怪物攻擊 +50%。" },
  boost:   { icon: "boost", name: "增幅", desc: "周圍數字卡 +3（每級再 +2）" },
  chain:   { icon: "chain", name: "連鎖", desc: "周圍每張數字卡 +4 傷害（每級 +2）；周圍湊滿 4 張時，自身成為引爆波源（餘震 50% 連鎖）" },
  peak:    { icon: "peak", name: "頂尖", desc: "周圍數字卡全部變成其中最高值（每級 +2）" },
  corrode: { icon: "corrode", name: "侵蝕", desc: "周圍數字卡 +60%（每級 +20%）" },
  spring: { icon: "spring", name: "生命之泉", desc: "周圍數字卡總和的 30% 轉為回復行動值（每級 +10%）" },

  /* ===== 多格強力卡（w×h 佔多格，req 為放置限制） =====
   * req.adjacentNumber：佔用格旁邊必須有數字卡
   * req.cost：放置時扣行動值
   */
  rowboost: {
    icon: "rowboost", name: "戰列強化", w: 2, h: 1,
    desc: "同一橫列的數字卡 +6（每級 +3）",
    req: { adjacentNumber: true, text: "旁邊要有數字卡" },
  },
  colossus: {
    icon: "colossus", name: "巨像", w: 2, h: 2,
    desc: "周圍數字卡 ×3（每級 +0.5）",
    req: { adjacentNumber: true, text: "旁邊要有數字卡" },
  },
  bolt: {
    icon: "bolt", name: "雷擊", w: 1, h: 2,
    desc: "本回合有打出其他機制卡時，直接追加 15 傷害（每級 +5）；單獨上場不會點燃",
  },
  sacrifice: {
    icon: "sacrifice", name: "獻祭", w: 2, h: 1,
    desc: "周圍數字卡 ×2.5（每級 +0.25）",
    req: { cost: 5, text: "放置時扣 5 行動值" },
  },

  /* ===== 條件型 / 幾何型機制卡（單格） ===== */
  parity: {
    icon: "parity", name: "奇偶共鳴",
    desc: "周圍數字卡全奇或全偶時 ×2.5，混雜時 ×1.5（每級條件倍率 +0.4）",
  },
  crosshair: {
    icon: "crosshair", name: "十字狙擊",
    desc: "只影響正上下左右 4 格的數字卡 +6（每級 +3，不含斜角）",
  },
  lone_wolf: {
    icon: "lone_wolf", name: "孤狼",
    desc: "周圍 1 張數字卡 ×4（每級 +0.5）；2 張 ×2；3 張以上無效",
  },
  devourer: {
    icon: "devourer", name: "吞噬者",
    desc: "結算後永久移除正下方 ≤10 點的數字卡，並把它的數值變成自己的基礎傷害",
    req: { devourMax: 10, text: "只吞得下 ≤10 點的數字卡" },
  },
  overclock: {
    icon: "overclock", name: "過載",
    desc: "周圍數字卡 ×2.4（每級 +0.3）；斬殺成功免冷卻，沒殺死才會數值減半",
  },

  /* ===== 多格強力卡（第二批）===== */
  altar: {
    icon: "altar", name: "聖光祭壇", w: 2, h: 2,
    desc: "周圍數字卡總和的 60% 轉為護盾（每級 +20%），先吸收怪物攻擊",
    req: { adjacentNumber: true, text: "旁邊要有數字卡" },
  },
  railgun: {
    icon: "railgun", name: "軌道砲", w: 1, h: 3,
    desc: "直行每有 1 張數字卡追加 10 穿透傷害（每級 +4）；直行補滿時再 ×2",
    req: { edgeCol: true, text: "只能放在最左或最右行" },
  },
  synergy_bridge: {
    icon: "synergy_bridge", name: "雙生連結", w: 2, h: 1,
    desc: "左右緊貼的兩張數字卡都變成兩者之和（每級 +3）",
    req: { bothSides: true, text: "左右兩側都要有數字卡" },
  },

  /* ===== 融合產物：複合機制卡（設計稿 sheet3） ===== */
  amp_tower: {
    icon: "amp_tower", name: "全域增幅塔",
    desc: "周圍 8 格數字 +4（每級 +2），正上下左右再 +4",
  },
  storm_matrix: {
    icon: "storm_matrix", name: "雷暴矩陣", w: 1, h: 2,
    desc: "周圍每張數字卡追加 8 雷擊穿透傷害（每級 +2，無每場限制）",
  },
  perfect_sync: {
    icon: "perfect_sync", name: "完美同步", w: 2, h: 1,
    desc: "左右兩側數字先相加，再將周圍 8 格全部同步為該總和",
    req: { bothSides: true, text: "左右兩側都要有數字卡" },
  },
  void_rift: {
    icon: "void_rift", name: "虛空裂隙",
    desc: "周圍數字 ×2.5（每級 +0.25），結算後最低點數卡轉化為臨時複製卡",
  },
  star_cannon: {
    icon: "star_cannon", name: "殲星艦砲", w: 2, h: 2,
    desc: "同橫列與同直行數字 +8（每級 +2），交點數字額外 ×2",
  },
  titan: {
    icon: "titan", name: "泰坦神像", w: 2, h: 2,
    desc: "周圍數字 ×3.5（每級 +0.5），並獲得等量護盾（無每場次數限制）",
    req: { adjacentNumber: true, text: "旁邊要有數字卡" },
  },
  heaven_bolt: {
    icon: "heaven_bolt", name: "天罰落雷", w: 1, h: 2,
    desc: "直接追加 25 傷害（每級 +5），場上每張機制卡再 +5",
  },
  blood_altar: {
    icon: "blood_altar", name: "血魔祭壇", w: 2, h: 1,
    desc: "周圍數字 ×3（每級 +0.25）；每吞噬一張卡回復 8 行動值",
  },
  absolute_order: {
    icon: "absolute_order", name: "絕對秩序",
    desc: "周圍數字先調整為全偶數（奇數 +1），再 ×2.8（每級 +0.2）",
  },
  assassin_star: {
    icon: "assassin_star", name: "暗殺星",
    desc: "正上下左右僅 1 張數字卡時，該卡先 +10 再 ×3（每級 +0.5）",
  },
  abyss_maw: {
    icon: "abyss_maw", name: "深淵魔口",
    desc: "吞噬正上方與正下方數字卡，獲得雙倍永久基礎傷害",
  },
  overclock_core: {
    icon: "overclock_core", name: "超頻核心",
    desc: "周圍數字 ×2.8（每級 +0.3），移除「下次抽到減半」副作用",
  },
  holy_bastion: {
    icon: "holy_bastion", name: "神聖壁壘", w: 2, h: 2,
    desc: "周圍數字總和 100% 轉為護盾（每級 +10%），可放任意位置",
  },
  rail_array: {
    icon: "rail_array", name: "電磁軌道陣", w: 1, h: 3,
    desc: "直行每張數字 +12 穿透（每級 +4）；直行補滿時 ×2.5，不限行",
  },
  infinite_loop: {
    icon: "infinite_loop", name: "無限迴圈", w: 2, h: 1,
    desc: "左右兩張數字變成兩者之和（每級 +3），並複製該總和臨時卡到手牌",
    req: { bothSides: true, text: "左右兩側都要有數字卡" },
  },
  perpetual_core: {
    icon: "perpetual_core", name: "永動連鎖核心",
    desc: "周圍每張數字 +6（每級 +2）；每回合結束自動複製 1 張臨時卡入手牌",
  },
  golden_idol: {
    icon: "golden_idol", name: "黃金聖像", w: 2, h: 2,
    desc: "周圍數字總和 80% 轉為護盾（每級 +10%）；戰勝時額外獲得「剩餘護盾 ×1」金幣",
  },
  soul_scythe: {
    icon: "soul_scythe", name: "噬魂死神",
    desc: "吞噬正下方數字卡轉為基礎傷害；每回合將總傷害的 25% 轉為永久最大行動值",
  },

  /* ===== 幾何型機制卡（v1.3.0 空間策略強化） ===== */
  cornerstone: {
    icon: "cornerstone", name: "角岩王座",
    desc: "只能放在四個角落；場上所有數字卡 +5（每級 +3）",
    req: { corner: true, text: "只能放在四個角落" },
  },
  fullhouse: {
    icon: "fullhouse", name: "滿員戰鼓",
    desc: "同一橫列數字卡 +3（每級 +1）；該列補滿 5 格時整列再 ×1.5（每級 +0.25）",
  },
  diagonal: {
    icon: "diagonal", name: "斜光稜鏡",
    desc: "對角線（↘↗ 兩條）上的數字卡 ×2（每級 +0.4）",
  },

  /* ===== 綠色特殊卡：戰後商店卡包獨家（不進一般獎勵池） ===== */
  verdant: { icon: "verdant", name: "翡翠藤蔓", desc: "周圍數字卡 +4（每級 +2），並回復 4 行動值（每級 +2）" },
  thorn:   { icon: "thorn", name: "荊棘之心", desc: "周圍數字卡 ×2.2（每級 +0.2），並獲得數字總和 25% 的護盾" },
  clover:  { icon: "clover", name: "幸運草", desc: "周圍每張數字卡追加 6 傷害（每級 +3），並直接追加 6 傷害（每級 +3）" },
};

/* 綠色特殊卡清單：卡面染綠、只出現在戰後商店的綠色卡包 */
const GREEN_MECHS = ["verdant", "thorn", "clover"];

/* ============================================================
 * 【特殊骰（藍色數字卡的被動特性）】
 * grow：升級時 min/max 各加多少（沒寫就沿用 2/2）
 * icon：卡面/棋盤的像素小圖示（icons.js 的 PX_GRIDS key）
 * family：種類提示的家族邊框顏色（copy 紫／charge 金／chaos 青綠／stable 銀／blood 紅）
 * ============================================================ */
const DICE_TRAITS = {
  twin: {
    name: "雙子骰",
    desc: "放到棋盤時，手牌還有空位就複製一張同值臨時卡到手牌（每回合最多生 1 張）",
    icon: "twin", family: "copy",
    grow: { min: 1, max: 1 },
  },
  charge: {
    name: "蓄力骰",
    desc: "未打出時保留在手牌，每回合基礎值 +3（本場戰鬥累積）；保留滿 2 個回合後「過載」：打出或自動引爆時數值 ×3；被打中時蓄能層數 -1（最低 0）",
    icon: "charge", family: "charge",
    charge: 3,          // 每回合累積量
    growCharge: 2,      // 每級再 +
    grow: { min: 1, max: 2 },
  },
  chaos: {
    name: "不穩定骰",
    desc: "結算時奇數變 1 並於下回合多抽 1 張牌（落空補償）、偶數 ×1.5",
    icon: "chaos", family: "chaos",
    grow: { min: 0, max: 3 },
  },
  mirror: {
    name: "鏡像骰",
    desc: "放置時複製正上方那張數字卡的數值（沒有則為 1）",
    icon: "mirror", family: "copy",
    addPerLevel: 3,      // v1.7.9：每次升級 +3（另加自身等級）
    grow: { min: 0, max: 0 },
  },

  /* ===== 融合產物骰（設計稿 sheet2） ===== */
  precise: {
    name: "精準骰",
    desc: "收窄隨機波動的高下限骰，穩定觸發機制",
    icon: "precise", family: "stable",
    grow: { min: 2, max: 2 },
  },
  heavy: {
    name: "重裝骰",
    desc: "高下限主力輸出骰，配合狂暴／巨像打出穩定重擊",
    icon: "heavy", family: "stable",
    grow: { min: 2, max: 2 },
  },
  overlord: {
    name: "霸王骰",
    desc: "全遊戲最高基礎面板，單卡即可突破 20 傷害",
    icon: "overlord", family: "stable",
    grow: { min: 2, max: 2 },
  },
  chaos_giant: {
    name: "混沌巨骰",
    desc: "結算時奇數減半（不再歸零）、偶數 ×1.5；搭配幸運雙數（全偶數）可完全無視奇數懲罰",
    icon: "chaos_giant", family: "chaos",
    grow: { min: 0, max: 3 },
  },
  kaleido: {
    name: "萬花筒骰",
    desc: "放置時複製手牌中點數最高卡的一張臨時複製品（每回合最多生 1 張）",
    icon: "kaleido", family: "copy",
    grow: { min: 1, max: 1 },
  },
  supernova: {
    name: "超新星骰",
    desc: "未打出時保留手牌每回合 +5；結算時對周圍 8 格數字卡濺射自身點數，並引爆連鎖波",
    icon: "supernova", family: "charge",
    charge: 5,
    growCharge: 2,
    grow: { min: 1, max: 2 },
  },
  lucky_even: {
    name: "幸運雙數骰",
    desc: "只會擲出偶數，必定觸發 ×1.5",
    icon: "lucky_even", family: "chaos",
    grow: { min: 0, max: 3 },
  },
  omni_mirror: {
    name: "全向鏡像骰",
    desc: "放置時複製上下左右 4 格中最高數字卡的數值並 +2",
    icon: "omni_mirror", family: "copy",
    addPerLevel: 2,      // v1.7.9：每次升級 +2（另加自身等級）
    grow: { min: 0, max: 0 },
  },
  dimension_mirror: {
    name: "次元魔鏡",
    desc: "放置時複製全棋盤（含怪物陣型）中最高數字卡的數值並 +5",
    icon: "dimension_mirror", family: "copy",
    addPerLevel: 5,      // v1.7.9：每次升級 +5（另加自身等級）
    grow: { min: 0, max: 0 },
  },
  blood_cannon: {
    name: "血怒魔導砲",
    desc: "放置時扣 5 行動值，本卡點數自動 ×2，且不受「過載」減半影響",
    icon: "blood_cannon", family: "blood",
    grow: { min: 2, max: 2 },
  },
};

const FUNC_CARDS = {
  block:     { icon: "block", name: "格擋", desc: "抵擋本回合怪物攻擊" },
  heal:      { icon: "heal", name: "治療", desc: "回復 15 行動值（每級 +8）；行動值 ≤30% 時回復翻倍並獲得 10 護盾" },
  pierce:    { icon: "pierce", name: "狙擊", desc: "本回合總傷害 ×1.5（每級 +0.2），且無視怪物減傷" },
  haste:     { icon: "haste", name: "疾風", desc: "本回合所有物品卡效果結算兩次（例如抽 4 張、回復翻倍）" },
  lifesteal: { icon: "lifesteal", name: "吸血", desc: "本回合傷害的 50% 轉為回復" },
  expose:    { icon: "expose", name: "破防", desc: "怪物本回合攻擊 -50%，且受到傷害 +30%" },
  reroll:    { icon: "reroll", name: "命運重擲", desc: "重擲手牌與棋盤上所有數字卡，並抽 1 張牌（每級多抽 1，上限 3）" },
  warp:      { icon: "warp", name: "空間摺疊", desc: "本回合所有機制卡的判定範圍擴為全棋盤（每級全場數字 +2）" },
  alchemy:   { icon: "alchemy", name: "點金術", desc: "永久移除手牌中最低點數的數字卡，獲得點數 ×4 金幣（每級 +1 倍）" },

  /* ===== 融合產物：超級道具（設計稿 sheet4） ===== */
  absolute_counter: {
    icon: "absolute_counter", name: "絕對反擊",
    desc: "完全抵擋本回合怪物攻擊，並將該攻擊力反彈給怪物",
  },
  life_drain: {
    icon: "life_drain", name: "生命汲取",
    desc: "立即回復 15 行動值，且本回合傷害的 50% 轉為回復（溢出轉護盾）",
  },
  orbital_beacon: {
    icon: "orbital_beacon", name: "軌道打擊信標",
    desc: "全場所有數字卡 +8，本回合所有機制卡無視距離判定全棋盤",
  },
  time_rewind: {
    icon: "time_rewind", name: "時間回溯",
    desc: "重抽全部手牌並抽滿，且本回合所有物品卡效果結算兩次",
  },
  alchemy_compass: {
    icon: "alchemy_compass", name: "煉金羅盤",
    desc: "手牌數字卡全部重擲為最大值，並獲得總點數 ×2 金幣",
  },
  midas_touch: {
    icon: "midas_touch", name: "點石成金",
    desc: "移除手牌中最低點數的數字卡（沒有則從牌組挑），獲得 40 金幣並回復 10 行動值",
  },
};

/* ============================================================
 * 【融合配方】設計稿 sheet2~5
 *   同一張卡（同名同類）→ ★+1 升級
 *   不同名同類 → 查表產出進階卡／複合卡
 *   跨界奇蹟配方需額外代價（金幣或行動值）
 *   材料比對：type 必填；dice/min/max（數字卡）、mech、func
 *   basic:true 表示普通骰（無特殊特性）；minAtLeast 表示下限門檻
 * 順序敏感：同材料組有兩個產物時（雙子＋鏡像），以玩家先點的那張為主材料
 * ============================================================ */
const FUSION_RECIPES = [
  /* ---- 數字骰（sheet2）---- */
  { a: { type: "number", min: 1, max: 6 }, b: { type: "number", min: 2, max: 8 },
    out: { type: "number", min: 4, max: 8, dice: "precise" } },                       // 精準骰 4~8
  { a: { type: "number", min: 2, max: 8 }, b: { type: "number", min: 3, max: 9 },
    out: { type: "number", min: 1, max: 4, dice: "twin" } },                          // 雙子骰 1~4
  { a: { type: "number", min: 2, max: 8 }, b: { type: "number", dice: "twin" },
    out: { type: "number", min: 1, max: 4, dice: "twin" } },
  { a: { type: "number", min: 3, max: 9 }, b: { type: "number", min: 4, max: 10 },
    out: { type: "number", min: 8, max: 16, dice: "heavy" } },                        // 重裝骰 8~16（v1.7.9 拔高天花板）
  { a: { type: "number", min: 4, max: 10 }, b: { type: "number", dice: "charge" },
    out: { type: "number", min: 4, max: 8, dice: "charge" } },                        // 蓄力骰 4~8
  { a: { type: "number", min: 3, max: 12 }, b: { type: "number", dice: "chaos" },
    out: { type: "number", min: 4, max: 16, dice: "chaos_giant" } },                  // 混沌巨骰 4~16
  { a: { type: "number", min: 5, max: 14 }, b: { type: "number", basic: true, minAtLeast: 4 },
    out: { type: "number", min: 12, max: 24, dice: "overlord" } },                    // 霸王骰 12~24（v1.7.9 統治級面板）
  { a: { type: "number", dice: "twin" }, b: { type: "number", dice: "mirror" },
    out: { type: "number", min: 2, max: 5, dice: "kaleido" } },                       // 萬花筒骰 2~5
  { a: { type: "number", dice: "charge" }, b: { type: "number", min: 5, max: 14 },
    out: { type: "number", min: 5, max: 10, dice: "supernova" } },                    // 超新星骰 5~10
  { a: { type: "number", dice: "chaos" }, b: { type: "number", dice: "twin" },
    out: { type: "number", min: 2, max: 12, dice: "lucky_even" } },                   // 幸運雙數骰 2~12
  { a: { type: "number", dice: "chaos" }, b: { type: "number", dice: "mirror" },
    out: { type: "number", min: 2, max: 12, dice: "lucky_even" } },
  { a: { type: "number", dice: "mirror" }, b: { type: "number", dice: "twin" },
    out: { type: "number", min: 0, max: 0, dice: "omni_mirror" } },                   // 全向鏡像骰

  /* ---- 機制卡（sheet3）---- */
  { a: { type: "mech", mech: "berserk" }, b: { type: "mech", mech: "boost" },
    out: { type: "mech", mech: "rowboost" } },                                        // 戰列強化
  { a: { type: "mech", mech: "boost" }, b: { type: "mech", mech: "crosshair" },
    out: { type: "mech", mech: "amp_tower" } },                                       // 全域增幅塔
  { a: { type: "mech", mech: "chain" }, b: { type: "mech", mech: "bolt" },
    out: { type: "mech", mech: "storm_matrix" } },                                    // 雷暴矩陣
  { a: { type: "mech", mech: "peak" }, b: { type: "mech", mech: "synergy_bridge" },
    out: { type: "mech", mech: "perfect_sync" } },                                    // 完美同步
  { a: { type: "mech", mech: "corrode" }, b: { type: "mech", mech: "overclock" },
    out: { type: "mech", mech: "void_rift" } },                                       // 虛空裂隙
  { a: { type: "mech", mech: "rowboost" }, b: { type: "mech", mech: "railgun" },
    out: { type: "mech", mech: "star_cannon" } },                                     // 殲星艦砲
  { a: { type: "mech", mech: "colossus" }, b: { type: "mech", mech: "altar" },
    out: { type: "mech", mech: "titan" } },                                           // 泰坦神像
  { a: { type: "mech", mech: "bolt" }, b: { type: "mech", mech: "crosshair" },
    out: { type: "mech", mech: "heaven_bolt" } },                                     // 天罰落雷
  { a: { type: "mech", mech: "sacrifice" }, b: { type: "mech", mech: "devourer" },
    out: { type: "mech", mech: "blood_altar" } },                                     // 血魔祭壇
  { a: { type: "mech", mech: "parity" }, b: { type: "mech", mech: "peak" },
    out: { type: "mech", mech: "absolute_order" } },                                  // 絕對秩序
  { a: { type: "mech", mech: "crosshair" }, b: { type: "mech", mech: "lone_wolf" },
    out: { type: "mech", mech: "assassin_star" } },                                   // 暗殺星
  { a: { type: "mech", mech: "lone_wolf" }, b: { type: "mech", mech: "berserk" },
    out: { type: "mech", mech: "colossus" } },                                        // 巨像
  { a: { type: "mech", mech: "devourer" }, b: { type: "mech", mech: "sacrifice" },
    out: { type: "mech", mech: "abyss_maw" } },                                       // 深淵魔口
  { a: { type: "mech", mech: "overclock" }, b: { type: "mech", mech: "berserk" },
    out: { type: "mech", mech: "overclock_core" } },                                  // 超頻核心
  { a: { type: "mech", mech: "altar" }, b: { type: "mech", mech: "boost" },
    out: { type: "mech", mech: "holy_bastion" } },                                    // 神聖壁壘
  { a: { type: "mech", mech: "railgun" }, b: { type: "mech", mech: "chain" },
    out: { type: "mech", mech: "rail_array" } },                                      // 電磁軌道陣
  { a: { type: "mech", mech: "synergy_bridge" }, b: { type: "number", dice: "twin" },
    out: { type: "mech", mech: "infinite_loop" } },                                   // 無限迴圈（跨界材料）

  /* ---- 綠色特殊卡（v1.4.x 前期管道：棋盤上就能合出來，findMerge 雙向匹配） ---- */
  { a: { type: "mech", mech: "boost" }, b: { type: "mech", mech: "spring" },
    out: { type: "mech", mech: "verdant" } },                                          // 翡翠藤蔓＝增幅＋生命之泉
  { a: { type: "mech", mech: "berserk" }, b: { type: "mech", mech: "altar" },
    out: { type: "mech", mech: "thorn" } },                                            // 荊棘之心＝狂暴＋聖光祭壇
  { a: { type: "mech", mech: "chain" }, b: { type: "mech", mech: "boost" },
    out: { type: "mech", mech: "clover" } },                                           // 幸運草＝連鎖＋增幅（起手牌組就有的兩張）

  /* ---- 功能卡（sheet4）---- */
  { a: { type: "func", func: "block" }, b: { type: "func", func: "expose" },
    out: { type: "func", func: "absolute_counter" } },                                // 絕對反擊
  { a: { type: "func", func: "expose" }, b: { type: "func", func: "block" },
    out: { type: "func", func: "absolute_counter" } },
  { a: { type: "func", func: "heal" }, b: { type: "func", func: "lifesteal" },
    out: { type: "func", func: "life_drain" } },                                      // 生命汲取
  { a: { type: "func", func: "lifesteal" }, b: { type: "func", func: "heal" },
    out: { type: "func", func: "life_drain" } },
  { a: { type: "func", func: "pierce" }, b: { type: "func", func: "warp" },
    out: { type: "func", func: "orbital_beacon" } },                                  // 軌道打擊信標
  { a: { type: "func", func: "warp" }, b: { type: "func", func: "pierce" },
    out: { type: "func", func: "orbital_beacon" } },
  { a: { type: "func", func: "haste" }, b: { type: "func", func: "reroll" },
    out: { type: "func", func: "time_rewind" } },                                     // 時間回溯
  { a: { type: "func", func: "reroll" }, b: { type: "func", func: "alchemy" },
    out: { type: "func", func: "alchemy_compass" } },                                 // 煉金羅盤
  { a: { type: "func", func: "alchemy" }, b: { type: "func", func: "reroll" },
    out: { type: "func", func: "midas_touch" } },                                     // 點石成金

  /* ---- 跨界奇蹟配方（sheet5，需額外代價）---- */
  { a: { type: "number", dice: "twin" }, b: { type: "mech", mech: "chain" },
    cost: { gold: 20 }, out: { type: "mech", mech: "perpetual_core" } },              // 永動機核心
  { a: { type: "number", min: 5, max: 14 }, b: { type: "mech", mech: "sacrifice" },
    cost: { act: 10 }, out: { type: "number", min: 8, max: 16, dice: "blood_cannon" } }, // 血怒重砲
  { a: { type: "mech", mech: "altar" }, b: { type: "func", func: "alchemy" },
    cost: { gold: 30 }, out: { type: "mech", mech: "golden_idol" } },                 // 黃金聖像
  { a: { type: "number", dice: "mirror" }, b: { type: "func", func: "warp" },
    cost: { gold: 25 }, out: { type: "number", min: 0, max: 0, dice: "dimension_mirror" } }, // 次元魔鏡
  { a: { type: "mech", mech: "devourer" }, b: { type: "func", func: "lifesteal" },
    cost: { act: 8 }, out: { type: "mech", mech: "soul_scythe" } },                    // 噬魂鐮刀
];

// 可獲得的卡牌模板
const CARD_POOL = [
  { type: "number", min: 1, max: 6 },
  { type: "number", min: 2, max: 8 },
  { type: "number", min: 3, max: 9 },
  { type: "number", min: 4, max: 10 },
  { type: "number", min: 3, max: 12 },
  { type: "number", min: 5, max: 14 },
  { type: "mech", mech: "berserk" },
  { type: "mech", mech: "boost" },
  { type: "mech", mech: "chain" },
  { type: "mech", mech: "peak" },
  { type: "mech", mech: "corrode" },
  { type: "mech", mech: "spring" },
  { type: "func", func: "block" },
  { type: "func", func: "heal" },
  { type: "func", func: "pierce" },
  { type: "func", func: "haste" },
  { type: "func", func: "lifesteal" },
  { type: "func", func: "expose" },
  // 多格強力卡（較稀有：池子大、抽到機率自然較低）
  { type: "mech", mech: "rowboost" },
  { type: "mech", mech: "colossus" },
  { type: "mech", mech: "bolt" },
  { type: "mech", mech: "sacrifice" },
  // 特殊骰（帶被動的數字卡）
  { type: "number", min: 1, max: 4, dice: "twin" },
  { type: "number", min: 2, max: 5, dice: "charge" },
  { type: "number", min: 1, max: 12, dice: "chaos" },
  { type: "number", min: 0, max: 0, dice: "mirror" },
  // 條件型 / 幾何型機制卡
  { type: "mech", mech: "parity" },
  { type: "mech", mech: "crosshair" },
  { type: "mech", mech: "lone_wolf" },
  { type: "mech", mech: "devourer" },
  { type: "mech", mech: "overclock" },
  // 多格強力卡（第二批）
  { type: "mech", mech: "altar" },
  { type: "mech", mech: "railgun" },
  { type: "mech", mech: "synergy_bridge" },
  // 幾何型機制卡（v1.3.0：角落／滿列／對角線）
  { type: "mech", mech: "cornerstone" },
  { type: "mech", mech: "fullhouse" },
  { type: "mech", mech: "diagonal" },
  // 功能道具（第二批）
  { type: "func", func: "reroll" },
  { type: "func", func: "warp" },
  { type: "func", func: "alchemy" },
];

// 各節點怪物強度（調降難度：血量、擺卡數、骰子上限、機制卡機率都降低）
const MONSTER_CONFIGS = {
  normal: { hp: 60,  cardsMin: 2, cardsMax: 2, mechChance: 0.25, goldMin: 7,  goldMax: 14, diceMax: 5 },
  elite:  { hp: 95,  cardsMin: 2, cardsMax: 3, mechChance: 0.50, goldMin: 18, goldMax: 28, diceMax: 6 },
  boss:   { hp: 150, cardsMin: 3, cardsMax: 4, mechChance: 0.60, goldMin: 40, goldMax: 50, diceMax: 8 },
};

/* ============================================================
 * 【怪物種類】每種怪物有不同機制，影響「出牌」或「棋盤」
 *   trait 由 battle.js（放置限制）與 battle-flow.js（回合效果）實作
 *   hpMul：血量倍率；icon 沿用現有像素圖
 *   cardLimit：每回合最多可放置的張數（目前只有時鐘守衛使用）
 * ============================================================ */
const MONSTER_TYPES = {
  slime: {
    name: "史萊姆", icon: "monster", trait: "none", hpMul: 1.0,
    desc: "基礎怪物：沒有特殊機制",
  },
  frost: {
    name: "冰霜法師", icon: "monster_frost", trait: "frost", hpMul: 0.95,
    desc: "每回合凍結 1 個棋盤格：該格本回合不能放卡",
  },
  curse: {
    name: "詛咒巫師", icon: "monster_curse", trait: "curse", hpMul: 0.95,
    desc: "每回合塞 1 張詛咒卡到手牌（佔位、無傷害）",
  },
  gargoyle: {
    name: "石像鬼", icon: "monster_gargoyle", trait: "gargoyle", hpMul: 1.10,
    desc: "每張卡的傷害 -3（至少 1）：小點數卡吃虧，靠機制加乘",
  },
  warden: {
    name: "時鐘守衛", icon: "monster_warden", trait: "warden", hpMul: 0.90, cardLimit: 3,
    desc: "每回合最多能放 3 張卡（第 4 張起不能放）",
  },
  swarm: {
    name: "蜂群", icon: "monster_swarm", trait: "swarm", hpMul: 0.90,
    desc: "攻擊分成 3 段：格擋只能擋住其中 1 段",
  },
  poison: {
    name: "劇毒史萊姆", icon: "monster_poison", trait: "poison", hpMul: 0.90,
    desc: "每回合開始受到 3 點毒傷，無視格擋與護盾",
  },
  void: {
    name: "虛空凝視", icon: "monster_void", trait: "void", hpMul: 1.05,
    desc: "每回合開始手牌隨機 1 張數字卡數值減半",
  },
};

// 各節點類型出現的怪物池
const MONSTER_POOLS = {
  normal: ["slime", "slime", "frost", "curse", "gargoyle"],
  elite:  ["warden", "swarm", "poison", "gargoyle"],
  boss:   ["void", "poison", "swarm", "warden"],
};

const NODE_ICONS = { battle: "battle", elite: "elite", shop: "shop", rest: "rest", boss: "boss", forge: "forge", shrine: "shrine", arena: "arena" };
const NODE_NAMES = { battle: "戰鬥", elite: "精英", shop: "商店", rest: "休息", boss: "BOSS", forge: "鍛造爐", shrine: "聖泉", arena: "競技場" };