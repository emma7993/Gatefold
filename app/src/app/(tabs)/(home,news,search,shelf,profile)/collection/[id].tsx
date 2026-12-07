import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { ReportSheet } from '@/components/ReportSheet';
import { SendToFriend } from '@/components/SendToFriend';
import { ShelfView } from '@/components/ShelfView';
import { EmptyState, Screen, ToggleRow } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Item = { id: string; note: string | null; album: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null; release_date: string | null } | null };
type CollectionDetail = {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  kind: 'custom' | 'listen_later';
  visibility: 'public' | 'unlisted' | 'private';
  is_ranked: boolean;
  items_count: number;
  likes_count: number;
  owner: { username: string | null } | null;
};

export default function CollectionScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const [c, setC] = useState<CollectionDetail | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [missing, setMissing] = useState(false);
  const [liked, setLiked] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sending, setSending] = useState(false);
  const [visError, setVisError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data }, { data: rows }] = await Promise.all([
      supabase
        .from('collections')
        .select('id, owner_id, title, description, kind, visibility, is_ranked, items_count, likes_count, owner:profiles!collections_owner_id_fkey(username)')
        .eq('id', id)
        .maybeSingle<CollectionDetail>(),
      supabase
        .from('collection_albums')
        .select('id, note, album:albums(id, title, artist_credit, cover_thumb_url, cover_url, release_date)')
        .eq('collection_id', id)
        .order('position')
        .order('id')
        .returns<Item[]>(),
    ]);
    if (session?.user.id) {
      const { data: l } = await supabase.from('collection_likes').select('collection_id').eq('collection_id', id).eq('user_id', session.user.id).maybeSingle();
      setLiked(Boolean(l));
    }
    if (!data) setMissing(true);
    else {
      setC(data);
      setItems(rows ?? []);
    }
  }, [id, session?.user.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function toggleLike() {
    const me = session?.user.id;
    if (!me || !c) return;
    const next = !liked;
    setLiked(next);
    setC({ ...c, likes_count: c.likes_count + (next ? 1 : -1) });
    const { error } = next
      ? await supabase.from('collection_likes').insert({ user_id: me, collection_id: c.id })
      : await supabase.from('collection_likes').delete().eq('user_id', me).eq('collection_id', c.id);
    if (error) {
      setLiked(!next);
      setC(c);
    }
  }

  async function setPublic(on: boolean) {
    if (!c) return;
    const prev = c.visibility;
    const visibility = on ? 'public' : 'private';
    setVisError(null);
    setC({ ...c, visibility });
    const { error } = await supabase.from('collections').update({ visibility }).eq('id', c.id);
    if (error) {
      setC({ ...c, visibility: prev });
      setVisError(friendlyError(error));
    }
  }

  if (missing) return <Screen><EmptyState title={t('collection.notFound')} /></Screen>;
  if (!c) return <Screen><ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} /></Screen>;

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: '' }} />
      <ReportSheet target={reporting ? { type: 'collection', id: c.id } : null} onClose={() => setReporting(false)} />
      <SendToFriend
        subject={sending ? { kind: 'collection', id: c.id, title: c.kind === 'listen_later' ? t('add.listenLater') : c.title, blockedReason: c.visibility === 'private' ? t('send.privateCollection') : undefined } : null}
        onClose={() => setSending(false)}
      />
      <View style={{ gap: 4 }}>
        <View style={styles.titleRow}>
          <Text style={[type.display, { fontSize: 28, flex: 1 }]}>{c.kind === 'listen_later' ? t('add.listenLater') : c.title}</Text>
          {session?.user.id !== c.owner_id && c.kind === 'custom' ? (
            <Pressable testID="like-collection" onPress={toggleLike} style={styles.editBtn} accessibilityRole="button" accessibilityState={{ selected: liked }} accessibilityLabel={t('collection.like')}>
              <Ionicons name={liked ? 'heart' : 'heart-outline'} size={16} color={liked ? colors.accent : colors.text} />
              {c.likes_count ? <Text style={styles.editText}>{c.likes_count}</Text> : null}
            </Pressable>
          ) : null}
          <Pressable
            testID="share-collection"
            onPress={() => router.push({ pathname: '/share-card', params: { kind: 'collection', id: c.id } })}
            style={styles.editBtn}
            accessibilityRole="button"
            accessibilityLabel={t('share.action')}
          >
            <Ionicons name="share-outline" size={16} color={colors.text} />
          </Pressable>
          {session?.user.id && c.kind === 'custom' ? (
            <Pressable testID="send-collection" onPress={() => setSending(true)} style={styles.editBtn} accessibilityRole="button" accessibilityLabel={t('send.button')}>
              <Ionicons name="paper-plane-outline" size={16} color={colors.text} />
            </Pressable>
          ) : null}
          {session?.user.id && session.user.id !== c.owner_id ? (
            <Pressable testID="report-collection" onPress={() => setReporting(true)} style={styles.editBtn} accessibilityRole="button" accessibilityLabel={t('report.title.collection')}>
              <Ionicons name="flag-outline" size={16} color={colors.text} />
            </Pressable>
          ) : null}
          {session?.user.id === c.owner_id ? (
            <Pressable
              testID="edit-collection"
              onPress={() => router.push({ pathname: '/collection-edit', params: { id: c.id } })}
              style={styles.editBtn}
              accessibilityRole="button"
              accessibilityLabel={t('collectionEdit.title')}
            >
              <Ionicons name="create-outline" size={16} color={colors.text} />
              <Text style={styles.editText}>{t('collectionEdit.edit')}</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={type.small}>
          {[c.owner?.username ? t('collection.by', { username: c.owner.username }) : null, t('collection.items', { count: c.items_count }), session?.user.id === c.owner_id && c.likes_count ? t('collection.likes', { count: c.likes_count }) : null, c.visibility !== 'public' ? t(`collection.visibility.${c.visibility}`) : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {c.description ? <Text style={[type.body, { color: colors.textMuted, marginTop: space.sm }]}>{c.description}</Text> : null}
      </View>

      {session?.user.id === c.owner_id && c.kind === 'custom' ? (
        <View testID="visibility-toggle">
          <ToggleRow
            label={t('collection.publicToggle')}
            hint={c.visibility === 'public' ? t('collection.publicHint') : c.visibility === 'unlisted' ? t('collection.unlistedHint') : t('collection.privateHint')}
            value={c.visibility === 'public'}
            onValueChange={setPublic}
          />
          {visError ? <Text style={[type.small, { color: colors.danger }]}>{visError}</Text> : null}
        </View>
      ) : null}

      {items.length === 0 ? <Text style={type.small}>{t('collection.empty')}</Text> : null}
      {items.length ? (
        <ShelfView
          testID="collection-shelf"
          items={items.flatMap((it, i) =>
            it.album
              ? [{
                  key: it.id,
                  cover: it.album.cover_thumb_url ?? it.album.cover_url,
                  title: it.album.title,
                  subtitle: it.album.artist_credit,
                  rank: c.is_ranked ? i + 1 : undefined,
                  note: it.note,
                  label: `${it.album.title} — ${it.album.artist_credit}`,
                  onPress: () => router.push({ pathname: '/album/[id]', params: { id: it.album!.id } }),
                }]
              : [],
          )}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, marginTop: 4 },
  editText: { color: colors.text, fontWeight: '600', fontSize: 13 },
});
