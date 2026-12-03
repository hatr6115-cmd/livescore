// Downloads the hero photo into public/hero.jpg before the Vite build.
//
// The repository stays text-only (handy for the Vercel files API), and the
// binary is produced on the build machine. If the download fails the build
// still succeeds and the CSS gradient fallback shows instead.
//
// Photo: "A crowded football stadium at night with many spectators" by
// Ali Nuredini (https://unsplash.com/@alinuredini), San Siro, Milan.
// Free to use under the Unsplash License: https://unsplash.com/license
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERO_URL =
  process.env.HERO_IMAGE_URL ??
  'https://images.unsplash.com/photo-1782471693041-feb890827bc3?fm=jpg&fit=crop&w=1600&q=75';
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'hero.jpg');
const MIN_BYTES = 20_000;

async function existing() {
  try {
    const info = await stat(out);
    return info.size >= MIN_BYTES ? info.size : 0;
  } catch {
    return 0;
  }
}

const size = await existing();
if (size) {
  console.log(`[hero] using existing public/hero.jpg (${size} bytes)`);
} else {
  try {
    const res = await fetch(HERO_URL, {
      headers: { 'user-agent': 'Eddysports build script (node)' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < MIN_BYTES) throw new Error(`response too small (${bytes.length} bytes)`);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, bytes);
    console.log(`[hero] saved public/hero.jpg (${bytes.length} bytes)`);
  } catch (err) {
    console.warn(`[hero] download skipped: ${err.message}. The CSS gradient fallback will be used.`);
  }
}
