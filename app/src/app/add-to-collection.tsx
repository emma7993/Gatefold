import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AlbumPicker } from '@/components/AlbumPicker';
import { Cover } from '@/components/Cover';
import { DateField } from '@/components/DateField';
import { MentionSuggestions } from '@/components/Mentions';
import { StarsInput } from '@/components/Stars';
import { Button, Field, Screen, ToggleRow } from '@/components/ui';
import { albumKey, ensureAlbumId, localDate } from '@/lib/albums';
import { track } from '@/lib/analytics';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Album, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

const FORMATS = ['vinyl', 'cd', 'cassette'] as const;
type Format = (typeof FORMATS)[number];
type DateChoice = 'today' | 'yesterday' | 'other';

type MyCollection = { id: string; title: string; kind: 'custom' | 'listen_later'; visibility: string; items_count: number; has_album: boolean };
type AlbumState = {
  rating: number | null;
  review: { id: string; body: string } | null;
  listens: number;
  formats: string[];
  collections: MyCollection[];
};
type Edition = { format: string; format_detail: string | null; country: string | null; label: string | null; catalog_number: string | null };

export default function AddToCollection() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ albumId?: string; releaseId?: string; format?: string; rateLater?: string }>();

  const [album, setAlbum] = useState<Album | null>(null);
  const [state, setState] = useState<AlbumState | null>(null);
  const [edition, setEdition] = useState<Edition | null>(null);
  const [importing, setImporting] = useState<string | null>(null);

  const [listenLater, setListenLater] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [review, setReview] = useState('');
  const [formats, setFormats] = useState<Set<Format>>(new Set());
  const [bought, setBought] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPublic, setNewPublic] = useState(true);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [logDiary, setLogDiary] = useState(false);
  const [dateChoice, setDateChoice] = useState<DateChoice>('today');
  const [customDate, setCustomDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Album (preselected from an album page or a barcode scan).
  useEffect(() => {
    if (!params.albumId) return;
    supabase
      .from('albums')
      .select('id, mbid, title, artist_credit, release_date, cover_url, cover_thumb_url')
      .eq('id', params.albumId)
      .maybeSingle<Album>()
      .then(({ data }) => data && setAlbum(data));
  }, [params.albumId]);

  useEffect(() => {
    if (!params.releaseId) return;
    supabase
      .from('releases')
      .select('format, format_detail, country, label, catalog_number')
      .eq('id', params.releaseId)
      .maybeSingle<Edition>()
      .then(({ data }) => setEdition(data ?? null));
  }, [params.releaseId]);

  // What I already have for this album → prefill (update mode).
  useEffect(() => {
    if (!album) return;
    supabase.rpc('album_state', { p_album_id: album.id }).then(({ data }) => {
      const raw = data as Partial<AlbumState> | null;
      if (!raw || Array.isArray(raw)) return;
      const s: AlbumState = {
        rating: raw.rating ?? null,
        review: raw.review ?? null,
        listens: raw.listens ?? 0,
        formats: Array.isArray(raw.formats) ? raw.formats : [],
        collections: Array.isArray(raw.collections) ? raw.collections : [],
      };
      setState(s);
      const custom = s.collections.filter((c) => c.kind === 'custom');
      const inQueue = s.collections.some((c) => c.kind === 'listen_later' && c.has_album);
      const owned = new Set(s.formats.filter((f): f is Format => (FORMATS as readonly string[]).includes(f)));
      const scanned = params.format && (FORMATS as readonly string[]).includes(params.format) ? (params.format as Format) : null;
      if (scanned) owned.add(scanned);
      setRating(s.rating);
      setReview(s.review?.body ?? '');
      setFormats(owned);
      setBought(owned.size > 0);
      setSelected(new Set(custom.filter((c) => c.has_album).map((c) => c.id)));
      setListenLater(params.rateLater === '1' || (inQueue && !s.rating));
      const already = custom.some((c) => c.has_album) || s.formats.length > 0;
      // First time: suggest a first collection; log the listen unless it's for later.
      if (!custom.length) {
        setCreating(true);
        setNewName(t('add.firstCollection'));
      }
      setLogDiary(!already && params.rateLater !== '1');
    });
  }, [album, params.format, params.rateLater, t]);

  const custom = useMemo(() => (state?.collections ?? []).filter((c) => c.kind === 'custom'), [state]);
  const alreadyIn = custom.filter((c) => c.has_album).map((c) => c.title);
  const updating = alreadyIn.length > 0 || (state?.formats.length ?? 0) > 0;

  async function pick(r: SearchResult) {
    setImporting(albumKey(r));
    setError(null);
    const id = await ensureAlbumId(r);
    setImporting(null);
    if (!id) {
      setError(t('search.importError'));
      return;
    }
    setState(null);
    setAlbum({ id, mbid: r.mbid ?? null, title: r.title, artist_credit: r.artist_credit, release_date: r.year ? `${r.year}-01-01` : null, cover_url: r.cover_thumb_url, cover_thumb_url: r.cover_thumb_url });
  }

  function toggle<T>(set: Set<T>, value: T): Set<T> {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  }

  function listenedOn(): string | null {
    if (dateChoice === 'today') return localDate(0);
    if (dateChoice === 'yesterday') return localDate(-1);
    return customDate || null;
  }

  async function save() {
    if (!album || !state) return;
    const newCollection = creating ? newName.trim() : '';
    const putsItSomewhere = listenLater || selected.size > 0 || newCollection || formats.size > 0 || rating !== null;
    if (!updating && !putsItSomewhere) {
      setError(t('add.collections'));
      return;
    }
    const date = logDiary && !listenLater ? listenedOn() : null;
    if (logDiary && !listenLater && !date) {
      setError(t('log.invalidDate'));
      return;
    }
    setSaving(true);
    setError(null);
    // A private new collection is created first (save_album makes public ones).
    const ids = [...selected];
    let newPublicName = newCollection;
    if (newCollection && !newPublic) {
      let cid = createdId;
      if (!cid) {
        const { data, error: e } = await supabase.rpc('create_collection', { p_title: newCollection, p_visibility: 'private' });
        if (e || !data) {
          setSaving(false);
          setError(friendlyError(e));
          return;
        }
        cid = data as string;
        setCreatedId(cid);
      }
      ids.push(cid);
      newPublicName = '';
    }
    const { error: rpcError } = await supabase.rpc('save_album', {
      p_album_id: album.id,
      p_rating: listenLater ? null : rating,
      p_clear_rating: !listenLater && rating === null && state.rating !== null,
      p_review: listenLater || review.trim() === (state.review?.body ?? '') ? null : review.trim(),
      p_listen_later: listenLater,
      p_formats: [...formats],
      p_release_id: params.releaseId ?? null,
      p_collection_ids: ids,
      p_new_collection: newPublicName || null,
      p_log_listen: Boolean(date),
      p_listened_on: date,
    });
    setSaving(false);
    if (rpcError) {
      setError(friendlyError(rpcError));
      return;
    }
    track('album_saved', { updating, rated: rating !== null, reviewed: Boolean(review.trim()), formats: formats.size, collections: ids.length + (newPublicName ? 1 : 0), listen_later: listenLater, scanned: Boolean(params.releaseId) });
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/album/[id]', params: { id: album.id } });
  }

  const scanButton = (
    <Pressable onPress={() => router.replace('/scan')} style={styles.scanButton} accessibilityRole="button">
      <Ionicons name="barcode-outline" size={20} color={colors.text} />
      <Text style={styles.scanText}>{t('add.scan')}</Text>
    </Pressable>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: updating ? t('add.titleUpdate') : t('add.title') }} />
      <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2 }}>
        {!album ? (
          <View style={{ gap: space.md }}>
            <Text style={type.title}>{t('log.pickAlbum')}</Text>
            {scanButton}
            <AlbumPicker placeholder={t('search.placeholder')} hint={t('log.pickHint')} onPick={pick} busyMbid={importing} />
            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
          </View>
        ) : !state ? (
          <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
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
              {!params.albumId ? (
                <Pressable onPress={() => { setAlbum(null); setState(null); }} hitSlop={10} accessibilityRole="button">
                  <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('log.change')}</Text>
                </Pressable>
              ) : null}
            </View>

            {updating ? (
              <View style={styles.already} testID="already-in">
                <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                <View style={{ flex: 1, gap: 2 }}>
                  {alreadyIn.length ? <Text style={styles.alreadyText}>{t('add.alreadyIn', { list: alreadyIn.join(', ') })}</Text> : null}
                  {state.formats.length ? (
                    <Text style={styles.alreadyText}>{t('add.onShelf', { list: state.formats.map((f) => t(`shelf2.formats.${f}`)).join(', ') })}</Text>
                  ) : null}
                  <Text style={type.small}>{t('add.alreadyHint')}</Text>
                </View>
              </View>
            ) : null}

            {/* Pregunta 1: ¿Ya lo escuchaste? */}
            <View style={styles.question}>
              <Text style={styles.qTitle}>{t('add.q1')}</Text>
              <View style={styles.chips}>
                <Chip testID="heard-yes" label={t('add.q1Yes')} selected={!listenLater} onPress={() => setListenLater(false)} />
                <Chip testID="heard-no" label={t('add.q1No')} selected={listenLater} onPress={() => setListenLater(true)} />
              </View>
              {listenLater ? (
                <Text style={type.small}>{t('add.rateLaterHint')}</Text>
              ) : (
                <>
                  <View style={{ gap: space.sm }}>
                    <Text style={type.label}>{t('log.rating')}</Text>
                    <StarsInput value={rating} onChange={setRating} />
                  </View>
                  <Field testID="review-input" label={t('log.review')} value={review} onChangeText={setReview} placeholder={t('log.reviewPlaceholder')} multiline maxLength={10000} />
                  <MentionSuggestions text={review} onPick={setReview} />
                    <View style={{ gap: space.sm }}>
                      <ToggleRow label={t('add.diary')} hint={t('add.diaryHint')} value={logDiary} onValueChange={setLogDiary} />
                      {logDiary ? (
                        <>
                          <View style={styles.chips}>
                            {(['today', 'yesterday', 'other'] as const).map((c) => (
                              <Chip key={c} label={t(c === 'other' ? 'log.otherDate' : `log.${c}`)} selected={dateChoice === c} onPress={() => setDateChoice(c)} />
                            ))}
                          </View>
                          {dateChoice === 'other' ? (
                            <DateField testID="custom-date" value={customDate} onChange={setCustomDate} />
                          ) : null}
                        </>
                      ) : null}
                    </View>
                </>
              )}
            </View>

            {/* Pregunta 2: ¿Compraste el disco? */}
            <View style={styles.question}>
              <Text style={styles.qTitle}>{t('add.q2')}</Text>
              <View style={styles.chips}>
                <Chip testID="bought-no" label={t('add.none')} selected={!bought} onPress={() => { setBought(false); setFormats(new Set()); }} />
                <Chip testID="bought-yes" label={t('add.q2Yes')} selected={bought} onPress={() => setBought(true)} />
              </View>
              {bought ? (
                <>
                  <View style={styles.chips}>
                    {FORMATS.map((f) => (
                      <Chip key={f} testID={`format-${f}`} label={t(`shelf2.formats.${f}`)} selected={formats.has(f)} onPress={() => setFormats((s) => toggle(s, f))} />
                    ))}
                  </View>
                  {edition ? (
                    <Text style={type.small}>
                      {t('add.scannedEdition', { detail: [edition.format_detail, edition.country, edition.label, edition.catalog_number].filter(Boolean).join(' · ') })}
                    </Text>
                  ) : (
                    <Text style={type.small}>{t('add.physicalHint')}</Text>
                  )}
                  {scanButton}
                </>
              ) : null}
            </View>

            {/* Collections */}
            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{t('add.collections')}</Text>
              {custom.map((c) => (
                <Pressable
                  key={c.id}
                  testID={`collection-${c.title}`}
                  onPress={() => setSelected((s) => toggle(s, c.id))}
                  style={[styles.collection, selected.has(c.id) && styles.collectionOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected.has(c.id) }}
                >
                  <Ionicons name={selected.has(c.id) ? 'checkbox' : 'square-outline'} size={22} color={selected.has(c.id) ? colors.accent : colors.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.collectionTitle}>{c.title}</Text>
                    <Text style={type.small}>
                      {t('collection.items', { count: c.items_count })}
                      {c.visibility !== 'public' ? ` · ${t(`collection.visibility.${c.visibility}`)}` : ''}
                    </Text>
                  </View>
                </Pressable>
              ))}
              {creating ? (
                <Text style={type.small}>{t('add.newCollectionName')}</Text>
              ) : null}
              {creating ? (
                <View style={[styles.collection, styles.collectionOn]}>
                  <Ionicons name="add-circle" size={22} color={colors.accent} />
                  <TextInput
                    testID="new-collection-input"
                    value={newName}
                    onChangeText={setNewName}
                    placeholder={t('add.newCollectionPlaceholder')}
                    placeholderTextColor={colors.textFaint}
                    style={[styles.newInput, { outlineStyle: 'none' } as object]}
                    maxLength={100}
                    autoFocus={custom.length > 0}
                  />
                  {custom.length ? (
                    <Pressable onPress={() => { setCreating(false); setNewName(''); }} hitSlop={10} accessibilityRole="button">
                      <Ionicons name="close" size={20} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              {creating ? (
                <ToggleRow label={t('collection.publicToggle')} hint={newPublic ? t('collection.publicHint') : t('collection.privateHint')} value={newPublic} onValueChange={setNewPublic} />
              ) : (
                <Pressable testID="new-collection" onPress={() => setCreating(true)} style={styles.collection} accessibilityRole="button">
                  <Ionicons name="add" size={22} color={colors.accent} />
                  <Text style={[styles.collectionTitle, { color: colors.accent }]}>{t('add.newCollection')}</Text>
                </Pressable>
              )}
            </View>

            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
            <Button testID="save-album" label={updating ? t('add.update') : t('add.save')} onPress={save} loading={saving} />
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
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      style={[styles.chip, selected && { backgroundColor: colors.accent, borderColor: colors.accent }]}
    >
      <Text style={[styles.chipText, selected && { color: colors.accentText }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  albumRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  already: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: 'rgba(61,214,140,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(61,214,140,0.3)',
  },
  alreadyText: { color: colors.text, fontWeight: '600', fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  question: { gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  qTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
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
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  scanText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  collection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  collectionOn: { borderColor: colors.accent },
  collectionTitle: { color: colors.text, fontWeight: '600', fontSize: 15 },
  newInput: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: space.md },
});
