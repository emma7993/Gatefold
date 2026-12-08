// In-house usage analytics: sessions, screens and a few key actions of
// signed-in people, stored in public.app_events (only the team can read them).
// Events are batched and sent every few seconds; nothing is sent when signed out.
import * as Crypto from 'expo-crypto';
import { AppState, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

type Event = { session_id: string; name: string; screen: string | null; props: Record<string, unknown>; platform: string; created_at: string };

const SESSION_GAP_MS = 30 * 60 * 1000; // 30 min idle starts a new session
const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';
let sessionId = Crypto.randomUUID();
let lastActivity = 0;
let started = false;
let queue: Event[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let lastScreen: string | null = null;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** "/u/emma" → "/u/:username", "/album/5b52…" → "/album/:id" (no personal data in screen names). */
export function screenName(path: string): string {
  return (
    path
      .split('?')[0]
      .replace(UUID, ':id')
      .replace(/^\/(u|physical|inbox)\/[^/]+/, '/$1/:username')
      .replace(/^\/artist\/[^/]+/, '/artist/:id')
      .replace(/^\/(legal)\/[^/]+/, '/$1/:doc')
      .replace(/\/\d+(?=\/|$)/g, '/:n')
      .slice(0, 120) || '/'
  );
}

function touchSession() {
  const now = Date.now();
  if (lastActivity && now - lastActivity > SESSION_GAP_MS) {
    sessionId = Crypto.randomUUID();
    started = false;
  }
  lastActivity = now;
  if (!started) {
    started = true;
    push('session_start', {}, lastScreen);
  }
}

function push(name: string, props: Record<string, unknown>, screen: string | null) {
  queue.push({ session_id: sessionId, name, screen, props, platform, created_at: new Date().toISOString() });
  if (queue.length > 200) queue = queue.slice(-200);
  if (!timer) timer = setTimeout(flush, 8000);
}

/** Records an action, e.g. track('review_posted', { rating: 8 }). */
export function track(name: string, props: Record<string, unknown> = {}) {
  touchSession();
  push(name, props, lastScreen);
}

/** Records a screen view (called by the root layout on every route change). */
export function trackScreen(path: string) {
  const screen = screenName(path);
  if (screen === lastScreen) return;
  lastScreen = screen;
  touchSession();
  push('screen_view', {}, screen);
}

export async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  if (!data.session) {
    queue = []; // signed out: we don't record anything
    return;
  }
  const batch = queue;
  queue = [];
  // created_at from the device is ignored by design: the server stamps it.
  const { error } = await supabase.from('app_events').insert(batch.map(({ created_at: _c, ...e }) => e));
  if (error && error.code !== '54000' && error.code !== '42501') queue = [...batch, ...queue].slice(-200);
}

let installed = false;
let token: string | null = null;

function beacon() {
  if (!queue.length) return;
  if (!token || !supabaseUrl) return void flush();
  if (timer) clearTimeout(timer);
  timer = null;
  const batch = queue;
  queue = [];
  try {
    fetch(`${supabaseUrl}/rest/v1/app_events`, {
      method: 'POST',
      keepalive: true,
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(batch.map(({ created_at: _c, ...e }) => e)),
    }).catch(() => {});
  } catch {
    queue = batch;
  }
}
/** Sends what's pending when the app goes to the background or the tab is hidden. */
export function installAnalytics() {
  if (installed) return;
  installed = true;
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    // The tab may be closing: an awaited insert would be cancelled, so send the
    // batch right away with keepalive, using the token we already hold.
    supabase.auth.getSession().then(({ data }) => (token = data.session?.access_token ?? null));
    supabase.auth.onAuthStateChange((_e, s) => (token = s?.access_token ?? null));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') beacon();
    });
  } else {
    AppState.addEventListener('change', (s) => {
      if (s !== 'active') void flush();
    });
  }
}
