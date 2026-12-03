import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { areaFor } from '@/components/FeedbackFab';
import { Button, Field, Screen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

const AREAS = ['home', 'search', 'album', 'add', 'shelf', 'profile', 'other'] as const;

// Beta testers write what they think; the team reads it (beta_feedback).
export default function Feedback() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [area, setArea] = useState<(typeof AREAS)[number] | null>(from ? areaFor(from) : null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!session || !message.trim()) return;
    setSending(true);
    setError(null);
    const { error: e } = await supabase.from('beta_feedback').insert({
      user_id: session.user.id,
      area,
      screen: from ? String(from).slice(0, 300) : null,
      message: message.trim(),
      app_version: Constants.expoConfig?.version ?? null,
      platform: Platform.OS,
    });
    setSending(false);
    if (e) return setError(friendlyError(e));
    setSent(true);
    setMessage('');
    setArea(null);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: t('feedback.title') }} />
      <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
        {sent ? (
          <View style={styles.sent}>
            <Ionicons name="checkmark-circle" size={40} color={colors.success} />
            <Text style={type.title}>{t('feedback.sent')}</Text>
            <Button variant="secondary" label={t('feedback.another')} onPress={() => setSent(false)} />
          </View>
        ) : (
          <>
            <Text style={type.body}>{t('feedback.intro')}</Text>
            <Text style={type.label}>{t('feedback.area')}</Text>
            <View style={styles.chips}>
              {AREAS.map((a) => (
                <Pressable
                  key={a}
                  testID={`fb-area-${a}`}
                  onPress={() => setArea(area === a ? null : a)}
                  style={[styles.chip, area === a && styles.chipOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: area === a }}
                >
                  <Text style={[styles.chipText, area === a && { color: colors.accentText }]}>{t(`feedback.areas.${a}`)}</Text>
                </Pressable>
              ))}
            </View>
            <Field testID="fb-message" value={message} onChangeText={setMessage} placeholder={t('feedback.placeholder')} multiline maxLength={4000} style={{ minHeight: 160 }} />
            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
            <Button testID="fb-send" label={t('feedback.send')} onPress={send} loading={sending} disabled={!message.trim()} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  sent: { alignItems: 'center', gap: space.lg, paddingVertical: space.xxl },
});
