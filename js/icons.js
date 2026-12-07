"use strict";

/* ============================================================
 * 【像素圖示】16x16 字元網格 → 內嵌 SVG
 * 每個字元 = 1 像素，"." 為透明；顏色對應 PX_COLORS
 * 想改圖示只要改對應的網格字串即可
 * ============================================================ */
const PX_COLORS = {
  k: "#06182b", // 輪廓深藍
  w: "#ffffff", // 白
  r: "#d6253d", // 紅
  o: "#ff8a6b", // 橙紅
  y: "#ffc2cc", // 淡紅（原金）
  g: "#7db8e0", // 淡藍（原綠）
  b: "#2f88c4", // 藍
  c: "#a9d6ff", // 冰藍
  d: "#0a2b4a", // 暗藍
  s: "#9fb6cd", // 冷灰
  m: "#b01d33", // 暗紅（原洋紅）
  T: "#ffdf79", // 金幣亮面
  U: "#cf9436", // 金邊
  V: "#89541e"  // 金色暗部
};

const PX_GRIDS = {
  /* 吉祥物「燈燈」：提燈精靈，教學關卡的引導角色 */
  mascot: [
    "................",
    ".......o........",
    "......oyo.......",
    ".......y........",
    ".....kkkkkk.....",
    "....kwwwwwwk....",
    "...kwwwwwwwwk...",
    "...kwkkwwkkwk...",
    "...kwwwwwwwwk...",
    "...kwwkwwkwwk...",
    "...kwwwwwwwwk...",
    "...kwwwwwwwwk...",
    "...kwkwkwkwwk...",
    "...kkkkkkkkkk...",
    "................",
    "................"
  ],

  /* ===== 角色 ===== */
  monster: [
    "................",
    "..k..........k..",
    ".kkk........kkk.",
    "..kkk......kkk..",
    "...kkkkkkkkkkk..",
    "..krrrrrrrrrrk..",
    ".krrrrrrrrrrrrk.",
    ".krwwrrrrrrwwrk.",
    ".krwkrrrrrrkwrk.",
    ".krrrrrrrrrrrrk.",
    "..krrkkkkkkrrk..",
    "..krrkwwwwkrrk..",
    "...kkkwwwwkkk...",
    ".....kkkkkk.....",
    "................",
    "................"
  ],
  player: [
    "................",
    ".......kk.......",
    "......kcck......",
    ".....kcccck.....",
    "....kcccccck....",
    "...kcccccccck...",
    "..kkkkkkkkkkkk..",
    "...kwwwwwwwwk...",
    "...kwkkwwkkwk...",
    "...kwwwwwwwwk...",
    "....kwwwwwwk....",
    "...kbbbbbbbbk...",
    "..kbbbbbbbbbbk..",
    "..kbbk....kbbk..",
    "..kkk......kkk..",
    "................"
  ],

  /* ===== 地圖節點 ===== */
  battle: [
    "................",
    ".......kk.......",
    "......kwwk......",
    "......kwwk......",
    "......kwwk......",
    "......kwwk......",
    "......kwwk......",
    "....kkyyyykk....",
    "......kooy......",
    "......kook......",
    "......kook......",
    ".......kk.......",
    "................",
    "................",
    "................",
    "................"
  ],
  elite: [
    "................",
    "....kkkkkkkk....",
    "...kwwwwwwwwk...",
    "..kwwwwwwwwwwk..",
    "..kwwkkwwkkwwk..",
    "..kwwkkwwkkwwk..",
    "..kwwwwwwwwwwk..",
    "..kwwwkkkkwwwk..",
    "...kwwkwwkwwk...",
    "....kkkkkkkk....",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  shop: [
    "................",
    ".......kk.......",
    "......k..k......",
    ".....kkkkkk.....",
    "....kyyyyyyk....",
    "...kyyyyyyyyk...",
    "...kyykyykyyk...",
    "...kyyyyyyyyk...",
    "...kyykyykyyk...",
    "...kyyyyyyyyk...",
    "....kyyyyyyk....",
    ".....kkkkkk.....",
    "................",
    "................",
    "................",
    "................"
  ],
  rest: [
    "................",
    ".......kk.......",
    "......k..k......",
    ".....k....k.....",
    "....k......k....",
    "...k........k...",
    "..k..........k..",
    ".k....kkkk....k.",
    "kkkkkkkkkkkkkkkk",
    ".k....k..k....k.",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  boss: [
    "................",
    "..y..y....y..y..",
    "..yy.yy..yy.yy..",
    "..yyyyyyyyyyyy..",
    "...krrrrrrrrk...",
    "..krrwwrrwwrrk..",
    "..krrwkrrkwrrk..",
    "..krrrrrrrrrrk..",
    "...krrkkkkrrk...",
    "....kkkkkkkk....",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],

  /* ===== 地圖特殊節點 ===== */
  /* 鍛造爐：火苗＋鐵砧 */
  forge: [
    "................",
    "................",
    "......oo........",
    ".....oyyo.......",
    "......oo........",
    "................",
    "..kkkkkkkkkkkk..",
    ".kssssssssssssk.",
    ".kssssssssssssk.",
    "..kssskkkksssk..",
    "....ksk..ksk....",
    "....ksk..ksk....",
    "...kssk..kssk...",
    "..ksssk..ksssk..",
    ".kkkkkkkkkkkkkk.",
    "................"
  ],
  /* 聖泉：泉水湧進水池 */
  shrine: [
    "................",
    ".......ww.......",
    "......wccw......",
    ".......cc.......",
    ".......cc.......",
    "......cccc......",
    "....kkkkkkkk....",
    "...kddddddddk...",
    "..kdbbbbbbbdk...",
    "..kbcccccccbk...",
    "..kbcccccccbk...",
    "...kbbbbbbbk....",
    "....kkkkkkkk....",
    "................",
    "................",
    "................"
  ],
  /* 競技場：交叉雙劍 */
  arena: [
    "................",
    "................",
    ".w............w.",
    "..w..........w..",
    "...w........w...",
    "....w......w....",
    ".....w....w.....",
    "......w..w......",
    ".......ww.......",
    "......w..w......",
    ".....w....w.....",
    "....w......w....",
    "...w........w...",
    "..w..........w..",
    ".w............w.",
    "................"
  ],

  /* ===== 機制卡 ===== */
  berserk: [
    "................",
    ".......k........",
    "......kyk.......",
    ".....kyyok......",
    "....kyyyyok.....",
    "....kyywyok.....",
    "...kyywwwyok....",
    "...kyywwwyok....",
    "...kyyyyyyok....",
    "....kyyyyok.....",
    ".....kyyok......",
    "......kk........",
    "................",
    "................",
    "................",
    "................"
  ],
  boost: [
    "................",
    ".......kk.......",
    "......kyyk......",
    "......kyyk......",
    "......kyyk......",
    "...kkkkyykkkk...",
    "...kyyyyyyyyk...",
    "...kkkkyykkkk...",
    "......kyyk......",
    "......kyyk......",
    "......kyyk......",
    ".......kk.......",
    "................",
    "................",
    "................",
    "................"
  ],
  chain: [
    "................",
    ".......kkkk.....",
    "......kyyyk.....",
    ".....kyyyk......",
    "....kyyyk.......",
    "...kyyyyykk.....",
    "....kkkyyyk.....",
    ".......kyyk.....",
    "......kyyk......",
    ".....kyyk.......",
    "....kyyk........",
    "....kk..........",
    "................",
    "................",
    "................",
    "................"
  ],
  peak: [
    "................",
    ".......kk.......",
    "......kyyk......",
    ".....kyyyyk.....",
    "....kyyyyyyk....",
    "...kyyyyyyyyk...",
    "..kyyyyyyyyyyk..",
    ".kyyyyyyyyyyyyk.",
    "kkkkkkkkkkkkkkkk",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  corrode: [
    "................",
    "....kkkk........",
    "...kcccck.......",
    "..kcckkk........",
    "..kcck..........",
    ".kcck...........",
    ".kcck...........",
    ".kcck...........",
    "..kcck..........",
    "..kcckkk........",
    "...kcccck.......",
    "....kkkk........",
    "................",
    "................",
    "................",
    "................"
  ],

  /* ===== 多格強力卡 ===== */
  rowboost: [
    "................",
    "................",
    "..kkkkkkkkkkkk..",
    "..krrrrrrrrrrk..",
    "..krrrwwwwrrrk..",
    "..krrwwwwwwrrk..",
    "..krrrwwwwrrrk..",
    "..krrrrwwrrrrk..",
    "..krrrrrrrrrrk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  colossus: [
    "................",
    "....kkkkkkkk....",
    "...kwwwwwwwwk...",
    "...kwwwwwwwwk...",
    "....kwwwwwwk....",
    "....kwwwwwwk....",
    "...kbbbbbbbbk...",
    "...kbbbbbbbbk...",
    "...kbbbbbbbbk...",
    "...kbbbbbbbbk...",
    "....kbbbbbbk....",
    "....kkbbbbkk....",
    "...kkk....kkk...",
    "................",
    "................",
    "................"
  ],
  bolt: [
    ".......kkkk.....",
    "......kyyyk.....",
    ".....kyyyk......",
    "....kyyyk.......",
    "...kyyyyykk.....",
    "....kkkyyyk.....",
    ".......kyyk.....",
    "......kyyk......",
    ".....kyyk.......",
    "....kyyk........",
    "....kk..........",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  sacrifice: [
    "................",
    "....kkkkkkkk....",
    "...kwwwwwwwwk...",
    "..kwwkkwwkkwwk..",
    "..kwwkkwwkkwwk..",
    "..kwwwwwwwwwwk..",
    "..kwwwwkkwwwwk..",
    "...kwwkrrkwwk...",
    "....kkkkkkkk....",
    ".....krrrrk.....",
    "......krrk......",
    ".......kk.......",
    "................",
    "................",
    "................",
    "................"
  ],
  /* ===== 道具 ===== */
  block: [
    "................",
    "..kkkkkkkkkkkk..",
    "..kbbbbbbbbbbk..",
    "..kbbbbwwbbbbk..",
    "..kbbbwwwwbbbk..",
    "..kbbwwwwwwbbk..",
    "..kbbbwwwwbbbk..",
    "...kbbbwwbbbk...",
    "....kbbbbbbk....",
    ".....kbbbbk.....",
    "......kbbk......",
    ".......kk.......",
    "................",
    "................",
    "................",
    "................"
  ],
  heal: [
    "................",
    "......kkkk......",
    "......k..k......",
    ".....kkkkkk.....",
    "....kggggggk....",
    "...kggggggggk...",
    "...kgwwgggggk...",
    "...kggggggggk...",
    "....kggggggk....",
    ".....kkkkkk.....",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  pierce: [
    "................",
    ".......kk.......",
    ".......rr.......",
    "....k..rr..k....",
    ".....k.rr.k.....",
    "......rrrr......",
    "..rrrrrwwrrrrr..",
    "......rrrr......",
    ".....k.rr.k.....",
    "....k..rr..k....",
    ".......rr.......",
    ".......kk.......",
    "................",
    "................",
    "................",
    "................"
  ],
  haste: [
    "................",
    "...kkkkk........",
    "..kccccck.......",
    "...kkkkkk.......",
    "................",
    "....kkkkkkk.....",
    "...kccccccck....",
    "....kkkkkkk.....",
    "................",
    "..kkkkk.........",
    ".kccccck........",
    "..kkkkkk........",
    "................",
    "................",
    "................",
    "................"
  ],
  lifesteal: [
    "................",
    ".......k........",
    "......krk.......",
    ".....krrrk......",
    "....krrrrrk.....",
    "...krrrrrrrk....",
    "...krrrrrrrk....",
    "..krrrrrrrrrk...",
    "..krrrrrrrrrk...",
    "...krrrrrrrk....",
    "....kkkkkkk.....",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  expose: [
    "................",
    "..kkkkkkkkkkkk..",
    "..krrrrrrrrrrk..",
    "..krrrrrrrrrrk..",
    "...kkkrrrrkkk...",
    ".....krrrrk.....",
    "......krrk......",
    ".......kk.......",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  parity: [
    "................",
    "................",
    "..kkkkkkkkkkkk..",
    "..kccccccmmmmk..",
    "..kccccccmmmmk..",
    "..kccwcccmmmmk..",
    "..kccwcccmmmmk..",
    "..kccccccmmmmk..",
    "..kccccccmmmmk..",
    "..kcccccmmmmmk..",
    "..kccccccmmmmk..",
    "..kccccccmmmmk..",
    "..kccccccmmmmk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................"
  ],
  crosshair: [
    "................",
    "................",
    ".......kk.......",
    ".......kk.......",
    "......kcck......",
    "......kcck......",
    "..kkkkkcckkkkk..",
    "..kcccccccccck..",
    "..kcccccccccck..",
    "..kkkkkcckkkkk..",
    "......kcck......",
    "......kcck......",
    ".......kk.......",
    ".......kk.......",
    "................",
    "................"
  ],
  lone_wolf: [
    "................",
    "................",
    "....ssssssss....",
    "...s........s...",
    "..s..........s..",
    ".s....yyyy....s.",
    ".s...yyyyyy...s.",
    ".s...yyyyyy...s.",
    ".s...yyyyyy...s.",
    ".s....yyyy....s.",
    "..s..........s..",
    "...s........s...",
    "....ssssssss....",
    "................",
    "................",
    "................"
  ],
  devourer: [
    "................",
    "................",
    "..kkk......kkk..",
    "..kwwk....kwwk..",
    "..kwwwk..kwwwk..",
    "...kwwwkkwwwk...",
    "....kwwwwwwk....",
    ".....kwwwwk.....",
    ".....krrrrk.....",
    "....krrrrrrk....",
    "...krrrrrrrrk...",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
    "................",
    "................"
  ],
  overclock: [
    "................",
    "................",
    "........kkkk....",
    ".......krrrk....",
    "......krrrk.....",
    ".....krrrk......",
    "....krrrk.......",
    "...krrrrkkkk....",
    "...krrrrrrrrk...",
    ".......krrrk....",
    "......krrrk.....",
    ".....krrrk......",
    "....krrrk.......",
    "....krrk........",
    ".....kk.........",
    "................"
  ],
  altar: [
    "................",
    ".......yy.......",
    "......yyyy......",
    ".....yyyyyy.....",
    "......yyyy......",
    "..kkkkkkkkkkkk..",
    "..kwwwwwwwwwwk..",
    "..kwwwwwwwwwwk..",
    "...kwwwwwwwwk...",
    "....kwwwwwwk....",
    "....kssssssk....",
    "...kssssssssk...",
    "..kssssssssssk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................"
  ],
  railgun: [
    "................",
    ".......kk.......",
    "......kcck......",
    "......kcck......",
    "....kkkcckkk....",
    "....kcccccck....",
    "....kcccccck....",
    "....kcsccsck....",
    "....kcccccck....",
    "....kcccccck....",
    "....kkkcckkk....",
    "......kcck......",
    "......kcck......",
    ".....kcccck.....",
    "....kkkkkkkk....",
    "................"
  ],
  synergy_bridge: [
    "................",
    "................",
    "..kkkkk..kkkkk..",
    "..kccckkkkccck..",
    "..kccckyykccck..",
    "..kccckyykccck..",
    "..kkkkkyykkkkk..",
    ".......yy.......",
    ".......yy.......",
    "..kkkkk..kkkkk..",
    "..kccckyykccck..",
    "..kccckyykccck..",
    "..kccckyykccck..",
    "..kkkkk..kkkkk..",
    "................",
    "................"
  ],
  reroll: [
    "................",
    "......kkkk......",
    "....kkwwwwkk....",
    "...kwwwwwwwwk...",
    "..kwwkwwwwkwwk..",
    "..kwwwwwwwwwwk..",
    ".kwwwwkkkkwwwwk.",
    ".kwkwwk..kwwkwk.",
    ".kwkwwk..kwwkwk.",
    ".kwwwwkkkkwwwwk.",
    "..kwwwwwwwwwwk..",
    "..kwwkwwwwkwwk..",
    "...kwwwwwwwwk...",
    "....kkwwwwkk....",
    "......kkkk......",
    "................"
  ],
  warp: [
    "................",
    "......kkkk......",
    ".....kcccck.....",
    "....kcckkcck....",
    "...kck....kck...",
    "...kck.kk.kck...",
    "...kck.kc.kck...",
    "...kck.kc.kck...",
    "...kck.kk.kck...",
    "...kck....kck...",
    "....kcckkcck....",
    ".....kcccck.....",
    "......kkkk......",
    "................",
    "................",
    "................"
  ],
  alchemy: [
    "................",
    "................",
    "....kkkkkkkk....",
    "...kyyyyyyyyk...",
    "..kyyyykkyyyyk..",
    "..kyyyykkyyyyk..",
    "..kyyyyyyyyyyk..",
    "..kyyykkkkyyyk..",
    "..kyyyyyyyyyyk..",
    "..kyyyyyyyyyyk..",
    "...kyyyyyyyyk...",
    "....kkkkkkkk....",
    "......y..y......",
    "................",
    "................",
    "................"
  ],

  /* ===== 特殊骰種類提示圖示（v1.3.1 數字卡辨識用） ===== */
  /* 雙子骰：並排兩顆小骰子 */
  twin: [
    "................",
    "................",
    "..kkkkkk.kkkkkk.",
    "..kggggk.kggggk.",
    "..kgwggk.kgwggk.",
    "..kggggk.kggggk.",
    "..kkkkkk.kkkkkk.",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  /* 不穩定骰／混沌巨骰：驚嘆號警示三角 */
  chaos: [
    "................",
    "................",
    ".......kk.......",
    "......kyyk......",
    "......kyyk......",
    ".....kyyyyk.....",
    ".....kykkyk.....",
    ".....kykkyk.....",
    "....kyyyyyyk....",
    "....kyykkyyk....",
    "...kkkkkkkkkk...",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  /* 鏡像系：鏡面＋鏡架 */
  mirror: [
    "................",
    "...kkkkkkkkkk...",
    "...kwwwwwwwwk...",
    "...kwbbbbbbwk...",
    "...kwbbwwbbwk...",
    "...kwbbwwbbwk...",
    "...kwbbbbbbwk...",
    "...kwwwwwwwwk...",
    "...kkkkkkkkkk...",
    "......kkkk......",
    "....kkkkkkkk....",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  /* 萬花筒骰：鑽石稜鏡 */
  kaleido: [
    "................",
    "................",
    ".......kk.......",
    "......kcck......",
    ".....kcccck.....",
    "....kcwwwwck....",
    "...kcwwwwwwck...",
    "..kcwwccccwwck..",
    "...kcwwwwwwck...",
    "....kcwwwwck....",
    ".....kcccck.....",
    "......kcck......",
    ".......kk.......",
    "................",
    "................",
    "................"
  ],
  /* 超新星骰：八芒星光爆 */
  supernova: [
    "................",
    ".......kw.......",
    ".......yy.......",
    "...kw.kyyk.wk...",
    "....k.yyyy.k....",
    ".....kyyyyk.....",
    ".....kyooyk.....",
    ".....kyyyyk.....",
    "....k.yyyy.k....",
    "...kw.kyyk.wk...",
    ".......yy.......",
    ".......wk.......",
    "................",
    "................",
    "................",
    "................"
  ],

  /* ===== 服務圖示（商店／休息點） ===== */
  remove: [
    "................",
    "..rr........rr..",
    "...rr......rr...",
    "....rr....rr....",
    ".....rr..rr.....",
    "......rrrr......",
    "......rrrr......",
    ".....rr..rr.....",
    "....rr....rr....",
    "...rr......rr...",
    "..rr........rr..",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  merge: [
    "................",
    "................",
    "..kkkk....kkkk..",
    "..kccck...kyyyk..",
    "..kccck...kyyyk..",
    "..kccck...kyyyk..",
    "..kkkkkkkkkkkk..",
    "....kwwwwwwk....",
    "....kwwwwwwk....",
    "....kwwwwwwk....",
    "....kkkkkkkk....",
    "................",
    "................",
    "................",
    "................",
    "................"
  ],
  speaker: [
    "................",
    "................",
    "................",
    "......k.........",
    ".....kck...k....",
    "....kcck....k...",
    "..kkbcck.k..k...",
    "..kcbcck..k..k..",
    "..kcbcck..k..k..",
    "..kkbcck.k..k...",
    "....kcck....k...",
    ".....kck...k....",
    "......k.........",
    "................",
    "................",
    "................"
  ],
  speaker_mute: [
    "................",
    "................",
    "................",
    "......k.........",
    ".....kck........",
    "....kcck.k..k...",
    "..kkbcck.krk....",
    "..kcbcck..r.....",
    "..kcbcck..r.....",
    "..kkbcck.krk....",
    "....kcck.k..k...",
    ".....kck........",
    "......k.........",
    "................",
    "................",
    "................"
  ],
  gear: [
    "................",
    "................",
    "......kkk.......",
    "......ksk.......",
    "...kkkssskkk....",
    "...ksssssssk....",
    "....ksskkksskk..",
    "..ksssksdsksk...",
    "..ksssksdsksk...",
    "....ksskkksskk..",
    "...ksssssssk....",
    "...kkkssskkk....",
    "......ksk.......",
    "......kkk.......",
    "................",
    "................"
  ],
  coin: [
    "................",
    "................",
    "......kkkk......",
    "....kkUTTUkk....",
    "...kUTTTTTTUk...",
    "...kTTwwTTTUk...",
    "..kTTTwTTTTUUk..",
    "..kTTTwTTTTUUk..",
    "..kTTTTTTTUUUk..",
    "..kUTTTTUUUUUk..",
    "...kUUUUUUVVk...",
    "...kUUUVVVVUk...",
    "....kkUUUUkk....",
    "......kkkk......",
    "................",
    "................"
  ],
  shard: [
    "................",
    "................",
    ".......kk.......",
    "......kwwk......",
    ".....kwccbk.....",
    "....kcccbdbk....",
    "...kwccbbddbk...",
    "..kTbbccbbdddk..",
    "..kUbbccbddTUk..",
    "...kdbbdddUUk...",
    "....kddbdUUk....",
    ".....kddUUk.....",
    "......kUUk......",
    ".......kk.......",
    "................",
    "................"
  ],
  curse: [
    "................",
    "................",
    ".....kkkkkk.....",
    "....kwwssssk....",
    "...kwwwwssssk...",
    "..kwwwwssssssk..",
    "..kwkkwwkksssk..",
    "..kwkkwwkksssk..",
    "..kwwwwkssssk...",
    "...kwwkkskssk...",
    "....kswssssk....",
    "....kskskskk....",
    ".....kkkkkk.....",
    "................",
    "................"
  ],
};

// 聖物與卡包使用獨立色票，避免影響舊的棋盤／HUD 圖示。
const PX_LOOT_COLORS = { K: "#0b4375", Y: "#f5b942", R: "#d6253d", B: "#38bdf8", G: "#22c55e" };
const PX_RELIC_ART = {
  compass: [
    "................", "................", "......KKKK......", "....KKYYYYKK....",
    "...KYYBBBBYYK...", "...KYBBBBBBYK...", "..KYBBBBRBBBYK..", "..KYBBBRRBBBYK..",
    "..KYBBRKBBBBYK..", "..KYBYYBBBBBYK..", "...KYBBBBBBYK...", "...KYYBBBBYYK...",
    "....KKYYYYKK....", "......KKKK......", "................", "................"
  ],
  tongs: [
    "................", "................", "..KRRK....KRRK..", "..KRRK....KRRK..",
    "...KRK....KRK...", "...KRYK..KYRK...", "....KRYKKYRK....", ".....KRYRRK.....",
    "......KYYK......", ".....KRKKRK.....", "....KRR..RRK....", "...KRRK..KRRK...",
    "...KKK....KKK...", "................", "................", "................"
  ],
  scope: [
    "................", "................", "......KBBK......", "......KBBK......",
    ".....KKBBKK.....", "....KBBBBBBK....", "..KKBBK..KBBKK..", "..BBBKBYYBKBBB..",
    "..BBBKBYYBKBBB..", "..KKBBK..KBBKK..", "....KBBBBBBK....", ".....KKBBKK.....",
    "......KBBK......", "......KBBK......", "................", "................"
  ],
  beads: [
    "................", "................", "......KYYK......", "....KBKYYKBK....",
    "...KBK....KBK...", "...KBK....KBK...", "..KYK......KYK..", "..KYK......KYK..",
    "...KBK....KBK...", "....KBKKKKBK....", ".....KYYYYK.....", "......KYYK......",
    ".......YK.......", "................", "................", "................"
  ],
  shard: [
    "................", "................", "....KKRRRRKK....", "...KRRYYYYRRK...",
    "..KRRYYYKKYRRK..", "..KRRYYK.YYRRK..", "..KRRYK.YYYRRK..", "...KRRKKYYYRK...",
    "....KRRYYYYK....", "....KRKKRRRK....", "...KRRK.KRRK....", "...KRK...KRK....",
    "...KK.....KK....", "................", "................", "................"
  ],
  crucible_twin: [
    "................", "................", "................", "................",
    "....BB....YY....", "...BB....YY.....", "..KKKKK.KKKKK...", "..KBBBK.KYYYK...",
    "..KBBBK.KYYYK...", "...KBK...KYK....", "...KBK...KYK....", "..KKKKK.KKKKK...",
    "................", "................", "................", "................"
  ],
  bulwark: [
    "................", "................", "..KKKKKKKKKKKK..", "..KYYYYYYYYYYK..",
    "..KYKKBBKKBBYK..", "..KYKBKKBBBKYK..", "..KYKBBKBBBKYK..", "..KYKKBBKKBBYK..",
    "..KYBBBBBBBBYK..", "...KYBBBBBBYK...", "....KYBBBBYK....", ".....KYBBYK.....",
    "......KYYK......", ".......KK.......", "................", "................"
  ],
  hourglass: [
    "................", "................", "...KKKKKKKKKK...", "...KYYYYYYYYK...",
    "...KBBBBBBBBK...", "....KBBYYBBK....", ".....KBYYBK.....", "......KYYK......",
    "......KYYK......", ".....KBBBBK.....", "....KBBYYBBK....", "...KBBYYYYBBK...",
    "...KYYYYYYYYK...", "...KKKKKKKKKK...", "................", "................"
  ],
  scale: [
    "................", "................", ".......KK.......", "......KYYK......",
    "...KYYYYYYYYK...", "....K..YY..K....", "...KYK.YY.KYK...", "...K.K.YY.K.K...",
    "..KYYYKYYKYYYK..", "...KKK.YY.KKK...", ".......YY.......", ".....KYYYYK.....",
    "....KKKKKKKK....", "................", "................", "................"
  ],
  cube: [
    "................", "................", ".......KK.......", ".....KKBBKK.....",
    "...KKBBYYBBKK...", "..KBBYYBBYYBBK..", "..KRKBYYYYBKYK..", "..KRYKKBBKKBYK..",
    "..KRRYYKKBYYBK..", "..KYRRRKKBBYYK..", "...KYRRKKYBBK...", ".....KRKKYK.....",
    ".......KK.......", "................", "................", "................"
  ],
  adrenaline: [
    "................", "................", "..........KYYK..", ".........KYYK...",
    "........KYYK....", "......KKBYK.....", ".....KBBBK......", "....KBRBK.......",
    "...KBBRK........", "..KBBBK.........", "...KBK..........", "....K...........",
    "...B............", "................", "................", "................"
  ],
  vampire_clock: [
    "................", "................", ".......KYYK.....", "........KK......",
    ".....KKKKKK.....", "....KYYYYYYK....", "...KYRRRRRRYK...", "..KYRRRBRRRRYK..",
    "..KYRRRBBRRRYK..", "..KYRRRBRRRRYK..", "...KYRRRRRRYK...", "....KYYYYYYK....",
    ".....KKKKKK.....", "................", "................", "................"
  ],
  crucible: [
    "................", "................", "......BRR.......", ".....BYR........",
    "....BRR.........", "....KBR.........", "...KKKKKKKKKK...", "...KYYYYYYYYK...",
    "....KBRBBRBK....", "....KBBRRBBK....", ".....KBBBBK.....", "......KBBK......",
    "....KKKKKKKK....", "................", "................", "................"
  ],
  supercoil: [
    "................", "................", "................", "................",
    "..KK............", "..KBBKKKKKK.....", "...KBYBYBYBK....", "...KBYBYBYBBKK..",
    "...KBYBYBYBYBK..", "...KBYBYBYBBKK..", "...KBYBYBYBK....", "....KKKKKKK.....",
    "................", "................", "................", "................"
  ],
  fuse: [
    "................", "................", "................", ".....KKKK.......",
    "....KYYYYK......", ".....KRRK.......", ".....KRRK..BB...", ".....KRYK.BB....",
    ".....KYYKBB.....", ".....KYRK.......", ".....KRRK.......", "....KYYYYK......",
    ".....KKKK.......", "................", "................", "................"
  ],
  ice_hammer: [
    "................", "................", "................", "....KKKKKKKK....",
    "...KBBBBBBBBK...", "..KBBBBYBBBBBK..", "..KBBBBBBBBBBK..", "...KKKKKKKKKK...",
    ".......KYYK.....", ".......KYYK.....", ".......KYYK.....", ".......KYYK.....",
    ".......KKKK.....", "................", "................", "................"
  ],
  fallback: [
    "................", "................", "................", "......KKKK......",
    ".....KYYYYK.....", "....KYYBBYYK....", "...KYYBBBBYYK...", "..KYYBBBBBBYYK..",
    "...KYYBBBBYYK...", "....KYYBBYYK....", ".....KYYYYK.....", "......KKKK......",
    "................", "................", "................", "................"
  ]
};
const PX_PACK_ART = {
  blue: [
    "................", "................", "...KKKKKKKKKK...", "..KYYYYYYYYYYK..",
    "..KBBKKKKKKBBK..", "..KBBK....KBBK..", "..KBB..B..BBBK..", "..KBB..B..BBBK..",
    "..KBB...BB.BBK..", "..KBB..B..BBBK..", "..KBB..B..BBBK..", "..KBBKKKKKKBBK..",
    "..KYYYYYYYYYYK..", "...KKKKKKKKKK...", "................", "................"
  ],
  red: [
    "................", "................", "...KKKKKKKKKK...", "..KYYYYYYYYYYK..",
    "..KBBKKKKKKBBK..", "..KBBK....KBBK..", "..KBB..R.R.BBK..", "..KBB.RRRRRBBK..",
    "..KBB.RRBRRBBK..", "..KBB.RRRRRBBK..", "..KBB..R.R.BBK..", "..KBBKKKKKKBBK..",
    "..KYYYYYYYYYYK..", "...KKKKKKKKKK...", "................", "................"
  ],
  green: [
    "................", "................", "...KKKKKKKKKK...", "..KYYYYYYYYYYK..",
    "..KBBKKKKKKBBK..", "..KBBK....KBBK..", "..KBB....G.BBK..", "..KBB...GG.BBK..",
    "..KBB..GGG.BBK..", "..KBB.GGG..BBK..", "..KBB.G....BBK..", "..KBBKKKKKKBBK..",
    "..KYYYYYYYYYYK..", "...KKKKKKKKKK...", "................", "................"
  ],
  rainbow: [
    "................", "................", "...KKKKKKKKKK...", "..KYYYYYYYYYYK..",
    "..KBBKKKKKKBBK..", "..KBBK....KBBK..", "..KBB...B..BBK..", "..KBB..YBY.BBK..",
    "..KBB.RRBRRBBK..", "..KBB..YBY.BBK..", "..KBB...G..BBK..", "..KBBKKKKKKBBK..",
    "..KYYYYYYYYYYK..", "...KKKKKKKKKK...", "................", "................"
  ],
  item: [
    "................", "................", "...KKKKKKKKKK...", "..KYYYYYYYYYYK..",
    "..KBBKKKKKKBBK..", "..KBBK....KBBK..", "..KBB..YYY.BBK..", "..KBB.YK.KYBBK..",
    "..KBB.YYYYYBBK..", "..KBB.YBBBYBBK..", "..KBB.YYYYYBBK..", "..KBBKKKKKKBBK..",
    "..KYYYYYYYYYYK..", "...KKKKKKKKKK...", "................", "................"
  ],
  fallback: [
    "................", "................", "...KKKKKKKKKK...", "..KYYYYYYYYYYK..",
    "..KBBKKKKKKBBK..", "..KBBK....KBBK..", "..KBB...Y..BBK..", "..KBB..YYY.BBK..",
    "..KBB.YYBYYBBK..", "..KBB..YYY.BBK..", "..KBB...Y..BBK..", "..KBBKKKKKKBBK..",
    "..KYYYYYYYYYYK..", "...KKKKKKKKKK...", "................", "................"
  ]
};

// 舊顯示資料可能只有 Emoji；有 ID 時以 ID 區分雙生／單坩堝。
const PX_RELIC_ALIASES = {
  "🧭": "compass",
  "🔥": "tongs",
  "🎯": "scope",
  "📿": "beads",
  "🩸": "shard",
  "⚗": "crucible",
  "🛡": "bulwark",
  "⏳": "hourglass",
  "⚖": "scale",
  "🎲": "cube",
  "💉": "adrenaline",
  "🕰": "vampire_clock",
  "🔌": "supercoil",
  "🧯": "fuse",
  "🔨": "ice_hammer"
};
const PX_PACK_ALIASES = {
  "🃏": "blue",
  "⚙": "red",
  "🌿": "green",
  "✨": "rainbow",
  "🎒": "item"
};

function pxLootSvg(idOrEmoji, art, aliases) {
  const key = typeof idOrEmoji === "string" ? idOrEmoji.trim().replace(/[\uFE0E\uFE0F]/g, "") : "";
  const id = Object.hasOwn(art, key) ? key : (Object.hasOwn(aliases, key) ? aliases[key] : "fallback");
  return pxGridSvg(art[id], "px-icon", PX_LOOT_COLORS);
}

function getRelicIconSvg(idOrEmoji) {
  return pxLootSvg(idOrEmoji, PX_RELIC_ART, PX_RELIC_ALIASES);
}

function getPackIconSvg(idOrEmoji) {
  return pxLootSvg(idOrEmoji, PX_PACK_ART, PX_PACK_ALIASES);
}

/* 將網格轉成 SVG 字串；rows 自動補齊/裁切為 16 寬，避免手誤 */
function pxSvg(key, cls) {
  const grid = PX_GRIDS[key];
  return grid ? pxGridSvg(grid, cls, PX_COLORS) : "";
}

const PX_GRID_SVG_CACHE = new WeakMap();
function pxGridSvg(grid, cls, palette) {
  let variants = PX_GRID_SVG_CACHE.get(grid);
  if (!variants) {
    variants = new Map();
    PX_GRID_SVG_CACHE.set(grid, variants);
  }
  let classes = variants.get(palette);
  if (!classes) {
    classes = new Map();
    variants.set(palette, classes);
  }
  const className = cls || "px-icon";
  if (classes.has(className)) return classes.get(className);

  const pathsByFill = new Map();
  for (let y = 0; y < grid.length && y < 16; y++) {
    const row = (grid[y] + "................").slice(0, 16);
    for (let x = 0; x < 16; x++) {
      const fill = palette[row[x]];
      if (!fill) continue;
      if (!pathsByFill.has(fill)) pathsByFill.set(fill, []);
      pathsByFill.get(fill).push(`M${x} ${y}h1v1h-1z`);
    }
  }
  const paths = [...pathsByFill].map(([fill, segments]) =>
    `<path fill="${fill}" d="${segments.join("")}"/>`
  ).join("");
  const svg = `<svg class="${className}" viewBox="0 0 16 16" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg">${paths}</svg>`;
  classes.set(className, svg);
  return svg;
}

// UI 共用：圖示不取代可讀文字，也不干擾語言包的逐文字節點翻譯。
function pxInlineIcon(key) {
  return `<span class="px-inline-icon" aria-hidden="true">${pxSvg(key)}</span>`;
}

function pxPrice(value, key = "coin") {
  const unit = key === "shard" ? "餘燼碎晶" : "金幣";
  return `<span class="px-price">${pxInlineIcon(key)}<span>${Number(value)}</span><span class="px-price-unit">${unit}</span></span>`;
}

if (typeof document !== "undefined" && document.querySelectorAll) {
  for (const host of document.querySelectorAll("[data-px-icon]")) {
    host.innerHTML = pxSvg(host.getAttribute("data-px-icon"));
  }
}
