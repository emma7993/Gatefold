import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Cover } from '@/components/Cover';
import { Gatefold } from '@/components/Gatefold';
import { Screen } from '@/components/ui';
import { albumKey, openAlbum } from '@/lib/albums';
import { supabase } from '@/lib/supabase';
import type { SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type Section = { key: 'artists_new' | 'related' | 'for_you' | 'genre' | 'charts' | 'recent'; label?: string; albums: SearchResult[] };
type Feed = { has_taste: boolean; sections: Section[] };

// Inicio: records picked from the person's questionnaire (home-feed).
export default function Home() {
  const { t } = useTranslation();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke<Feed>('home-feed', { method: 'POST', body: {} });
    if (error || !data || !Array.isArray(data.sections)) setFailed(true);
    else {
      setFailed(false);
      setFeed({ has_taste: Boolean(data.has_taste), sections: data.sections.filter((s) => Array.isArray(s?.albums) && s.albums.length) });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function open(a: SearchResult) {
    setOpening(albumKey(a));
    await openAlbum(a);
    setOpening(null);
  }

  return (
    <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2, paddingHorizontal: 0 }}>
      <View style={styles.header}>
        <Gatefold size={22} />
        <Text style={[type.title, { fontSize: 26 }]}>Gatefold</Text>
      </View>

      {feed && !feed.has_taste ? (
        <Pressable testID="taste-cta" onPress={() => router.push('/taste-edit')} style={styles.cta} accessibilityRole="button">
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[type.title, { fontSize: 19 }]}>{t('taste.homeCta')}</Text>
            <Text style={type.small}>{t('taste.homeCtaHint')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={colors.accent} />
        </Pressable>
      ) : null}

      {!feed && !failed ? <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} /> : null}
      {failed ? <Text style={[type.small, { paddingHorizontal: space.lg }]}>{t('errors.network')}</Text> : null}

      {feed?.sections.map((s, i) => (
        <View key={`${s.key}-${i}`} style={{ gap: space.md }}>
          <Text style={styles.rowTitle}>{t(`home.${s.key}`, { label: s.label })}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingHorizontal: space.lg }}>
            {s.albums.map((a) => (
              <Pressable key={albumKey(a)} onPress={() => open(a)} style={styles.card} accessibilityRole="button" accessibilityLabel={`${a.title} — ${a.artist_credit}`}>
                <View>
                  <Cover uri={a.cover_thumb_url ?? a.cover_url} size={140} />
                  {opening === albumKey(a) ? (
                    <View style={[StyleSheet.absoluteFill, styles.loading]}>
                      <ActivityIndicator color={colors.accent} />
                    </View>
                  ) : null}
                </View>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {a.title}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {a.artist_credit}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: space.lg,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.inner,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  rowTitle: { color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3, paddingHorizontal: space.lg },
  card: { width: 140, gap: 4 },
  cardTitle: { color: colors.text, fontSize: 14, fontWeight: '600', marginTop: 4 },
  loading: { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
});
