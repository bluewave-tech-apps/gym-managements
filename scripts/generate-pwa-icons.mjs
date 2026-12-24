import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Generates minimal, crisp solid-gradient branded PNG icons for the PWA manifest
 * using Node's built-in zlib (zero external image library dependencies).
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createIconPng(size, maskable = false) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = maskable ? size * 0.2 : size * 0.14;
  const cx = size / 2;
  const cy = size / 2;
  const barHalfW = size * (maskable ? 0.22 : 0.28);
  const barHalfH = size * (maskable ? 0.032 : 0.042);
  const plateW = size * (maskable ? 0.055 : 0.068);
  const plateH1 = size * (maskable ? 0.15 : 0.19);
  const plateH2 = size * (maskable ? 0.10 : 0.13);
  const cornerR = maskable ? 0 : size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const idx = rowOffset + 1 + x * 4;

      // Rounded rect alpha for non-maskable icons
      let inside = true;
      if (cornerR > 0) {
        const dx = Math.max(cornerR - x, 0, x - (size - 1 - cornerR));
        const dy = Math.max(cornerR - y, 0, y - (size - 1 - cornerR));
        inside = dx * dx + dy * dy <= cornerR * cornerR;
      }

      if (!inside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Background slate-indigo gradient (#0f172a -> #1e293b)
      const t = (x + y) / (2 * size);
      let r = Math.round(15 + t * 22);
      let g = Math.round(23 + t * 34);
      let b = Math.round(42 + t * 52);

      // Subtle emerald accent ring
      const distCenter = Math.hypot(x - cx, y - cy);
      const ringR = size / 2 - pad * 0.65;
      if (!maskable && Math.abs(distCenter - ringR) < size * 0.012) {
        r = 16;
        g = 185;
        b = 129;
      }

      // Crisp centered dumbbell silhouette
      const adx = Math.abs(x - cx);
      const ady = Math.abs(y - cy);
      const inBar = adx <= barHalfW && ady <= barHalfH;
      const inInnerPlate = adx >= barHalfW - plateW * 1.45 && adx <= barHalfW - plateW * 0.45 && ady <= plateH1;
      const inOuterPlate = adx >= barHalfW - plateW * 0.3 && adx <= barHalfW + plateW * 0.5 && ady <= plateH2;

      if (inBar || inInnerPlate || inOuterPlate) {
        r = 248;
        g = 250;
        b = 252;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve(process.cwd(), "public/icons");
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, "icon-192.png"), createIconPng(192, false));
writeFileSync(path.join(outDir, "icon-512.png"), createIconPng(512, false));
writeFileSync(path.join(outDir, "icon-maskable-512.png"), createIconPng(512, true));
writeFileSync(path.join(outDir, "apple-touch-icon.png"), createIconPng(180, true));
console.log("Generated PWA icons in", outDir);
