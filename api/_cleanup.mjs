// Daily catalogue clean-up, run from the process-videos cron (Vercel Hobby allows
// only 2 crons and 12 functions, so this is a helper module, not its own route).
//
// Saves are auto-approved into the shared catalogue, so a bad photo (a creator's
// face from a TikTok cover, a meme, a text screenshot, a dead link) would reach
// Discover with no review. Each run checks every venue approved in the last day,
// plus a rotating batch of older ones, and swaps a bad photo for the first of the
// place's Google photos that passes the same check (Google's first photo can be
// bad too: The Gaff's was a celebrity), stored in Vercel Blob.
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { put } from '@vercel/blob';
import { listPlacePhotoNames, fetchPlacePhoto } from './_places.mjs';

const MODEL = 'claude-haiku-5-5'; // simple visual yes/no; ~40x cheaper than Opus
const BACKLOG_PER_RUN = 150;  // older venues re-checked per day (whole catalogue in ~8 days)
const CONCURRENCY = 6;
// Swapping/removing bad photos is off until the judge's wording is re-tested:
// Haiku flagged good photos (Queen's Park lawn, Cafe OTO's sound desk) with the first
// wording. While off, bad verdicts are only counted and logged. Filling venues that
// have no photo stays on: it can only add a photo that passes.
const APPLY_FIXES = false;

const VERDICT = jsonSchemaOutputFormat({
  type: 'object',
  properties: {
    shows_place: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['shows_place', 'reason'],
  additionalProperties: false,
});

// True if the photo shows the venue (outside, inside, its food or drinks, or the
// activity there). False for a person posing, a meme, a screenshot of text or an
// app, a logo-only graphic, or an unrelated scene.
export async function photoShowsPlace(anthropic, v, image) {
  try {
    const res = await anthropic.messages.parse({
      model: MODEL,
      max_tokens: 4000,  // thinking is always on for this model; leave room before the JSON
      output_config: { format: VERDICT, effort: 'low' },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: image || { type: 'url', url: v.photo_url } },
          { type: 'text', text: `This is the listing photo for "${v.name}", a ${v.category || 'place'} in London, in a guide app. Answer shows_place = false ONLY if the photo is clearly wrong for a listing: mainly a person or celebrity posing, a meme or joke image, a screenshot of text, a social post or an app, a logo or graphic on its own, or obviously a different kind of place. Anything taken at or of the place counts as true, even if it is not the best shot: a park's lawn or sign, a venue's equipment or stage, a shop or stall inside a market, food, drinks, the room, the street front. When unsure, answer true.` },
        ],
      }],
    });
    if (res.stop_reason === 'refusal' || !res.parsed_output) return null; // unsure: leave it
    return res.parsed_output.shows_place;
  } catch (e) {
    // The image URL couldn't be fetched (expired social CDN link, 404): treat as bad.
    if (e instanceof Anthropic.BadRequestError && /image/i.test(e.message)) return false;
    console.error('[cleanup] classify', v.id, e.message);
    return null;
  }
}

// Walk the place's first `limit` Google photos and return the first one that
// passes the check, as { buffer, contentType, index }.
//  - mode 'strict' (daily job): null if none pass or the check can't run.
//  - mode 'save' (saving a place): if the check can't run (no credit, API down),
//    fall back to Google's first photo, i.e. the old behaviour, so saving never breaks.
export async function pickGooglePhoto(anthropic, placeId, { venue = {}, limit = 5, mode = 'strict' } = {}) {
  const key = process.env.GOOGLE_PLACES_KEY;
  const { names, name, type } = await listPlacePhotoNames(placeId, key, limit);
  const v = { id: placeId, name: venue.name || name || 'this place', category: venue.category || type || 'place' };
  let first = null;
  for (let i = 0; i < names.length; i++) {
    const photo = await fetchPlacePhoto(names[i], key, 1200);
    if (i === 0) first = { ...photo, index: 0 };
    const verdict = await photoShowsPlace(anthropic, v, { type: 'base64', media_type: photo.contentType, data: photo.buffer.toString('base64') });
    if (verdict === true) return { ...photo, index: i };
    if (verdict === null && mode === 'save') return first;
  }
  return null;
}

