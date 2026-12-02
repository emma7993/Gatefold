import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Cover } from '@/components/Cover';
import { supabase } from '@/lib/supabase';
import { albumKey } from '@/lib/albums';
import type { SearchAll, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

/** Search box + results; calls onPick with the chosen result (import is up to the caller). */
export function AlbumPicker({
  placeholder,
  hint,
  onPick,
  busyMbid,
  autoFocus = false,
  clearOnPick = false,
}: {
  placeholder: string;
  hint?: string;
  onPick: (r: SearchResult) => void;
  busyMbid?: string | null;
  autoFocus?: boolean;
  /** Empty the box after a pick so the next search can be typed right away. */
  clearOnPick?: boolean;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const req = useRef(0);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  function pick(r: SearchResult) {
    onPick(r);
    if (clearOnPick) {
      setQ('');
      setResults([]);
      inputRef.current?.focus();
    }
  }

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    const id = ++req.current;
    setLoading(true);
    const h = setTimeout(async () => {
      const { data } = await supabase.functions.invoke<SearchAll>('catalog-search', { body: { q: query } });
      if (id !== req.current) return;
      setResults(data?.albums ?? []);
      setLoading(false);
    }, 250);
    return () => clearTimeout(h);
  }, [q]);

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.box}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          ref={inputRef}
          testID="picker-input"
          value={q}
          onChangeText={setQ}
          placeholder={placeholder}
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.accent}
          style={[styles.input, { outlineStyle: 'none' } as object]}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          accessibilityLabel={placeholder}
        />
        {loading ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
      </View>
      {hint && !q ? <Text style={type.small}>{hint}</Text> : null}
      {results.slice(0, 8).map((r) => (
        <Pressable
          key={albumKey(r)}
          testID={`pick-${albumKey(r)}`}
          onPress={() => pick(r)}
          disabled={Boolean(busyMbid)}
          style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel={`${r.title} — ${r.artist_credit}`}
        >
          <Cover uri={r.cover_thumb_url} size={48} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>
              {r.title}
            </Text>
            <Text style={type.small} numberOfLines={1}>
              {[r.artist_credit, r.year].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {busyMbid === albumKey(r) ? <ActivityIndicator color={colors.accent} /> : <Ionicons name="add-circle-outline" size={22} color={colors.textMuted} />}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    minHeight: 48,
  },
  input: { flex: 1, color: colors.text, fontSize: 16, paddingVertical: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
});
