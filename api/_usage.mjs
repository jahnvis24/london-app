// Monthly cap for paid third-party APIs (table service_usage, see migrations/2026-12-21_service-usage.sql).
import { createClient } from '@supabase/supabase-js';

let client;
const sb = () => (client ||= createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY));

// Counts one call against this month's allowance. Returns true only if it is under `limit`.
// Fails CLOSED: if the counter can't be read, the paid call is skipped rather than risk the free tier.
export async function takeMonthlyAllowance(service, limit) {
  const period = new Date().toISOString().slice(0, 7); // YYYY-MM (UTC)
  const { data, error } = await sb().rpc('bump_service_usage', { p_service: service, p_period: period, p_limit: limit });
  if (error) { console.error('[usage]', error.message); return false; }
  return data === true;
}
