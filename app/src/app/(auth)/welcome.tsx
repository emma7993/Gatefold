import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { isAppleAvailable, isGoogleConfigured, isGuestEnabled, signInAsGuest, signInWithApple, signInWithGoogle } from '@/auth/signIn';
import { Button, Screen } from '@/components/ui';
import { Gatefold } from '@/components/Gatefold';
import { GIS_READY, GoogleWebButton } from '@/components/GoogleWebButton';
import { friendlyError } from '@/lib/errors';
import { isSupabaseConfigured } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

export default function Welcome() {
  const { t, i18n } = useTranslation();
  // Web: Google's own button; the classic redirect stays as a fallback.
  const [gisFailed, setGisFailed] = useState(false);
  const onGisError = useCallback((e: unknown) => {
    const msg = (e as { message?: string })?.message ?? '';
    if (msg === 'gis') setGisFailed(true);
    else Alert.alert(friendlyError(e));
  }, []);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [busy, setBusy] = useState<'google' | 'guest' | null>(null);

  useEffect(() => {
    isAppleAvailable().then(setAppleAvailable).catch(() => setAppleAvailable(false));
  }, []);

  async function onApple() {
    try {
      await signInWithApple();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'ERR_REQUEST_CANCELED') Alert.alert(friendlyError(e));
    }
  }

  async function onGoogle() {
    setBusy('google');
    try {
      await signInWithGoogle();
    } catch (e) {
      Alert.alert(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function onGuest() {
    setBusy('guest');
    try {
      await signInAsGuest();
    } catch (e) {
      Alert.alert(friendlyError(e));
      setBusy(null);
    }
  }

  return (
    <Screen style={styles.container}>
      <View style={styles.hero}>
        <Gatefold size={136} autoOpen delay={350} />
        <Text style={[type.display, styles.wordmark]}>Gatefold</Text>
        <Text style={[type.body, styles.tagline]}>{t('auth.tagline')}</Text>
      </View>

      <View style={styles.actions}>
        {!isSupabaseConfigured ? <Text style={styles.warning}>{t('auth.notConfigured')}</Text> : null}

        {appleAvailable ? (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
            cornerRadius={radius.pill}
            style={styles.appleButton}
            onPress={onApple}
          />
        ) : null}

        {isGoogleConfigured && Platform.OS === 'web' && GIS_READY && !gisFailed ? (
          <>
            <GoogleWebButton onError={onGisError} locale={i18n.language} />
            <Text style={[type.small, styles.fallback]} onPress={onGoogle} accessibilityRole="link" testID="google-fallback">
              {t('auth.googleFallback')}
            </Text>
          </>
        ) : isGoogleConfigured ? (
          <Button
            variant="secondary"
            label={t('auth.withGoogle')}
            loading={busy === 'google'}
            onPress={onGoogle}
            icon={<Ionicons name="logo-google" size={18} color={colors.text} />}
          />
        ) : null}

        <Button
          testID="continue-email"
          variant={appleAvailable || isGoogleConfigured ? 'secondary' : 'primary'}
          label={t('auth.withEmail')}
          onPress={() => router.push('/email')}
          icon={<Ionicons name="mail-outline" size={18} color={appleAvailable || isGoogleConfigured ? colors.text : colors.accentText} />}
        />

        {isGuestEnabled ? (
          <Button testID="continue-guest" variant="ghost" label={t('auth.guest')} loading={busy === 'guest'} onPress={onGuest} />
        ) : null}

        <Text style={[type.small, styles.legal]}>
          {t('auth.legalPrefix')}{' '}
          <Text style={styles.link} onPress={() => router.push('/legal/terms')} accessibilityRole="link">
            {t('legal.terms')}
          </Text>{' '}
          {t('auth.legalAnd')}{' '}
          <Text style={styles.link} onPress={() => router.push('/legal/privacy')} accessibilityRole="link">
            {t('legal.privacy')}
          </Text>
          .
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { justifyContent: 'space-between' },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  wordmark: { fontSize: 44, marginTop: space.md },
  tagline: { color: colors.textMuted, textAlign: 'center', maxWidth: 280 },
  actions: { gap: space.md, paddingBottom: space.lg, width: '100%', maxWidth: 420, alignSelf: 'center' },
  appleButton: { height: 52, width: '100%' },
  legal: { textAlign: 'center', marginTop: space.xs },
  fallback: { textAlign: 'center', color: colors.textFaint, marginTop: -space.xs },
  link: { color: colors.accent, textDecorationLine: 'underline' },
  warning: { color: colors.star, textAlign: 'center', fontSize: 13 },
});
