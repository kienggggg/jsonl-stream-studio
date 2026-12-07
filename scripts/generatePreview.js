'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates an 800x460 clean dark-UI visual preview PNG for README & Marketplace.
 * @param {string} outPath
 */
function generatePreview(outPath) {
  const w = 800;
  const h = 460;
  const raw = Buffer.alloc((w * 4 + 1) * h);

  const px = (x, y, r, g, b) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const i = y * (w * 4 + 1) + 1 + x * 4;
    raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
  };
  const rect = (x0, y0, rw, rh, r, g, b) => {
    for (let y = y0; y < y0 + rh; y++) {
      for (let x = x0; x < x0 + rw; x++) px(x, y, r, g, b);
    }
  };
  const border = (x0, y0, rw, rh, r, g, b) => {
    rect(x0, y0, rw, 1, r, g, b);
    rect(x0, y0 + rh - 1, rw, 1, r, g, b);
    rect(x0, y0, 1, rh, r, g, b);
    rect(x0 + rw - 1, y0, 1, rh, r, g, b);
  };

  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) px(x, y, 13, 17, 23);
  }

  // Top bar + tabs + filter bar
  rect(16, 14, 768, 38, 22, 27, 34);
  border(16, 14, 768, 38, 48, 54, 61);
  rect(28, 27, 170, 12, 230, 237, 243);
  rect(212, 25, 110, 16, 33, 38, 45);
  rect(665, 24, 106, 18, 35, 134, 54);

  // KPI Eval Diff summary cards
  const cardColors = [[47, 129, 247], [210, 153, 34], [63, 185, 80], [47, 129, 247]];
  for (let c = 0; c < 4; c++) {
    const cx = 16 + c * 194;
    rect(cx, 62, 186, 56, 22, 27, 34);
    border(cx, 62, 186, 56, 48, 54, 61);
    rect(cx + 12, 74, 82, 8, 139, 148, 158);
    rect(cx + 12, 92, 64, 16, cardColors[c][0], cardColors[c][1], cardColors[c][2]);
  }

  // Search query bar
  rect(16, 128, 668, 30, 13, 17, 23);
  border(16, 128, 668, 30, 47, 129, 247);
  rect(28, 139, 290, 8, 121, 192, 255);
  rect(694, 128, 90, 30, 31, 111, 235);

  // Split pane: Table left (490px), Inspector right (268px)
  rect(16, 168, 490, 276, 22, 27, 34);
  border(16, 168, 490, 276, 48, 54, 61);
  rect(17, 169, 488, 28, 33, 38, 45);

  // Table rows with status pills & delta bars
  for (let r = 0; r < 9; r++) {
    const ry = 204 + r * 26;
    if (r === 2) rect(17, ry - 3, 488, 24, 28, 56, 92);
    rect(28, ry + 4, 48, 9, 139, 148, 158);
    rect(94, ry + 4, 110, 9, 201, 209, 217);
    const isErr = r === 2 || r === 6;
    const isWin = r === 1 || r === 4 || r === 7;
    rect(224, ry + 3, 52, 11, isErr ? 248 : 63, isErr ? 81 : 185, isErr ? 73 : 80);
    rect(294, ry + 4, 88, 9, isWin ? 63 : 139, isWin ? 185 : 148, isWin ? 80 : 158);
    rect(404, ry + 4, 80, 9, 201, 209, 217);
    rect(17, ry + 21, 488, 1, 38, 44, 52);
  }

  // Right JSON inspector drawer
  rect(516, 168, 268, 276, 22, 27, 34);
  border(516, 168, 268, 276, 48, 54, 61);
  rect(517, 169, 266, 28, 33, 38, 45);
  rect(528, 179, 110, 9, 230, 237, 243);
  const widths = [120, 175, 145, 200, 160, 190, 130, 185, 140];
  for (let i = 0; i < widths.length; i++) {
    const y = 212 + i * 23;
    const indent = (i > 0 && i < 8) ? 544 : 528;
    rect(indent, y, 54, 9, 121, 192, 255);
    rect(indent + 62, y, Math.min(widths[i] - 62, 170), 9, i === 3 ? 248 : 165, i === 3 ? 81 : 214, i === 3 ? 73 : 255);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
  return { outPath, bytes: png.length };
}

if (require.main === module) {
  const res = generatePreview(path.join(__dirname, '..', 'media', 'preview.png'));
  console.log(`Generated ${res.outPath} (${res.bytes} bytes)`);
}

module.exports = { generatePreview };
