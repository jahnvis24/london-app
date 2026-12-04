// One-off (2026-12-04): Vercel Blob locked the store after the Hobby plan's 2,000
// uploads a month ran out, so no photos load. For every venue whose photo is in
// Vercel Blob and has a Google place id, take the first of its Google photos (up to 3)
// that passes the photo check, upload it to Supabase Storage at 800px, and point every
// copy of that place at it. Venues without a place id (screenshots/covers) wait until
// the Blob store unlocks.
//   node scripts/move-photos-to-supabase.mjs [--dry] [--limit N]
// Needs VITE_SUPABASE_URL, SUPABASE_SERVICE_KEY, GOOGLE_PLACES_KEY, ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { pickGooglePhoto } from '../api/_cleanup.mjs';
import { uploadPhoto } from '../api/_storage.mjs';

const dry = process.argv.includes('--dry');
const li = process.argv.indexOf('--limit');
const limit = li > 0 ? Number(process.argv[li + 1]) : Infinity;
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const rows = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await sb.from('experiences').select('google_place_id, name, category')
    .like('photo_url', '%vercel-storage.com%').not('google_place_id', 'is', null).range(from, from + 999);
  if (error) throw error; rows.push(...data); if (data.length < 1000) break;
}
const places = [...new Map(rows.map(r => [r.google_place_id, r])).values()].slice(0, limit);
console.log(`${rows.length} rows, ${places.length} places${dry ? ' (dry run)' : ''}`);

const anthropic = new Anthropic();
const stats = { moved: 0, none: 0, failed: 0 };
let n = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let v = places.shift(); v; v = places.shift()) {
    try {
      const pick = await pickGooglePhoto(anthropic, v.google_place_id, { venue: v, limit: 3, mode: 'save', width: 800 });
      if (!pick) { stats.none++; continue; }
      if (!dry) {
        const { url } = await uploadPhoto(`venues/${v.google_place_id}.jpg`, pick.buffer, pick.contentType);
        const { error } = await sb.from('experiences').update({ photo_url: url })
          .eq('google_place_id', v.google_place_id).like('photo_url', '%vercel-storage.com%');
        if (error) throw error;
      }
      stats.moved++;
    } catch (e) { stats.failed++; console.error('fail', v.name, e.message); }
    if (++n % 50 === 0) console.log(n, JSON.stringify(stats));
  }
}));
console.log('done', JSON.stringify(stats));
