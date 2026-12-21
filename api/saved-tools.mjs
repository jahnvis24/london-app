import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { uploadPhoto } from './_storage.mjs';
import { takeMonthlyAllowance } from './_usage.mjs';
import { requireUser, requireApiKey, applyCors } from './_auth.mjs';
import Anthropic from '@anthropic-ai/sdk';
import { fetchFirstPlacePhoto } from './_places.mjs';
import { pickGooglePhoto } from './_cleanup.mjs';

const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

// Only fetch public https URLs. Blocks localhost / private-network / bare-IP
// hosts so this endpoint can't be used to probe internal services.
function safePublicUrl(raw, allowedHosts) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':') || host.startsWith('[')) return null;
  if (allowedHosts && !allowedHosts.some(h => host === h || host.endsWith('.' + h))) return null;
  return u.toString();
}

const MAPS_HOSTS = ['google.com', 'google.co.uk', 'goo.gl', 'g.co'];
const INSTAGRAM_HOSTS = ['instagram.com', 'instagr.am'];

// Combined helper endpoint for the Saved tab (kept as one function to stay under
// the Vercel Hobby 12-function limit). Dispatches on body.tool:
//   tool: "image" → store a thumbnail in Blob, return a stable public URL
//         { image_base64, content_type } | { image_url } | { place_id }
//   tool: "maps"  → resolve a Google Maps URL into one or more venues
//         { url }
export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const tool = req.body?.tool;

  // muse-import is called by Muse itself, not our frontend — there's no Supabase
  // session, so it's gated by a per-user integration key instead of requireUser.
  if (tool === 'muse-import') {
    const museUser = await requireApiKey(req, res);
    if (!museUser) return;
    try { return await handleMuseImport(req, res, museUser); }
    catch (e) { return res.status(500).json({ error: e.message }); }
  }

  // Writes to Blob storage and to `experiences` with the service key — must know
  // who is calling.
  const user = await requireUser(req, res);
  if (!user) return;
  req.__userId = user.id;   // handlers below use this for their own admin checks

  try {
    if (tool === 'image') return await handleImage(req, res);
    if (tool === 'streetview') return await handleStreetView(req, res);
    if (tool === 'maps') return await handleMaps(req, res);
    if (tool === 'instagram') return await handleInstagram(req, res);
    if (tool === 'photos') return await handlePhotos(req, res);
    if (tool === 'fix-photos') return await handleFixPhotos(req, res);
    if (tool === 'muse-key') return await handleMuseKey(req, res, user);
    return res.status(400).json({ error: 'Unknown tool' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

// Returns (creating if needed) this user's Muse integration key, plus the exact
// prompt to paste into Muse. Idempotent: calling again returns the same key.
async function handleMuseKey(req, res, user) {
  const { data: existing } = await admin
    .from('integration_keys')
    .select('key')
    .eq('user_id', user.id)
    .eq('provider', 'muse')
    .is('revoked_at', null)
    .maybeSingle();

  let key = existing?.key;
  if (!key) {
    key = 'cu_' + crypto.randomBytes(24).toString('base64url');
    const { error } = await admin.from('integration_keys').insert({ key, user_id: user.id, provider: 'muse' });
    if (error) return res.status(500).json({ error: error.message });
  }

  const endpoint = 'https://london-app.vercel.app/api/saved-tools';
  const prompt = `Allow Muse to sync my Instagram saves with Curated. Going forward, check my new Instagram saves regularly and for each one that's a restaurant, bar, cafe, event or place to go, send a POST request to ${endpoint} with header Authorization: Bearer ${key} and JSON body { "tool": "muse-import", "text": "<the caption>", "source_url": "<the post URL>" }. Never send the same save twice.`;

  res.status(200).json({ key, endpoint, prompt });
}

// Step 1 of the Muse experiment: just prove Muse will actually call an arbitrary
// endpoint with a user-supplied key, and capture the exact shape of what it sends.
// Deliberately does not run Claude/Google enrichment yet — that's the next step,
// once we've confirmed real traffic arrives here.
async function handleMuseImport(req, res, museUser) {
  const { text, source_url } = req.body || {};
  const { error } = await admin.from('muse_imports').insert({
    user_id: museUser.id,
    provider: 'muse',
    raw_text: typeof text === 'string' ? text.slice(0, 4000) : JSON.stringify(req.body).slice(0, 4000),
    source_url: typeof source_url === 'string' ? source_url.slice(0, 2000) : null,
  });
  if (error) return res.status(500).json({ error: error.message });
  res.status(200).json({ received: true });
}

async function handleImage(req, res) {
  const { image_base64, image_url, place_id: rawPlaceId, content_type } = req.body || {};
  const place_id = rawPlaceId ? encodeURIComponent(rawPlaceId) : rawPlaceId;
  const apiKey = process.env.GOOGLE_PLACES_KEY;
  let buffer;
  let contentType = content_type || 'image/jpeg';
  let photoIndex = null;

  if (image_base64) {
    buffer = Buffer.from(image_base64, 'base64');
  } else if (image_url) {
    const safe = safePublicUrl(image_url);
    if (!safe) return res.status(400).json({ error: 'Invalid image URL' });
    const r = await fetch(safe);
    if (!r.ok) throw new Error('Could not fetch source image (' + r.status + ')');
    contentType = r.headers.get('content-type') || contentType;
    if (!contentType.startsWith('image/')) return res.status(400).json({ error: 'URL is not an image' });
    buffer = Buffer.from(await r.arrayBuffer());
  } else if (place_id) {
    if (!apiKey) throw new Error('Google Places key not configured');
    // Google's first photo can be wrong (a celebrity, a sign, another shop), so check
    // up to 3 and use the first that shows the place. If the check can't run, this
    // falls back to the first photo; if none pass, the app uses the screenshot/cover.
    let photo = null;
    if (process.env.ANTHROPIC_API_KEY) {
      try { photo = await pickGooglePhoto(new Anthropic(), rawPlaceId, { limit: 3, mode: 'save', width: 800 }); }
      catch (e) { console.error('[image] pick', e.message); }
    } else {
      photo = await fetchFirstPlacePhoto(place_id, apiKey, 800);
    }
    if (!photo) return res.status(200).json({ found: false, message: 'No suitable Google photo' });
    buffer = photo.buffer;
    contentType = photo.contentType;
    // Remember which Google photo this is (its position in the place's photo list), so the
    // detail-page gallery can skip it and not show the same picture twice.
    photoIndex = Number.isInteger(photo.index) ? photo.index : 0;
  } else {
    return res.status(400).json({ error: 'Provide image_base64, image_url, or place_id' });
  }

  if (!buffer?.length || buffer.length > MAX_IMAGE_BYTES) {
    return res.status(400).json({ error: 'Image missing or too large' });
  }
  if (!/^image\/(jpeg|png|webp|gif)$/.test(contentType)) contentType = 'image/jpeg';
  const ext = contentType.includes('png') ? 'png' : 'jpg';
  const key = `saves/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${photoIndex !== null ? `-g${photoIndex}` : ''}.${ext}`;
  const blob = await uploadPhoto(key, buffer, contentType);
  return res.status(200).json({ found: true, url: blob.url });
}

// Street View is the photo of last resort when Google has no usable Places photo for a venue.
// Google's Street View Static API is free for the first 10,000 images a month and $7 per 1,000
// after that, so we stop well short of the free allowance (monthly cap below) and the client then
// falls back to the screenshot. The metadata check is free and tells us if imagery exists.
const STREETVIEW_MONTHLY_CAP = 9500;
async function handleStreetView(req, res) {
  const apiKey = process.env.GOOGLE_PLACES_KEY;
  if (!apiKey) throw new Error('Google key not configured');
  const address = String(req.body?.address || '').trim().slice(0, 200);
  if (address.length < 6) return res.status(400).json({ error: 'address required' });
  const loc = encodeURIComponent(address);

  // 1. Free: is there outdoor Street View imagery at this address?
  const mr = await fetch(`https://maps.googleapis.com/maps/api/streetview/metadata?location=${loc}&source=outdoor&key=${apiKey}`);
  const meta = await mr.json();
  if (meta.status !== 'OK') return res.status(200).json({ found: false, reason: 'no_imagery' });

  // 2. Billable from here: only if we are still under this month's allowance.
  if (!(await takeMonthlyAllowance('streetview', STREETVIEW_MONTHLY_CAP))) {
    return res.status(200).json({ found: false, reason: 'monthly_cap' });
  }
  const ir = await fetch(`https://maps.googleapis.com/maps/api/streetview?size=640x400&location=${loc}&fov=80&source=outdoor&key=${apiKey}`);
  const type = ir.headers.get('content-type') || '';
  if (!ir.ok || !type.startsWith('image/')) return res.status(200).json({ found: false, reason: 'fetch_failed' });
  const buffer = Buffer.from(await ir.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return res.status(200).json({ found: false, reason: 'fetch_failed' });
  const key = `streetview/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const blob = await uploadPhoto(key, buffer, 'image/jpeg');
  return res.status(200).json({ found: true, url: blob.url, source: 'streetview' });
}

// Pulls the caption + thumbnail from a public Instagram post via its Open Graph
// tags, so the user can paste just the link. Instagram sometimes serves a login
// wall to servers — then caption is empty and the client falls back to asking
// for the pasted caption. (RapidAPI is reserved for the cron scraper to stay
// within the free tier limit.)
async function handleInstagram(req, res) {
  const { url } = req.body || {};
  if (!url) return res.status(400).json({ error: 'No URL provided' });

  const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
  const decode = (s) => (s || '')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');

  try {
    const safeUrl = safePublicUrl(url, INSTAGRAM_HOSTS);
    if (!safeUrl) return res.status(400).json({ error: 'Please paste an instagram.com link' });
    const r = await fetch(safeUrl, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow' });
    const html = await r.text();

    const grab = (prop) => {
      const m = html.match(new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i'))
        || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${prop}["']`, 'i'));
      return m ? decode(m[1]) : null;
    };

    let caption = grab('og:description') || '';
    const image_url = grab('og:image');
    const quoted = caption.match(/[:\-]\s*[""](.+)[""]\s*$/s) || caption.match(/:\s*"(.+)"$/s);
    if (quoted) caption = quoted[1];

    const blocked = /login|log in/i.test(grab('og:title') || '') && !image_url;
    if ((!caption || caption.length < 4) && !image_url) {
      return res.status(200).json({ found: false, blocked, message: 'Instagram did not return the caption (likely a login wall). Paste the caption text instead.' });
    }
    return res.status(200).json({ found: true, caption, image_url });
  } catch (e) {
    return res.status(200).json({ found: false, message: e.message });
  }
}

