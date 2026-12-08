// Cloudflare Worker in front of the static web build.
// Shared links (/u/…, /album/…, /collection/…, /review/…, /post/…, /physical/…)
// get Open Graph tags so WhatsApp, Instagram, iMessage, X, etc. show a preview
// with title, description and image. Everything else is served as-is.
// Only public data is read, with the public (publishable) Supabase key; RLS
// keeps private profiles and collections out.

const SITE = 'https://gatefoldapp.app';
const DEFAULT_IMAGE = `${SITE}/og.png`;
const DEFAULT = {
  title: 'Gatefold',
  description: 'Abre el disco completo. Califica, colecciona y comparte los álbumes que te importan.',
  image: DEFAULT_IMAGE,
};

// Same as public/_headers (which covers files served without the worker).
const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
};

// Keep in sync with run_worker_first in wrangler.jsonc.
const PAGE = /^\/($|(u|album|collection|review|post|physical)\/[^/.]+\/?$)/;

export default {
  // Daily ping: Supabase's free plan pauses projects after a week without
  // activity. One small real query a day keeps it awake (free on Cloudflare).
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(rest(env, 'albums?select=id&limit=1', { fresh: true }));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    // The old workers.dev address just moves people over (no session travels).
    if (url.hostname.endsWith('.workers.dev')) return Response.redirect(`${SITE}${url.pathname}${url.search}`, 301);
    // Only app pages get the treatment; files (JS, images, og.png…) pass through.
    if (request.method !== 'GET' || !PAGE.test(url.pathname)) return env.ASSETS.fetch(request);
    const page = await env.ASSETS.fetch(new Request(new URL('/', url), request));
    if (!(page.headers.get('content-type') || '').includes('text/html')) return page;

    let meta = DEFAULT;
    try {
      meta = { ...DEFAULT, ...(await metaFor(url.pathname, env)) };
    } catch {
      // Never break the page over a preview.
    }
    return withMeta(page, meta, `${SITE}${url.pathname}`);
  },
};

async function metaFor(path, env) {
  const [, kind, raw] = path.split('/');
  const id = decodeURIComponent(raw || '');
  if (!id) return null;
  const uuid = /^[0-9a-f-]{36}$/i.test(id);
  const q = (table, query) => rest(env, `${table}?${query}`);

  if (kind === 'u' || kind === 'physical') {
    const [p] = await q('profiles', `select=id,username,display_name,avatar_url,bio,is_private&username=eq.${encodeURIComponent(id.toLowerCase())}&limit=1`);
    if (!p) return null;
    const name = p.display_name ? `${p.display_name} (@${p.username})` : `@${p.username}`;
    const meta = {
      title: kind === 'physical' ? `Colección física de ${name}` : `${name} en Gatefold`,
      description: p.is_private ? 'Cuenta privada en Gatefold.' : p.bio || 'Mira sus discos, reseñas y colecciones en Gatefold.',
      image: p.avatar_url || DEFAULT_IMAGE,
      square: Boolean(p.avatar_url),
    };
    if (kind === 'u' && !p.is_private) {
      // The app keeps a preview image of the profile + Top 4 in storage.
      const [card, favs] = await Promise.all([
        profileCard(env, p.id),
        q('profile_favorites', `select=position,album:albums(title,artist_credit)&user_id=eq.${p.id}&order=position`),
      ]);
      if (card) Object.assign(meta, { image: card, square: false });
      const top = favs.filter((f) => f.album).map((f) => `${f.album.title} (${f.album.artist_credit})`);
      if (top.length && !p.bio) meta.description = `Su Top ${top.length}: ${top.join(' · ')}`;
    }
    return meta;
  }
  if (!uuid) return null;

  if (kind === 'album') {
    const [a] = await q('albums', `select=title,artist_credit,release_date,cover_url&id=eq.${id}`);
    if (!a) return null;
    const year = a.release_date ? ` (${a.release_date.slice(0, 4)})` : '';
    return { title: `${a.title} — ${a.artist_credit}${year}`, description: 'Califícalo, reséñalo y agrégalo a tu colección en Gatefold.', image: a.cover_url || DEFAULT_IMAGE, square: Boolean(a.cover_url) };
  }
  if (kind === 'collection') {
    const [c] = await q('collections', `select=title,description,items_count,owner:profiles!collections_owner_id_fkey(username),collection_albums(position,album:albums(cover_url))&id=eq.${id}&collection_albums.order=position&collection_albums.limit=1`);
    if (!c) return null;
    const cover = c.collection_albums?.[0]?.album?.cover_url;
    const by = c.owner?.username ? ` · por @${c.owner.username}` : '';
    return { title: c.title, description: c.description || `${c.items_count} ${c.items_count === 1 ? "disco" : "discos"}${by} en Gatefold.`, image: cover || DEFAULT_IMAGE, square: Boolean(cover) };
  }
  if (kind === 'review') {
    const [r] = await q('reviews', `select=body,author:profiles!reviews_user_id_fkey(username),album:albums(title,artist_credit,cover_url)&id=eq.${id}`);
    if (!r) return null;
    return {
      title: `Reseña de ${r.album?.title ?? 'un disco'}${r.author?.username ? ` por @${r.author.username}` : ''}`,
      description: clip(r.body, 200),
      image: r.album?.cover_url || DEFAULT_IMAGE,
      square: Boolean(r.album?.cover_url),
    };
  }
  if (kind === 'post') {
    const [p] = await q('posts', `select=title,dek,body,cover_url,album_ids&id=eq.${id}`);
    if (!p) return null;
    let image = p.cover_url;
    if (!image && p.album_ids?.length) {
      const [a] = await q('albums', `select=cover_url&id=eq.${p.album_ids[0]}`);
      image = a?.cover_url;
    }
    return { title: p.title, description: p.dek || clip(p.body, 200), image: image || DEFAULT_IMAGE, square: Boolean(image && !p.cover_url) };
  }
  return null;
}

