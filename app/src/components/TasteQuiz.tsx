import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { AlbumPicker } from '@/components/AlbumPicker';
import { Cover } from '@/components/Cover';
import { Button, Screen, ToggleRow } from '@/components/ui';
import { albumKey, ensureAlbumId } from '@/lib/albums';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { ArtistHit, SearchAll, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

// Deezer genre ids (names shown in Spanish by Deezer itself).
const GENRES: { id: number; name: string }[] = [
  { id: 132, name: 'Pop' }, { id: 116, name: 'Rap/Hip Hop' }, { id: 122, name: 'Reggaeton' }, { id: 152, name: 'Rock' },
  { id: 85, name: 'Alternativo' }, { id: 165, name: 'R&B' }, { id: 169, name: 'Soul & Funk' }, { id: 113, name: 'Dance' },
  { id: 106, name: 'Electro' }, { id: 197, name: 'Latino' }, { id: 65, name: 'Música mexicana' }, { id: 71, name: 'Cumbia' },
  { id: 67, name: 'Salsa' }, { id: 129, name: 'Jazz' }, { id: 153, name: 'Blues' }, { id: 466, name: 'Folk' },
  { id: 144, name: 'Reggae' }, { id: 464, name: 'Metal' }, { id: 84, name: 'Country' }, { id: 98, name: 'Clásica' },
  { id: 75, name: 'Música brasileña' }, { id: 173, name: 'Bandas sonoras' },
];
const FORMATS = ['streaming', 'vinyl', 'cd', 'cassette'] as const;
const COLLECTOR = ['no', 'starting', 'yes', 'serious'] as const;
const FREQUENCY = ['daily', 'weekly_several', 'weekly', 'sometimes'] as const;
const DISCOVERY = ['friends', 'social', 'playlists', 'radio', 'critics', 'concerts', 'stores'] as const;
const DECADES = ['1960s', '1970s', '1980s', '1990s', '2000s', '2010s', '2020s'] as const;
const CONCERTS = ['often', 'sometimes', 'rarely'] as const;
const AGES = ['under_18', '18_24', '25_34', '35_44', '45_54', '55_plus'] as const;
const TOTAL = 6;

type FavAlbum = { id: string; title: string; cover: string | null };

/**
 * Six "tracks": genres → artists → records (Top 4) → format → habits → about you.
 * Saves to user_taste (private) and sets the Top 4.
 */
export function TasteQuiz({ onDone, topInset = 0 }: { onDone: () => void; topInset?: number }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const [step, setStep] = useState(1);
  const [genres, setGenres] = useState<number[]>([]);
  const [artists, setArtists] = useState<ArtistHit[]>([]);
  const [albums, setAlbums] = useState<FavAlbum[]>([]);
  const [formats, setFormats] = useState<string[]>([]);
  const [collector, setCollector] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<string | null>(null);
  const [discovery, setDiscovery] = useState<string[]>([]);
  const [decades, setDecades] = useState<string[]>([]);
  const [concerts, setConcerts] = useState<string | null>(null);
  const [age, setAge] = useState<string | null>(null);
  const [city, setCity] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editing later: start from what was saved.
  useEffect(() => {
    if (!me) return;
    supabase
      .from('user_taste')
      .select('*')
      .eq('user_id', me)
      .maybeSingle()
      .then(async ({ data }) => {
        if (!data) return;
        setGenres((data.genres ?? []).map((g: { id: number }) => g.id));
        setArtists((data.artists ?? []).map((a: ArtistHit) => ({ ...a, fans: a.fans ?? 0 })));
        setFormats(data.formats ?? []);
        setCollector(data.collector);
        setFrequency(data.listen_frequency);
        setDiscovery(data.discovery ?? []);
        setDecades(data.decades ?? []);
        setConcerts(data.concerts);
        setAge(data.age_range);
        setCity(data.city ?? '');
        setConsent(Boolean(data.marketing_consent));
        if (data.album_ids?.length) {
          const { data: rows } = await supabase.from('albums').select('id, title, cover_thumb_url').in('id', data.album_ids);
          setAlbums((data.album_ids as string[]).map((id) => rows?.find((r) => r.id === id)).filter(Boolean).map((r) => ({ id: r!.id, title: r!.title, cover: r!.cover_thumb_url })));
        }
      });
  }, [me]);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function addAlbum(r: SearchResult) {
    if (albums.length >= 4) return;
    setBusy(albumKey(r));
    const id = await ensureAlbumId(r);
    setBusy(null);
    if (!id) return setError(t('search.importError'));
    setError(null);
    setAlbums((a) => (a.some((x) => x.id === id) ? a : [...a, { id, title: r.title, cover: r.cover_thumb_url }]));
  }

  async function save() {
    if (!me) return;
    setSaving(true);
    setError(null);
    const { error: e1 } = await supabase.from('user_taste').upsert({
      user_id: me,
      genres: GENRES.filter((g) => genres.includes(g.id)),
      artists: artists.map(({ deezer_id, name, picture }) => ({ deezer_id, name, picture })),
      album_ids: albums.map((a) => a.id),
      formats,
      collector,
      listen_frequency: frequency,
      discovery,
      decades,
      concerts,
      age_range: age,
      city: city.trim() || null,
      marketing_consent: consent,
      completed_at: new Date().toISOString(),
    });
    if (!e1 && albums.length) await supabase.rpc('set_favorites', { album_ids: albums.map((a) => a.id) });
    setSaving(false);
    if (e1) return setError(friendlyError(e1));
    onDone();
  }

  const canNext = step !== 1 || genres.length > 0;
  const next = () => (step < TOTAL ? setStep(step + 1) : save());

  return (
    <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2, paddingTop: space.lg + topInset }}>
      <View style={styles.progressRow}>
        <View style={styles.progress}>
          {Array.from({ length: TOTAL }, (_, i) => (
            <View key={i} style={[styles.groove, i < step && { backgroundColor: colors.accent }]} />
          ))}
        </View>
        <Text style={type.label}>{t('taste.track', { n: step, total: TOTAL })}</Text>
      </View>

      {step === 1 ? (
        <Block title={t('taste.genresTitle')} hint={t('taste.genresHint')}>
          <Chips items={GENRES.map((g) => ({ key: String(g.id), label: g.name }))} selected={genres.map(String)} onToggle={(k) => setGenres((g) => (g.includes(Number(k)) ? g.filter((x) => x !== Number(k)) : [...g, Number(k)]))} />
        </Block>
      ) : step === 2 ? (
        <Block title={t('taste.artistsTitle')} hint={t('taste.artistsHint')}>
          {artists.length ? (
            <View style={styles.bubbles}>
              {artists.map((a) => (
                <Pressable key={a.deezer_id} onPress={() => setArtists((l) => l.filter((x) => x.deezer_id !== a.deezer_id))} style={styles.bubble} accessibilityRole="button" accessibilityLabel={`${a.name} ✕`}>
                  {a.picture ? <Image source={{ uri: a.picture }} style={styles.bubblePic} /> : <View style={[styles.bubblePic, { backgroundColor: colors.surface }]} />}
                  <Text style={styles.bubbleName} numberOfLines={1}>
                    {a.name} ✕
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <ArtistSearch placeholder={t('taste.artistsSearch')} selected={artists.map((a) => a.deezer_id)} onPick={(a) => setArtists((l) => (l.some((x) => x.deezer_id === a.deezer_id) ? l : [...l, a]))} />
        </Block>
      ) : step === 3 ? (
        <Block title={t('taste.albumsTitle')} hint={t('taste.albumsHint')}>
          <View style={styles.top4}>
            {[0, 1, 2, 3].map((i) => (
              <Pressable key={i} style={styles.slot} onPress={() => albums[i] && setAlbums((l) => l.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={albums[i]?.title}>
                {albums[i] ? <Cover uri={albums[i].cover} size={200} style={{ width: '100%', height: '100%', borderWidth: 0 }} /> : <Text style={styles.slotNo}>{i + 1}</Text>}
              </Pressable>
            ))}
          </View>
          {albums.length < 4 ? <AlbumPicker placeholder={t('top4.searchPlaceholder')} onPick={addAlbum} busyMbid={busy} clearOnPick /> : null}
        </Block>
      ) : step === 4 ? (
        <>
          <Block title={t('taste.formatTitle')}>
            <Chips items={FORMATS.map((f) => ({ key: f, label: t(`taste.formats.${f}`) }))} selected={formats} onToggle={(k) => setFormats((l) => toggle(l, k))} />
          </Block>
          <Block title={t('taste.collectorTitle')}>
            <Chips single items={COLLECTOR.map((c) => ({ key: c, label: t(`taste.collector.${c}`) }))} selected={collector ? [collector] : []} onToggle={(k) => setCollector(collector === k ? null : k)} />
          </Block>
        </>
      ) : step === 5 ? (
        <>
          <Block title={t('taste.frequencyTitle')}>
            <Chips single items={FREQUENCY.map((c) => ({ key: c, label: t(`taste.frequency.${c}`) }))} selected={frequency ? [frequency] : []} onToggle={(k) => setFrequency(frequency === k ? null : k)} />
          </Block>
          <Block title={t('taste.discoveryTitle')}>
            <Chips items={DISCOVERY.map((c) => ({ key: c, label: t(`taste.discovery.${c}`) }))} selected={discovery} onToggle={(k) => setDiscovery((l) => toggle(l, k))} />
          </Block>
          <Block title={t('taste.decadesTitle')}>
            <Chips items={DECADES.map((d) => ({ key: d, label: `'${d.slice(2)}` }))} selected={decades} onToggle={(k) => setDecades((l) => toggle(l, k))} />
          </Block>
          <Block title={t('taste.concertsTitle')}>
            <Chips single items={CONCERTS.map((c) => ({ key: c, label: t(`taste.concerts.${c}`) }))} selected={concerts ? [concerts] : []} onToggle={(k) => setConcerts(concerts === k ? null : k)} />
          </Block>
        </>
      ) : (
        <Block title={t('taste.aboutTitle')}>
          <Text style={type.label}>{t('taste.ageTitle')}</Text>
          <Chips single items={AGES.map((a) => ({ key: a, label: t(`taste.ages.${a}`) }))} selected={age ? [age] : []} onToggle={(k) => setAge(age === k ? null : k)} />
          <Text style={[type.label, { marginTop: space.md }]}>{t('taste.cityTitle')}</Text>
          <TextInput value={city} onChangeText={setCity} placeholder={t('taste.cityPlaceholder')} placeholderTextColor={colors.textFaint} style={[styles.input, { outlineStyle: 'none' } as object]} maxLength={80} />
          <View style={{ marginTop: space.md }}>
            <ToggleRow label={t('taste.consent')} hint={t('taste.consentHint')} value={consent} onValueChange={setConsent} />
          </View>
        </Block>
      )}

      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
      <View style={{ gap: space.sm }}>
        <Button testID="taste-next" label={step < TOTAL ? t('taste.next') : t('taste.finish')} onPress={next} disabled={!canNext} loading={saving} />
        {step > 1 && step < TOTAL ? <Button variant="ghost" label={t('taste.skip')} onPress={() => setStep(step + 1)} /> : null}
        {step > 1 ? <Button variant="ghost" label={t('common.back')} onPress={() => setStep(step - 1)} /> : null}
      </View>
    </Screen>
  );
}

function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: 4 }}>
        <Text style={type.title}>{title}</Text>
        {hint ? <Text style={type.small}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function Chips({ items, selected, onToggle, single = false }: { items: { key: string; label: string }[]; selected: string[]; onToggle: (k: string) => void; single?: boolean }) {
  return (
    <View style={styles.chips} accessibilityRole={single ? 'radiogroup' : undefined}>
      {items.map((it) => {
        const on = selected.includes(it.key);
        return (
          <Pressable
            key={it.key}
            testID={`chip-${it.key}`}
            onPress={() => onToggle(it.key)}
            accessibilityRole={single ? 'radio' : 'checkbox'}
            accessibilityState={single ? { selected: on } : { checked: on }}
            style={[styles.chip, on && styles.chipOn]}
          >
            <Text style={[styles.chipText, on && { color: colors.accentText }]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function ArtistSearch({ placeholder, selected, onPick }: { placeholder: string; selected: number[]; onPick: (a: ArtistHit) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ArtistHit[]>([]);
  const [loading, setLoading] = useState(false);
  const req = useRef(0);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const id = ++req.current;
    setLoading(true);
    const h = setTimeout(async () => {
      const { data } = await supabase.functions.invoke<SearchAll>('catalog-search', { body: { q: q.trim() } });
      if (id !== req.current) return;
      setResults(data?.artists ?? []);
      setLoading(false);
    }, 250);
    return () => clearTimeout(h);
  }, [q]);
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput ref={inputRef} testID="taste-artist-input" value={q} onChangeText={setQ} placeholder={placeholder} placeholderTextColor={colors.textFaint} style={[styles.searchInput, { outlineStyle: 'none' } as object]} autoCapitalize="none" autoCorrect={false} />
        {loading ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
      </View>
      {results.slice(0, 6).map((a) => {
        const on = selected.includes(a.deezer_id);
        return (
          <Pressable key={a.deezer_id} testID={`taste-artist-${a.deezer_id}`} onPress={() => { onPick(a); setQ(''); setResults([]); inputRef.current?.focus(); }} disabled={on} style={styles.row} accessibilityRole="button" accessibilityLabel={a.name}>
            {a.picture ? <Image source={{ uri: a.picture }} style={styles.rowPic} /> : <View style={[styles.rowPic, { backgroundColor: colors.surface }]} />}
            <Text style={styles.rowName} numberOfLines={1}>
              {a.name}
            </Text>
            <Ionicons name={on ? 'checkmark-circle' : 'add-circle-outline'} size={22} color={on ? colors.success : colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  progressRow: { gap: space.sm },
  progress: { flexDirection: 'row', gap: 4 },
  groove: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.surfaceAlt },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  bubbles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  bubble: { width: 76, alignItems: 'center', gap: 4 },
  bubblePic: { width: 64, height: 64, borderRadius: 32 },
  bubbleName: { color: colors.text, fontSize: 12, textAlign: 'center' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: space.lg, minHeight: 48 },
  searchInput: { flex: 1, color: colors.text, fontSize: 16, paddingVertical: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 },
  rowPic: { width: 48, height: 48, borderRadius: 24 },
  rowName: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' },
  top4: { flexDirection: 'row', gap: space.sm },
  slot: { flex: 1, aspectRatio: 1, borderRadius: radius.sm, backgroundColor: colors.sleeve, borderWidth: 1, borderColor: colors.innerLine, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  slotNo: { color: colors.textFaint, fontSize: 22, fontWeight: '800' },
  input: { minHeight: 52, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.lg, color: colors.text, fontSize: 16 },
});
