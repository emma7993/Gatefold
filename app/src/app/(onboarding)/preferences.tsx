import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { SideHeader } from '@/components/SideHeader';
import { Button, Choice, Screen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { PLATFORMS, type Platform } from '@/lib/types';
import { colors, space, type } from '@/theme';

export default function PreferencesStep() {
  const { t } = useTranslation();
  const { profile, refreshProfile } = useAuth();
  const [platform, setPlatform] = useState<Platform | null>(profile?.preferred_platform ?? null);
  const [isPrivate, setIsPrivate] = useState(profile?.is_private ?? false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function finish() {
    if (!profile) return;
    setSaving(true);
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ preferred_platform: platform, is_private: isPrivate })
      .eq('id', profile.id);
    if (updateError) {
      setError(friendlyError(updateError));
      setSaving(false);
      return;
    }
    setSaving(false);
    await refreshProfile();
    router.push('/taste'); // the music questionnaire comes next
  }

  return (
    <Screen scroll style={{ paddingTop: 72 }}>
      <SideHeader step={2} />
      <View style={{ gap: space.sm }}>
        <Text style={type.title}>{t('onboarding.platformTitle')}</Text>
        <Text style={type.small}>{t('onboarding.platformHint')}</Text>
      </View>
      <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
        {PLATFORMS.map((p) => (
          <Choice key={p} label={t(`platforms.${p}`)} selected={platform === p} onPress={() => setPlatform(p)} />
        ))}
      </View>

      <Text style={[type.title, { marginTop: space.lg }]}>{t('onboarding.privacyTitle')}</Text>
      <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
        <Choice label={t('onboarding.public')} hint={t('onboarding.publicHint')} selected={!isPrivate} onPress={() => setIsPrivate(false)} />
        <Choice label={t('onboarding.private')} hint={t('onboarding.privateHint')} selected={isPrivate} onPress={() => setIsPrivate(true)} />
      </View>

      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
      <Button label={t('onboarding.finish')} onPress={finish} loading={saving} disabled={!platform} />
    </Screen>
  );
}