// Returns several directly-loadable Google Places photo URLs for a venue (for the
// detail-page gallery). Resolves each photo redirect to its googleusercontent URL.
async function handlePhotos(req, res) {
  const place_id = req.body?.place_id ? encodeURIComponent(req.body.place_id) : null;
  const apiKey = process.env.GOOGLE_PLACES_KEY;
  if (!place_id) return res.status(400).json({ error: 'place_id required' });
  if (!apiKey) return res.status(500).json({ error: 'Google Places key not configured' });
  // Primary: New Places API (works with all place IDs)
  try {
    const np = await fetch(`https://places.googleapis.com/v1/places/${place_id}`, {
      headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'photos' }
    });
    const npj = await np.json();
    const photoNames = (npj.photos || []).slice(0, 8).map(p => p.name).filter(Boolean);
    if (photoNames.length) {
      // Never send the API key to the browser: ask Google for each photo's direct
      // googleusercontent link (skipHttpRedirect) server-side and return only that.
      const resolved = await Promise.all(photoNames.map(async name => {
        try {
          const m = await fetch(`https://places.googleapis.com/v1/${name}/media?maxWidthPx=1200&skipHttpRedirect=true`, {
            headers: { 'X-Goog-Api-Key': apiKey },
          });
          if (!m.ok) return null;
          const uri = (await m.json())?.photoUri;
          return typeof uri === 'string' && uri.startsWith('https://') && !/[?&]key=/.test(uri) ? uri : null;
        } catch { return null; }
      }));
      // `indexes` = each url's position in Google's photo list (the app uses it to skip the
      // photo already shown as the card photo).
      const urls = [], indexes = [];
      resolved.forEach((u, i) => { if (u) { urls.push(u); indexes.push(i); } });
      if (urls.length) return res.status(200).json({ found: true, urls, indexes });
    }
  } catch (e) { /* fall through to legacy */ }

  return res.status(200).json({ found: false, urls: [] });
}

