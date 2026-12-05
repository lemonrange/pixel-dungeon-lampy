/* 生成 Tauri 應用圖示：用遊戲的玩家像素圖（icons.js）畫 PNG + ICO
 *   node desktop/tools/generate-icons.js
 *   輸出：desktop/src-tauri/icons/{32x32.png,128x128.png,128x128@2x.png,icon.ico}
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..", "..");
const OUT = path.resolve(ROOT, "desktop", "src-tauri", "icons");

// ---- 載入 icons.js 的像素定義（純 const，用 vm 隔離 eval）----
const vm = require("vm");
const src = fs.readFileSync(path.join(ROOT, "js", "icons.js"), "utf8");
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(src + "\nthis.PX_GRIDS = PX_GRIDS; this.PX_COLORS = PX_COLORS;", sandbox);
const { PX_GRIDS, PX_COLORS } = sandbox;

const hexToRGBA = (hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  255,
];

// ---- 16x16 網格 → RGBA 矩陣 ----
function gridToPixels(grid) {
  const px = [];
  for (const row of grid) {
    const line = [];
    for (const ch of row) line.push(ch === "." ? [0, 0, 0, 0] : hexToRGBA(PX_COLORS[ch]));
    px.push(line);
  }
  return px;
}

// ---- 最近鄰放大 ----
function scaleUp(px, factor) {
  const out = [];
  for (let y = 0; y < px.length * factor; y++) {
    const row = [];
    for (let x = 0; x < px[0].length * factor; x++) row.push(px[Math.floor(y / factor)][Math.floor(x / factor)]);
    out.push(row);
  }
  return out;
}

// ---- PNG 編碼（node zlib，手寫 chunks）----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function writePNG(file, px) {
  const h = px.length, w = px[0].length;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // color type RGBA
  const raw = Buffer.alloc(h * (w * 4 + 1));
  let p = 0;
  for (const row of px) {
    raw[p++] = 0; // filter none
    for (const c of row) { raw[p++] = c[0]; raw[p++] = c[1]; raw[p++] = c[2]; raw[p++] = c[3]; }
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
  return png;
}

// ---- ICO（PNG-in-ICO，256x256 那張直接嵌入）----
function writeICO(file, png256) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);   // reserved
  header.writeUInt16LE(1, 2);   // type: icon
  header.writeUInt16LE(1, 4);   // count
  const entry = Buffer.alloc(16);
  entry[0] = 0;                  // width 256 → 0
  entry[1] = 0;                  // height 256 → 0
  entry[2] = 0;                  // palette
  entry[3] = 0;                  // reserved
  entry.writeUInt16LE(1, 4);     // planes
  entry.writeUInt16LE(32, 6);    // bit count
  entry.writeUInt32LE(png256.length, 8);
  entry.writeUInt32LE(22, 12);   // data offset（6 + 16）
  fs.writeFileSync(file, Buffer.concat([header, entry, png256]));
}

fs.mkdirSync(OUT, { recursive: true });
const base = gridToPixels(PX_GRIDS.player);
const png32 = writePNG(path.join(OUT, "32x32.png"), scaleUp(base, 2));
writePNG(path.join(OUT, "128x128.png"), scaleUp(base, 8));
const png256 = writePNG(path.join(OUT, "128x128@2x.png"), scaleUp(base, 16));
writeICO(path.join(OUT, "icon.ico"), png256);
console.log("icons written to", OUT);
