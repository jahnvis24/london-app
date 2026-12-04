// One-off: sign the UX tester into Curated and save the session for later runs.
// Usage: node scripts/tester/login.mjs [url]   (default https://london-app.vercel.app)
// A browser window opens. Sign in with the tester account (email + 6-digit code),
// wait until Discover loads, and the session is saved to .tester/auth-<host>.json
// (gitignored: it holds a login token).
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';

const url = process.argv[2] || 'https://london-app.vercel.app';
const host = new URL(url).host.replace(/[:.]/g, '_');
mkdirSync('.tester', { recursive: true });

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ ...devices['iPhone 15'] });
const page = await context.newPage();
await page.goto(url);
console.log('Sign in with the tester account in the window that opened. Waiting up to 10 minutes...');

// Signed in once the Supabase session appears in localStorage.
await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('sb-') && k.endsWith('-auth-token')), null, { timeout: 600000 });
await page.waitForTimeout(2000);
const path = `.tester/auth-${host}.json`;
await context.storageState({ path });
console.log(`Saved session to ${path}`);
await browser.close();
