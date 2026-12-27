// Social-media screenshot of a Curated guide or shared plan, framed in an iPhone on a
// maroon 4:5 canvas (2160x2700), with the cuRATED. logo top right.
//   node scripts/social-screenshot.mjs --guide xmas-markets-lights-2026 --out xmas-guide
//   node scripts/social-screenshot.mjs --plan xmas-london --out xmas-itinerary [--top 70]
// Output goes to ~/Desktop/curated-social/<out>-iphone-4x5.png. See .claude/skills/social-screenshot.
import { chromium, devices } from 'playwright';
import { writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const guide = arg('guide'), plan = arg('plan'), name = arg('out') || guide || plan;
// --top <px>: extra space above the page, for long titles that would run under the logo.
const top = Number(arg('top')) || 24;
if (!guide && !plan) { console.error('Usage: --guide <slug> | --plan <id> [--out name]'); process.exit(1); }
const url = 'https://london-app.vercel.app/' + (guide ? `?guide=${guide}` : `?plan=${plan}`);
const tmp = mkdtempSync(join(tmpdir(), 'social-'));
const out = join(homedir(), 'Desktop', 'curated-social');
const auth = '.tester/auth-london-app_vercel_app.json'; // guides need a signed-in session; plans do not

const browser = await chromium.launch();
const ctx = await browser.newContext({
  ...devices['iPhone 15'], viewport: { width: 470, height: 1018 }, deviceScaleFactor: 3,
  ...(existsSync(auth) ? { storageState: auth } : {}),
});
await ctx.addInitScript(() => { try { localStorage.setItem('cl_analytics_consent', 'denied'); localStorage.setItem('cl_plan_layout', 'cards'); } catch {} });
const page = await ctx.newPage();
await page.goto(url, { waitUntil: 'load' });
await page.setViewportSize({ width: 470, height: 1018 });
await page.waitForTimeout(6000);
// Hide chrome (back/share buttons, tab bar, save buttons, plan buttons). Keep the cards.
await page.addStyleTag({ content: 'button[aria-label="Back"], button[aria-label*="hare"], button[aria-label*="ink"], .tab-bar, .btn-outline, .stat-row, [role="tablist"][aria-label="Plan layout"], .result-tagline, .result-meta, .vibe-pills, .stop-footer { display:none !important; } .app { padding-top: ' + top + 'px; }' });
await page.evaluate(() => {
  for (const el of document.querySelectorAll('button,a,[role="button"]')) {
    if (/^\s*\W{0,3}\s*(Saved|Save|Save all \d+ places|Save the other \d+|View on map|Copy to my plans|Sign in to copy|Send on WhatsApp|Close shared plan|Swap|Feedback)\s*$/i.test(el.textContent || '')) el.style.display = 'none';
  }
  const d = document.createElement('div');
  d.style.cssText = "position:fixed;top:70px;right:24px;font-family:'Unbounded',sans-serif;font-weight:400;font-size:17px;line-height:1;letter-spacing:-0.03em;color:#3A0B14;background:#FAF7F2;padding:8px 12px;border-radius:12px;z-index:99999";
  d.innerHTML = 'cu<span style="font-weight:900;color:#7A1E33">RATED</span><span style="font-weight:900;color:#BAD2E8">.</span>';
  document.documentElement.appendChild(d);
});
await page.waitForTimeout(800);
const shot = join(tmp, 'screen.png');
await page.screenshot({ path: shot, clip: { x: 0, y: 0, width: 470, height: 1018 } });
await ctx.close();

const html = `<html><body style="margin:0;width:1080px;height:1350px;background:#3A0B14;display:flex;align-items:center;justify-content:center;overflow:hidden">
<div style="position:relative;width:600px;height:1252px;border-radius:104px;background:linear-gradient(145deg,#2b2b2e,#0d0d0f);padding:16px;box-sizing:border-box;box-shadow:0 0 0 3px #55555a inset,0 40px 90px rgba(0,0,0,.55)">
  <div style="position:absolute;left:-6px;top:200px;width:6px;height:60px;border-radius:3px 0 0 3px;background:#2b2b2e"></div>
  <div style="position:absolute;left:-6px;top:290px;width:6px;height:100px;border-radius:3px 0 0 3px;background:#2b2b2e"></div>
  <div style="position:absolute;left:-6px;top:410px;width:6px;height:100px;border-radius:3px 0 0 3px;background:#2b2b2e"></div>
  <div style="position:absolute;right:-6px;top:330px;width:6px;height:150px;border-radius:0 3px 3px 0;background:#2b2b2e"></div>
  <div style="position:relative;width:568px;height:1220px;border-radius:88px;overflow:hidden;background:#FAF7F2">
    <img src="file://${shot}" style="width:568px;height:1230px;display:block;object-fit:cover;object-position:top">
  </div>
</div></body></html>`;
const htmlPath = join(tmp, 'phone.html');
writeFileSync(htmlPath, html);
const ctx2 = await browser.newContext({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
const p2 = await ctx2.newPage();
await p2.goto('file://' + htmlPath);
await p2.waitForTimeout(800);
const dest = join(out, `${name}-iphone-4x5.png`);
await p2.screenshot({ path: dest });
await browser.close();
console.log(dest);
