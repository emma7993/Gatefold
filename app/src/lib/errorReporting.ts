import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';

// Automatic error reports (in-house, free): every crash or unhandled error is
// sent to log_app_error(); the database groups repeats and emails the team the
// first time each one shows up. Signed-in people only.

const seen = new Set<string>(); // once per error per session
// Noise that isn't a bug in the app (bad signal, browser quirks, extensions).
const IGNORE = /ResizeObserver loop|Failed to fetch|NetworkError|Load failed|network request failed|AbortError|The operation was aborted|Script error\.|gis is not defined|accounts\.google\.com|gstatic\.com|chrome-extension:|moz-extension:|safari-extension:/i;

export function reportError(error: unknown, extra?: { screen?: string }) {
  try {
    const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error));
    const message = `${err.name}: ${err.message}`.slice(0, 500);
    const stack = (err.stack ?? '').split('\n').slice(0, 15).join('\n');
    if (IGNORE.test(message) || IGNORE.test(stack)) return;
    const key = `${message}|${stack.split('\n')[1] ?? ''}`;
    if (seen.has(key) || seen.size > 50) return;
    seen.add(key);
    const screen = extra?.screen ?? (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.pathname : null);
    const platform = Platform.OS === 'web' && typeof navigator !== 'undefined' ? `web · ${navigator.userAgent}`.slice(0, 100) : `${Platform.OS} ${Platform.Version}`;
    void supabase
      .rpc('log_app_error', { p_message: message, p_stack: stack, p_screen: screen, p_platform: platform, p_app_version: Constants.expoConfig?.version ?? null })
      .then(() => undefined, () => undefined);
  } catch {
    // Reporting must never cause another error.
  }
}

let installed = false;
export function installErrorReporting() {
  if (installed) return;
  installed = true;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.addEventListener('error', (e) => reportError(e.error ?? e.message));
    window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
    return;
  }
  const g = globalThis as unknown as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } };
  const previous = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((e, fatal) => {
    reportError(e);
    previous?.(e, fatal);
  });
}
