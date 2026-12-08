import '@/i18n';

import { DarkTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { Gatefold } from '@/components/Gatefold';
import { Button } from '@/components/ui';
import { installAnalytics, trackScreen } from '@/lib/analytics';
import { installErrorReporting } from '@/lib/errorReporting';
import { colors, space, type } from '@/theme';

// A crashed screen shows a friendly page (retry / report) instead of going blank.
export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

SplashScreen.preventAutoHideAsync().catch(() => {});
installErrorReporting();
installAnalytics();

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.accent,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    border: colors.border,
    notification: colors.accent,
  },
};

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ThemeProvider value={navTheme}>
          <StatusBar style="light" />
          <RootStack />
        </ThemeProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function RootStack() {
  const { t } = useTranslation();
  const { ready, session, profile, profileError, refreshProfile, signOut } = useAuth();

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  const signedIn = Boolean(session);
  const pathname = usePathname();
  useEffect(() => {
    if (signedIn && profile?.onboarded_at) trackScreen(pathname);
  }, [signedIn, profile?.onboarded_at, pathname]);
  const profileLoading = signedIn && !profile && !profileError;

  if (signedIn && profileError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.lg }}>
        <Gatefold size={120} />
        <Text style={[type.title, { textAlign: 'center' }]}>{t('errors.profileTitle')}</Text>
        <Text style={[type.small, { textAlign: 'center' }]}>{t('errors.profileBody')}</Text>
        <View style={{ alignSelf: 'stretch', gap: space.sm, maxWidth: 420, width: '100%', marginHorizontal: 'auto' }}>
          <Button label={t('errors.retry')} onPress={refreshProfile} />
          <Button variant="ghost" label={t('settings.signOut')} onPress={signOut} />
        </View>
      </View>
    );
  }

  if (!ready || profileLoading) return <Loading signOut={signedIn ? signOut : undefined} />;

  const onboarded = Boolean(profile?.username && profile?.onboarded_at);

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>

      <Stack.Protected guard={signedIn && !onboarded}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>

      <Stack.Protected guard={signedIn && onboarded}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="add-to-collection" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="scan" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="collection-edit" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="share-card" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="feedback" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="stats" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="write-review" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="post-edit" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="taste-edit" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="spotify-import" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
      </Stack.Protected>

      {/* Public in every state (welcome screen links here). */}
      <Stack.Screen name="legal/[doc]" options={{ headerShown: true, title: '', headerBackTitle: '' }} />
    </Stack>
  );
}

// If loading drags on (bad signal, a stuck request), offer a way out instead of
// an endless spinning logo.
function Loading({ signOut }: { signOut?: () => Promise<void> }) {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.lg }}>
      <Gatefold size={120} loop />
      {slow ? (
        <View style={{ alignSelf: 'stretch', gap: space.sm, maxWidth: 420, width: '100%', marginHorizontal: 'auto' }}>
          <Text style={[type.small, { textAlign: 'center' }]}>{t('errors.slowLoad')}</Text>
          {Platform.OS === 'web' ? (
            <Button label={t('errors.reload')} onPress={() => window.location.reload()} testID="slow-reload" />
          ) : null}
          {signOut ? <Button variant="ghost" label={t('settings.signOut')} onPress={signOut} /> : null}
        </View>
      ) : null}
    </View>
  );
}
