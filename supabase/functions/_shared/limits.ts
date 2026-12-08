// Abuse limits for the public functions (no sign-in needed to use them).
// Counters live in public.rate_limits through hit_rate_limit() (service role
// only). The client IP is hashed: we never store it. If the counter can't be
// reached we let the request through rather than break the app.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { json } from './http.ts';

function clientIp(req: Request) {
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
}

async function sha(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** true while `key` stays within `max` hits per `windowSeconds`. */
export async function within(db: SupabaseClient, bucket: string, key: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await db.rpc('hit_rate_limit', { p_bucket: bucket, p_key: key, p_max: max, p_window_seconds: windowSeconds });
  return error ? true : data !== false;
}

/** Per-IP limit: returns a 429 response when exceeded, otherwise null. */
export async function limitByIp(db: SupabaseClient, req: Request, bucket: string, max: number, windowSeconds = 60): Promise<Response | null> {
  const ok = await within(db, bucket, await sha(`${bucket}:${clientIp(req)}`), max, windowSeconds);
  return ok ? null : json({ error: 'rate_limited' }, 429);
}
