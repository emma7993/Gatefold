import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { SideHeader } from '@/components/SideHeader';
import { Button, Field, Screen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, space, type } from '@/theme';

const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

type Availability = 'idle' | 'checking' | 'available' | 'unavailable';

export default function UsernameStep() {
  const { t } = useTranslation();
  const { profile, refreshProfile, signOut } = useAuth();
  const [username, setUsername] = useState(profile?.username ?? '');
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [availability, setAvailability] = useState<Availability>('idle');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Debounced availability check.
  useEffect(() => {
    if (!USERNAME_RE.test(username)) {
      setAvailability('idle');
      return;
    }
    if (username === profile?.username) {
      setAvailability('available');
      return;
    }
    setAvailability('checking');
    const handle = setTimeout(async () => {
      const { data, error: rpcError } = await supabase.rpc('is_username_available', { name: username });
      if (rpcError) setAvailability('idle');
      else setAvailability(data ? 'available' : 'unavailable');
    }, 350);
    return () => clearTimeout(handle);
  }, [username, profile?.username]);

  async function save() {
    if (!profile) return;
    setSaving(true);
    setError(null);
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ username, display_name: displayName.trim() || null })
      .eq('id', profile.id);
    setSaving(false);
    if (updateError) {
      setError(friendlyError(updateError));
      return;
    }
    await refreshProfile();
    router.push('/preferences');
  }

  const statusText =
    availability === 'available' ? `✓ ${t('onboarding.available')}` : availability === 'unavailable' ? t('onboarding.unavailable') : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll style={{ paddingTop: 72 }}>
        <SideHeader step={1} />
        <View style={{ gap: space.sm }}>
          <Text style={type.title}>{t('onboarding.usernameTitle')}</Text>
          <Text style={type.small}>{t('onboarding.usernameHint', { name: username || t('onboarding.usernamePlaceholder') })}</Text>
        </View>

        <Field
          testID="username-input"
          value={username}
          onChangeText={(v) => setUsername(v.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20))}
          placeholder={t('onboarding.usernamePlaceholder')}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          autoFocus
          hint={t('onboarding.usernameRules')}
          error={error}
        />
        {statusText ? (
          <Text style={[type.small, { color: availability === 'available' ? colors.success : colors.danger }]}>{statusText}</Text>
        ) : null}

        <Field
          label={t('onboarding.displayName')}
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={50}
          autoComplete="name"
        />

        <Button label={t('common.continue')} onPress={save} loading={saving} disabled={availability !== 'available'} />
        {/* A way back to the welcome screen (another account, Google, email). */}
        <Button testID="onboarding-other-account" variant="ghost" label={t('onboarding.otherAccount')} onPress={signOut} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
