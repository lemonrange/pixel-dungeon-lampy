// PIXEL DUNGEON 桌面殼：只開一個視窗載入遊戲（前端全部在 ../../ 的靜態檔）
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
