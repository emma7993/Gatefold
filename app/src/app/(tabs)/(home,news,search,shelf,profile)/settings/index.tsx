import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform as RNPlatform, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { linkGoogle } from '@/auth/signIn';
import { BlockedList } from '@/components/BlockedList';
import { Button, Choice, Field, Screen, Section, ToggleRow } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { PLATFORMS, type Platform } from '@/lib/types';
import { colors, space, type } from '@/theme';

export default function Settings() {
  const { t } = useTranslation();
  const { profile, refreshProfile, signOut, session } = useAuth();
  const isGuest = Boolean(session?.user.is_anonymous);
  const [linkError, setLinkError] = useState<string | null>(null);

  async function connectGoogle() {
    setLinkError(null);
    try {
      await linkGoogle();
    } catch (e) {
      const msg = (e as { message?: string }).message ?? '';
      setLinkError(/provider|not enabled|disabled|linking/i.test(msg) ? t('settings.googleNotReady') : friendlyError(e));
    }
  }

  function confirmSignOut() {
    if (!isGuest) return signOut();
    if (RNPlatform.OS === 'web') {
      // eslint-disable-next-line no-alert
      if (window.confirm(t('settings.guestSignOutConfirm'))) signOut();
      return;
    }
    Alert.alert(t('settings.signOut'), t('settings.guestSignOutConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.signOut'), style: 'destructive', onPress: signOut },
    ]);
  }
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [location, setLocation] = useState(profile?.location ?? '');
  const [isPrivate, setIsPrivate] = useState(profile?.is_private ?? false);
  const [shelfPublic, setShelfPublic] = useState(profile?.shelf_public ?? true);
  const [platform, setPlatform] = useState<Platform | null>(profile?.preferred_platform ?? null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  if (!profile) return null;

  async function save() {
    setSaving(true);
    setStatus(null);
    const { error } = await supabase
      .from('profiles')
      .update({
        display_name: displayName.trim() || null,
        bio: bio.trim() || null,
        location: location.trim() || null,
        is_private: isPrivate,
        shelf_public: shelfPublic,
        preferred_platform: platform,
      })
      .eq('id', profile!.id);
    setSaving(false);
    if (error) {
      setStatus(friendlyError(error));
      return;
    }
    setStatus(t('settings.saved'));
    await refreshProfile();
  }

  async function deleteAccount() {
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    if (error) {
      Alert.alert(friendlyError(error));
      return;
    }
    await signOut();
  }

  function confirmDelete() {
    if (RNPlatform.OS === 'web') {
      // eslint-disable-next-line no-alert
      if (window.confirm(`${t('settings.deleteConfirmTitle')}\n\n${t('settings.deleteConfirmBody')}`)) deleteAccount();
      return;
    }
    Alert.alert(t('settings.deleteConfirmTitle'), t('settings.deleteConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.deleteConfirm'), style: 'destructive', onPress: deleteAccount },
    ]);
  }

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.title') }} />

      <Section title={t('settings.profileSection')}>
        <Field label={t('settings.displayName')} value={displayName} onChangeText={setDisplayName} maxLength={50} />
        <Field label={t('settings.bio')} value={bio} onChangeText={setBio} maxLength={300} multiline />
        <Field label={t('settings.location')} value={location} onChangeText={setLocation} maxLength={60} />
      </Section>

      <Section title={t('settings.privacySection')}>
        <ToggleRow label={t('settings.privateAccount')} hint={t('settings.privateAccountHint')} value={isPrivate} onValueChange={setIsPrivate} />
        <ToggleRow label={t('settings.shelfPublic')} hint={t('settings.shelfPublicHint')} value={shelfPublic} onValueChange={setShelfPublic} />
        <BlockedList />
      </Section>

      <Section title={t('settings.platform')}>
        {PLATFORMS.map((p) => (
          <Choice key={p} label={t(`platforms.${p}`)} selected={platform === p} onPress={() => setPlatform(p)} />
        ))}
      </Section>

      <View style={{ gap: space.sm }}>
        <Button label={t('common.save')} onPress={save} loading={saving} />
        {status ? <Text style={[type.small, { textAlign: 'center' }]}>{status}</Text> : null}
      </View>

      <Button variant="secondary" label={t('taste.edit')} onPress={() => router.push('/taste-edit')} />
      <Button testID="open-spotify-import" variant="secondary" label={t('spotify.open')} onPress={() => router.push('/spotify-import')} />
      <Button variant="secondary" label={t('feedback.title')} onPress={() => router.push('/feedback')} />
      {profile?.role === 'staff' || profile?.role === 'curator' ? (
        <Button testID="open-stats" variant="secondary" label={t('stats.open')} onPress={() => router.push('/stats')} />
      ) : null}

      <Section title={t('settings.account')}>
        {isGuest ? (
          <View style={{ gap: space.sm }}>
            <Text style={type.body}>{t('settings.guestTitle')}</Text>
            <Text style={type.small}>{t('settings.guestBody')}</Text>
            {RNPlatform.OS === 'web' ? <Button testID="link-google" label={t('settings.linkGoogle')} onPress={connectGoogle} /> : null}
            {linkError ? <Text style={[type.small, { color: colors.star }]}>{linkError}</Text> : null}
          </View>
        ) : null}
        <Button testID="sign-out" variant="secondary" label={t('settings.signOut')} onPress={confirmSignOut} />
        <Button variant="danger" label={t('settings.deleteAccount')} onPress={confirmDelete} />
      </Section>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.lg }}>
        <Text style={[type.small, { color: colors.accent }]} onPress={() => router.push('/legal/privacy')} accessibilityRole="link">{t('legal.privacy')}</Text>
        <Text style={[type.small, { color: colors.accent }]} onPress={() => router.push('/legal/terms')} accessibilityRole="link">{t('legal.terms')}</Text>
      </View>
      <Text style={[type.small, { color: colors.textFaint, textAlign: 'center' }]}>@{profile.username} · Gatefold 0.1.0</Text>
    </Screen>
  );
}
