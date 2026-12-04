// Public photo storage in Supabase Storage (bucket "venue-photos").
// Replaced Vercel Blob on 2026-12-04: the Hobby plan's 2,000 uploads a month ran out
// and Vercel locked the store until January. Returns { url } like Blob's put().
import { createClient } from '@supabase/supabase-js';

const BUCKET = 'venue-photos';
let client;
const sb = () => (client ||= createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY));

export async function uploadPhoto(path, buffer, contentType = 'image/jpeg') {
  const { error } = await sb().storage.from(BUCKET).upload(path, buffer, { contentType, upsert: true, cacheControl: '31536000' });
  if (error) throw new Error(`photo upload: ${error.message}`);
  return { url: sb().storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
}
