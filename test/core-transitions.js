"use strict";
// Isolated fake-clock checks of the production transition handlers, without starting the game or touching a save.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r\n/g, "\n");
const fx = source("js/fx.js");
const screens = source("js/screens.js");
const block = (s, start, end) => {
  const from = s.indexOf(start);
  const to = s.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, start);
  return s.slice(from, to);
};
const fn = (s, name) => block(s, "function " + name + "(", "\n}") + "\n}";

function fixture(extra = {}) {
  const nodes = new Map();
  let time = 0, id = 0;
  const tasks = new Map();
  const tick = (duration) => {
    const end = time + duration;
    for (;;) {
      const next = [...tasks].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      const [key, timer] = next;
      time = timer.at;
      tasks.delete(key);
      timer.callback();
    }
    time = end;
  };
  function element(...classes) {
    const set = new Set(classes);
    const el = { inert: false, disabled: false, children: [], attributes: {}, listeners: {}, animations: [],
      classList: {
        contains: (s) => set.has(s), add: (...values) => values.forEach(s => set.add(s)),
        remove: (...values) => values.forEach(s => set.delete(s)),
        toggle(s, on = !set.has(s)) { if (on) set.add(s); else set.delete(s); },
      },
      appendChild(child) { this.children.push(child); child.parent = this; },
      remove() { this.parent.children = this.parent.children.filter(child => child !== this); },
      setAttribute(key, val) { this.attributes[key] = val; },
      addEventListener(name, cb) { this.listeners[name] = cb; },
      removeEventListener(name, cb) { if (this.listeners[name] === cb) delete this.listeners[name]; },
      animate(frames, timing) {
        const animation = { frames, timing, cancelled: false, cancel() { this.cancelled = true; } };
        this.animations.push(animation);
        return animation;
      },
    };
    return el;
  }
  const body = element();
  const env = vm.createContext({ console, document: { body, createElement: () => element(), getElementById: (key) => nodes.get(key) },
    setTimeout(callback, delay) { tasks.set(++id, { at: time + delay, callback }); return id; },
    clearTimeout(key) { tasks.delete(key); },
    screenTransitionEnabled: () => true, ...extra,
  });
  const exec = (code) => vm.runInContext(code, env);
  exec(fn(fx, "coreStageMotion"));
  return { body, node(key, ...classes) { const el = element(...classes); nodes.set(key, el); return el; },
    element, env, exec, tick, pendingTimers: () => tasks.size };
}

function shop() {
  const f = fixture();
  const screen = f.node("screen-shop", "active"), row = f.node("shop-items"), refresh = f.node("shop-refresh-btn");
  const old = f.element(); row.children = [old, f.element()];
  let rolls = 0, renders = 0;
  Object.assign(f.env, { run: { gold: 50 }, CONFIG: { shopRefreshBase: 15, shopRefreshStep: 10 },
    log() {}, updateHud() {}, rollShopStock() { rolls++; f.env.shopStock = []; },
    renderShopItems() { renders++; row.children = [f.element(), f.element()]; },
  });
  f.exec("let shopRefreshCount = 0, shopRestockBusy = false; var shopStock = [];" + fn(screens, "shopRefreshPrice") + fn(screens, "buyShopRefresh"));
  f.exec("buyShopRefresh(); buyShopRefresh();");
  assert.equal(f.env.run.gold, 35); assert.equal(rolls, 1); assert.equal(screen.inert, true); assert.equal(refresh.disabled, true);
  assert.equal(old.animations[0].timing.duration, 130); f.tick(129); assert.equal(renders, 0);
  f.tick(1); assert.equal(renders, 1); assert.equal(row.children[1].animations[0].timing.delay, 40);
  f.tick(220); assert.equal(screen.inert, false); assert.equal(refresh.disabled, false); assert.equal(f.exec("shopRefreshPrice()"), 25);
  f.env.screenTransitionEnabled = () => false; f.exec("buyShopRefresh(); buyShopRefresh();");
  assert.equal(f.env.run.gold, 10); assert.equal(renders, 2);
  console.log("shop: 130 ms exit / 40 ms stagger / double-click = 1 charge / reduced and insufficient gold OK");
}

