import { Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Screen } from '@/components/ui';
import { PRIVACY, TERMS } from '@/lib/legal';
import { colors, space, type } from '@/theme';

// Aviso de privacidad (/legal/privacy) and Términos (/legal/terms). Public: no sign-in needed.
export default function LegalScreen() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const d = doc === 'terms' ? TERMS : PRIVACY;
  return (
    <Screen scroll style={{ gap: space.md, paddingBottom: space.xxl * 2, maxWidth: 720, alignSelf: 'center', width: '100%' }}>
      <Stack.Screen options={{ title: d.title }} />
      <Text style={[type.display, { fontSize: 28 }]}>{d.title}</Text>
      <Text style={type.small}>{d.intro}</Text>
      {d.blocks.map((b, i) => (
        <View key={i} style={{ gap: space.xs }}>
          {b.h ? <Text style={styles.h}>{b.h}</Text> : null}
          {b.p ? <Text style={styles.p}>{b.p}</Text> : null}
          {b.list?.map((li, j) => (
            <View key={j} style={styles.li}>
              <Text style={styles.p}>•</Text>
              <Text style={[styles.p, { flex: 1 }]}>{li}</Text>
            </View>
          ))}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  h: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: space.md },
  p: { color: colors.textMuted, fontSize: 15, lineHeight: 22 },
  li: { flexDirection: 'row', gap: space.sm, paddingLeft: space.xs },
});
