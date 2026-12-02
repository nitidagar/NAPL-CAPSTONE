import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ASSETS_DIR = path.resolve('extension/assets');
fs.mkdirSync(ASSETS_DIR, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const width = size;
  const height = size;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const cx = width / 2;
  const cy = height / 2;
  const rOuter = width * 0.46;
  const cornerRadius = width * 0.24;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      // Rounded square SDF
      const dx = Math.max(Math.abs(x + 0.5 - cx) - (rOuter - cornerRadius), 0);
      const dy = Math.max(Math.abs(y + 0.5 - cy) - (rOuter - cornerRadius), 0);
      const dist = Math.hypot(dx, dy) - cornerRadius;

      if (dist > 0.7) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const alpha = dist < -0.5 ? 255 : Math.max(0, Math.min(255, Math.round((0.7 - dist) * 212)));

      // Deep Navy background gradient (#0B1528 -> #132544)
      const t = (x + y) / (width + height);
      let r = Math.round(11 + t * 10);
      let g = Math.round(21 + t * 18);
      let b = Math.round(40 + t * 32);

      // Draw a crisp Soft Blue (#60A5FA) + White speech/sparkle emblem
      const nx = (x + 0.5 - cx) / (width * 0.34);
      const ny = (y + 0.5 - cy) / (height * 0.34);

      // Chat bubble / wave arc
      const inBubble = (nx * nx) / 1.1 + (ny * ny) / 0.85 <= 0.78;
      // Inner AI 4-point star
      const starDist = Math.pow(Math.abs(nx), 0.7) + Math.pow(Math.abs(ny), 0.7);
      const inStar = starDist <= 0.56;

      if (inStar) {
        r = 255;
        g = 255;
        b = 255;
      } else if (inBubble) {
        // Soft blue ring
        const ringDist = (nx * nx) / 1.1 + (ny * ny) / 0.85;
        if (ringDist >= 0.45) {
          r = 96;
          g = 165;
          b = 250;
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

for (const size of [16, 32, 48, 128]) {
  const outPath = path.join(ASSETS_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, createIconPng(size));
  console.log(`Generated ${outPath}`);
}
