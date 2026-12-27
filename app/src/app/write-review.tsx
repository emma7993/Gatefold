import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Cover } from '@/components/Cover';
import { DateField } from '@/components/DateField';
import { MentionSuggestions } from '@/components/Mentions';
import { StarsInput } from '@/components/Stars';
import { Button, Field, Screen } from '@/components/ui';
import { localDate } from '@/lib/albums';
import { track } from '@/lib/analytics';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Album } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type When = 'today' | 'yesterday' | 'other' | 'unknown';

/**
 * Review an album you've heard without adding it to a collection:
 * rating + review + (optionally) a dated entry in the diary.
 */
export default function WriteReview() {
  const { t } = useTranslation();
  const { albumId } = useLocalSearchParams<{ albumId: string }>();
  const [album, setAlbum] = useState<Album | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [prevRating, setPrevRating] = useState<number | null>(null);
  const [review, setReview] = useState('');
  const [prevReview, setPrevReview] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('today');
  const [customDate, setCustomDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!albumId) return;
    Promise.all([
      supabase.from('albums').select('id, mbid, title, artist_credit, release_date, cover_url, cover_thumb_url').eq('id', albumId).maybeSingle<Album>(),
      supabase.rpc('album_state', { p_album_id: albumId }),
    ]).then(([{ data: a }, { data: st }]) => {
      setAlbum(a ?? null);
      const s = st as { rating?: number | null; review?: { body: string } | null } | null;
      if (s && !Array.isArray(s)) {
        setRating(s.rating ?? null);
        setPrevRating(s.rating ?? null);
        setReview(s.review?.body ?? '');
        setPrevReview(s.review?.body ?? null);
        // Editing an existing review doesn't log another listen by default.
        if (s.review) setWhen('unknown');
      }
      setLoaded(true);
    });
  }, [albumId]);

  const editing = prevReview !== null;

  function listenedOn(): string | null | false {
    if (when === 'unknown') return null;
    if (when === 'today') return localDate(0);
    if (when === 'yesterday') return localDate(-1);
    return customDate || false;
  }

  async function publish() {
    if (!album) return;
    const body = review.trim();
    if (rating === null && !body && !editing) {
      setError(t('writeReview.empty'));
      return;
    }
    const date = listenedOn();
    if (date === false) {
      setError(t('log.invalidDate'));
      return;
    }
    setSaving(true);
    setError(null);
    const { error: e } = await supabase.rpc('save_album', {
      p_album_id: album.id,
      p_rating: rating,
      p_clear_rating: rating === null && prevRating !== null,
      p_review: body === (prevReview ?? '') ? null : body,
      // Heard it → it leaves "Escuchar después" if it was there.
      p_listen_later: false,
      p_log_listen: Boolean(date),
      p_listened_on: date || null,
    });
    setSaving(false);
    if (e) {
      setError(friendlyError(e));
      return;
    }
    track('review_posted', { editing, rated: rating !== null, with_text: Boolean(body), dated: Boolean(date) });
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/album/[id]', params: { id: album.id } });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: t('writeReview.title') }} />
      <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2 }}>
        {!loaded ? (
          <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
        ) : !album ? (
          <Text style={type.body}>{t('errors.generic')}</Text>
        ) : (
          <>
            <View style={styles.albumRow}>
              <Cover uri={album.cover_thumb_url ?? album.cover_url} size={72} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.title, { fontSize: 19 }]} numberOfLines={2}>
                  {album.title}
                </Text>
                <Text style={type.small}>{album.artist_credit}</Text>
              </View>
            </View>
            <Text style={type.small}>{t('writeReview.hint')}</Text>

            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{t('log.rating')}</Text>
              <StarsInput value={rating} onChange={setRating} />
            </View>

            <View style={{ gap: space.sm }}>
              <Field testID="write-review-input" label={t('log.review')} value={review} onChangeText={setReview} placeholder={t('log.reviewPlaceholder')} multiline maxLength={10000} style={{ minHeight: 160 }} />
              <MentionSuggestions text={review} onPick={setReview} />
            </View>

            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{t('writeReview.when')}</Text>
              <View style={styles.chips}>
                {(['today', 'yesterday', 'other', 'unknown'] as const).map((c) => (
                  <Chip
                    key={c}
                    testID={`when-${c}`}
                    label={c === 'unknown' ? t('writeReview.dontRemember') : t(c === 'other' ? 'log.otherDate' : `log.${c}`)}
                    selected={when === c}
                    onPress={() => setWhen(c)}
                  />
                ))}
              </View>
              {when === 'other' ? <DateField testID="review-date" value={customDate} onChange={setCustomDate} /> : null}
            </View>

            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
            <Button testID="publish-review" label={editing ? t('writeReview.update') : t('writeReview.publish')} onPress={publish} loading={saving} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Chip({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={[styles.chip, selected && { backgroundColor: colors.accent, borderColor: colors.accent }]}
    >
      <Text style={[styles.chipText, selected && { color: colors.accentText }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  albumRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: 40, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
});
