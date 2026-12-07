import * as Crypto from 'expo-crypto';
import { createElement, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { supabase } from '@/lib/supabase';

// Google's own "Sign in with Google" button (Google Identity Services), web only.
// Unlike the OAuth redirect through Supabase, Google's window then says
// "Ir a gatefoldapp.app" instead of the Supabase project address.
// The client id is public. Google Cloud must list https://gatefoldapp.app as an
// "Authorized JavaScript origin" of this client.
export const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '984423935248-kts4rnih1vghb2ainh9v77vt4rh0v3ao.apps.googleusercontent.com';

// Flip to true once https://gatefoldapp.app is listed as an Authorized JavaScript
// origin of the client in Google Cloud (until then Google answers 403 and the
// welcome screen keeps the classic redirect button).
const GIS_DEFAULT = false;
// Test it on a phone first: open /welcome?gis=1 (remembered for that tab; ?gis=0 turns it off).
function gisReady() {
  if (typeof window === 'undefined') return GIS_DEFAULT;
  try {
    const q = new URLSearchParams(window.location.search).get('gis');
    if (q === '1' || q === '0') window.sessionStorage.setItem('gf_gis', q);
    const saved = window.sessionStorage.getItem('gf_gis');
    return saved ? saved === '1' : GIS_DEFAULT;
  } catch {
    return GIS_DEFAULT;
  }
}
export const GIS_READY = gisReady();

type Gis = {
  accounts: {
    id: {
      initialize: (o: Record<string, unknown>) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
};

let loading: Promise<Gis> | null = null;
function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (w.google ? resolve(w.google) : reject(new Error('gis')));
    s.onerror = () => {
      loading = null;
      reject(new Error('gis'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Renders Google's button. Calls onError (e.g. to show the classic redirect
 * button instead) if Google's script can't load.
 */
export function GoogleWebButton({ onError, onStart, locale = 'es' }: { onError: (e: unknown) => void; onStart?: () => void; locale?: string }) {
  const host = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'web' || !width) return;
    let cancelled = false;
    (async () => {
      try {
        const gis = await loadGis();
        const rawNonce = Crypto.randomUUID();
        const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
        if (cancelled || !host.current) return;
        gis.accounts.id.initialize({
          client_id: GOOGLE_WEB_CLIENT_ID,
          nonce: hashedNonce,
          ux_mode: 'popup',
          use_fedcm_for_button: true,
          callback: async ({ credential }: { credential: string }) => {
            onStart?.();
            const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: credential, nonce: rawNonce });
            if (error) onError(error);
          },
        });
        gis.accounts.id.renderButton(host.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          logo_alignment: 'center',
          width: Math.min(400, Math.round(width)),
          locale,
        });
      } catch (e) {
        if (!cancelled) onError(e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [width, locale, onError, onStart]);

  if (Platform.OS !== 'web') return null;
  return (
    <View testID="google-web-button" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: 44, alignItems: 'center' }}>
      {createElement('div', { ref: host, style: { display: 'flex', justifyContent: 'center', width: '100%', colorScheme: 'light' } })}
    </View>
  );
}