function logDrawer() {
  const f = fixture({ getComputedStyle: () => ({ transform: "matrix(1,0,0,.4,0,0)", opacity: ".4" }) });
  const btn = f.node("log-btn"), wrap = f.node("log-wrap", "collapsed"), log = f.node("log");
  log.scrollHeight = 200;
  f.exec(block(source("js/main.js"), '  const logBtn = document.getElementById("log-btn");', "\n})();"));
  btn.listeners.click(); assert.equal(btn.attributes["aria-expanded"], "true"); assert.equal(log.scrollTop, 200);
  btn.listeners.click(); assert.equal(wrap.inert, true); assert.equal(wrap.classList.contains("is-closing"), true);
  btn.listeners.click(); assert.equal(wrap.animations[1].cancelled, true); assert.equal(wrap.animations[2].timing.duration, 180);
  f.tick(220); assert.equal(wrap.classList.contains("open"), true); assert.equal(wrap.inert, false);
  btn.listeners.click(); f.tick(220); assert.equal(btn.attributes["aria-expanded"], "false");
  assert.equal(wrap.classList.contains("is-closing"), false); assert.equal(wrap.inert, true);
  console.log("log: 180 ms / 4 toggles / final collapsed, inert, aria-expanded=false");
}

function boss() {
  let starts = 0, rounds = 0, regular = 0;
  const f = fixture({ sfx: { play(sound) { assert.equal(sound, "start"); starts++; } },
    battle: { animGen: 1, active: true }, showScreen() {}, cancelDefeatMotion() {}, setBattleView() {}, renderBattle() {},
    settleLiftPace() {}, transitionRunning: () => false, showRoundBanner(n) { assert.equal(n, 1); rounds++; },
    showBattleStartBanner(done) { regular++; done(); },
  });
  const view = f.node("battle-view"); f.node("screen-battle", "active");
  f.exec(fn(fx, "mountCoreStageEffect") + fn(fx, "showBossEntrance") + "\nfunction enter(nodeType) {\n" +
    block(source("js/battle.js"), "  cancelDefeatMotion();", "\n}\n") + "\n}");
  f.exec('enter("boss")'); assert.equal(f.body.children[0].children[0].textContent, "WARNING // FLOOR BOSS");
  assert.equal(view.classList.contains("core-boss-arrive"), true);
  f.tick(549); assert.equal(rounds, 0); f.tick(1);
  assert.equal(starts, 1); assert.equal(rounds, 1); assert.equal(f.body.children.length, 0);
  assert.equal(view.classList.contains("core-boss-arrive"), false);
  f.exec('enter("elite")'); assert.equal(regular, 1); assert.equal(f.body.children.length, 0);
  console.log("boss: 550 ms / 1 start sound / 1 round banner / 0 warning layers on elite");
}

function defeat() {
  let awards = 0, deletions = 0, shown = 0;
  const f = fixture({ run: { act: 0, layer: 0, cycle: 1, gold: 0, deck: [] }, battle: { active: true, animGen: 1 },
    setResolving() {}, clearBattleFx() {}, sfx: { play() {} }, metaAwardDeath() { awards++; return 1; },
    clearActiveRun() { deletions++; }, activateScreen(name) { assert.equal(name, "end"); shown++; },
    showScreen(name) { assert.equal(name, "end"); shown++; },
  });
  const screen = f.node("screen-battle", "active"), end = f.node("screen-end"); f.node("end-title"); f.node("end-detail");
  f.exec("let defeatMotion = null;\n" + fn(fx, "mountCoreStageEffect") + fn(screens, "cancelDefeatMotion") + fn(screens, "endRun"));
  f.exec("endRun(); endRun();"); assert.equal(awards, 1); assert.equal(deletions, 1); assert.equal(screen.inert, true);
  f.tick(449); assert.equal(shown, 0); f.tick(1); assert.equal(shown, 1); assert.equal(screen.inert, false);
  assert.equal(end.classList.contains("core-defeat-result"), true); f.tick(260); assert.equal(end.classList.contains("core-defeat-result"), false);
  f.exec("endRun(); cancelDefeatMotion();"); f.tick(800); assert.equal(f.body.children.length, 0); assert.equal(shown, 1);
  console.log("defeat: 450 ms / 1 award + 1 save clear on reentry / 0 late screens after cancellation");
}

