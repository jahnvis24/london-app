import { createClient } from '@supabase/supabase-js';
import { requireUser, applyCors } from './_auth.mjs';
import { takeMonthlyAllowance } from './_usage.mjs';

const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

// ── LONDON ZONE CLASSIFIER (Deterministic Spec v2) ──────────
// Hierarchy: known neighbourhood in address → postcode fallback
// Address-first means "Shoreditch" always wins over an EC2 postcode.

const NEIGHBOURHOOD_ZONES = {
  // Central
  'soho': 'Central', 'covent garden': 'Central', 'fitzrovia': 'Central',
  'bloomsbury': 'Central', 'holborn': 'Central', 'westminster': 'Central',
  'piccadilly': 'Central', 'the strand': 'Central', 'trafalgar': 'Central',
  'clerkenwell': 'Central', 'farringdon': 'Central',
  'king\'s cross': 'Central', 'kings cross': 'Central', 'euston': 'Central',
  'south bank': 'Central', 'bankside': 'Central',
  'pimlico': 'Central',

  // East
  'shoreditch': 'East', 'hoxton': 'East', 'bethnal green': 'East',
  'whitechapel': 'East', 'spitalfields': 'East', 'mile end': 'East',
  'bow': 'East', 'stratford': 'East', 'canary wharf': 'East',
  'poplar': 'East', 'limehouse': 'East', 'old street': 'East',
  'hackney': 'East', 'dalston': 'East', 'de beauvoir': 'East',

  // North
  'islington': 'North', 'angel': 'North', 'highbury': 'North',
  'camden': 'North', 'kentish town': 'North', 'holloway': 'North',
  'finsbury park': 'North', 'archway': 'North', 'highgate': 'North',
  'crouch end': 'North', 'muswell hill': 'North',
  'stoke newington': 'North',

  // Northwest
  'hampstead': 'Northwest', 'kilburn': 'Northwest', 'queen\'s park': 'Northwest',
  'queens park': 'Northwest', 'maida vale': 'Northwest', 'st john\'s wood': 'Northwest',
  'swiss cottage': 'Northwest', 'wembley': 'Northwest', 'harrow': 'Northwest',

  // Northeast
  'clapton': 'Northeast', 'walthamstow': 'Northeast', 'leyton': 'Northeast',
  'tottenham': 'Northeast', 'wood green': 'Northeast',

  // West
  'mayfair': 'West', 'marylebone': 'Central', 'notting hill': 'West',
  'kensington': 'West', 'chelsea': 'West', 'knightsbridge': 'West',
  'holland park': 'West', 'shepherd\'s bush': 'West', 'shepherds bush': 'West',
  'hammersmith': 'West', 'fulham': 'West', 'chiswick': 'West',

  // Southwest
  'clapham': 'Southwest', 'battersea': 'Southwest', 'brixton': 'South',
  'putney': 'Southwest', 'tooting': 'Southwest', 'balham': 'Southwest',
  'wandsworth': 'Southwest', 'richmond': 'Southwest', 'wimbledon': 'Southwest',
  'kingston': 'Southwest',

  // Southeast
  'peckham': 'Southeast', 'bermondsey': 'Southeast', 'london bridge': 'Southeast',
  'borough': 'Southeast', 'camberwell': 'Southeast', 'dulwich': 'Southeast',
  'greenwich': 'Southeast', 'deptford': 'Southeast', 'new cross': 'Southeast',
  'lewisham': 'Southeast', 'elephant and castle': 'Southeast',

  // South (Kennington/Vauxhall corridor)
  'kennington': 'South', 'stockwell': 'South', 'vauxhall': 'South',
};

function areaFromAddress(address) {
  if (!address) return null;
  const parts = address.split(',').map(p => p.trim());
  const londonIdx = parts.findIndex(p => p === 'London' || p === 'Greater London');
  if (londonIdx > 1) return parts[londonIdx - 1];
  if (londonIdx === 1) return parts[0];
  return null;
}

