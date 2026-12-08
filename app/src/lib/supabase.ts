import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && anonKey);

// A placeholder keeps the app bootable (welcome screen) before .env.local exists.
export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: {
    // On web supabase-js uses localStorage by default; AsyncStorage on native.
    ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
    autoRefreshToken: true,
    persistSession: true,
    // Web: Google and the email link come back with a one-time ?code= that only
    // this browser can redeem (PKCE). Tokens pasted into a URL are never accepted.
    detectSessionInUrl: Platform.OS === 'web',
    flowType: 'pkce',
  },
});

// Only refresh tokens while the app is in the foreground (React Native has no
// reliable timers in the background).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

// The old address only sends people to the new one. Sessions are NOT carried
// over (a token in a URL can leak, and accepting one would let anybody sign a
// visitor into an account that isn't theirs): you sign in again there.
export const SITE_URL = 'https://gatefoldapp.app';
const OLD_HOSTS = ['gatefold.emma-7993.workers.dev'];
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  const { hostname, pathname, search, hash } = window.location;
  if (OLD_HOSTS.includes(hostname)) {
    // Forget the session stored under the old address, then move.
    supabase.auth
      .signOut({ scope: 'local' })
      .catch(() => undefined)
      .finally(() => window.location.replace(`${SITE_URL}${pathname}${search}`));
  } else if (/(^|[#&])gf_handoff=/.test(hash)) {
    // Old handoff links are ignored; just clean the address bar (the router may
    // write the first URL back, so check again a few times).
    const scrub = () => {
      if (window.location.hash.includes('gf_handoff=')) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    };
    [0, 300, 1000, 2500].forEach((ms) => setTimeout(scrub, ms));
  }
}
