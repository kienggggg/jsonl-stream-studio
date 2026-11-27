'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/**
 * Computes IEEE 802.3 CRC32 for PNG chunk integrity.
 * @param {Buffer} buf
 * @returns {number}
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp 128x128 PNG icon representing streaming JSONL rows and diff accents.
 * @param {string} outPath
 */
function generateIcon(outPath) {
  const width = 128;
  const height = 128;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const rowStart = y * (width * 4 + 1) + 1;
    const idx = rowStart + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = a;
  };

  const fillRect = (x0, y0, w, h, r, g, b) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        setPx(x, y, r, g, b, 255);
      }
    }
  };

  // Rounded dark background (#0D1117 -> #161B22 subtle gradient)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter byte 0
    for (let x = 0; x < width; x++) {
      const dx = Math.max(20 - x, 0, x - (width - 21));
      const dy = Math.max(20 - y, 0, y - (height - 21));
      if (dx * dx + dy * dy <= 400) {
        const shade = Math.round((y / height) * 18);
        setPx(x, y, 15 + shade, 23 + shade, 36 + shade, 255);
      }
    }
  }

  // Stylized streaming bars + diff highlight bars
  fillRect(22, 26, 20, 10, 47, 129, 247);  // key badge blue
  fillRect(48, 26, 58, 10, 201, 209, 217); // text bar

  fillRect(22, 46, 20, 10, 63, 185, 80);   // green diff +
  fillRect(48, 46, 46, 10, 63, 185, 80);

  fillRect(22, 66, 20, 10, 210, 153, 34);  // amber modified
  fillRect(48, 66, 54, 10, 139, 148, 158);

  fillRect(22, 86, 20, 10, 47, 129, 247);  // key badge blue
  fillRect(48, 86, 40, 10, 201, 209, 217);

  // Subtle right chevron accent (stream)
  for (let i = 0; i < 14; i++) {
    fillRect(94 + Math.min(i, 13 - i), 82 + i, 5, 2, 47, 129, 247);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // no interlace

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
  const target = path.join(__dirname, '..', 'media', 'icon.png');
  const res = generateIcon(target);
  console.log(`Generated ${res.outPath} (${res.bytes} bytes)`);
}

module.exports = { generateIcon };
