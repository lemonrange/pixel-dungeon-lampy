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
    const ui = (this.dict && this.dict.ui) || {};
    if (this.active()) {
      if (Object.prototype.hasOwnProperty.call(ui, str)) return ui[str];
      if (text && Object.prototype.hasOwnProperty.call(ui, text)) return text === str ? ui[text] : str.replace(text, ui[text]);
      for (const [re, rep] of (this.dict && this.dict.patterns) || []) {
        if (re.test(text)) return str.replace(text, text.replace(re, rep));
      }
      const translated = this._translations && this._translations.zhToEn.get(text);
      return translated ? (text === str ? translated : str.replace(text, translated)) : str;
    }
    const translated = this._translations && (
      this._translations.enToZh.get(text) || this._translations.uiToZh.get(text)
    );
    return translated ? (text === str ? translated : str.replace(text, translated)) : str;
  },

  /* ---------- 資料層：config 名稱／描述 ---------- */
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
    // 文字節點（瀏覽器）：涵蓋 innerHTML 拼出的文字、日誌、卡面等
    if (typeof document !== "undefined" && typeof document.createTreeWalker === "function" && root.childNodes) {
      try {
        const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */, null);
        const texts = [];
        while (walker.nextNode()) texts.push(walker.currentNode);
        for (const nd of texts) {
          if (isEn) {
            if (nd.__zh == null || (nd.__en != null && nd.nodeValue !== nd.__en)) {
              nd.__zh = nd.nodeValue;
            }
            const en = this.t(nd.__zh);
            nd.__en = en;
            if (en !== nd.nodeValue) nd.nodeValue = en;
          } else {
            if (nd.__zh != null && nd.nodeValue !== nd.__zh) nd.nodeValue = nd.__zh;
            delete nd.__en;
          }
        }
      } catch (e) { /* 退回元素掃描 */ }
    }
    this._walkEl(root);
  },

  _walkEl(el) {
    if (!el) return;
    const isEn = this.active();
    const ATTRS = ["title", "placeholder", "data-desc", "aria-label"];
    const names = (typeof el.getAttributeNames === "function") ? el.getAttributeNames() : Object.keys(el.attributes || {});
    for (const a of ATTRS) {
      if (names.indexOf(a) < 0) continue;
      const v = el.getAttribute(a);
      if (!v) continue;
      if (!el.__zhAttr) el.__zhAttr = {};
      if (!el.__enAttr) el.__enAttr = {};
      if (isEn) {
        if (el.__zhAttr[a] == null || (el.__enAttr[a] != null && v !== el.__enAttr[a])) {
          el.__zhAttr[a] = v;
        }
        const en = this.t(el.__zhAttr[a]);
        el.__enAttr[a] = en;
        if (el.getAttribute(a) !== en) el.setAttribute(a, en);
      } else {
        if (el.__zhAttr[a] != null && v !== el.__zhAttr[a]) el.setAttribute(a, el.__zhAttr[a]);
        delete el.__enAttr[a];
      }
    }
    const kids = el.children || [];
    for (let i = 0; i < kids.length; i++) this._walkEl(kids[i]);
    // 無子元素的葉節點：mock DOM 沒有文字節點，用 textContent 近似
    // （瀏覽器環境文字節點已由 TreeWalker 處理，這裡多半已是英文 → 不再變動）
    if (!kids.length && typeof el.textContent === "string" && el.textContent) {
      const tag = (el.tagName || "").toLowerCase();
      if (tag === "script" || tag === "style") return;
      if (isEn) {
        if (el.__zh == null || (el.__en != null && el.textContent !== el.__en)) {
          el.__zh = el.textContent;
        }
        const en = this.t(el.__zh);
        el.__en = en;
        if (el.textContent !== en) el.textContent = en;
      } else {
        if (el.__zh != null && el.textContent !== el.__zh) el.textContent = el.__zh;
        delete el.__en;
      }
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
    this._obs.observe(document.body, { childList: true, subtree: true, characterData: true });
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
