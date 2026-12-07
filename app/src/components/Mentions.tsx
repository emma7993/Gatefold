import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

// Same rule as public.mentioned_usernames(): @ + 3-20 of [a-z0-9_.], not inside an email.
const MENTION = /(^|[^a-zA-Z0-9_.@])@([a-zA-Z0-9_.]{3,20})/g;

/** Text where @username opens that profile. */
export function MentionText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const parts: (string | { user: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const start = m.index! + m[1].length;
    if (start > last) parts.push(text.slice(last, start));
    parts.push({ user: m[2] });
    last = start + 1 + m[2].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <Text style={style}>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <Text
            key={i}
            style={styles.mention}
            onPress={() => router.push({ pathname: '/u/[username]', params: { username: p.user.toLowerCase() } })}
            accessibilityRole="link"
          >
            @{p.user}
          </Text>
        ),
      )}
    </Text>
  );
}

type Person = { id: string; username: string; display_name: string | null; avatar_url: string | null };

/** The @word being typed at the end of the text, if any. */
export function typingMention(text: string) {
  const m = /(?:^|\s)@([a-zA-Z0-9_.]{0,20})$/.exec(text);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Suggestions while typing "@…": people you follow first, then anyone whose
 * username starts with it. Picking one completes the mention.
 */
export function MentionSuggestions({ text, onPick }: { text: string; onPick: (next: string) => void }) {
  const { session } = useAuth();
  const me = session?.user.id;
  const q = typingMention(text);
  const [following, setFollowing] = useState<Person[] | null>(null);
  const [others, setOthers] = useState<Person[]>([]);

  useEffect(() => {
    if (q === null || !me || following) return;
    supabase
      .from('follows')
      .select('person:profiles!follows_followee_id_fkey(id, username, display_name, avatar_url)')
      .eq('follower_id', me)
      .limit(500)
      .returns<{ person: Person | null }[]>()
      .then(({ data }) => setFollowing((data ?? []).map((r) => r.person).filter((p): p is Person => Boolean(p?.username))));
  }, [q, me, following]);

  useEffect(() => {
    if (!q || q.length < 2) return setOthers([]);
    let alive = true;
    const timer = setTimeout(() => {
      supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url')
        .ilike('username', `${q.replace(/[%_]/g, (c) => `\\${c}`)}%`)
        .neq('id', me ?? '')
        .limit(6)
        .returns<Person[]>()
        .then(({ data }) => alive && setOthers(data ?? []));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, me]);

  if (q === null) return null;
  const mine = (following ?? []).filter((p) => p.username.startsWith(q) || p.display_name?.toLowerCase().startsWith(q));
  const seen = new Set(mine.map((p) => p.id));
  const list = [...mine, ...others.filter((p) => !seen.has(p.id))].slice(0, 5);
  if (!list.length) return null;

  return (
    <View style={styles.box} testID="mention-suggestions">
      {list.map((p) => (
        <Pressable
          key={p.id}
          testID={`mention-${p.username}`}
          onPress={() => onPick(text.replace(/@([a-zA-Z0-9_.]{0,20})$/, `@${p.username} `))}
          style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceAlt }]}
          accessibilityRole="button"
        >
          <Avatar url={p.avatar_url} name={p.display_name || p.username} size={28} />
          <Text style={styles.name} numberOfLines={1}>{p.display_name || p.username}</Text>
          <Text style={type.small} numberOfLines={1}>@{p.username}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  mention: { color: colors.accent, fontWeight: '600' },
  box: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: 8 },
  name: { color: colors.text, fontWeight: '600', fontSize: 14, flexShrink: 1 },
});
