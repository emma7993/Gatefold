import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui';
import i18n from '@/i18n';
import { reportError } from '@/lib/errorReporting';
import { supabase } from '@/lib/supabase';
import { colors, space, type } from '@/theme';

/**
 * Shown by Expo Router's ErrorBoundary when a screen crashes: instead of a
 * blank page, testers can retry, go home or send the error to the team
 * (beta_feedback) with one tap.
 */
export function ErrorScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const t = i18n.t.bind(i18n);
  const [sent, setSent] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  // The team hears about every crash automatically; the button adds a note from the person.
  useEffect(() => reportError(error), [error]);

  async function report() {
    setSent('sending');
    const { data } = await supabase.auth.getUser();
    if (!data.user) return setSent('failed');
    const screen = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.pathname : null;
    const message = `[Error automático] ${error.name}: ${error.message}\n\n${(error.stack ?? '').split('\n').slice(0, 12).join('\n')}`.slice(0, 4000);
    const { error: e } = await supabase.from('beta_feedback').insert({
      user_id: data.user.id,
      area: 'other',
      screen,
      message,
      app_version: Constants.expoConfig?.version ?? null,
      platform: Platform.OS,
    });
    setSent(e ? 'failed' : 'sent');
  }

  return (
    <SafeAreaView style={styles.wrap}>
      <View style={styles.box}>
        <Ionicons name="disc-outline" size={44} color={colors.accent} />
        <Text style={[type.title, { textAlign: 'center' }]}>{t('crash.title')}</Text>
        <Text style={[type.small, { textAlign: 'center' }]}>{t('crash.body')}</Text>
        {sent === 'sent' ? (
          <Text style={[type.small, { color: colors.success, textAlign: 'center' }]}>{t('crash.sent')}</Text>
        ) : (
          <Button testID="crash-report" label={t('crash.report')} onPress={report} loading={sent === 'sending'} />
        )}
        {sent === 'failed' ? <Text style={[type.small, { color: colors.danger, textAlign: 'center' }]}>{t('crash.failed')}</Text> : null}
        <Button testID="crash-retry" variant="secondary" label={t('crash.retry')} onPress={retry} />
        <Button variant="ghost" label={t('crash.home')} onPress={() => router.replace('/')} />
        <Text style={styles.detail} numberOfLines={3}>{error.message}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center' },
  box: { gap: space.md, padding: space.xl, maxWidth: 420, width: '100%', alignSelf: 'center' },
  detail: { color: colors.textFaint, fontSize: 11, textAlign: 'center', fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
});
