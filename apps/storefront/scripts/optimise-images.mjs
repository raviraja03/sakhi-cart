// Re-compresses the full-size product photographs (src/assets/products/<key>.webp) to cut page weight.
// Dimensions are never changed, so the width/height recorded in imageCredits.json stay correct.
//
//   node scripts/optimise-images.mjs --report            show what each quality would save, change nothing
//   node scripts/optimise-images.mjs --quality=72        re-encode in place
//
// WebP to WebP re-encoding is lossy, so the script writes a marker file and refuses to run twice (each pass would
// lose a little more quality). Pass --force only if you have restored the originals from version control.
// The small (-sm) variants are already about 20-40 kB and are left alone.
import sharp from 'sharp';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

sharp.cache(false); // do not keep file handles open: on Windows that blocks overwriting the file

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/assets/products');
const marker = path.join(dir, '.optimised');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const files = readdirSync(dir).filter((f) => f.endsWith('.webp') && !f.endsWith('-sm.webp'));
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;

if (args.report) {
  const original = files.reduce((n, f) => n + statSync(path.join(dir, f)).size, 0);
  console.log(`${files.length} full-size photos, ${mb(original)} now`);
  for (const quality of [60, 68, 72, 76, 80]) {
    let total = 0;
    for (const f of files) {
      const size = statSync(path.join(dir, f)).size;
      const out = await sharp(path.join(dir, f)).webp({ quality, effort: 5 }).toBuffer();
      total += Math.min(size, out.length);
    }
    console.log(`  quality ${quality}: ${mb(total)} (${Math.round((1 - total / original) * 100)}% smaller)`);
  }
  process.exit(0);
}

if (existsSync(marker) && !args.force) {
  console.error('Already optimised (see src/assets/products/.optimised). Re-encoding again would lose quality. Use --force only after restoring the originals.');
  process.exit(1);
}
const quality = Number(args.quality ?? 72);
let before = 0, after = 0;
for (const f of files) {
  const file = path.join(dir, f);
  const size = statSync(file).size;
  const out = await sharp(readFileSync(file)).webp({ quality, effort: 6 }).toBuffer();
  before += size;
  if (out.length < size * 0.9) { writeFileSync(file, out); after += out.length; } else after += size; // keep the original when the gain is small
}
writeFileSync(marker, `quality=${quality} date=${new Date().toISOString()}\n`);
console.log(`${files.length} photos: ${mb(before)} -> ${mb(after)} (${Math.round((1 - after / before) * 100)}% smaller) at quality ${quality}`);
