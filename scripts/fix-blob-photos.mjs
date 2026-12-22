// One-off (2026-12-22): photos still pointing at the locked Vercel Blob store show as
// broken images (mostly shared bucket list items). For each place id: reuse a working
// Supabase photo of the same place if one exists, else pick a Google photo and upload it.
// Then point every Blob copy of that place (experiences + shared_list_items) at it.
//   node --env-file=.env.local scripts/fix-blob-photos.mjs [--dry]
// Needs VITE_SUPABASE_URL, SUPABASE_SERVICE_KEY, GOOGLE_PLACES_KEY, ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { pickGooglePhoto } from '../api/_cleanup.mjs';
import { uploadPhoto } from '../api/_storage.mjs';

const dry = process.argv.includes('--dry');
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const TABLES = ['experiences', 'shared_list_items'];
const BLOB = '%vercel-storage.com%';

const rows = [];
for (const t of TABLES) {
  const { data, error } = await sb.from(t).select('google_place_id, name, category').like('photo_url', BLOB).not('google_place_id', 'is', null);
  if (error) throw error; rows.push(...data);
}
const places = [...new Map(rows.map(r => [r.google_place_id, r])).values()];
console.log(`${rows.length} rows, ${places.length} places${dry ? ' (dry run)' : ''}`);

const anthropic = new Anthropic();
const stats = { reused: 0, fetched: 0, none: 0, failed: 0 };
for (const v of places) {
  try {
    const { data: ok } = await sb.from('experiences').select('photo_url').eq('google_place_id', v.google_place_id)
      .like('photo_url', '%supabase.co%').limit(1);
    let url = ok?.[0]?.photo_url;
    if (url) stats.reused++;
    else {
      const pick = await pickGooglePhoto(anthropic, v.google_place_id, { venue: v, limit: 3, mode: 'save', width: 800 });
      if (!pick) { stats.none++; console.log('no photo', v.name); continue; }
      if (!dry) url = (await uploadPhoto(`venues/${v.google_place_id}.jpg`, pick.buffer, pick.contentType)).url;
      stats.fetched++;
    }
    if (!dry) for (const t of TABLES) {
      const { error } = await sb.from(t).update({ photo_url: url }).eq('google_place_id', v.google_place_id).like('photo_url', BLOB);
      if (error) throw error;
    }
    console.log('ok', v.name);
  } catch (e) { stats.failed++; console.error('fail', v.name, e.message); }
}
console.log('done', JSON.stringify(stats));
