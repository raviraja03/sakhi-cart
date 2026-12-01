// Generates optimised logo derivatives from the supplied artwork.
// The artwork is never cropped through, redrawn, recoloured or re-lettered. The only edits are:
//  - resizing,
//  - trimming empty white margin around the wide logo (no artwork is cut),
//  - a white-point correction on the wide logo so its near-white (253-254) background becomes
//    pure white and does not show as a faint box on white surfaces.
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const out = path.resolve(here, '../src/assets/brand');
const pub = path.resolve(here, '../public');
const source = path.resolve(here, '../brand-source'); // original artwork: kept out of public/ so it is not deployed

// The originals live in apps/storefront/brand-source (they were supplied at the repo root).
function find(name) {
  const hit = [path.join(source, name), path.join(repoRoot, name), path.join(pub, name)].find(existsSync);
  if (!hit) throw new Error(`Source logo not found: ${name}`);
  return hit;
}

const wide = find('logo-1.jpg'); // 1536x1024
const square = find('logo-2.jpg'); // 1254x1254
const webp = { quality: 88 };

// 253 -> 255 across the image; artwork colours shift by under 1%.
const wideCleaned = () => sharp(wide).trim({ threshold: 25, background: '#ffffff' }).linear(255 / 252, 0);

await wideCleaned().resize({ width: 1200 }).webp(webp).toFile(path.join(out, 'logo-full.webp'));
await wideCleaned().resize({ width: 640 }).webp(webp).toFile(path.join(out, 'logo-full-sm.webp'));
await sharp(square).resize({ width: 512 }).webp(webp).toFile(path.join(out, 'logo-square.webp'));
await sharp(square).resize({ width: 160 }).webp(webp).toFile(path.join(out, 'logo-square-sm.webp'));

for (const size of [32, 180, 192, 512]) {
  const name = size === 180 ? 'apple-touch-icon.png' : `icon-${size}.png`;
  await sharp(square).resize(size, size).png().toFile(path.join(pub, name));
}
await sharp(square).resize(48, 48).png().toFile(path.join(pub, 'favicon.png'));

for (const f of ['logo-full', 'logo-full-sm', 'logo-square', 'logo-square-sm']) {
  const m = await sharp(path.join(out, `${f}.webp`)).metadata();
  console.log(`${f}: ${m.width}x${m.height}`);
}

// Social sharing card (Open Graph / Twitter), 1200x630: the wide logo, scaled proportionally and centred on white.
const ogLogo = await wideCleaned().resize({ height: 520, fit: 'inside' }).png().toBuffer();
await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#ffffff' } })
  .composite([{ input: ogLogo, gravity: 'center' }])
  .jpeg({ quality: 90 })
  .toFile(path.join(pub, 'og-default.jpg'));
console.log('og-default.jpg: 1200x630');