async function findGoodGooglePhoto(anthropic, v) {
  const pick = await pickGooglePhoto(anthropic, v.google_place_id, { venue: v });
  if (!pick) return null;
  const blob = await put(`venues/${v.google_place_id}-g${pick.index}-1200.jpg`, pick.buffer, {
    access: 'public', contentType: pick.contentType, allowOverwrite: true,
  });
  return blob.url;
}

// Swap a bad photo on every copy of this place that still uses it. If no Google
// photo passes (The Gaff has one photo, of a celebrity), remove it: Discover's
// photo rows skip photo-less venues, which beats showing the wrong picture.
async function fixBadPhoto(supabase, anthropic, v) {
  const url = await findGoodGooglePhoto(anthropic, v);
  await supabase.from('experiences').update({ photo_url: url })
    .eq('google_place_id', v.google_place_id).eq('photo_url', v.photo_url);
  return !!url;
}

export async function cleanCatalogue(supabase) {
  const summary = { checked: 0, replaced: 0, removed: 0, kept: 0, unsure: 0, errors: 0 };
  if (!process.env.ANTHROPIC_API_KEY || !process.env.GOOGLE_PLACES_KEY) return { ...summary, skipped: 'missing keys' };

  // Every approved photo is checked, Google's included.
  const base = () => supabase.from('experiences')
    .select('id, name, category, photo_url, google_place_id')
    .eq('status', 'approved').not('google_place_id', 'is', null).not('photo_url', 'is', null);

  const since = new Date(Date.now() - 26 * 3600 * 1000).toISOString();
  const { data: fresh = [] } = await base().gte('created_at', since).limit(200);

  const { count = 0 } = await supabase.from('experiences').select('id', { count: 'exact', head: true })
    .eq('status', 'approved').not('google_place_id', 'is', null).not('photo_url', 'is', null);
  const day = Math.floor(Date.now() / 86400000);
  const offset = count ? (day * BACKLOG_PER_RUN) % count : 0;
  const { data: backlog = [] } = await base().order('id').range(offset, offset + BACKLOG_PER_RUN - 1);

  // One check per distinct photo.
  const seen = new Set();
  const queue = [...(fresh || []), ...(backlog || [])].filter(v => !seen.has(v.photo_url) && seen.add(v.photo_url));

  const anthropic = new Anthropic();
  async function worker() {
    for (let v = queue.shift(); v; v = queue.shift()) {
      summary.checked++;
      const ok = await photoShowsPlace(anthropic, v);
      if (ok === true) { summary.kept++; continue; }
      if (ok === null) { summary.unsure++; continue; }
      if (!APPLY_FIXES) { summary.flagged = (summary.flagged || 0) + 1; console.log('[cleanup] would fix', v.id, v.name); continue; }
      try { if (await fixBadPhoto(supabase, anthropic, v)) summary.replaced++; else summary.removed++; }
      catch (e) { summary.errors++; console.error('[cleanup] replace', v.id, e.message); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // Venues saved with no photo at all (Google failed and there was no screenshot
  // or cover) get another Google attempt each day, with the same check.
  summary.filled = 0;
  const { data: bare = [] } = await supabase.from('experiences')
    .select('id, name, category, google_place_id')
    .eq('status', 'approved').not('google_place_id', 'is', null).is('photo_url', null)
    .order('created_at', { ascending: false }).limit(30);
  const places = [...new Map((bare || []).map(v => [v.google_place_id, v])).values()];
  for (const v of places) {
    try {
      const url = await findGoodGooglePhoto(anthropic, v);
      if (!url) continue;
      await supabase.from('experiences').update({ photo_url: url })
        .eq('google_place_id', v.google_place_id).is('photo_url', null);
      summary.filled++;
    } catch (e) { summary.errors++; console.error('[cleanup] fill', v.id, e.message); }
  }
  console.log('[cleanup]', JSON.stringify(summary));
  return summary;
}
