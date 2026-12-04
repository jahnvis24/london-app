// Add London places to the catalogue by name (for building guides, see docs/guides.md).
//   node --env-file=.env.local scripts/add-places.mjs "Brasserie Zadel" "Escudo de Cuba"
// Looks each up on Google Places (New), checks the first 3 photos, uploads the best to
// Supabase Storage, and inserts an approved row. Skips places already in the catalogue.
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { pickGooglePhoto } from '../api/_cleanup.mjs';
import { uploadPhoto } from '../api/_storage.mjs';

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const key = process.env.GOOGLE_PLACES_KEY;
const anthropic = new Anthropic();
const CAT = { restaurant: 'restaurant', bar: 'bar', cafe: 'cafe', coffee_shop: 'cafe', night_club: 'nightlife', market: 'market', park: 'outdoor', museum: 'gallery', art_gallery: 'gallery', book_store: 'shop' };
const PRICE = { PRICE_LEVEL_INEXPENSIVE: 'Under £15pp', PRICE_LEVEL_MODERATE: '£15-35pp', PRICE_LEVEL_EXPENSIVE: '£35-70pp', PRICE_LEVEL_VERY_EXPENSIVE: '£70+pp' };

for (const name of process.argv.slice(2)) {
  const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.priceLevel,places.rating,places.userRatingCount,places.websiteUri,places.nationalPhoneNumber,places.regularOpeningHours,places.editorialSummary,places.addressComponents' },
    body: JSON.stringify({ textQuery: `${name} London`, locationBias: { circle: { center: { latitude: 51.5074, longitude: -0.1278 }, radius: 30000 } } }),
  });
  const p = (await r.json()).places?.[0];
  if (!p) { console.log('NOT FOUND', name); continue; }
  const { data: have } = await sb.from('experiences').select('id').eq('google_place_id', p.id).limit(1);
  if (have?.length) { console.log('already in catalogue', name, p.displayName.text); continue; }
  const comp = t => p.addressComponents?.find(c => c.types.includes(t))?.longText;
  const area = comp('neighborhood') || comp('sublocality_level_1') || comp('postal_town') || null;
  const postcode = comp('postal_code') || null;
  const category = p.types.map(t => CAT[t]).find(Boolean) || 'restaurant';
  const pick = await pickGooglePhoto(anthropic, p.id, { venue: { name: p.displayName.text, category }, limit: 3, mode: 'save', width: 800 });
  const photo = pick ? (await uploadPhoto(`venues/${p.id}.jpg`, pick.buffer, pick.contentType)).url : null;
  const row = {
    name: p.displayName.text, address: p.formattedAddress, area, postcode, category,
    price: PRICE[p.priceLevel] || null, google_price_level: p.priceLevel || null,
    comment: p.editorialSummary?.text || null, lat: p.location.latitude, lng: p.location.longitude,
    google_place_id: p.id, google_rating: p.rating || null, google_review_count: p.userRatingCount || null,
    website: p.websiteUri || null, phone: p.nationalPhoneNumber || null,
    opening_hours: p.regularOpeningHours?.weekdayDescriptions || null,
    photo_url: photo, status: 'approved', is_event: false, vibe_tags: [],
  };
  const { data, error } = await sb.from('experiences').insert(row).select('id, name, area, zone').single();
  console.log(error ? `ERROR ${name}: ${error.message}` : `added ${JSON.stringify(data)} photo=${!!photo}`);
}
