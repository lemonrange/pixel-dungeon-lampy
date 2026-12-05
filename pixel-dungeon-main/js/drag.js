"use strict";


/* ============================================================
 * 【Pointer 拖曳系統】滑鼠 + 觸控
 * ============================================================ */
let drag = null;

function setupPointerDrag(el, src, card, clickAction) {
  el.addEventListener("pointerdown", (e) => {
    if (battle.animating || battle.gameOver) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    drag = {
      ...(src || {}),
      pointerId: e.pointerId, targetEl: el,
      startX: e.clientX, startY: e.clientY,
      active: false, ghost: null, card, clickAction,
      overCell: null, overHand: false
    };
  });
}

function clearDragHighlights() {
  document.querySelectorAll(".drag-over, .preview-ok, .preview-bad, .preview-star, .preview-fuse")
    .forEach(el => el.classList.remove("drag-over", "preview-ok", "preview-bad", "preview-star", "preview-fuse"));
}

// 拖曳多格卡時的空間預覽：合法＝綠框、非法＝紅虛線，並對會被機制影響的數字卡加星號
// v1.3.0：支援 rowcol／all／diag 範圍，超新星骰／過載蓄力骰預覽周圍 8 格濺射對象
function previewPlacement(card, r, c) {
  const boardEl = document.getElementById("board");
  if (!card || !boardEl || !boardEl.children || !battle.board) return;
  const chk = canPlaceAt(card, r, c);
  const cells = shapeCells(card, r, c);
  cells.forEach(p => {
    if (p.r < 0 || p.c < 0 || p.r >= CONFIG.gridSize || p.c >= CONFIG.gridSize) return;
    const el = boardEl.children[p.r * CONFIG.gridSize + p.c];
    if (el && el.classList) el.classList.add(chk.ok ? "preview-ok" : "preview-bad");
  });
  // 特殊骰：預覽放置後的濺射／引爆對象（周圍 8 格的數字卡）
  if (chk.ok && card.type === "number" &&
      (card.dice === "supernova" || (card.dice === "charge" && card.primed))) {
    markScopeCells(boardEl, cells, "around");
    return;
  }
  if (!chk.ok || card.type !== "mech") return;
  // 機制卡：標出會被吃到的數字卡
  markScopeCells(boardEl, cells, (mechParams(card).scope || "around"));
}

// 依 scope 標出會被影響的數字卡（preview-star）：位置策略看得見
function markScopeCells(boardEl, cells, scope) {
  for (let rr = 0; rr < CONFIG.gridSize; rr++) {
    for (let cc = 0; cc < CONFIG.gridSize; cc++) {
      const cell = battle.board[rr][cc];
      if (!cell || cell.type !== "number") continue;
      const hit = cells.some(p => {
        if (scope === "row") return p.r === rr;
        if (scope === "col") return p.c === cc;
        if (scope === "rowcol") return p.r === rr || p.c === cc;
        if (scope === "cross") return Math.abs(p.r - rr) + Math.abs(p.c - cc) === 1;
        if (scope === "diag") return Math.abs(p.r - rr) === Math.abs(p.c - cc);
        if (scope === "all") return true;
        return Math.abs(p.r - rr) <= 1 && Math.abs(p.c - cc) <= 1;   // around（預設）
      });
      if (!hit) continue;
      const el = boardEl.children[rr * CONFIG.gridSize + cc];
      if (el && el.classList) el.classList.add("preview-star");
    }
  }
}

document.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.from) return;
  if (!drag.active) {
    if (Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) < 8) return;
    drag.active = true;
    try { drag.targetEl.setPointerCapture(e.pointerId); } catch (err) {}
    battle.selectedHandIndex = -1;
    document.body.classList.add("is-dragging");
    hideFieldFusePreview();   // 點選流程殘留的預覽先收掉，拖到格子上會重新計算
    hideEnemyAuraPreview();
    const g = document.createElement("div");
    g.className = "drag-ghost";
    g.innerHTML = cardHtml(drag.card);
    document.body.appendChild(g);
    drag.ghost = g;
  }
  drag.ghost.style.left = e.clientX + "px";
  drag.ghost.style.top = e.clientY + "px";
  clearDragHighlights();
  hideFieldFusePreview();   // 離開格子／懸在非格子上：先收，進到格子上方再重算
  hideEnemyAuraPreview();   // v1.5.1 敵方光環警告預覽：同步收
  const under = document.elementFromPoint(e.clientX, e.clientY);
  drag.overCell = null; drag.overHand = false;
  if (under && under.closest) {
    const cell = under.closest(".cell");
    if (cell) {
      cell.classList.add("drag-over");
      drag.overCell = cell;
      if (drag.from === "hand" && drag.card) {
        const boardEl = document.getElementById("board");
        if (boardEl && boardEl.children) {
          const idx = [...boardEl.children].indexOf(cell);
          if (idx >= 0) {
            const rr = Math.floor(idx / CONFIG.gridSize), cc = idx % CONFIG.gridSize;
            previewPlacement(drag.card, rr, cc);
            // v1.4.5 戰地熔合放置預覽：這格放下去會自動合成 → 游標旁浮出「A＋B→產物」
            showFieldFusePreview(drag.card, rr, cc, e.clientX, e.clientY);
            // v1.5.1 敵方光環警告預覽：機制卡光環範圍涵蓋敵方棋子 → 該格紅框脈動＋數值預演
            showEnemyAuraPreview(drag.card, rr, cc);
          }
        }
      }
      return;
    }
    const hand = under.closest("#hand");
    if (hand) { hand.classList.add("drag-over"); drag.overHand = true; }
  }
});

document.addEventListener("pointerup", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const d = drag;
  drag = null;
  if (d.active) {
    let cell = d.overCell;
    let hand = d.overHand ? document.getElementById("hand") : null;
    if (!cell && !hand) {
      const under = document.elementFromPoint(e.clientX, e.clientY);
      cell = under && under.closest ? under.closest(".cell") : null;
      hand = under && under.closest ? under.closest("#hand") : null;
    }
    if (cell) {
      const idx = [...document.getElementById("board").children].indexOf(cell);
      onDropCell(Math.floor(idx / CONFIG.gridSize), idx % CONFIG.gridSize, d);
    } else if (hand) {
      onDropHand(d);
    } else {
      log("拖曳沒有放到棋盤格子或手牌區，卡牌已放回原位。");
    }
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove("is-dragging");
    clearDragHighlights();
    hideFieldFusePreview();   // 放下／取消拖曳：預覽面板跟著收
    hideEnemyAuraPreview();
  } else if (d.clickAction) {
    d.clickAction();
  }
});

document.addEventListener("pointercancel", () => {
  if (!drag) return;
  if (drag.ghost) drag.ghost.remove();
  document.body.classList.remove("is-dragging");
  clearDragHighlights();
  hideFieldFusePreview();
  hideEnemyAuraPreview();
  drag = null;
});