/** Public URL of the profile preview image, versioned so chat apps refetch it. */
async function profileCard(env, userId) {
  const url = `${env.SUPABASE_URL}/storage/v1/object/public/avatars/${userId}/share-card.jpg`;
  try {
    const res = await fetch(url, { method: 'HEAD', cf: { cacheTtl: 60 } });
    if (!res.ok) return null;
    const version = (res.headers.get('etag') || res.headers.get('last-modified') || '').replace(/[^\w]/g, '').slice(0, 16);
    return version ? `${url}?v=${version}` : url;
  } catch {
    return null;
  }
}

async function rest(env, query, { fresh = false } = {}) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${query}`, {
    headers: { apikey: env.SUPABASE_KEY, accept: 'application/json' },
    ...(fresh ? {} : { cf: { cacheTtl: 300, cacheEverything: true } }),
  });
  if (!res.ok) return [];
  return res.json();
}

function clip(text, n) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t || DEFAULT.description;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function withMeta(page, meta, canonical) {
  const tags = [
    ['property', 'og:site_name', 'Gatefold'],
    ['property', 'og:type', 'website'],
    ['property', 'og:url', canonical],
    ['property', 'og:title', meta.title],
    ['property', 'og:description', meta.description],
    ['property', 'og:image', meta.image],
    ['property', 'og:locale', 'es_MX'],
    ['name', 'description', meta.description],
    ['name', 'twitter:card', meta.square ? 'summary' : 'summary_large_image'],
    ['name', 'twitter:title', meta.title],
    ['name', 'twitter:description', meta.description],
    ['name', 'twitter:image', meta.image],
  ]
    .map(([attr, key, value]) => `<meta ${attr}="${key}" content="${esc(value)}">`)
    .join('');
  const res = new HTMLRewriter()
    .on('title', { element: (el) => el.setInnerContent(meta.title.includes('Gatefold') ? meta.title : `${meta.title} · Gatefold`) })
    .on('head', { element: (el) => el.append(tags, { html: true }) })
    .transform(page);
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: 200, headers });
}
