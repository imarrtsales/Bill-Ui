// `bun run dev`: starts `next dev` as before, then compiles every page in the background, so the first click on any
// page opens it at once instead of waiting for webpack. Arguments pass straight to `next dev` (e.g. `bun run dev -p 3001`).
// `bun run dev:plain` is the bare `next dev`.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const APP_DIR = join(process.cwd(), 'src', 'app');
const FIRST = ['/login', '/dashboard', '/'];

/** Every page URL under src/app: route groups "(name)" dropped, dynamic "[id]" segments given a placeholder. */
function pageUrls(dir = APP_DIR, segments = []) {
  const urls = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (
        entry.name.startsWith('_') ||
        entry.name.startsWith('@') ||
        entry.name.startsWith('[...') ||
        entry.name.startsWith('[[...')
      )
        continue;
      const segment = entry.name.startsWith('(') ? null : entry.name.startsWith('[') ? 'warm-up' : entry.name;
      urls.push(...pageUrls(join(dir, entry.name), segment ? [...segments, segment] : segments));
    } else if (/^page\.(tsx|ts|jsx|js)$/.test(entry.name)) {
      urls.push('/' + segments.join('/'));
    }
  }
  return urls;
}

const urls = [...new Set(pageUrls())].sort((a, b) => {
  const rank = (url) => (FIRST.includes(url) ? FIRST.indexOf(url) : FIRST.length);
  return rank(a) - rank(b) || a.localeCompare(b);
});

const child = spawn('next', ['dev', ...process.argv.slice(2)], {
  shell: true,
  stdio: ['inherit', 'pipe', 'inherit'],
  env: { ...process.env, ...(process.stdout.isTTY && !process.env.NO_COLOR ? { FORCE_COLOR: '1' } : {}) },
});

let running = true;
let origin = null;
child.on('exit', (code) => {
  running = false;
  process.exit(code ?? 0);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));

// Pass Next's output through unchanged; read the address it prints and start warming once it is ready.
child.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, '');
  origin ??= text.match(/Local:\s+(https?:\/\/\S+)/)?.[1] ?? null;
  if (origin && /Ready in/.test(text)) void warm(origin);
});

let warming = false;
async function warm(base) {
  if (warming) return;
  warming = true;
  const started = Date.now();
  const failed = [];
  console.log(`\n  Compiling all ${urls.length} pages in the background so each one opens fast...\n`);
  const open = async (url) => {
    if (!running) return;
    try {
      const response = await fetch(base + url, { redirect: 'manual', headers: { 'x-dev-warm-up': '1' } });
      await response.arrayBuffer();
      if (response.status >= 500) failed.push(`${url} (${response.status})`);
    } catch {
      if (running) failed.push(url);
    }
  };
  // The pages people open first come first, one by one. The rest are asked for together, so webpack compiles them all
  // in one pass: about a minute for every page, against several minutes for one rebuild per page.
  for (const url of urls.filter((url) => FIRST.includes(url))) await open(url);
  await Promise.all(urls.filter((url) => !FIRST.includes(url)).map(open));
  if (!running) return;
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    `\n  All ${urls.length - failed.length} pages compiled in ${seconds}s. Every page now opens without waiting.`,
  );
  if (failed.length) console.log(`  Not pre-compiled (they compile on first visit instead): ${failed.join(', ')}`);
  console.log('');
}
