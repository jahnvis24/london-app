// Builds the end-card frames for an Instagram reel CTA, 1080x1920 each.
//   node scripts/reel-cta.mjs           → 2 frames (the short cut: hook+product, then end card)
//   node scripts/reel-cta.mjs --long    → 4 frames (hook / product / plan / end card)
// Output: ~/Desktop/curated-social/reel-cta/frame-1..N.png
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';

const OUT = `${homedir()}/Desktop/curated-social/reel-cta`;
mkdirSync(OUT, { recursive: true });

const CHERRY = '#3A0B14', CREAM = '#FAF7F2', BLUE = '#BAD2E8', WINE = '#7A1E33';
const HANDLE = '@getcurateduk';

const V = {
  host: { name: 'Høst', area: 'Lower Clapton', rating: '4.9', price: '£15–35pp',
    photo: 'https://hhkmbyrwyardhozufusu.supabase.co/storage/v1/object/public/venue-photos/venues/ChIJ58bbE4oddkgRV-Wb2Kurslc.jpg' },
  wingnut: { name: 'Wingnut Wines', area: 'Netil Market', rating: '4.9',
    photo: 'https://hhkmbyrwyardhozufusu.supabase.co/storage/v1/object/public/venue-photos/venues/ChIJKdMSe1cddkgRbUmaIwMvy3M.jpg' },
  hectors: { name: "Hector's", area: 'De Beauvoir', rating: '4.5',
    photo: 'https://hhkmbyrwyardhozufusu.supabase.co/storage/v1/object/public/venue-photos/venues/ChIJiZUWlksddkgRp7Hli8lDpsE.jpg' },
  oranj: { name: 'Oranj', area: 'Brick Lane', rating: '4.0',
    photo: 'https://hhkmbyrwyardhozufusu.supabase.co/storage/v1/object/public/venue-photos/venues/ChIJKVjyrbUddkgRe3P3zqtZZb8.jpg' },
};

const head = `<link href="https://fonts.googleapis.com/css2?family=Unbounded:wght@400;500;600;900&family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1920px;overflow:hidden}
body{background:${CREAM};font-family:'Manrope',sans-serif;color:${CHERRY};display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative}
.kicker{font-family:'Manrope';font-weight:700;font-size:30px;letter-spacing:.18em;text-transform:uppercase;color:rgba(58,11,20,.45)}
.head{font-family:'Unbounded';font-weight:400;font-size:92px;line-height:1.02;letter-spacing:-.03em;text-align:center}
.head b{font-weight:900;color:${WINE}}
.sub{font-size:34px;color:rgba(58,11,20,.55);text-align:center;margin-top:26px;line-height:1.35}
.wm{position:absolute;bottom:70px;left:0;right:0;text-align:center;font-family:'Unbounded';font-weight:400;font-size:40px;letter-spacing:-.03em;color:rgba(58,11,20,.35)}
.wm b{font-weight:900}
.phone{width:520px;height:1010px;border-radius:62px;background:#111;padding:13px;box-shadow:0 50px 90px rgba(58,11,20,.28)}
.screen{width:100%;height:100%;border-radius:50px;overflow:hidden;background:${CREAM};position:relative}
.flash{position:absolute;inset:0;border:16px solid #fff;box-shadow:0 0 0 9999px rgba(255,255,255,.35) inset;border-radius:50px}
.card{width:760px;border-radius:34px;overflow:hidden;background:#fff;box-shadow:0 36px 70px rgba(58,11,20,.22);border:1px solid rgba(58,11,20,.1)}
.card img{width:100%;height:470px;object-fit:cover;display:block}
.card .body{padding:30px 34px 36px}
.card .nm{font-family:'Manrope';font-weight:800;font-size:52px;letter-spacing:-.02em}
.card .mt{font-size:30px;color:rgba(58,11,20,.5);margin-top:10px}
.stop{display:flex;align-items:center;gap:26px;width:820px;margin-bottom:22px}
.stop .t{font-family:'Manrope';font-weight:800;font-size:34px;width:140px;color:${WINE}}
.stop .c{flex:1;display:flex;align-items:center;gap:22px;background:#fff;border:1px solid rgba(58,11,20,.12);border-radius:24px;padding:18px 24px;box-shadow:0 14px 30px rgba(58,11,20,.1)}
.stop img{width:94px;height:94px;border-radius:18px;object-fit:cover}
.stop .n{font-family:'Manrope';font-weight:800;font-size:40px;letter-spacing:-.02em}
.stop .a{font-size:26px;color:rgba(58,11,20,.5);margin-top:4px}
.rail{width:6px;height:40px;background:rgba(58,11,20,.2);border-radius:3px;margin:0 0 22px 196px}
</style>`;

