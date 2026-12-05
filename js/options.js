"use strict";

/* ============================================================
 * 【選項】傷害呈現方式 / 結算方式
 *   OPTIONS      目前設定（display / settlement）
 *   loadOptions  從 localStorage 讀回；saveOptions 寫入
 *   setOption    切換某個選項並套用到畫面
 *   openOptions / closeOptions / renderOptions  選項面板
 * ============================================================ */
const OPTIONS_KEY = "pixel-dungeon-options";

const OPTION_GROUPS = [
  {
    key: "fontScale",
    label: "字體大小",
    items: [
      { value: "sm", name: "小", desc: "標準大小：視窗夠大時最多放大到 1.6 倍" },
      { value: "md", name: "中（預設）", desc: "視窗夠大時放大上限提高到 2 倍，介面與文字一起變大" },
      { value: "lg", name: "大", desc: "視窗夠大時放大上限提高到 2.4 倍，眼睛最輕鬆" },
    ],
  },
  {
    key: "display",
    label: "傷害呈現",
    items: [
      { value: "buffed", name: "大字＋劃線原值", desc: "被強化的數字放大顯示，原本的數值用小字劃掉" },
      { value: "arrow", name: "5 → 10 箭頭", desc: "同一行顯示「原值→結算後」" },
      { value: "plain", name: "只顯示數字", desc: "不加任何標記，直接把格子換成結算後數值" },
      { value: "off", name: "不預覽", desc: "棋盤保持原始數值，按確認攻擊才看到結果" },
    ],
  },
  {
    key: "settlement",
    label: "結算方式",
    items: [
      { value: "perCard", name: "逐張結算", desc: "每張數字卡各自飛一顆球、逐張扣血（預設）" },
      { value: "single", name: "一次總結算", desc: "機制動畫照播，最後合成一擊打出去（扣血只跳一次）" },
      { value: "quick", name: "快速", desc: "幾乎不播動畫，數字直接跳到結果" },
    ],
  },
  {
    key: "lang",
    label: "語言 / Language",
    items: [
      { value: "zh", name: "中文", desc: "繁體中文（預設）" },
      { value: "en", name: "English", desc: "切換後自動重新載入" },
    ],
  },
];

const OPTION_DEFAULTS = { fontScale: "md", display: "buffed", settlement: "perCard", lang: "zh" };
const OPTIONS = { ...OPTION_DEFAULTS };

/* 字體大小偏好：小 1 / 中 1.25 / 大 1.5。
 * 注意：不能把 zoom 直接掛在 body 上——fitScale() 已經用 transform 把介面縮到剛好塞滿視窗，
 * 再疊一層 body zoom 會讓介面超出視窗被裁掉（UI 顯示不完全），固定定位的彈窗也會錯位。
 * 這裡只記錄偏好，實際縮放統一交給 fitScale() 計算（放大上限 = 1.6 × 偏好）。
 *
 * v1.3.6：fitScale 只管「整個介面能放多大」，文字本身另外走 data-font-size——
 * applyFontScale() 把 <html data-font-size="sm|md|lg"> 寫好，實際的
 * --font-scale 數值（1 / 1.08 / 1.16）由 css/style.css 的
 * `html[data-font-size="…"]` 表決定，JS 不再自己算一份，避免兩邊數值走鐘。 */
const FONT_SCALE_FACTORS = { sm: 1, md: 1.25, lg: 1.5 };

// 把目前的字體偏好套到 <html>（data-font-size）並重新計算介面縮放
function applyFontScale() {
  const key = optionValid("fontScale", OPTIONS.fontScale) ? OPTIONS.fontScale : "md";
  const root = (typeof document !== "undefined" && document.documentElement) || null;
  if (root) root.setAttribute("data-font-size", key);
  if (typeof scheduleFitScale === "function") scheduleFitScale();   // 依視窗＋字體偏好重新縮放
}

function optionValid(key, value) {
  const group = OPTION_GROUPS.find(g => g.key === key);
  return !!group && group.items.some(it => it.value === value);
}

function loadOptions() {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(OPTIONS_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        Object.keys(OPTION_DEFAULTS).forEach(k => {
          if (saved && optionValid(k, saved[k])) OPTIONS[k] = saved[k];
        });
      }
    }
  } catch (e) { /* 壞資料就沿用預設 */ }
  applyFontScale();
  renderOptions();
}

function saveOptions() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(OPTIONS));
    }
  } catch (e) { /* 忽略 */ }
}

function setOption(key, value) {
  if (!optionValid(key, value) || OPTIONS[key] === value) return;
  OPTIONS[key] = value;
  saveOptions();
  if (key === "fontScale") applyFontScale();   // 立刻套用縮放
  renderOptions();
  if (key === "lang") {
    // 語言切換交給 i18n（資料層換語言後，瀏覽器會重新載入）
    if (typeof I18N !== "undefined") I18N.setLang(value);
    return;
  }
  if (battle.active) renderBattle();   // 立刻套用到現在這一局
}

function optionLabel(key) {
  const group = OPTION_GROUPS.find(g => g.key === key);
  if (!group) return "";
  const item = group.items.find(it => it.value === OPTIONS[key]);
  return item ? item.name : "";
}

function renderOptions() {
  const host = document.getElementById("opt-groups");
  if (!host) return;
  host.innerHTML = "";
  OPTION_GROUPS.forEach(group => {
    const block = document.createElement("div");
    block.className = "opt-block";

    const label = document.createElement("p");
    label.className = "opt-label";
    label.textContent = group.label;
    block.appendChild(label);

    const row = document.createElement("div");
    row.className = "opt-row";
    group.items.forEach(item => {
      const btn = document.createElement("button");
      const on = OPTIONS[group.key] === item.value;
      btn.className = "opt-btn" + (on ? " active" : "");
      btn.setAttribute("data-option", group.key + ":" + item.value);
      btn.setAttribute("data-desc", item.desc);
      btn.textContent = item.name;
      btn.addEventListener("click", (e) => {
        if (e && e.preventDefault) e.preventDefault();
        setOption(group.key, item.value);
      });
      row.appendChild(btn);
    });
    block.appendChild(row);

    const hint = document.createElement("p");
    hint.className = "opt-hint";
    const cur = group.items.find(it => it.value === OPTIONS[group.key]);
    hint.textContent = cur ? cur.desc : "";
    block.appendChild(hint);

    host.appendChild(block);
  });
}

function openOptions() {
  const modal = document.getElementById("options-modal");
  if (!modal) return;
  renderOptions();
  openDeckDrawerPopup(modal, modal.querySelector(".options-box"));
}

function closeOptions() {
  const modal = document.getElementById("options-modal");
  if (modal) closeDeckDrawerPopup(modal, modal.querySelector(".options-box"));
}
