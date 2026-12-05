// 把遊戲根目錄的靜態檔（index.html＋js＋css＋assets）同步到 android/www/（Capacitor webDir）。
// 與 desktop/tools/sync-dist.js 同一套模式：打包前跑一次，確保 APK 裝的是最新版本。
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const WWW = path.resolve(__dirname, "..", "www");

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
for (const rel of ["index.html", "js", "css", "assets"]) {
  fs.cpSync(path.join(ROOT, rel), path.join(WWW, rel), { recursive: true });
}
console.log("synced ->", WWW);
