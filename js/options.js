"use strict";

/* ============================================================
 * 【選項】字體大小 / 數字字體 / 傷害呈現方式 / 結算方式
 *   OPTIONS      目前設定（fontScale / numeral / display / settlement）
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
    key: "numeral",
    label: "數字字體",
    items: [
      { value: "classic", name: "原本字體", desc: "沿用原本的 DotGothic16／Press Start 2P 數字（預設）" },
      { value: "carved", name: "王墓碑刻", desc: "石刻襯線數字：只換 0–9 與 + − × / % . , :，中英文不變" },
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
    key: "mechFlip",
    label: "紅卡生效翻轉",
    items: [
      { value: "on", name: "開啟（預設）", desc: "輪到機制卡生效時 3D 翻轉顯示數值，直到下回合才翻回正面" },
      { value: "off", name: "關閉（不翻轉）", desc: "保持正面圖示不翻轉，僅以角標顯示數值" },
    ],
  },
  {
    key: "lang",
    label: "語言 / Language",
    items: [
      { value: "zh", name: "中文", desc: "繁體中文（預設）" },
      { value: "en", name: "English", desc: "切換後立即套用，不需重新載入" },
    ],
  },
];

const OPTION_DEFAULTS = { fontScale: "md", numeral: "classic", display: "buffed", settlement: "perCard", mechFlip: "on", lang: "zh" };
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

function applyNumeralFont() {
  const key = optionValid("numeral", OPTIONS.numeral) ? OPTIONS.numeral : "classic";
  const root = (typeof document !== "undefined" && document.documentElement) || null;
  if (root) root.setAttribute("data-numeral", key);
}

function applyMechFlip() {
  const key = optionValid("mechFlip", OPTIONS.mechFlip) ? OPTIONS.mechFlip : "on";
  const root = (typeof document !== "undefined" && document.documentElement) || null;
  if (root) root.setAttribute("data-mech-flip", key);
}

function optionValid(key, value) {
  const group = OPTION_GROUPS.find(g => g.key === key);
  return !!group && group.items.some(it => it.value === value);
}

function loadOptions() {
  OPTIONS.numeral = OPTION_DEFAULTS.numeral;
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
  applyNumeralFont();
  applyMechFlip();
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
  if (key === "numeral") applyNumeralFont();   // 純 CSS 切換，不重繪戰鬥
  if (key === "mechFlip") applyMechFlip();     // 純 CSS 切換，不重繪戰鬥
  renderOptions();
  if (key === "lang") {
    // 語言切換交給 i18n，即時更新資料與 DOM，不重新載入頁面
    if (typeof I18N !== "undefined") I18N.setLang(value);
    return;
  }
  if (battle.active && key !== "numeral" && key !== "mechFlip") renderBattle();   // 立刻套用到現在這一局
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
  if (modal.style) modal.style.display = "";
  if (typeof sfx !== "undefined" && sfx.play) sfx.play("ui");
  renderOptions();
  setSaveStatus("");
  openDeckDrawerPopup(modal, modal.querySelector(".options-box"));
}

function closeOptions() {
  const modal = document.getElementById("options-modal");
  if (modal) {
    if (typeof sfx !== "undefined" && sfx.play) sfx.play("close");
    closeDeckDrawerPopup(modal, modal.querySelector(".options-box"));
  }
}

/* ============================================================
 * 【存檔備份】匯出／匯入全部 localStorage 進度與設定
 *   供 Tauri 桌面版與網頁版進行跨機搬移或重灌前備份
 * ============================================================ */
const SAVE_BACKUP_FORMAT = "pixel-dungeon-save-backup";
const SAVE_BACKUP_KEYS = [
  "pd_meta_progression_v1",
  "pd_active_run_v1",
  "pixel-dungeon-options",
  "pixel-dungeon-muted",
  "pd_mult_zone",
  "pixelDungeon.tutorialSeen.v156",
  "pd_tutorial_entry_banner_seen_v1",
];

function saveT(text) {
  return (typeof I18N !== "undefined" && typeof I18N.t === "function") ? I18N.t(text) : text;
}

function setSaveStatus(msg, isError) {
  const el = document.getElementById("opt-save-status");
  if (!el) return;
  el.textContent = msg ? saveT(msg) : "";
  el.classList.toggle("is-error", !!isError);
}

function exportSavePayload() {
  const data = {};
  if (typeof localStorage !== "undefined" && localStorage) {
    SAVE_BACKUP_KEYS.forEach(key => {
      const val = localStorage.getItem(key);
      if (val !== null) data[key] = val;
    });
  }
  const payload = {
    format: SAVE_BACKUP_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    data,
  };
  if (typeof persistenceChecksum === "function") {
    payload.checksum = persistenceChecksum(data);
  }
  return payload;
}

function exportSaveJson() {
  return JSON.stringify(exportSavePayload(), null, 2);
}

