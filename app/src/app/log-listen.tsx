import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { AlbumPicker } from '@/components/AlbumPicker';
import { Cover } from '@/components/Cover';
import { StarsInput } from '@/components/Stars';
import { Button, Field, Screen, ToggleRow } from '@/components/ui';
import { ensureAlbumId, localDate } from '@/lib/albums';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Album, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

const VIA = ['streaming', 'vinyl', 'cd', 'cassette', 'other'] as const;
type Via = (typeof VIA)[number];
type DateChoice = 'today' | 'yesterday' | 'other';

export default function LogListen() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const params = useLocalSearchParams<{ albumId?: string }>();

  const [album, setAlbum] = useState<Album | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [dateChoice, setDateChoice] = useState<DateChoice>('today');
  const [customDate, setCustomDate] = useState('');
  const [relisten, setRelisten] = useState(false);
  const [timesBefore, setTimesBefore] = useState(0);
  const [via, setVia] = useState<Via | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [review, setReview] = useState('');
  const [tags, setTags] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Preselected album (from an album page).
  useEffect(() => {
    if (!params.albumId) return;
    supabase
      .from('albums')
      .select('id, mbid, title, artist_credit, release_date, cover_url, cover_thumb_url')
      .eq('id', params.albumId)
      .maybeSingle<Album>()
      .then(({ data }) => data && setAlbum(data));
  }, [params.albumId]);

  // Prefill from my history with this album: current rating, relisten.
  useEffect(() => {
    if (!album || !me) return;
    (async () => {
      const [{ count }, { data: r }] = await Promise.all([
        supabase.from('listens').select('id', { count: 'exact', head: true }).eq('user_id', me).eq('album_id', album.id),
        supabase.from('ratings').select('value').eq('user_id', me).eq('album_id', album.id).maybeSingle<{ value: number }>(),
      ]);
      setTimesBefore(count ?? 0);
      setRelisten((count ?? 0) > 0);
      if (r?.value) setRating(r.value);
    })();
  }, [album, me]);

  async function pick(r: SearchResult) {
    setImporting(r.mbid);
    setError(null);
    const id = await ensureAlbumId(r);
    setImporting(null);
    if (!id) {
      setError(t('search.importError'));
      return;
    }
    setAlbum({ id, mbid: r.mbid, title: r.title, artist_credit: r.artist_credit, release_date: r.year ? `${r.year}-01-01` : null, cover_url: r.cover_thumb_url, cover_thumb_url: r.cover_thumb_url });
  }

  function listenedOn(): string | null {
    if (dateChoice === 'today') return localDate(0);
    if (dateChoice === 'yesterday') return localDate(-1);
    const d = customDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || d > localDate(0)) return null;
    return d;
  }

  async function save() {
    if (!album) return;
    const date = listenedOn();
    if (!date) {
      setError(t('log.invalidDate'));
      return;
    }
    setSaving(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc('log_listen', {
      p_album_id: album.id,
      p_listened_on: date,
      p_is_relisten: relisten,
      p_rating: rating,
      p_listened_via: via,
      p_tags: tags.split(',').map((s) => s.trim()).filter(Boolean),
      p_review: review.trim() || null,
    });
    setSaving(false);
    if (rpcError) {
      setError(friendlyError(rpcError));
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/album/[id]', params: { id: album.id } });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: t('log.title') }} />
      <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2 }}>
        {!album ? (
          <View style={{ gap: space.md }}>
            <Text style={type.title}>{t('log.pickAlbum')}</Text>
            <AlbumPicker placeholder={t('search.placeholder')} hint={t('log.pickHint')} onPick={pick} busyMbid={importing} autoFocus />
            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
          </View>
        ) : (
          <>
            <View style={styles.albumRow}>
              <Cover uri={album.cover_thumb_url ?? album.cover_url} size={72} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.title, { fontSize: 19 }]} numberOfLines={2}>
                  {album.title}
                </Text>
                <Text style={type.small}>{album.artist_credit}</Text>
                {timesBefore ? <Text style={[type.small, { color: colors.textFaint }]}>{t('log.timesListened', { count: timesBefore })}</Text> : null}
              </View>
              {!params.albumId ? (
                <Pressable onPress={() => setAlbum(null)} hitSlop={10} accessibilityRole="button">
                  <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('log.change')}</Text>
                </Pressable>
              ) : null}
            </View>

            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{t('log.rating')}</Text>
              <StarsInput value={rating} onChange={setRating} />
            </View>

            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{t('log.when')}</Text>
              <View style={styles.chips}>
                {(['today', 'yesterday', 'other'] as const).map((c) => (
                  <Chip key={c} label={t(c === 'other' ? 'log.otherDate' : `log.${c}`)} selected={dateChoice === c} onPress={() => setDateChoice(c)} />
                ))}
              </View>
              {dateChoice === 'other' ? (
                <Field value={customDate} onChangeText={setCustomDate} placeholder={t('log.datePlaceholder')} keyboardType="numbers-and-punctuation" maxLength={10} autoFocus />
              ) : null}
            </View>

            <ToggleRow label={t('log.relisten')} hint={t('log.relistenHint')} value={relisten} onValueChange={setRelisten} />

            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{t('log.how')}</Text>
              <View style={styles.chips}>
                {VIA.map((v) => (
                  <Chip key={v} label={t(`log.via.${v}`)} selected={via === v} onPress={() => setVia(via === v ? null : v)} />
                ))}
              </View>
            </View>

            <Field testID="review-input" label={t('log.review')} value={review} onChangeText={setReview} placeholder={t('log.reviewPlaceholder')} multiline maxLength={10000} />
            <Field label={t('log.tags')} value={tags} onChangeText={setTags} placeholder={t('log.tagsPlaceholder')} autoCapitalize="none" />

            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
            <Button testID="save-listen" label={t('log.save')} onPress={save} loading={saving} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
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
  chip: {
    minHeight: 40,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
});
