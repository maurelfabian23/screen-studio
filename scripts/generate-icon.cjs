const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function renderIconRGBA(size) {
  const buf = Buffer.alloc(size * size * 4);
  const half = size / 2;
  const boxSize = size * 0.45;
  const cornerR = size * 0.12;
  const aa = Math.max(0.8, 1.2 * (size / 256));

  // 3-dot emblem matching the top-left brand logo:
  // Top: Sky Blue (#38bdf8), Bottom-left: Orange (#f97316), Bottom-right: Purple (#a855f7)
  const dotR = size * 0.175;
  const dots = [
    { cx: 0, cy: -size * 0.135, r: 56, g: 189, b: 248 },        // Blue (#38bdf8)
    { cx: -size * 0.145, cy: size * 0.115, r: 249, g: 115, b: 22 }, // Orange (#f97316)
    { cx: size * 0.145, cy: size * 0.115, r: 168, g: 85, b: 247 },  // Purple (#a855f7)
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5 - half;
      const py = y + 0.5 - half;

      const qx = Math.abs(px) - (boxSize - cornerR);
      const qy = Math.abs(py) - (boxSize - cornerR);
      const distRect =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        cornerR;

      const alphaRect = 1 - smoothstep(-aa, aa, distRect);
      if (alphaRect <= 0.001) {
        continue;
      }

      // Solid dark obsidian background (#14151a) with subtle crisp rim (#2a2d3a)
      let r = 20;
      let g = 21;
      let b = 26;

      const borderBand = smoothstep(-size * 0.028, -size * 0.004, distRect) * 0.65;
      r = r * (1 - borderBand) + 52 * borderBand;
      g = g * (1 - borderBand) + 56 * borderBand;
      b = b * (1 - borderBand) + 72 * borderBand;

      // Paint the 3 crisp solid dots
      for (const d of dots) {
        const distDot = Math.hypot(px - d.cx, py - d.cy) - dotR;
        const aDot = 1 - smoothstep(-aa, aa, distDot);
        if (aDot > 0) {
          r = r * (1 - aDot) + d.r * aDot;
          g = g * (1 - aDot) + d.g * aDot;
          b = b * (1 - aDot) + d.b * aDot;
        }
      }

      const idx = (y * size + x) * 4;
      buf[idx] = clamp(Math.round(r), 0, 255);
      buf[idx + 1] = clamp(Math.round(g), 0, 255);
      buf[idx + 2] = clamp(Math.round(b), 0, 255);
      buf[idx + 3] = clamp(Math.round(alphaRect * 255), 0, 255);
    }
  }
  return buf;
}

function createICO(pngEntries) {
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [16, 32, 48, 64, 256];
const entries = sizes.map((size) => {
  const rgba = renderIconRGBA(size);
  return { size, png: encodePNG(size, size, rgba) };
});

fs.writeFileSync(path.join(outDir, 'icon.png'), entries[entries.length - 1].png);
fs.writeFileSync(path.join(outDir, 'icon.ico'), createICO(entries));
console.log('Generated 3-dot assets/icon.png and assets/icon.ico successfully.');