function importSavePayload(rawOrObj) {
  if (typeof localStorage === "undefined" || !localStorage) {
    return { ok: false, error: "目前環境不支援本機存檔。" };
  }
  let parsed = rawOrObj;
  if (typeof rawOrObj === "string") {
    const trimmed = rawOrObj.trim();
    if (!trimmed) return { ok: false, error: "請先貼上存檔內容或選擇備份檔。" };
    try {
      parsed = JSON.parse(trimmed);
    } catch (_) {
      return { ok: false, error: "存檔格式錯誤：無法解析 JSON。" };
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "存檔格式錯誤：無效的備份結構。" };
  }
  if (parsed.format !== SAVE_BACKUP_FORMAT) {
    return { ok: false, error: "這不是《PIXEL DUNGEON》的存檔備份檔。" };
  }
  if (!Number.isInteger(parsed.version) || parsed.version < 1) {
    return { ok: false, error: "存檔版本資訊無效。" };
  }
  if (parsed.version > 1) {
    return { ok: false, error: "此存檔來自較新版本，請更新遊戲後再匯入。" };
  }
  const data = parsed.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "存檔內容缺少 data 欄位。" };
  }
  if (parsed.checksum !== undefined && typeof persistenceChecksum === "function") {
    if (parsed.checksum !== persistenceChecksum(data)) {
      return { ok: false, error: "存檔備份校驗失敗，請確認內容是否完整。" };
    }
  }
  const hasKnownKey = SAVE_BACKUP_KEYS.some(key => Object.prototype.hasOwnProperty.call(data, key));
  if (!hasKnownKey) {
    return { ok: false, error: "備份檔內沒有可還原的遊戲存檔資料。" };
  }
  if (Object.prototype.hasOwnProperty.call(data, "pd_meta_progression_v1")) {
    const rawMeta = data.pd_meta_progression_v1;
    let metaObj = rawMeta;
    if (typeof rawMeta === "string") {
      try { metaObj = JSON.parse(rawMeta); } catch (_) {
        return { ok: false, error: "永久進度資料損毀，無法匯入。" };
      }
    }
    if (!metaObj || typeof metaObj !== "object" || Array.isArray(metaObj)) {
      return { ok: false, error: "永久進度結構無效，無法匯入。" };
    }
    if (Number.isInteger(metaObj.version) && metaObj.version > 1) {
      return { ok: false, error: "永久進度來自較新版本，請更新遊戲後再匯入。" };
    }
  }

  let restoredCount = 0;
  SAVE_BACKUP_KEYS.forEach(key => {
    if (Object.prototype.hasOwnProperty.call(data, key) && data[key] != null) {
      const serialized = typeof data[key] === "string" ? data[key] : JSON.stringify(data[key]);
      localStorage.setItem(key, serialized);
      restoredCount++;
    } else {
      localStorage.removeItem(key);
    }
  });

  if (typeof loadOptions === "function") loadOptions();
  if (typeof loadMetaProgression === "function") {
    metaProgression = loadMetaProgression();
    if (typeof renderMetaProgression === "function") renderMetaProgression();
  }
  return { ok: true, restoredCount };
}

function downloadSaveBackup() {
  const json = exportSaveJson();
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `pixel-dungeon-save-${stamp}.json`;
  try {
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSaveStatus("已下載存檔備份檔！");
  } catch (_) {
    const input = document.getElementById("opt-save-input");
    if (input) {
      input.value = json;
      input.classList.remove("hidden");
    }
    setSaveStatus("無法直接下載，已將存檔內容顯示在下方文字框。", true);
  }
}

async function copySaveBackup() {
  const json = exportSaveJson();
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(json);
      setSaveStatus("已複製存檔碼到剪貼簿！");
      return;
    }
  } catch (_) { /* fallback below */ }
  const input = document.getElementById("opt-save-input");
  if (input) {
    input.value = json;
    input.classList.remove("hidden");
    input.focus();
    input.select();
    try {
      if (typeof document !== "undefined" && document.execCommand && document.execCommand("copy")) {
        setSaveStatus("已複製存檔碼到剪貼簿！");
        return;
      }
    } catch (_) { /* ignore */ }
  }
  setSaveStatus("已產生存檔碼，請手動全選複製下方內容。", false);
}

function applyImportedSaveText(rawText) {
  const result = importSavePayload(rawText);
  if (!result.ok) {
    setSaveStatus(result.error, true);
    return false;
  }
  setSaveStatus("存檔匯入成功！即將重新載入頁面套用進度…");
  if (typeof window !== "undefined" && window.location && typeof window.location.reload === "function") {
    setTimeout(() => window.location.reload(), 650);
  }
  return true;
}

function bindSaveBackupControls() {
  const exportBtn = document.getElementById("options-export-file");
  const copyBtn = document.getElementById("options-copy-save");
  const importFileBtn = document.getElementById("options-import-file");
  const fileInput = document.getElementById("options-save-file-input");
  const pasteToggleBtn = document.getElementById("options-paste-toggle");
  const pasteArea = document.getElementById("opt-save-paste-wrap");
  const textInput = document.getElementById("opt-save-input");
  const applyBtn = document.getElementById("options-import-apply");

  if (exportBtn) exportBtn.addEventListener("click", () => downloadSaveBackup());
  if (copyBtn) copyBtn.addEventListener("click", () => { copySaveBackup(); });
  if (importFileBtn && fileInput) {
    importFileBtn.addEventListener("click", () => {
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => applyImportedSaveText(String(reader.result || ""));
      reader.onerror = () => setSaveStatus("讀取檔案失敗，請重試。", true);
      reader.readAsText(file, "utf-8");
    });
  }
  if (pasteToggleBtn && pasteArea) {
    pasteToggleBtn.setAttribute("aria-expanded", "false");
    pasteToggleBtn.addEventListener("click", () => {
      const opening = pasteArea.classList.contains("collapsed") || pasteArea.classList.contains("hidden");
      pasteArea.classList.remove("hidden");
      pasteArea.classList.toggle("collapsed", !opening);
      pasteArea.classList.toggle("expanded", opening);
      pasteToggleBtn.setAttribute("aria-expanded", String(opening));
      if (opening && textInput) {
        textInput.classList.remove("hidden");
        textInput.focus();
      }
    });
  }
  if (applyBtn && textInput) {
    applyBtn.addEventListener("click", () => applyImportedSaveText(textInput.value));
  }
}
