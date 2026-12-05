# PIXEL DUNGEON ─ Android APK

這個資料夾收錄**目前版本（v1.4.x）**的完整遊戲包，並搭配 Capacitor 打包骨架：
在任何裝有 Android Studio 的機器上，四條指令就能把 `www/` 編譯成正式 `.apk`。

## 這裡為什麼沒有現成的 .apk 二進位檔？

產出 `.apk` 必須有 Java + Android SDK，而**這台開發機沒有安裝**（也無法在
五分鐘內下載數 GB 的工具鏈），所以無法在本機直接編譯出二進位檔。
作為替代，本資料夾提供：

- `www/`：本版本遊戲靜態檔（36 個檔案＝根目錄 index.html + js/ + css/ + assets/
  的完整副本，含營火三選一、全盤同步戰地熔合、融合方向箭頭、結算音頻等全部 v1.4.x 功能）
- `pixel-dungeon-v1.4-web.zip`：上表的 zip 版本，可直接上傳／分發／託管
- Capacitor 設定：在別台機器上一鍵接手編譯

## 產出 APK（在裝有 Android Studio 的機器上）

```bash
cd android
npm install          # 安裝 Capacitor CLI
npm run sync         # 重新同步根目錄最新靜態檔到 www/（本資料夾已同步過一次）
npx cap add android  # 首次：產生原生 Android 專案（android/android/）
npx cap sync android # www/ → 原生專案
npx cap open android # Android Studio 開啟 → Build > Build APK(s)
```

不想開 IDE 的話，直接用 Gradle 指令編譯：

```bash
cd android/android
.\gradlew assembleDebug    # 產出 app-debug.apk（可直接側載測試）
.\gradlew assembleRelease  # 正式版需簽章金鑰
```

## 免裝 SDK 的替代路線

把 `www/`（或 zip 解開）丟上任何靜態託管（GitHub Pages / Netlify），
再到 [PWABuilder](https://www.pwabuilder.com/) 貼上網址 → 直接下載 APK / AAB。

## 結構

```text
android/
  capacitor.config.json      # appId：com.pixeldungeon.game ／ webDir：www
  package.json               # Capacitor CLI 6 ＋ npm scripts
  tools/sync-www.js          # 根目錄 → www/ 同步器（同 desktop/tools/sync-dist.js 模式）
  pixel-dungeon-v1.4-web.zip # 本版本遊戲包壓縮檔
  www/                       # 本版本遊戲靜態檔（APK 的 WebView 內容）
```
