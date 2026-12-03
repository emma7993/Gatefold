// Serves album covers with CORS so the app can draw them on a <canvas>
// (share cards). Only known cover hosts; cached by the browser and CDN.
import { cors } from '../_shared/http.ts';

const ALLOWED = /(^|\.)(dzcdn\.net|mzstatic\.com|coverartarchive\.org|archive\.org)$/;

export function isAllowedCover(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && ALLOWED.test(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const target = isAllowedCover(new URL(req.url).searchParams.get('u'));
  if (!target) return new Response('bad url', { status: 400, headers: cors });
  const res = await fetch(target, { redirect: 'follow' });
  const finalHost = new URL(res.url || target.href).hostname;
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !ALLOWED.test(finalHost) || !type.startsWith('image/')) {
    return new Response('not found', { status: 404, headers: cors });
  }
  return new Response(res.body, {
    headers: { ...cors, 'Content-Type': type, 'Cache-Control': 'public, max-age=604800, immutable' },
  });
});