async function restore() {
  let valid = true, restores = 0, invalid = 0;
  const f = fixture({ loadActiveRun: () => valid ? { run: { layer: 2 } } : null,
    continueAdventure() { if (valid) restores++; else invalid++; }, renderContinueAdventure() { invalid++; },
    activeRunRestoring: false,
  });
  const title = f.node("screen-title", "active");
  f.exec(block(fx, "let pxWipeBusy", "function mountCoreStageEffect(") + fn(source("js/run-persistence.js"), "continueAdventureFromTitle"));
  assert.equal(f.exec("continueAdventureFromTitle()"), true); assert.equal(f.exec("continueAdventureFromTitle()"), false);
  const mask = f.body.children[0].children[0];
  assert.match(f.body.children[0].children[1].textContent, /第 3 層/); assert.equal(title.inert, true);
  f.tick(24 + 209); assert.equal(restores, 0); f.tick(1);
  mask.listeners.transitionend({ target: mask, propertyName: "transform" }); assert.equal(restores, 1);
  f.tick(210); mask.listeners.transitionend({ target: mask, propertyName: "transform" });
  await f.exec("transitionDone()"); assert.equal(title.inert, false); assert.equal(f.body.children.length, 0);
  f.exec("continueAdventureFromTitle()"); valid = false; f.tick(494); await f.exec("transitionDone()");
  assert.equal(invalid, 1); assert.equal(f.body.children.length, 0); assert.equal(title.inert, false);
  assert.equal(f.exec("continueAdventureFromTitle()"), false); assert.equal(invalid, 2);
  console.log("continue: 210 + 210 ms / 1 restore / 2 invalid-save paths / 0 remaining overlays");
}

