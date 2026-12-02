import '@/i18n';

import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { Gatefold } from '@/components/Gatefold';
import { Button } from '@/components/ui';
import { colors, space, type } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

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
  const profileLoading = signedIn && !profile && !profileError;

  if (signedIn && profileError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.lg }}>
        <Gatefold size={56} />
        <Text style={[type.title, { textAlign: 'center' }]}>{t('errors.profileTitle')}</Text>
        <Text style={[type.small, { textAlign: 'center' }]}>{t('errors.profileBody')}</Text>
        <View style={{ alignSelf: 'stretch', gap: space.sm, maxWidth: 420, width: '100%', marginHorizontal: 'auto' }}>
          <Button label={t('errors.retry')} onPress={refreshProfile} />
          <Button variant="ghost" label={t('settings.signOut')} onPress={signOut} />
        </View>
      </View>
    );
  }

  if (!ready || profileLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Gatefold size={56} loop />
      </View>
    );
  }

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
        <Stack.Screen name="album/[id]" options={{ headerShown: true, title: '', headerBackTitle: '', headerShadowVisible: false }} />
        <Stack.Screen name="artist/[mbid]" options={{ headerShown: true, title: '', headerBackTitle: '', headerShadowVisible: false }} />
        <Stack.Screen name="add-to-collection" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="scan" options={{ headerShown: true, presentation: 'modal', headerBackTitle: '' }} />
        <Stack.Screen name="collection/[id]" options={{ headerShown: true, title: '', headerBackTitle: '', headerShadowVisible: false }} />
        <Stack.Screen name="top4" options={{ headerShown: true, headerBackTitle: '' }} />
        <Stack.Screen name="u/[username]" options={{ headerShown: true, title: '', headerBackTitle: '' }} />
        <Stack.Screen name="settings" options={{ headerShown: true, title: '', headerBackTitle: '' }} />
      </Stack.Protected>
    </Stack>
  );
}
