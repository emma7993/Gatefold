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
    // Web: the sign-in link in the email lands back here with the session in the URL.
    detectSessionInUrl: Platform.OS === 'web',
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

// Moving from the old address: carry the session along so nobody is signed
// out (guest accounts only live in this browser). The refresh token travels in
// the URL fragment, which never reaches a server, and is removed on arrival.
export const SITE_URL = 'https://gatefoldapp.app';
const OLD_HOSTS = ['gatefold.emma-7993.workers.dev'];
if (Platform.OS === 'web' && typeof window !== 'undefined' && isSupabaseConfigured) {
  const { hostname, pathname, search, hash } = window.location;
  if (OLD_HOSTS.includes(hostname)) {
    supabase.auth
      .getSession()
      .then(({ data }) => data.session?.refresh_token)
      .catch(() => undefined)
      .then((token) => {
        window.location.replace(`${SITE_URL}${pathname}${search}${token ? `#gf_handoff=${encodeURIComponent(token)}` : hash}`);
      });
  } else {
    const handoff = hash.match(/gf_handoff=([^&]+)/);
    if (handoff) {
      // The router may write the first URL back; keep scrubbing until it's gone.
      const scrub = () => {
        if (window.location.hash.includes('gf_handoff=')) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      };
      scrub();
      [0, 300, 1000, 2500].forEach((ms) => setTimeout(scrub, ms));
      supabase.auth.refreshSession({ refresh_token: decodeURIComponent(handoff[1]) }).catch(() => undefined).finally(scrub);
    }
  }
}