const frames = [
  // 1 — You just saved this
  { name: 'frame-1', html: `<body style="background:${CREAM}">
    <div class="kicker" style="margin-bottom:40px">Be honest</div>
    <div class="head">You just saved<br>this reel.</div>
    <div class="sub">And you'll never find it again.</div>
    <div style="margin-top:70px" class="phone"><div class="screen">
      <img src="${V.host.photo}" style="width:100%;height:100%;object-fit:cover">
      <div class="flash"></div>
    </div></div>
    <div class="wm">cu<b>RATED</b><b style="color:${BLUE}">.</b></div>
  </body>` },

  // 2 — We find the place
  { name: 'frame-2', html: `<body>
    <div class="kicker" style="margin-bottom:34px">Screenshot it instead</div>
    <div class="head">We find<br>the <b>place</b>.</div>
    <div style="margin-top:70px" class="card">
      <img src="${V.host.photo}">
      <div class="body">
        <div class="nm">${V.host.name}</div>
        <div class="mt">Wine bar · ${V.host.area} · ★ ${V.host.rating} · ${V.host.price}</div>
      </div>
    </div>
    <div class="sub" style="margin-top:44px">Saved, with the hours, the price<br>and the address.</div>
    <div class="wm">cu<b>RATED</b><b style="color:${BLUE}">.</b></div>
  </body>` },

  // 3 — Plan the whole night
  { name: 'frame-3', html: `<body>
    <div class="kicker" style="margin-bottom:34px">Then</div>
    <div class="head" style="margin-bottom:80px">Plan the<br>whole night.</div>
    <div class="stop"><div class="t">18:30</div><div class="c"><img src="${V.wingnut.photo}"><div><div class="n">${V.wingnut.name}</div><div class="a">${V.wingnut.area}</div></div></div></div>
    <div class="rail"></div>
    <div class="stop"><div class="t">20:00</div><div class="c"><img src="${V.host.photo}"><div><div class="n">${V.host.name}</div><div class="a">${V.host.area}</div></div></div></div>
    <div class="rail"></div>
    <div class="stop"><div class="t">22:00</div><div class="c"><img src="${V.hectors.photo}"><div><div class="n">${V.hectors.name}</div><div class="a">${V.hectors.area}</div></div></div></div>
    <div class="sub" style="margin-top:40px">Walking times in between.</div>
    <div class="wm">cu<b>RATED</b><b style="color:${BLUE}">.</b></div>
  </body>` },

  // 4 — End card
  { name: 'frame-4', html: `<body style="background:${CHERRY};color:${CREAM}">
    <div style="font-family:'Unbounded';font-weight:400;font-size:132px;letter-spacing:-.04em;color:${CREAM};line-height:1">cu<b style="font-weight:900;color:${BLUE}">RATED</b><b style="font-weight:900;color:${CREAM}">.</b></div>
    <div style="font-size:40px;color:rgba(250,247,242,.72);margin-top:34px;text-align:center;line-height:1.4">Save it. Plan it. Go.<br>London, sorted.</div>
    <div style="margin-top:74px;padding:26px 54px;border:2px solid rgba(250,247,242,.45);border-radius:999px;font-family:'Manrope';font-weight:700;font-size:40px;color:${CREAM}">${HANDLE}</div>
  </body>` },
];

// Short cut: the magic moment and the end card. Two frames, about 2.5s on screen.
const shortFrames = [
  { name: 'frame-1', html: `<body>
    <div class="kicker" style="margin-bottom:34px">Discover · Save · Go</div>
    <div class="head">More going.<br>Less <b>saving</b>.</div>
    <div style="margin-top:66px" class="card">
      <img src="${V.host.photo}">
      <div class="body">
        <div class="nm">${V.host.name}</div>
        <div class="mt">Wine bar · ${V.host.area} · ★ ${V.host.rating} · ${V.host.price}</div>
      </div>
    </div>
    <div class="sub" style="margin-top:44px">Save the places you like, then build<br>a night around any one of them.</div>
    <div class="wm">cu<b>RATED</b><b style="color:${BLUE}">.</b></div>
  </body>` },
  { ...frames[3], name: 'frame-2' },
];

const useLong = process.argv.includes('--long');
const chosen = useLong ? frames : shortFrames;

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
for (const f of chosen) {
  await p.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8">${head}</head>${f.html}</html>`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${OUT}/${f.name}.png` });
  console.log(`${OUT}/${f.name}.png`);
}
await b.close();
