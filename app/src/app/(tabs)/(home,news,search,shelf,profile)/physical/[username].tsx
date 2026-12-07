import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { useTranslation } from 'react-i18next';

import { PhysicalCollection } from '@/components/PhysicalCollection';
import { EmptyState, Screen } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { colors, space, type } from '@/theme';

// Someone's physical collection on its own page (opened from a shared link).
export default function PhysicalScreen() {
  const { t } = useTranslation();
  const { username } = useLocalSearchParams<{ username: string }>();
  const [owner, setOwner] = useState<{ id: string; username: string; shelf_public: boolean } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    supabase
      .from('profiles')
      .select('id, username, shelf_public')
      .eq('username', String(username).toLowerCase())
      .maybeSingle()
      .then(({ data }) => (data ? setOwner(data as { id: string; username: string; shelf_public: boolean }) : setMissing(true)));
  }, [username]);

  if (missing) return <Screen><EmptyState title={t('profile.notFound')} /></Screen>;
  if (!owner) return <Screen><ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} /></Screen>;
  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: '' }} />
      <Text style={[type.display, { fontSize: 28 }]}>{t('physical.of', { username: owner.username })}</Text>
      <PhysicalCollection ownerId={owner.id} username={owner.username} shelfPublic={owner.shelf_public} />
    </Screen>
  );
}
