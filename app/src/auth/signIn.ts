import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

// Guest accounts are for testing only: never offered on the public website,
// even if the build variable is left on.
const PUBLIC_HOSTS = ['gatefoldapp.app', 'www.gatefoldapp.app', 'gatefold.emma-7993.workers.dev'];
export const isGuestEnabled =
  process.env.EXPO_PUBLIC_ENABLE_GUEST === '1' &&
  !(Platform.OS === 'web' && typeof window !== 'undefined' && PUBLIC_HOSTS.includes(window.location.hostname));

// Test builds only: a throwaway account with no email (Supabase anonymous sign-in).
export async function signInAsGuest() {
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
}

// 1) Email: one-time 6-digit code (no passwords, no deep-link redirects).
export async function sendEmailCode(email: string) {
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      shouldCreateUser: true,
      // Free-tier Supabase emails contain a link (not a code); on web it returns here.
      ...(Platform.OS === 'web' && typeof window !== 'undefined' ? { emailRedirectTo: window.location.origin } : {}),
    },
  });
  if (error) throw error;
}

export async function verifyEmailCode(email: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: token.trim(),
    type: 'email',
  });
  if (error) throw error;
}

// 2) Sign in with Apple (iOS native). Apple only returns the name the first
//    time, so we pass it along as user metadata.
export async function isAppleAvailable() {
  return Platform.OS === 'ios' && (await AppleAuthentication.isAvailableAsync());
}

export async function signInWithApple() {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);

  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
    nonce: hashedNonce,
  });
  if (!credential.identityToken) throw new Error('Apple did not return an identity token');

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce: rawNonce,
  });
  if (error) throw error;

  const fullName = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
  if (fullName) {
    await supabase.auth.updateUser({ data: { full_name: fullName } });
  }
  return fullName || null;
}

// 3) Google (native, iOS + Android). Requires a development build and the
//    client ids in .env.local; hidden otherwise.
export const isGoogleConfigured =
  (Boolean(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID) && Platform.OS !== 'web') ||
  (Platform.OS === 'web' && process.env.EXPO_PUBLIC_ENABLE_GOOGLE_WEB === '1');

/** Web: Google through Supabase's OAuth redirect (no native module). */
async function signInWithGoogleWeb() {
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
  if (error) throw error;
  return true;
}

/**
 * Turn a guest account into a Google account without losing anything
 * (Supabase identity linking). Web only for now.
 */
export async function linkGoogle() {
  const { error } = await supabase.auth.linkIdentity({ provider: 'google', options: { redirectTo: `${window.location.origin}/settings` } });
  if (error) throw error;
}

export async function signInWithGoogle() {
  if (Platform.OS === 'web') return signInWithGoogleWeb();
  // Imported lazily so Expo Go / web never load the native module.
  const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin');
  GoogleSignin.configure({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  });
  await GoogleSignin.hasPlayServices();
  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) return false; // user cancelled
  const idToken = response.data.idToken;
  if (!idToken) throw new Error('Google did not return an id token');

  const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken });
  if (error) throw error;
  return true;
}