function composition() {
  const text = source("css/style.css");
  const css = block(text, "/* 第一階段戰鬥演出", "/* ===== v1.7.25 出招前可讀性");
  const properties = [...new Set(Array.from(css.matchAll(/@keyframes\s+\w+\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g))
    .flatMap(match => [...match[1].matchAll(/(?:\{|;)\s*([\w-]+):/g)].map(m => m[1])))].sort();
  assert.deepEqual(properties, ["opacity", "transform"]);
  assert.match(css, /transition: transform 210ms/); assert.doesNotMatch(css, /transition: (?:height|width|filter|all)/);
  const f = fixture({ screenTransitionEnabled: () => false }); assert.equal(f.exec("coreStageMotion()"), false);
  console.log("composition: 2 animated properties (opacity, transform) / motion-off OK");
}

async function glitch() {
  const ui = source("js/battle-ui.js"), flow = source("js/battle-flow.js"), css = source("css/style.css");
  const battle = { monsterType: "slime", monsterHp: 30, monsterMaxHp: 80 };
  let sounds = 0, logs = 0, particles = 0;
  const f = fixture({ battle, OPTIONS: { settlement: "perCard" },
    MONSTER_TYPES: { slime: { name: "史萊姆", desc: "試驗", icon: "slime" } },
    window: { matchMedia: () => ({ matches: false }) }, pxSvg: () => "",
    sfx: { play(name) { assert.equal(name, "slay"); sounds++; } },
    log() { logs++; }, renderDamagePanel() {}, monsterDeathPixels() { particles++; },
  });
  f.env.document.createElement = () => { particles++; throw Error("Unexpected death node"); };
  const hud = f.element("bv-monster"), fill = f.node("monster-hp"), scene = f.node("stage-scene");
  f.node("monster-hp-label");
  f.node("monster-hp-wrap").closest = selector => selector === ".bv-monster" ? hud : null;
  fill.style = { width: "0%" };
  const style = new Map();
  hud.style = { setProperty: (key, val) => style.set(key, val), removeProperty: key => style.delete(key) };
  f.exec(fn(flow, "settleSpeedFactor") + fn(flow, "feedbackMotionOff") +
    block(ui, "let monsterHudDeath = null;", "\nfunction removeShieldAura(") + fn(ui, "renderMonsterInfo"));
  const prepared = () => hud.classList.contains("hud-death-prepared");
  const playing = () => hud.classList.contains("hud-death-glitch");
  const dark = () => scene.classList.contains("stage-dark");
  const clean = () => {
    assert.ok(!prepared() && !playing() && !dark());
    assert.equal(style.size + f.pendingTimers() + Object.keys(hud.listeners).length, 0);
  };
  const start = () => f.exec("playMonsterDeath()");
  const clear = () => f.exec("clearMonsterDeathMarks()");
  f.exec("rememberLethalMonsterHud(40)");
  await start();
  clean(); assert.equal(sounds + logs, 0);
  battle.monsterHp = 0;
  f.exec("rememberLethalMonsterHud(30); rememberLethalMonsterHud(40)");
  assert.ok(prepared() && !playing()); assert.equal(style.get("--hud-death-from"), "37.5%");
  const first = start(), same = start();
  assert.ok(playing() && dark()); assert.equal(sounds, 1); assert.equal(logs, 1);
  const end = hud.listeners.animationend;
  end({ target: fill, animationName: "hudGlitchKill" });
  end({ target: hud, animationName: "hudGlitchDrain" });
  f.tick(499); assert.equal(f.pendingTimers(), 1);
  f.tick(1); end({ target: hud, animationName: "hudGlitchKill" });
  assert.equal(f.pendingTimers(), 0);
  await Promise.all([first, same]);
  assert.ok(playing()); assert.equal(hud.listeners.animationend, undefined);
  battle.monsterHp = 80;
  f.exec("renderMonsterInfo()"); clean();

  battle.monsterHp = 0;
  const fallback = start();
  assert.equal(style.get("--hud-death-from"), "0%");
  f.tick(549); assert.equal(f.pendingTimers(), 1);
  f.tick(1); assert.equal(hud.listeners.animationend, undefined);
  await fallback; assert.ok(playing()); clear(); clean();
  const interrupted = start();
  clear(); clean(); await interrupted;

  async function immediate() {
    f.exec("rememberLethalMonsterHud(25)");
    const finished = start(); clean(); await finished;
  }
  f.env.OPTIONS.settlement = "quick"; await immediate();
  f.env.OPTIONS.settlement = "perCard"; f.env.window.matchMedia = () => ({ matches: true }); await immediate();
  f.env.window.matchMedia = () => ({ matches: false }); f.env.__test = {}; await immediate();
  delete f.env.__test;
  const get = f.env.document.getElementById;
  f.env.document.getElementById = id => id === "monster-hp-label" ? null : get(id);
  await immediate();
  assert.equal(particles, 0);

  const parent = block(css, ".bv-monster.hud-death-glitch {", "\n}");
  assert.match(css, /animation:\s*hudGlitchDrain 0\.12s [^;]*forwards;/);
  assert.match(parent, /animation:\s*hudGlitchKill 0\.38s steps\(2, end\) forwards;/);
  assert.match(parent, /animation-delay:\s*0\.12s;/);
  assert.match(parent, /border-radius:\s*0;/);
  assert.match(css, /#monster-hp-label::after\s*\{\s*content:\s*"ERR \/\/ 00";/);
  assert.match(css, /box-shadow:\s*-4px 0 0 #ff2a4b, 4px 0 0 #38bdf8;/);
  for (const [name, expected] of [["hudGlitchDrain", ["transform"]], ["hudGlitchKill", ["opacity", "transform"]]]) {
    const frames = block(css, "@keyframes " + name + " {", "\n}");
    assert.deepEqual([...new Set([...frames.matchAll(/([a-z-]+)\s*:/g)].map(m => m[1]))].sort(), expected);
    if (name === "hudGlitchDrain") assert.match(frames, /scaleX\(0\)/);
    else {
      assert.match(frames, /translate\(-8px, 2px\) skewX\(12deg\)/);
      assert.match(frames, /translate\(9px, -2px\) skewX\(-14deg\)/);
      assert.match(frames, /scaleY\(0\); opacity: 0/);
    }
  }
  const hooks = [...flow.matchAll(/\brememberLethalMonsterHud\(hpBefore\);/g)].length;
  assert.equal(hooks, 4);
  console.log("glitch: 120 + 380 ms / 37.5% starting fill / 4 lethal hooks / 4 immediate paths / 550 ms fallback / 0 leaked timers, listeners, or particles");
}

const checks = { shop, log: logDrawer, boss, defeat, continue: restore, composition, glitch };
if (!checks[process.argv[2]]) throw new Error("Specify one of: " + Object.keys(checks).join(", "));
Promise.resolve(checks[process.argv[2]]()).catch(error => { console.error(error); process.exitCode = 1; });
