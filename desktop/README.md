# PIXEL DUNGEON ─ Tauri 桌面版

用 Tauri 2 把網頁版遊戲（根目錄 `index.html` + `js/` + `css/` + `assets/`）
打包成 Windows 桌面應用程式。靜態檔以 `../dist` 為前端來源（見 `src-tauri/tauri.conf.json` 的 `build.frontendDist`）。

## 結構

```text
desktop/
  package.json            # @tauri-apps/cli 與 npm scripts
  tools/sync-dist.js      # 把根目錄遊戲靜態檔同步到 dist/（打包前自動跑）
  src-tauri/
    Cargo.toml            # Rust 專案（Tauri 2）
    tauri.conf.json       # 視窗／打包設定（NSIS 安裝檔）
    src/main.rs           # 進入點（無自訂 Rust 邏輯）
    icons/                # 應用程式圖示
    target/               # 編譯產出（.gitignore 已排除）
  dist/                   # 遊戲靜態檔同步副本（.gitignore 已排除，sync-dist 重建）
```

## 指令

```bash
npm install        # 安裝 Tauri CLI（需已安裝 Rust toolchain）
npm run dev        # 本機開發預覽（ Hot reload ）
npm run build      # 打包 release：target/release/bundle/nsis/*.exe（安裝檔）
```

> 記得：改了根目錄的 js/css 之後執行 `node tools/sync-dist.js`（或直接 `npm run build`，
> beforeBuildCommand 會自動同步）。
