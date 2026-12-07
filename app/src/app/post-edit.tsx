import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Image } from 'expo-image';

import { useAuth } from '@/auth/AuthProvider';
import { Cover } from '@/components/Cover';
import { ReorderList } from '@/components/ReorderList';
import { Button, Field } from '@/components/ui';
import { albumKey, ensureAlbumId } from '@/lib/albums';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { albumsInOrder, isPublished, POST_KINDS, POST_SELECT, type Post, type PostAlbum, type PostKind } from '@/lib/news';
import { supabase } from '@/lib/supabase';
import { pickAndUploadImage } from '@/lib/upload';
import type { SearchAll, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type Picked = Pick<PostAlbum, 'id' | 'title' | 'artist_credit' | 'cover_thumb_url' | 'cover_url'>;

// Write or edit a Noticias post (team only; the database enforces it too).
export default function PostEdit() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [loaded, setLoaded] = useState(!id);
  const [wasPublished, setWasPublished] = useState<string | null>(null);
  const [kind, setKind] = useState<PostKind>('article');
  const [title, setTitle] = useState('');
  const [dek, setDek] = useState('');
  const [body, setBody] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [when, setWhen] = useState(''); // AAAA-MM-DD HH:MM, local time
  const [place, setPlace] = useState('');
  const [eventUrl, setEventUrl] = useState('');
  const [albums, setAlbums] = useState<Picked[]>([]);
  const [saving, setSaving] = useState<'publish' | 'draft' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const { session } = useAuth();

  const uploadCover = async () => {
    if (!session) return;
    setError(null);
    setUploading(true);
    try {
      const url = await pickAndUploadImage('post-covers', session.user.id);
      if (url) setCoverUrl(url);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setUploading(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    supabase
      .from('posts')
      .select(POST_SELECT)
      .eq('id', id)
      .maybeSingle<Post>()
      .then(async ({ data }) => {
        if (data) {
          setKind(data.kind);
          setTitle(data.title);
          setDek(data.dek ?? '');
          setBody(data.body);
          setCoverUrl(data.cover_url ?? '');
          setWhen(data.event_starts_at ? toLocalInput(data.event_starts_at) : '');
          setPlace(data.event_place ?? '');
          setEventUrl(data.event_url ?? '');
          setWasPublished(isPublished(data) ? data.published_at : null);
          setAlbums(await albumsInOrder(data.album_ids));
        }
        setLoaded(true);
      });
  }, [id]);

  const save = async (publish: boolean) => {
    setError(null);
    if (!title.trim()) return setError(t('news.editor.titleRequired'));
    const starts = when.trim() ? fromLocalInput(when) : null;
    if (when.trim() && !starts) return setError(t('news.editor.badDate'));
    if (eventUrl.trim() && !/^https:\/\//.test(eventUrl.trim())) return setError(t('news.editor.badUrl'));
    setSaving(publish ? 'publish' : 'draft');
    const row = {
      kind,
      title: title.trim(),
      dek: dek.trim() || null,
      body: body.trim(),
      cover_url: coverUrl.trim() || null,
      album_ids: albums.map((a) => a.id),
      event_starts_at: kind === 'event' ? starts : null,
      event_place: kind === 'event' ? place.trim() || null : null,
      event_url: kind === 'event' ? eventUrl.trim() || null : null,
      // Keep the original date when updating something already published.
      published_at: publish ? (wasPublished ?? new Date().toISOString()) : null,
    };
    const res = id
      ? await supabase.from('posts').update(row).eq('id', id).select('id').single()
      : await supabase.from('posts').insert(row).select('id').single();
    setSaving(null);
    if (res.error) return setError(friendlyError(res.error));
    if (id) router.back();
    else {
      // Open the new post inside the Noticias tab, not whichever stack matches first.
      router.dismiss();
      router.push({ pathname: '/(tabs)/(news)/post/[id]', params: { id: res.data.id } });
    }
  };

  const remove = () =>
    confirmAction(
      t('news.editor.deleteConfirm'),
      async () => {
        setSaving('delete');
        const { error: e } = await supabase.from('posts').delete().eq('id', id!);
        setSaving(null);
        if (e) return setError(friendlyError(e));
        router.dismissTo('/news');
      },
      t('news.editor.delete'),
      t('common.cancel'),
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom', 'left', 'right']}>
      <Stack.Screen options={{ title: id ? t('news.edit') : t('news.write') }} />
      {!loaded ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xl }} />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
            <View style={{ gap: space.xs }}>
              <Text style={type.label}>{t('news.editor.kind')}</Text>
              <View style={styles.kinds}>
                {POST_KINDS.map((k) => (
                  <Pressable key={k} testID={`kind-${k}`} onPress={() => setKind(k)} style={[styles.chip, kind === k && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: kind === k }}>
                    <Text style={[styles.chipText, kind === k && { color: colors.accentText }]}>{t(`news.kinds.${k}`)}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <Field testID="post-title" label={t('news.editor.title')} value={title} onChangeText={setTitle} maxLength={140} placeholder={kind === 'list' ? t('news.editor.titleListExample') : undefined} />
            <Field testID="post-dek" label={t('news.editor.dek')} value={dek} onChangeText={setDek} maxLength={280} multiline style={{ minHeight: 64 }} />
            <Field testID="post-body" label={t('news.editor.body')} hint={t('news.editor.bodyHint')} value={body} onChangeText={setBody} maxLength={20000} multiline style={{ minHeight: 200 }} />

            {kind === 'event' ? (
              <View style={styles.box}>
                <Field testID="post-when" label={t('news.editor.when')} hint={t('news.editor.whenHint')} value={when} onChangeText={setWhen} placeholder="2026-12-20 20:00" autoCapitalize="none" />
                <Field testID="post-place" label={t('news.editor.place')} value={place} onChangeText={setPlace} maxLength={140} />
                <Field label={t('news.editor.eventUrl')} value={eventUrl} onChangeText={setEventUrl} placeholder="https://" autoCapitalize="none" keyboardType="url" />
              </View>
            ) : null}

            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{kind === 'list' ? t('news.editor.rankedAlbums') : t('news.editor.albums')}</Text>
              <Text style={type.small}>{kind === 'list' ? t('news.editor.rankedHint') : t('news.editor.albumsHint')}</Text>
              {albums.length ? (
                <ReorderList
                  items={albums}
                  keyOf={(a) => a.id}
                  onReorder={setAlbums}
                  handleLabel={t('collectionEdit.drag')}
                  upLabel={t('collectionEdit.up')}
                  downLabel={t('collectionEdit.down')}
                  renderItem={(a, _i, handle, position) => (
                    <View style={styles.pickedRow}>
                      {handle}
                      {kind === 'list' ? <Text style={styles.rank}>{position + 1}</Text> : null}
                      <Cover uri={a.cover_thumb_url ?? a.cover_url} size={44} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle} numberOfLines={1}>{a.title}</Text>
                        <Text style={type.small} numberOfLines={1}>{a.artist_credit}</Text>
                      </View>
                      <Pressable onPress={() => setAlbums((list) => list.filter((x) => x.id !== a.id))} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('news.editor.removeAlbum')}>
                        <Ionicons name="close" size={20} color={colors.textMuted} />
                      </Pressable>
                    </View>
                  )}
                />
              ) : null}
              <AlbumPicker onPick={(a) => setAlbums((list) => (list.some((x) => x.id === a.id) ? list : [...list, a]))} />
            </View>

            <View style={{ gap: space.sm }}>
              <Text style={type.label}>{t('news.editor.cover')}</Text>
              {coverUrl ? <Image source={{ uri: coverUrl }} style={styles.coverPreview} contentFit="cover" /> : null}
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Button testID="post-cover-upload" variant="secondary" label={coverUrl ? t('news.editor.coverChange') : t('news.editor.coverUpload')} onPress={uploadCover} loading={uploading} icon={<Ionicons name="image-outline" size={18} color={colors.text} />} />
                </View>
                {coverUrl ? (
                  <View style={{ flex: 1 }}>
                    <Button variant="ghost" label={t('news.editor.coverRemove')} onPress={() => setCoverUrl('')} />
                  </View>
                ) : null}
              </View>
              <Text style={type.small}>{t('news.editor.coverHint')}</Text>
            </View>

            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
            <Button testID="post-publish" label={wasPublished ? t('news.editor.update') : t('news.editor.publish')} onPress={() => save(true)} loading={saving === 'publish'} disabled={Boolean(saving)} />
            <Button testID="post-draft" variant="secondary" label={wasPublished ? t('news.editor.unpublish') : t('news.editor.saveDraft')} onPress={() => save(false)} loading={saving === 'draft'} disabled={Boolean(saving)} />
            {id ? <Button variant="danger" label={t('news.editor.delete')} onPress={remove} loading={saving === 'delete'} disabled={Boolean(saving)} /> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

function AlbumPicker({ onPick }: { onPick: (a: Picked) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const req = useRef(0);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) return setResults([]);
    const n = ++req.current;
    const h = setTimeout(async () => {
      const { data } = await supabase.functions.invoke<SearchAll>('catalog-search', { body: { q: query } });
      if (n === req.current) setResults(data?.albums ?? []);
    }, 300);
    return () => clearTimeout(h);
  }, [q]);

  const pick = async (r: SearchResult) => {
    setBusy(albumKey(r));
    const albumId = await ensureAlbumId(r);
    setBusy(null);
    if (!albumId) return;
    onPick({ id: albumId, title: r.title, artist_credit: r.artist_credit, cover_thumb_url: r.cover_thumb_url ?? null, cover_url: r.cover_url ?? null });
    setQ('');
    setResults([]);
  };

  return (
    <View style={{ gap: space.xs }}>
      <Field testID="post-album-search" value={q} onChangeText={setQ} placeholder={t('news.editor.searchAlbum')} autoCapitalize="none" autoCorrect={false} />
      {results.slice(0, 6).map((r) => (
        <Pressable key={albumKey(r)} testID={`pick-${albumKey(r)}`} onPress={() => pick(r)} style={({ pressed }) => [styles.pickedRow, pressed && { opacity: 0.7 }]} accessibilityRole="button">
          <Cover uri={r.cover_thumb_url} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>{r.title}</Text>
            <Text style={type.small} numberOfLines={1}>{[r.artist_credit, r.year].filter(Boolean).join(' · ')}</Text>
          </View>
          {busy === albumKey(r) ? <ActivityIndicator color={colors.accent} /> : <Ionicons name="add-circle-outline" size={22} color={colors.accent} />}
        </Pressable>
      ))}
    </View>
  );
}

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fromLocalInput(text: string) {
  const m = text.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2, maxWidth: 720, width: '100%', alignSelf: 'center' },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 34, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  box: { gap: space.md, backgroundColor: colors.inner, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.innerLine },
  pickedRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 4, backgroundColor: colors.bg },
  coverPreview: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.md, backgroundColor: colors.surface },
  rank: { color: colors.textMuted, fontWeight: '800', width: 24, textAlign: 'right' },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
});
