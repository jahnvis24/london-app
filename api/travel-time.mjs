import { requireUser, applyCors } from './_auth.mjs';

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Spends Google Routes quota — signed-in callers only.
  if (!(await requireUser(req, res))) return;

  const { origin, destination, mode, departureTime } = req.body;
  if (!origin || !destination) return res.status(400).json({ error: 'Origin and destination required' });

  const apiKey = process.env.GOOGLE_PLACES_KEY;

  try {
    const travelMode = mode === 'transit' ? 'TRANSIT' : 'WALK';

    const body = {
      origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
      destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
      travelMode,
      computeAlternativeRoutes: false,
    };

    if (travelMode === 'TRANSIT' && departureTime) {
      body.departureTime = departureTime;
    }

    const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.legs'
      },
      body: JSON.stringify(body)
    });

    const data = await resp.json();
    const route = data.routes?.[0];

    if (!route) {
      return res.status(200).json({ found: false, message: 'No route found' });
    }

    const durationSeconds = parseInt(route.duration?.replace('s', '') || '0');
    const durationMinutes = Math.round(durationSeconds / 60);
    const distanceMeters = route.distanceMeters || 0;
    const distanceKm = (distanceMeters / 1000).toFixed(1);

    const label = travelMode === 'WALK'
      ? `${durationMinutes} min walk`
      : `${durationMinutes} min (walk + tube)`;

    // Short name of the transit legs, e.g. "bus C1" or "tube Piccadilly + bus 74",
    // so the plan can say which line to take rather than a generic "walk + tube".
    const VEHICLE = { BUS: 'bus', SUBWAY: 'tube', HEAVY_RAIL: 'train', RAIL: 'train', COMMUTER_TRAIN: 'train', TRAM: 'tram', LIGHT_RAIL: 'DLR', OVERGROUND: 'Overground' };
    const transitLine = travelMode === 'TRANSIT'
      ? (route.legs || []).flatMap(l => l.steps || []).map(st => st.transitDetails?.transitLine).filter(Boolean)
          .map(tl => `${VEHICLE[tl.vehicle?.type] || (tl.vehicle?.type || '').toLowerCase()} ${tl.nameShort || tl.name || ''}`.trim())
          .join(' + ') || null
      : null;

    res.status(200).json({
      found: true,
      durationMinutes,
      distanceKm,
      transitLine,
      label,
      mode: travelMode
    });

  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}