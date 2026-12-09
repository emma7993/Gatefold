import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { useAuth } from '@/auth/AuthProvider';
import { SendToFriend } from '@/components/SendToFriend';
import { Button, Screen } from '@/components/ui';
import { canvasToBlob, cardSize, downloadBlob, publicUrl, CARD_LAYOUTS, renderCard, shareOrDownload, type CardFormat, type CardLayout, type CardSpec } from '@/lib/shareCard';
import { track } from '@/lib/analytics';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Kind = 'collection' | 'top4' | 'review';
type AlbumLite = { title: string; artist_credit: string; cover_url: string | null; cover_thumb_url: string | null };
const big = (a: AlbumLite | null | undefined) => (a ? a.cover_url ?? a.cover_thumb_url : null);

/** Loads what the card shows. Returns the spec, the page link and a file name. */
async function load(kind: Kind, id: string, t: TFunction) {
  const host = publicUrl('').replace(/^https?:\/\//, '');
  if (kind === 'collection') {
    const [{ data: c }, { data: rows }] = await Promise.all([
      supabase
        .from('collections')
        .select('id, title, kind, is_ranked, items_count, owner:profiles!collections_owner_id_fkey(username)')
        .eq('id', id)
        .maybeSingle<{ id: string; title: string; kind: string; is_ranked: boolean; items_count: number; owner: { username: string } | null }>(),
      supabase.from('collection_albums').select('album:albums(title, artist_credit, cover_url, cover_thumb_url)').eq('collection_id', id).order('position').order('id').limit(9).returns<{ album: AlbumLite | null }[]>(),
    ]);
    if (!c) return null;
    const title = c.kind === 'listen_later' ? t('add.listenLater') : c.title;
    const spec: CardSpec = {
      kind: 'collection',
      kicker: c.is_ranked ? t('share.kickerRanked') : t('share.kickerCollection'),
      title,
      subtitle: [c.owner?.username ? `@${c.owner.username}` : null, t('collection.items', { count: c.items_count })].filter(Boolean).join(' · '),
      covers: (rows ?? []).map((r) => ({ url: big(r.album) })),
      ranked: c.is_ranked,
      footer: host,
    };
    return { spec, link: publicUrl(`/collection/${c.id}`), file: `gatefold-${slug(title)}.png`, text: `${title} — Gatefold` };
  }
  if (kind === 'top4') {
    const { data: p } = await supabase.from('profiles').select('id, username, display_name').eq('username', id).maybeSingle<{ id: string; username: string; display_name: string | null }>();
    if (!p) return null;
    const { data: favs } = await supabase.from('profile_favorites').select('position, album:albums(title, artist_credit, cover_url, cover_thumb_url)').eq('user_id', p.id).order('position').returns<{ position: number; album: AlbumLite | null }[]>();
    const covers = [1, 2, 3, 4].map((pos) => ({ url: big(favs?.find((f) => f.position === pos)?.album) }));
    const spec: CardSpec = { kind: 'top4', kicker: t('share.kickerTop4'), title: p.display_name || `@${p.username}`, subtitle: `@${p.username}`, covers, footer: host };
    return { spec, link: publicUrl(`/u/${p.username}`), file: `gatefold-top4-${p.username}.png`, text: `${t('share.kickerTop4')} — @${p.username}` };
  }
  const { data: r } = await supabase
    .from('reviews')
    .select('id, body, user_id, album:albums(id, title, artist_credit, cover_url, cover_thumb_url), author:profiles!reviews_user_id_fkey(username), listen:listens(rating)')
    .eq('id', id)
    .maybeSingle<{ id: string; body: string; user_id: string; album: (AlbumLite & { id: string }) | null; author: { username: string } | null; listen: { rating: number | null } | null }>();
  if (!r?.album) return null;
  // Reviews written without a diary entry keep the stars in ratings.
  const { data: rating } = r.listen?.rating ? { data: null } : await supabase.from('ratings').select('value').eq('user_id', r.user_id).eq('album_id', r.album.id).maybeSingle<{ value: number }>();
  const spec: CardSpec = {
    kind: 'review',
    kicker: r.author?.username ? t('share.kickerReviewBy', { username: r.author.username }) : t('share.kickerReview'),
    title: r.album.title,
    subtitle: t('share.albumBy', { artist: r.album.artist_credit }),
    cover: { url: big(r.album) },
    rating: r.listen?.rating ?? rating?.value ?? null,
    body: r.body,
    byline: r.author?.username ? t('share.kickerReviewBy', { username: r.author.username }) : undefined,
    footer: host,
  };
  return { spec, link: publicUrl(`/album/${r.album.id}`), file: `gatefold-${slug(r.album.title)}.png`, text: `${r.album.title} — Gatefold` };
}

function slug(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'gatefold';
}

// Preview of the share card + "Compartir imagen" / "Descargar" / "Copiar enlace".
export default function ShareCardScreen() {
  const { t } = useTranslation();
  const { kind, id } = useLocalSearchParams<{ kind: Kind; id: string }>();
  const [img, setImg] = useState<{ uri: string; blob: Blob; file: string; text: string; link: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const { session } = useAuth();
  const [sending, setSending] = useState(false);
  const [title, setTitle] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof load>>>(null);
  const [layout, setLayout] = useState<CardLayout>('grid9');
  const [format, setFormat] = useState<CardFormat>('story');
  const size = cardSize(kind === 'review' ? 'review' : 'collection', format);
  const ratio = size.w / size.h;
  const canSend = Boolean(session) && (kind === 'collection' || kind === 'review');

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let alive = true;
    (async () => {
      try {
        const d = await load(kind, id, t);
        if (!d) throw new Error('not found');
        if (alive) setTitle(d.spec.title);
        if (kind === 'collection') {
          const { data: c } = await supabase.from('collections').select('visibility').eq('id', id).maybeSingle();
          if (alive) setIsPrivate(c?.visibility === 'private');
        }
        if (alive) setData(d);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [kind, id, t]);

  // Draw (again) when the data arrives or the person picks another layout.
  useEffect(() => {
    if (!data) return;
    let alive = true;
    setImg(null);
    (async () => {
      try {
        const canvas = await renderCard(data.spec, layout, format);
        const blob = await canvasToBlob(canvas);
        if (alive) setImg({ uri: URL.createObjectURL(blob), blob, file: data.file, text: `${data.text}\n${data.link}`, link: data.link });
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [data, layout, format]);

  const coverCount = data?.spec.kind === 'collection' ? data.spec.covers.length : 0;
  const layouts = kind === 'collection' ? CARD_LAYOUTS.filter((l) => l !== 'grid4' || coverCount > 4) : [];

  async function share() {
    if (!img) return;
    const r = await shareOrDownload(img.blob, img.file, img.text);
    track('share_card', { kind, result: r, ...(kind !== 'review' ? { format } : {}), ...(kind === 'collection' ? { layout } : {}) });
    if (r === 'downloaded') setNote(t('share.downloaded'));
  }

  async function copyLink() {
    if (!img) return;
    try {
      await navigator.clipboard.writeText(img.link);
      setNote(t('share.copied'));
    } catch {
      Share.share({ message: img.link });
    }
  }

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2, alignItems: 'stretch' }}>
      <Stack.Screen options={{ title: t('share.title') }} />
      <SendToFriend
        subject={sending && (kind === 'collection' || kind === 'review') ? { kind, id, title, blockedReason: isPrivate ? t('send.privateCollection') : undefined } : null}
        onClose={() => setSending(false)}
      />
      {kind !== 'review' && !failed ? (
        <View style={styles.layouts} accessibilityRole="radiogroup">
          {(['story', 'post'] as CardFormat[]).map((f) => (
            <Pressable
              key={f}
              testID={`format-${f}`}
              onPress={() => setFormat(f)}
              style={[styles.layout, format === f && styles.layoutOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: format === f }}
            >
              <Text style={[styles.layoutText, format === f && { color: colors.accentText }]}>{t(`share.format_${f}`)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {layouts.length > 1 && !failed ? (
        <View style={styles.layouts} accessibilityRole="radiogroup">
          {layouts.map((l) => (
            <Pressable
              key={l}
              testID={`layout-${l}`}
              onPress={() => setLayout(l)}
              style={[styles.layout, layout === l && styles.layoutOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: layout === l }}
            >
              <Text style={[styles.layoutText, layout === l && { color: colors.accentText }]}>{t(`share.layout_${l}`)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {Platform.OS !== 'web' ? (
        <Text style={type.body}>{t('share.webOnly')}</Text>
      ) : failed ? (
        <Text style={type.body}>{t('share.error')}</Text>
      ) : !img ? (
        <View style={[styles.preview, { aspectRatio: ratio }, styles.center]}>
          <ActivityIndicator color={colors.accent} />
          <Text style={type.small}>{t('share.making')}</Text>
        </View>
      ) : (
        <>
          <Image testID="share-preview" source={{ uri: img.uri }} style={[styles.preview, { aspectRatio: ratio, maxWidth: kind === 'review' || format === 'story' ? 340 : 460 }]} resizeMode="contain" accessibilityLabel={t('share.title')} />
          <Button testID="share-image" label={t(`share.share_${kind}`)} onPress={share} icon={<Ionicons name="share-outline" size={18} color={colors.accentText} />} />
          <Button variant="secondary" label={t('share.download')} onPress={() => (downloadBlob(img.blob, img.file), setNote(t('share.downloaded')))} />
          {canSend ? (
            <Button testID="share-send" variant="secondary" label={t('send.button')} onPress={() => setSending(true)} icon={<Ionicons name="paper-plane-outline" size={18} color={colors.text} />} />
          ) : null}
          <Button variant="ghost" label={t('share.copyLink')} onPress={copyLink} />
          {note ? <Text style={[type.small, { textAlign: 'center' }]}>{note}</Text> : null}
          <Text style={[type.small, { textAlign: 'center' }]}>{kind === 'review' || format === 'story' ? t('share.hintStory') : t('share.hint')}</Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', aspectRatio: 1080 / 1350, borderRadius: radius.md, backgroundColor: colors.surface, alignSelf: 'center', maxWidth: 460 },
  center: { alignItems: 'center', justifyContent: 'center', gap: space.sm },
  layouts: { flexDirection: 'row', gap: space.sm, justifyContent: 'center', flexWrap: 'wrap' },
  layout: { paddingHorizontal: space.md, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  layoutOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  layoutText: { color: colors.text, fontWeight: '700', fontSize: 14 },
});
