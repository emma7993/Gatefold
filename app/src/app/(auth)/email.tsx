import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { sendEmailCode } from '@/auth/signIn';
import { Button, Field, Screen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { space, type } from '@/theme';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function EmailStep() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    if (!EMAIL_RE.test(email.trim())) {
      setError(t('errors.invalidEmail'));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await sendEmailCode(email);
      router.push({ pathname: '/verify', params: { email: email.trim().toLowerCase() } });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen style={{ paddingTop: 72 }}>
        <View style={{ gap: space.sm }}>
          <Text style={type.title}>{t('auth.emailTitle')}</Text>
          <Text style={type.small}>{t('auth.emailHint')}</Text>
        </View>
        <Field
          testID="email-input"
          value={email}
          onChangeText={setEmail}
          placeholder={t('auth.emailPlaceholder')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          autoFocus
          returnKeyType="send"
          onSubmitEditing={submit}
          error={error}
        />
        <Button label={t('auth.sendCode')} onPress={submit} loading={loading} disabled={!email.trim()} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
