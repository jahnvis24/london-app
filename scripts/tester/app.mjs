// Helper for the UX tester agent: opens Curated as a signed-in iPhone user.
//   import { openApp, shot } from '<repo>/scripts/tester/app.mjs';
//   const { page, close, errors } = await openApp();           // production
//   const { page } = await openApp('http://localhost:3000');   // local dev server
//   await shot(page, 'discover');   // saves .tester/shots/<date>/<name>.png, returns the path
import { chromium, devices } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export async function openApp(url = 'https://london-app.vercel.app', { device = 'iPhone 15', signedIn = true } = {}) {
  const host = new URL(url).host.replace(/[:.]/g, '_');
  const state = resolve(ROOT, `.tester/auth-${host}.json`);
  if (signedIn && !existsSync(state)) throw new Error(`No tester login for ${url}. Ask the owner to run: node scripts/tester/login.mjs ${url}`);
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices[device], ...(signedIn ? { storageState: state } : {}) });
  // Never send tester sessions to analytics as real usage.
  await context.addInitScript(() => { try { localStorage.setItem('cl_analytics_consent', 'denied'); } catch {} });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Not 'networkidle': Supabase realtime keeps a socket open, so the network never goes idle.
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  return { page, context, browser, errors, close: () => browser.close() };
}

export async function shot(page, name, { fullPage = false } = {}) {
  const dir = resolve(ROOT, `.tester/shots/${new Date().toISOString().slice(0, 10)}`);
  mkdirSync(dir, { recursive: true });
  const path = `${dir}/${name.replace(/[^a-z0-9_-]+/gi, '-')}.png`;
  await page.screenshot({ path, fullPage });
  return path;
}
