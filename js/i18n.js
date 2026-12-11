"use strict";

/* ============================================================
 * 【i18n 語言引擎】— 搭配 js/lang-en.js（英文語言包）
 *   I18N.t(str)            ：翻一個字串（ui 表 → patterns → 原文）
 *   I18N.apply(root)       ：翻整棵 DOM（文字節點、title/data-desc 等屬性）
 *   I18N.localizeData(on)  ：把 config 的卡牌／怪物／節點資料換成英文（或還原）
 *   I18N.setLang(lang)     ：切換語言（寫入 OPTIONS、資料層與 DOM 即時生效）
 *   I18N.init()            ：啟動時套用（main.js 呼叫）
 *
 * 若 lang-en.js 不存在，本引擎全部 no-op，遊戲維持中文。
 * 想移除英文：刪 js/lang-en.js ＋ index.html 的兩行 script（lang-en.js、i18n.js）。
 * ============================================================ */
const I18N_ATTRS = ["title", "placeholder", "data-desc", "aria-label"];
const I18N = {
  dict: (typeof LANG_EN !== "undefined") ? LANG_EN : null,
  _obs: null,
  _busy: false,
  _snap: null,
  _translations: null,
  _zhTitle: null,

  get lang() {
    return (typeof OPTIONS !== "undefined" && OPTIONS.lang) || "zh";
  },

  active() {
    return !!this.dict && this.lang === "en";
  },

  /* ---------- 字串翻譯 ---------- */
  t(str) {
    if (typeof str !== "string" || !str) return str;
    const text = str.trim();
    if (!text) return str;
    const ui = (this.dict && this.dict.ui) || {};
    if (this.active()) {
      if (Object.prototype.hasOwnProperty.call(ui, str)) return ui[str];
      if (Object.prototype.hasOwnProperty.call(ui, text)) return text === str ? ui[text] : str.replace(text, () => ui[text]);
      for (const [re, rep] of (this.dict && this.dict.patterns) || []) {
        if (re.test(text)) return str.replace(text, () => text.replace(re, rep));
      }
      const translated = this._translations && this._translations.zhToEn.get(text);
      if (translated) return text === str ? translated : str.replace(text, () => translated);
      // 卡牌簡介等組合文字由多個獨立片段組成，不需要為每種排列新增整句規則。
      const parts = text.split(" ／ ");
      if (parts.length > 1) {
        const localized = parts.map(part => this.t(part));
        if (localized.some((part, index) => part !== parts[index])) {
          return str.replace(text, () => localized.join(" / "));
        }
      }
      return str;
    }
    const translated = this._translations && (
      this._translations.enToZh.get(text) || this._translations.uiToZh.get(text)
    );
    return translated ? (text === str ? translated : str.replace(text, translated)) : str;
  },

  /* ---------- 資料層：config 名稱／描述 ---------- */
  sourceData(group, key) {
    const source = this._snap?.[group];
    return group === "packs" ? source?.find(pack => pack.kind === key) : source?.[key];
  },

  _takeSnap() {
    const snap = { cards: {}, funcs: {}, dice: {}, monsters: {}, nodes: {}, packs: [] };
    for (const k in MECHANISMS) {
      const m = MECHANISMS[k];
      snap.cards[k] = { name: m.name, desc: m.desc, reqText: m.req ? m.req.text : null };
    }
    for (const k in FUNC_CARDS) snap.funcs[k] = { name: FUNC_CARDS[k].name, desc: FUNC_CARDS[k].desc };
    for (const k in DICE_TRAITS) snap.dice[k] = { name: DICE_TRAITS[k].name, desc: DICE_TRAITS[k].desc };
    for (const k in MONSTER_TYPES) snap.monsters[k] = { name: MONSTER_TYPES[k].name, desc: MONSTER_TYPES[k].desc };
    for (const k in NODE_NAMES) snap.nodes[k] = NODE_NAMES[k];
    POST_PACKS.forEach(p => snap.packs.push({ kind: p.kind, name: p.name, desc: p.desc, tag: p.tag }));
    this._snap = snap;
    this._buildTranslationMaps();
  },

  _buildTranslationMaps() {
    const data = this.dict && this.dict.data;
    const uiToZh = new Map();
    const zhToEn = new Map();
    const enToZh = new Map();
    const addPair = (zh, en) => {
      if (typeof zh !== "string" || typeof en !== "string" || !zh || !en || zh === en) return;
      zhToEn.set(zh, en);
      enToZh.set(en, zh);
    };
    Object.keys(this.dict && this.dict.ui || {}).forEach(zh => {
      const en = this.dict.ui[zh];
      if (typeof en === "string" && en !== zh) uiToZh.set(en, zh);
    });
    if (data && this._snap) {
      const addGroup = (source, translated, fields) => {
        Object.keys(source).forEach(key => {
          fields.forEach(field => addPair(source[key][field], translated[key] && translated[key][field]));
        });
      };
      addGroup(this._snap.cards, data.cards || {}, ["name", "desc"]);
      addGroup(this._snap.funcs, data.funcs || {}, ["name", "desc"]);
      addGroup(this._snap.dice, data.dice || {}, ["name", "desc"]);
      addGroup(this._snap.monsters, data.monsters || {}, ["name", "desc"]);
      Object.keys(this._snap.cards).forEach(key => {
        const reqText = this._snap.cards[key].reqText;
        if (reqText) addPair(reqText, data.reqTexts && data.reqTexts[reqText]);
      });
      Object.keys(this._snap.nodes).forEach(key => addPair(this._snap.nodes[key], data.nodes && data.nodes[key]));
      const packs = data.packs || {};
      this._snap.packs.forEach(pack => {
        const translated = packs[pack.kind] || {};
        ["name", "desc", "tag"].forEach(field => addPair(pack[field], translated[field]));
      });
    }
    this._translations = { zhToEn, enToZh, uiToZh };
  },

  localizeData(on) {
    const d = this.dict && this.dict.data;
    if (!d) return;
    if (!this._snap) this._takeSnap();
    const cards = d.cards || {}, funcs = d.funcs || {}, dice = d.dice || {};
    const monsters = d.monsters || {}, nodes = d.nodes || {}, packs = d.packs || {}, reqTexts = d.reqTexts || {};

    for (const k in this._snap.cards) {
      const c = MECHANISMS[k];
      if (!c) continue;
      const s = this._snap.cards[k], en = (on && cards[k]) || {};
      c.name = en.name || s.name;
      c.desc = en.desc || s.desc;
      if (c.req && s.reqText != null) {
        c.req.text = (on && reqTexts[s.reqText]) ? reqTexts[s.reqText] : s.reqText;
      }
    }
    for (const k in this._snap.funcs) {
      const f = FUNC_CARDS[k];
      if (!f) continue;
      const s = this._snap.funcs[k], en = (on && funcs[k]) || {};
      f.name = en.name || s.name;
      f.desc = en.desc || s.desc;
    }
    for (const k in this._snap.dice) {
      const t = DICE_TRAITS[k];
      if (!t) continue;
      const s = this._snap.dice[k], en = (on && dice[k]) || {};
      t.name = en.name || s.name;
      t.desc = en.desc || s.desc;
    }
    for (const k in this._snap.monsters) {
      const m = MONSTER_TYPES[k];
      if (!m) continue;
      const s = this._snap.monsters[k], en = (on && monsters[k]) || {};
      m.name = en.name || s.name;
      m.desc = en.desc || s.desc;
    }
    for (const k in this._snap.nodes) {
      NODE_NAMES[k] = (on && nodes[k]) || this._snap.nodes[k];
    }
    POST_PACKS.forEach(p => {
      const s = this._snap.packs.find(x => x.kind === p.kind);
      if (!s) return;
      const en = (on && packs[p.kind]) || {};
      p.name = en.name || s.name;
      p.desc = en.desc || s.desc;
      if (s.tag !== undefined) p.tag = en.tag || s.tag;
    });
  },

  /* ---------- DOM 翻譯 ---------- */
  apply(root) {
    if (!root) return;
    const isEn = this.active();
    let walkedText = false;
    // 文字節點（瀏覽器）：保留原文，不再用元素的 textContent 重複翻譯。
    if (typeof document !== "undefined" && typeof document.createTreeWalker === "function" && root.childNodes) {
      try {
        const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */, null);
        const texts = [];
        while (walker.nextNode()) texts.push(walker.currentNode);
        for (const nd of texts) this._applyText(nd, "nodeValue", isEn);
        walkedText = true;
      } catch (e) { /* 退回元素掃描 */ }
    }
    this._walkEl(root, isEn, !walkedText);
  },

  _applyText(node, key, isEn) {
    const value = node[key];
    if (isEn) {
      if (node.__zh == null || value !== node.__en) node.__zh = value;
      const en = this.t(node.__zh);
      node.__en = en;
      if (value !== en) node[key] = en;
    } else if (node.__en != null) {
      if (value === node.__en && node.__zh != null && value !== node.__zh) node[key] = node.__zh;
      delete node.__en;
      delete node.__zh;
    }
  },

  sourceAttribute(el, attr) {
    const value = el.getAttribute(attr);
    return value === el.__enAttr?.[attr] ? (el.__zhAttr?.[attr] ?? value) : value;
  },

  _applyAttr(el, attr, isEn) {
    const value = el.getAttribute(attr);
    const prevEn = el.__enAttr?.[attr];
    const source = el.__zhAttr?.[attr];
    if (isEn && value) {
      if (!el.__zhAttr) el.__zhAttr = {};
      if (!el.__enAttr) el.__enAttr = {};
      if (source == null || value !== prevEn) el.__zhAttr[attr] = value;
      const en = this.t(el.__zhAttr[attr]);
      el.__enAttr[attr] = en;
      if (value !== en) el.setAttribute(attr, en);
    } else {
      if (value && value === prevEn && source != null && value !== source) el.setAttribute(attr, source);
      if (el.__enAttr) delete el.__enAttr[attr];
      if (el.__zhAttr) delete el.__zhAttr[attr];
    }
  },

  _walkEl(el, isEn, scanLeafText) {
    if (!el) return;
    if (typeof el.getAttribute === "function") {
      for (const attr of I18N_ATTRS) this._applyAttr(el, attr, isEn);
    }
    const kids = el.children || [];
    for (let i = 0; i < kids.length; i++) this._walkEl(kids[i], isEn, scanLeafText);
    // 無 TreeWalker 的環境才以葉節點的 textContent 代替文字節點。
    if (scanLeafText && !kids.length && typeof el.textContent === "string") {
      const tag = (el.tagName || "").toLowerCase();
      if (tag !== "script" && tag !== "style") this._applyText(el, "textContent", isEn);
    }
  },

  /* ---------- 動態內容監聽（瀏覽器）---------- */
  observe() {
    if (typeof MutationObserver === "undefined" || typeof document === "undefined" || !document.body) return;
    if (this._obs) return;
    this._obs = new MutationObserver((muts) => {
      if (this._busy) return;
      this._busy = true;
      try {
        for (const m of muts) {
          if (m.type === "attributes") {
            this._applyAttr(m.target, m.attributeName, this.active());
            continue;
          }
          for (const n of (m.addedNodes || [])) {
            if (n.nodeType === 1) this.apply(n);
            else if (n.parentNode) this.apply(n.parentNode);
          }
          if (m.type === "characterData" && m.target && m.target.parentNode) {
            this.apply(m.target.parentNode);
          }
        }
      } finally {
        this._busy = false;
      }
    });
    this._obs.observe(document.body, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: I18N_ATTRS,
    });
  },

  /* ---------- 切換語言 ---------- */
  setLang(lang) {
    if (lang === "en" && !this.dict) lang = "zh";
    if (lang !== "en") lang = "zh";
    if (typeof OPTIONS !== "undefined") OPTIONS.lang = lang;
    try {
      if (typeof localStorage !== "undefined" && typeof OPTIONS_KEY !== "undefined") {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify(OPTIONS));
      }
    } catch (e) { /* 忽略 */ }
    this.localizeData(lang === "en");
    this._updateDocumentLanguage();
    if (typeof renderMetaProgression === "function") renderMetaProgression();
    if (typeof battle !== "undefined" && battle.active && typeof renderBattleSide === "function") {
      renderBattleSide();
    }
    if (typeof updateHudDifficulty === "function") updateHudDifficulty();
    if (typeof renderGuideText === "function") renderGuideText();
    if (typeof document !== "undefined" && document.body) this.apply(document.body);
    this.updateLanguageToggles();
    this.observe();
  },

  _updateDocumentLanguage() {
    if (typeof document === "undefined") return;
    if (document.title && this._zhTitle === null) this._zhTitle = document.title;
    if (this._zhTitle !== null) {
      document.title = this.active() ? this.t(this._zhTitle) : this._zhTitle;
    }
    if (document.documentElement) {
      document.documentElement.lang = this.active() ? "en" : "zh-Hant";
    }
  },

  bindLanguageToggles() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-language-toggle]").forEach((button) => {
      if (button.dataset.languageToggleBound) return;
      button.dataset.languageToggleBound = "true";
      button.addEventListener("click", () => this.setLang(this.lang === "en" ? "zh" : "en"));
    });
    this.updateLanguageToggles();
  },

  updateLanguageToggles() {
    if (typeof document === "undefined") return;
    const english = this.lang === "en";
    document.querySelectorAll("[data-language-toggle]").forEach((button) => {
      const label = english ? "繁中" : "EN";
      const ariaLabel = english ? "Switch to Traditional Chinese" : "切換為英文";
      button.__zh = label;
      button.textContent = label;
      if (!button.__zhAttr) button.__zhAttr = {};
      button.__zhAttr["aria-label"] = ariaLabel;
      button.__zhAttr.title = ariaLabel;
      button.setAttribute("aria-label", ariaLabel);
      button.setAttribute("title", ariaLabel);
    });
  },

  /* ---------- 啟動 ---------- */
  init() {
    if (!this.dict) return;
    this._updateDocumentLanguage();
    this.bindLanguageToggles();
    if (this.lang !== "en") return;
    this.localizeData(true);
    if (typeof document !== "undefined" && document.body) this.apply(document.body);
    if (typeof renderMetaProgression === "function") renderMetaProgression();
    this.updateLanguageToggles();
    this.observe();
  },
};
