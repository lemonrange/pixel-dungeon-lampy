/* 把遊戲靜態資源同步到 desktop/dist（Tauri 的 frontendDist）
 *   node desktop/tools/sync-dist.js
 * 只複製遊戲本體：index.html / js / css / assets，不含 desktop/、test/ 等開發檔案
 */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const dist = path.join(root, "desktop", "dist");

fs.rmSync(dist, { recursive: true, force: true });
for (const item of ["index.html", "js", "css", "assets"]) {
  fs.cpSync(path.join(root, item), path.join(dist, item), { recursive: true });
}
console.log("synced game assets ->", dist);