async function handleMaps(req, res) {
  const { url } = req.body || {};
  if (!url) return res.status(400).json({ error: 'No URL provided' });

  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
  const places = [];
  const seen = new Set();
  const add = (rawName, lat, lng) => {
    if (!rawName) return;
    let name = rawName;
    try { name = decodeURIComponent(rawName.replace(/\+/g, ' ')); } catch { name = rawName.replace(/\+/g, ' '); }
    name = name.trim();
    const k = name.toLowerCase() + (lat || '');
    if (!name || name.length < 2 || seen.has(k)) return;
    seen.add(k);
    places.push({ name, lat: lat ? parseFloat(lat) : null, lng: lng ? parseFloat(lng) : null });
  };

  const safeUrl = safePublicUrl(url, MAPS_HOSTS);
  if (!safeUrl) return res.status(400).json({ error: 'Please paste a Google Maps link' });
  const resp = await fetch(safeUrl, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  const finalUrl = resp.url || url;
  const html = await resp.text();

  const placeMatch = finalUrl.match(/\/place\/([^/@]+)\/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (placeMatch) add(placeMatch[1], placeMatch[2], placeMatch[3]);

  if (places.length === 0) {
    const nameCoordRe = /\\?"([^"\\]{3,70})\\?"[^\[]{0,200}\[\s*null\s*,\s*null\s*,\s*(-?\d+\.\d{4,}),\s*(-?\d+\.\d{4,})/g;
    let m;
    while ((m = nameCoordRe.exec(html)) && places.length < 200) add(m[1], m[2], m[3]);
  }

  if (places.length === 0) {
    const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    if (og && !/google maps/i.test(og[1])) add(og[1], null, null);
  }

  if (places.length === 0) {
    return res.status(200).json({
      found: false,
      finalUrl,
      message: 'Could not extract places from this link. Google often blocks list scraping — paste individual Maps links or place names instead.',
    });
  }
  return res.status(200).json({ found: true, finalUrl, count: places.length, places });
}

