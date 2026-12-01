// Deletes the signed-in user's account (required by the App Store).
// All user data cascades from auth.users → profiles → everything else.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });

  const url = Deno.env.get('SUPABASE_URL')!;
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!jwt) return json({ error: 'missing token' }, 401);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Resolve the caller from their own JWT; never trust a user id from the body.
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data.user) return json({ error: 'invalid token' }, 401);

  // Remove avatar files (storage objects don't cascade).
  const { data: files } = await admin.storage.from('avatars').list(data.user.id);
  if (files?.length) {
    await admin.storage.from('avatars').remove(files.map((f) => `${data.user.id}/${f.name}`));
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(data.user.id);
  if (deleteError) return json({ error: deleteError.message }, 500);

  return json({ deleted: true }, 200);
});

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
