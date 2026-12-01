import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { sendEmailCode, verifyEmailCode } from '@/auth/signIn';
import { Button, Field, Screen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { colors, space, type } from '@/theme';

export default function VerifyStep() {
  const { t } = useTranslation();
  const { email = '' } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);

  async function submit(value = code) {
    if (value.length !== 6) return;
    setError(null);
    setLoading(true);
    try {
      // On success the auth listener updates the session and the root
      // layout moves the user to onboarding or the app.
      await verifyEmailCode(email, value);
    } catch {
      setError(t('errors.invalidCode'));
      setLoading(false);
    }
  }

  async function resend() {
    try {
      await sendEmailCode(email);
      setResent(true);
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen style={{ paddingTop: 72 }}>
        <View style={{ gap: space.sm }}>
          <Text style={type.title}>{t('auth.codeTitle')}</Text>
          <Text style={type.small}>{t('auth.codeHint', { email })}</Text>
        </View>
        <Field
          testID="code-input"
          value={code}
          onChangeText={(v) => {
            const digits = v.replace(/\D/g, '').slice(0, 6);
            setCode(digits);
            if (digits.length === 6) submit(digits);
          }}
          placeholder="000000"
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          style={{ fontSize: 28, letterSpacing: 10, textAlign: 'center', fontWeight: '700' }}
          error={error}
        />
        <Button label={t('auth.verify')} onPress={() => submit()} loading={loading} disabled={code.length !== 6} />
        <Button variant="ghost" label={resent ? '✓' : t('auth.resend')} onPress={resend} disabled={resent} />
        <Text style={[type.small, { color: colors.textFaint, textAlign: 'center' }]}>{email}</Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}
