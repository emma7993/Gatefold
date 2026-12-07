// Emails the team inbox when someone sends beta feedback or reports content.
// Called by a database trigger (pg_net) with a shared secret; never by the app.
import { createClient } from 'npm:@supabase/supabase-js@2';

const TO = 'gatefold.app@gmail.com';
const FROM = 'Gatefold <avisos@gatefoldapp.app>';
const SITE = 'https://gatefoldapp.app';

type Feedback = { id: string; user_id: string | null; area: string | null; message: string; screen: string | null; platform: string | null; app_version: string | null; created_at: string };
type AppError = { fingerprint: string; message: string; stack: string | null; screen: string | null; platform: string | null; app_version: string | null; last_user_id: string | null; first_seen: string };
type Report = { id: string; reporter_id: string; target_type: string; target_id: string; reason: string | null; created_at: string };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('TEAM_NOTIFY_SECRET');
  if (!secret || req.headers.get('x-notify-secret') !== secret) return new Response('Forbidden', { status: 403 });

  const { table, record } = (await req.json()) as { table: string; record: Feedback | Report | AppError };
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const userId = table === 'reports' ? (record as Report).reporter_id : table === 'app_errors' ? (record as AppError).last_user_id : (record as Feedback).user_id;
  const who = userId ? await person(admin, userId) : null;
  const whoText = who ? `${who.username ? '@' + who.username : 'Sin usuario'}${who.email ? ` (${who.email})` : ' (invitado)'}` : 'Desconocido';

  let subject: string;
  let rows: [string, string][];
  let body: string;
  if (table === 'app_errors') {
    const e = record as AppError;
    subject = `[Gatefold] Error nuevo: ${e.message.slice(0, 80)}`;
    rows = [['A quién le pasó', whoText], ['Pantalla', e.screen ?? '—'], ['Dispositivo', [e.platform, e.app_version].filter(Boolean).join(' · ') || '—'], ['Huella', e.fingerprint]];
    body = `Apareció un error que no habíamos visto. Solo te avisamos la primera vez; las repeticiones se cuentan en la tabla app_errors.\n\n${e.message}\n\n${(e.stack ?? '').split('\n').slice(0, 10).join('\n')}`;
  } else if (table === 'reports') {
    const r = record as Report;
    subject = `[Gatefold] Reporte: ${r.target_type}`;
    rows = [['Quién reporta', whoText], ['Tipo', r.target_type], ['Motivo', r.reason ?? '—'], ['ID', r.target_id], ['Ver en', link(r.target_type, r.target_id)]];
    body = 'Alguien reportó contenido. Revísalo en la vista reports_inbox de Supabase.';
  } else {
    const f = record as Feedback;
    const auto = f.message.startsWith('[Error automático]');
    subject = `[Gatefold] ${auto ? 'Error en la app' : 'Comentario'}${f.area ? ` · ${f.area}` : ''}`;
    rows = [['De', whoText], ['Área', f.area ?? '—'], ['Pantalla', f.screen ?? '—'], ['Dispositivo', [f.platform, f.app_version].filter(Boolean).join(' · ') || '—']];
    body = f.message;
  }

  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:560px">
<p style="white-space:pre-wrap;font-size:15px;line-height:22px">${esc(body)}</p>
<table style="font-size:13px;color:#555;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0"><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('')}</table>
${table === 'beta_feedback' ? `<p style="font-size:12px;color:#888">${who?.email ? 'Responde a este correo para contestarle directo.' : 'No tiene correo: no se le puede responder.'}</p>` : ''}</div>`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [TO], subject, html, ...(who?.email && table === 'beta_feedback' ? { reply_to: who.email } : {}) }),
  });
  if (!res.ok) return new Response(`resend ${res.status}: ${await res.text()}`, { status: 502 });
  return new Response('sent');
});

async function person(admin: ReturnType<typeof createClient>, id: string) {
  const [{ data: p }, { data: u }] = await Promise.all([
    admin.from('profiles').select('username').eq('id', id).maybeSingle(),
    admin.auth.admin.getUserById(id),
  ]);
  return { username: (p as { username: string | null } | null)?.username ?? null, email: u?.user?.email ?? null };
}

function link(type: string, id: string) {
  if (type === 'collection') return `${SITE}/collection/${id}`;
  if (type === 'review') return `${SITE}/review/${id}`;
  return id;
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