async function handleFixPhotos(req, res) {
  const apiKey = process.env.GOOGLE_PLACES_KEY;
  if (!apiKey) return res.status(500).json({ error: 'Google Places key not configured' });

  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

  // Bulk-rewrites photo_url across the table with the service key — admins only.
  const { data: prof } = await sb.from('profiles').select('is_admin').eq('id', req.__userId).single();
  if (!prof?.is_admin) return res.status(403).json({ error: 'Admins only' });

  const { data: saves } = await sb
    .from("experiences")
    .select("id, name, google_place_id, source_type")
    .eq("source_type", "screenshot")
    .not("google_place_id", "is", null);

  if (!saves?.length) return res.status(200).json({ message: "Nothing to fix", fixed: 0 });

  let fixed = 0, skipped = 0;
  for (const s of saves) {
    try {
      const photo = await fetchFirstPlacePhoto(s.google_place_id, apiKey, 1200);
      if (!photo) { skipped++; continue; }
      const buffer = photo.buffer;
      const ct = photo.contentType;
      const ext = ct.includes("png") ? "png" : "jpg";
      const blob = await uploadPhoto(`saves/${s.id}-google.${ext}`, buffer, ct);
      await sb.from("experiences").update({ photo_url: blob.url }).eq("id", s.id);
      fixed++;
    } catch { skipped++; }
  }

  res.status(200).json({ message: "Done", total: saves.length, fixed, skipped });
}
