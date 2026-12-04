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
          { type: 'text', text: `This is the listing photo for "${v.name}", a ${v.category || 'place'} in London, in a guide app. Does it show the place itself: its outside, inside, food or drinks, or the activity there? Answer false if it mainly shows a person or celebrity posing, a meme, a screenshot of text or an app, a logo-only graphic, or something unrelated.` },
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

async function replaceWithGooglePhoto(supabase, anthropic, v) {
  const key = process.env.GOOGLE_PLACES_KEY;
  const names = await listPlacePhotoNames(v.google_place_id, key, 5);
  for (let i = 0; i < names.length; i++) {
    const photo = await fetchPlacePhoto(names[i], key, 1200);
    const image = { type: 'base64', media_type: photo.contentType, data: photo.buffer.toString('base64') };
    if (await photoShowsPlace(anthropic, v, image) !== true) continue;
    const blob = await put(`venues/${v.google_place_id}-g${i}-1200.jpg`, photo.buffer, {
      access: 'public', contentType: photo.contentType, allowOverwrite: true,
    });
    // Every copy of this place that still uses the same bad photo gets the fix.
    await supabase.from('experiences').update({ photo_url: blob.url })
      .eq('google_place_id', v.google_place_id).eq('photo_url', v.photo_url);
    return true;
  }
  // None of Google's first 5 photos show the place (The Gaff has one photo, of a
  // celebrity). Remove the bad photo: Discover's photo rows skip photo-less venues,
  // which beats showing the wrong picture.
  await supabase.from('experiences').update({ photo_url: null })
    .eq('google_place_id', v.google_place_id).eq('photo_url', v.photo_url);
  return false;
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
      try { if (await replaceWithGooglePhoto(supabase, anthropic, v)) summary.replaced++; else summary.removed++; }
      catch (e) { summary.errors++; console.error('[cleanup] replace', v.id, e.message); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log('[cleanup]', JSON.stringify(summary));
  return summary;
}
