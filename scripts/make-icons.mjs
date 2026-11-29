// Makes the desktop app's icon, build/icon.png, from the cat's pixel art.
// electron-builder turns it into the Windows .ico for the installer.
//
// Run with `npm run icons` (it builds first, because this reads the
// compiled sprites). The PNG is committed, so nobody else needs to run it.
//
// Each art pixel becomes a solid square of whole screen pixels, so the
// icon stays as sharp and blocky as the pet on screen.

import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pixelsOf } from '../dist/src/shared/sprites.js';

const SIZE = 512;   // electron-builder needs at least 256x256
const FILL = 0.8;   // the pet's longer side covers about 80% of the icon
const ART = 16;     // the art is 16x16

function rgba(css) {
  if (!css) return [0, 0, 0, 0]; // empty pixel: see-through
  return [parseInt(css.slice(1, 3), 16), parseInt(css.slice(3, 5), 16), parseInt(css.slice(5, 7), 16), 255];
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function png(width, height, pixelAt) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 8 bits per channel
  header[9] = 6; // RGBA: 4 bytes per pixel, the same layout written below

  const stride = 1 + width * 4; // each row starts with a filter byte (0 = none)
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      raw.set(pixelAt(x, y), y * stride + 1 + x * 4);
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const cat = pixelsOf('cat', 0);

// Center on the pixels that are drawn, not the whole 16x16 grid: most
// pets leave empty rows and columns, which would push the pet off-center.
let left = ART, top = ART, right = -1, bottom = -1;
for (let y = 0; y < ART; y++) {
  for (let x = 0; x < ART; x++) {
    if (!cat[y][x]) continue;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
}
const wide = right - left + 1;
const tall = bottom - top + 1;
// Whole-number block size, so every art pixel is the same size.
const block = Math.floor(SIZE * FILL / Math.max(wide, tall));
const offsetX = Math.floor((SIZE - wide * block) / 2);
const offsetY = Math.floor((SIZE - tall * block) / 2);

const icon = png(SIZE, SIZE, function (x, y) {
  const ax = Math.floor((x - offsetX) / block);
  const ay = Math.floor((y - offsetY) / block);
  if (x < offsetX || y < offsetY || ax >= wide || ay >= tall) return [0, 0, 0, 0];
  return rgba(cat[top + ay][left + ax]);
});

mkdirSync('build', { recursive: true });
writeFileSync('build/icon.png', icon);
console.log('Wrote build/icon.png (' + SIZE + 'x' + SIZE + ')');