function zoneFromAddress(address) {
  if (!address) return null;
  const addr = address.toLowerCase();
  for (const [neighbourhood, zone] of Object.entries(NEIGHBOURHOOD_ZONES)) {
    const regex = new RegExp(`\\b${neighbourhood.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(addr)) return zone;
  }
  return null;
}

function zoneFromPostcode(postcode) {
  if (!postcode) return null;
  const pc = postcode.trim().toUpperCase().replace(/\s/g, '');

  // Central: WC, EC, W1 (not W10+), SW1 (not SW10+), NW1 (not NW10+)
  if (pc.startsWith('WC') || pc.startsWith('EC')) return 'Central';
  if (/^W1[A-Z]/.test(pc)) return 'Central';
  if (/^SW1[A-Z]/.test(pc)) return 'Central';
  if (/^NW1[A-Z]/.test(pc)) return 'Central';

  // Northwest
  if (pc.startsWith('NW3') || pc.startsWith('NW11')) return 'Northwest';
  if (pc.startsWith('NW') || pc.startsWith('HA') || pc.startsWith('WD') || pc.startsWith('AL')) return 'Northwest';

  // North
  if (pc.startsWith('N6')) return 'Northwest';
  if (pc.startsWith('N') || pc.startsWith('EN')) return 'North';

  // East
  if (pc.startsWith('E') || pc.startsWith('RM') || pc.startsWith('IG')) return 'East';

  // Southeast
  if (pc.startsWith('SE') || pc.startsWith('CR') || pc.startsWith('BR') || pc.startsWith('DA')) return 'Southeast';

  // Southwest (SW2–SW20, not SW1)
  if (pc.startsWith('SW') || pc.startsWith('TW') || pc.startsWith('KT') || pc.startsWith('SM')) return 'Southwest';

  // West (W2–W14, UB)
  if (pc.startsWith('W') || pc.startsWith('UB')) return 'West';

  return null;
}

// Last resort when neither the address nor the postcode gives a zone: compass
// bearing from Charing Cross. Without it the app fell back to "Central", which
// put Peckham, Greenwich and Putney venues in Central.
function zoneFromCoords(lat, lng) {
  if (lat == null || lng == null) return null;
  const dy = (lat - 51.512) * 111, dx = (lng + 0.123) * 69;
  const d = Math.hypot(dx, dy);
  if (d < 4) return 'Central';
  if (d > 30) return null;
  const b = Math.atan2(dx, dy) * 180 / Math.PI;
  const sectors = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
  return sectors[Math.round(((b + 360) % 360) / 45) % 8];
}

function classifyZone(postcode, address, lat, lng) {
  const area = areaFromAddress(address);
  const zoneByAddress = zoneFromAddress(address);
  if (zoneByAddress) return { zone: zoneByAddress, area };
  return { zone: zoneFromPostcode(postcode) || zoneFromCoords(lat, lng), area };
}

// Greater London plus the commuter belt (roughly the M25 and a bit beyond).
const LONDON_BOX = { rectangle: { low: { latitude: 51.20, longitude: -0.70 }, high: { latitude: 51.75, longitude: 0.45 } } };

// Paid Place Details lookups allowed per month (the first 1,000 are free at the
// Enterprise tier, ~$20 per 1,000 after that). Over the cap the place is saved
// without Google details rather than spending more.
const DETAILS_MONTHLY_CAP = 2000;
const CACHE_DAYS = 30;

const PRICE_MAP = {
  'PRICE_LEVEL_FREE': 'Free',
  'PRICE_LEVEL_INEXPENSIVE': 'Under £15pp',
  'PRICE_LEVEL_MODERATE': '£15-35pp',
  'PRICE_LEVEL_EXPENSIVE': '£35-70pp',
  'PRICE_LEVEL_VERY_EXPENSIVE': '£70pp+'
};

// The London fence makes Google return the nearest lookalike for places outside
// it ("The Fat Duck" -> "The Fat Badger"). Every meaningful word of the name we
// searched for must appear in Google's name, or it's treated as not found.
const STOP = new Set(['the', 'le', 'la', 'les', 'de', 'du', 'des', 'and', 'london', 'bar', 'restaurant', 'cafe', 'pub', 'wine', 'ltd']);
const norm = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function nameMatches(query, candidate, area) {
  const areaWords = new Set(norm(area).split(' '));
  const words = norm(query).split(' ').filter(w => w.length >= 2 && !STOP.has(w) && !areaWords.has(w));
  if (!words.length) return true;
  const c = ' ' + norm(candidate) + ' ';
  return words.every(w => c.includes(' ' + w) || c.includes(w + ' '));
}

// Text Search with an IDs-only field mask is free; it only finds the place.
async function findPlaceId(query, apiKey) {
  const resp = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'places.id' },
    body: JSON.stringify({ textQuery: query, locationRestriction: LONDON_BOX, maxResultCount: 1 }),
  });
  const data = await resp.json();
  return data.places?.[0]?.id || null;
}

// Another user already saved this place recently: reuse those details, no Google call.
async function fromCache(placeId) {
  const since = new Date(Date.now() - CACHE_DAYS * 86400000).toISOString();
  const { data } = await admin.from('experiences')
    .select('name, address, postcode, area, zone, lat, lng, google_rating, google_review_count, google_price_level, price, website, phone, opening_hours')
    .eq('google_place_id', placeId).gte('created_at', since).not('address', 'is', null)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  return {
    found: true, cached: true, google_place_id: placeId,
    validated_name: data.name, validated_address: data.address, postcode: data.postcode,
    derived_zone: data.zone, derived_area: data.area, lat: data.lat, lng: data.lng,
    google_rating: data.google_rating, google_review_count: data.google_review_count,
    google_price_level: data.google_price_level, price: data.price,
    website: data.website, phone: data.phone, opening_hours: data.opening_hours, description: null,
  };
}

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Spends Google Places quota — signed-in callers only.
  if (!(await requireUser(req, res))) return;

  const { name, area, category, describe } = req.body;
  if (!name) return res.status(400).json({ error: 'Venue name required' });

  const apiKey = process.env.GOOGLE_PLACES_KEY;
  if (!apiKey) return res.status(500).json({ error: 'Google Places API key not configured' });

  try {
    // At most two free searches, both fenced to London.
    let placeId = await findPlaceId(`${name} ${area || ''} London`.replace(/\s+/g, ' '), apiKey);
    if (!placeId) placeId = await findPlaceId(`${name} ${category || ''} London`.replace(/\s+/g, ' '), apiKey);
    if (!placeId) return res.status(200).json({ found: false, message: 'No matching place found in London' });

    // Manual adds want Google's written summary, which the cache doesn't hold.
    if (!describe) {
      const cached = await fromCache(placeId);
      if (cached) {
        if (!nameMatches(name, cached.validated_name, area)) return res.status(200).json({ found: false, message: 'No matching place found in London' });
        return res.status(200).json(cached);
      }
    }

    if (!(await takeMonthlyAllowance('places_details', DETAILS_MONTHLY_CAP))) {
      return res.status(200).json({ found: false, capped: true, message: 'Monthly Google lookup limit reached' });
    }

    // The written summary bumps the call to the dearer Atmosphere tier, so only ask when needed.
    const fields = 'id,displayName,formattedAddress,location,rating,userRatingCount,priceLevel,websiteUri,nationalPhoneNumber,regularOpeningHours'
      + (describe ? ',editorialSummary,generativeSummary' : '');
    const dResp = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': fields },
    });
    if (!dResp.ok) return res.status(200).json({ found: false, message: `Google details ${dResp.status}` });
    const place = await dResp.json();
    if (!nameMatches(name, place.displayName?.text, area)) return res.status(200).json({ found: false, message: 'No matching place found in London' });

    const address = place.formattedAddress || '';
    const postcodeMatch = address.match(/[A-Z]{1,2}\d{1,2}[A-Z]?\s?\d[A-Z]{2}/i);
    const postcode = postcodeMatch ? postcodeMatch[0].toUpperCase() : null;
    const { zone: derivedZone, area: derivedArea } = classifyZone(postcode, address, place.location?.latitude, place.location?.longitude);

    res.status(200).json({
      found: true,
      google_place_id: place.id || placeId,
      validated_name: place.displayName?.text || name,
      validated_address: address,
      postcode,
      derived_zone: derivedZone,
      derived_area: derivedArea,
      lat: place.location?.latitude,
      lng: place.location?.longitude,
      google_rating: place.rating || null,
      google_review_count: place.userRatingCount || null,
      google_price_level: place.priceLevel || null,
      price: PRICE_MAP[place.priceLevel] ?? null,
      website: place.websiteUri || null,
      phone: place.nationalPhoneNumber || null,
      opening_hours: place.regularOpeningHours?.weekdayDescriptions || null,
      // Short description for manual adds, which have no post for Claude to read.
      description: place.editorialSummary?.text || place.generativeSummary?.overview?.text || null,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
