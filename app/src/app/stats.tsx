import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Screen, Section } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Summary = {
  users_total: number;
  users_new_7d: number;
  active_1d: number;
  active_7d: number;
  active_30d: number;
  retention_d7: number | null;
  activation: number | null;
  avg_session_min: number | null;
  daily: { day: string; users: number; sessions: number }[];
  screens: { screen: string; views: number; users: number }[];
  events: { name: string; count: number; users: number }[];
};

/** Team only: how Gatefold is being used (from public.app_events). */
export default function Stats() {
  const { t } = useTranslation();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const { data: d, error: e } = await supabase.rpc('analytics_summary', { p_days: days });
    if (e) setError(friendlyError(e));
    else setData(d as Summary);
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const pct = (v: number | null) => (v === null || v === undefined ? '—' : `${v}%`);
  const max = Math.max(1, ...(data?.daily ?? []).map((d) => d.users));

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: t('stats.title') }} />
      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
      {!data ? (
        error ? null : <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
      ) : (
        <>
          <View style={styles.grid} testID="stats-kpis">
            <Kpi label={t('stats.users')} value={data.users_total} hint={t('stats.new7d', { count: data.users_new_7d })} />
            <Kpi label={t('stats.active1d')} value={data.active_1d} />
            <Kpi label={t('stats.active7d')} value={data.active_7d} />
            <Kpi label={t('stats.active30d')} value={data.active_30d} />
            <Kpi label={t('stats.retention')} value={pct(data.retention_d7)} hint={t('stats.retentionHint')} />
            <Kpi label={t('stats.activation')} value={pct(data.activation)} hint={t('stats.activationHint')} />
            <Kpi label={t('stats.session')} value={data.avg_session_min === null ? '—' : `${data.avg_session_min} min`} />
          </View>

          <Section title={t('stats.daily')}>
            <View style={styles.rangeRow}>
              {[7, 30, 90].map((n) => (
                <Pressable key={n} onPress={() => setDays(n)} style={[styles.range, days === n && styles.rangeOn]} accessibilityRole="radio" accessibilityState={{ selected: days === n }}>
                  <Text style={[styles.rangeText, days === n && { color: colors.accentText }]}>{t('stats.days', { count: n })}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.chart} accessibilityLabel={t('stats.daily')}>
              {data.daily.map((d) => (
                <View key={d.day} style={styles.barWrap}>
                  <View style={[styles.bar, { height: `${Math.max(2, (d.users / max) * 100)}%` }]} />
                </View>
              ))}
            </View>
            <Text style={type.small}>
              {t('stats.chartHint', { max, from: data.daily[0]?.day ?? '', to: data.daily.at(-1)?.day ?? '' })}
            </Text>
          </Section>

          <Section title={t('stats.screens')}>
            {data.screens.length ? (
              data.screens.map((s) => <Row key={s.screen} label={s.screen} value={`${s.views} · ${t('stats.people', { count: s.users })}`} />)
            ) : (
              <Text style={type.small}>{t('stats.empty')}</Text>
            )}
          </Section>

          <Section title={t('stats.events')}>
            {data.events.length ? (
              data.events.map((e) => <Row key={e.name} label={t(`stats.event.${e.name}`, { defaultValue: e.name })} value={`${e.count} · ${t('stats.people', { count: e.users })}`} />)
            ) : (
              <Text style={type.small}>{t('stats.empty')}</Text>
            )}
          </Section>
          <Text style={type.small}>{t('stats.privacy')}</Text>
        </>
      )}
    </Screen>
  );
}

function Kpi({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <View style={styles.kpi}>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={type.small}>{label}</Text>
      {hint ? <Text style={[type.small, { fontSize: 11 }]}>{hint}</Text> : null}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={[type.body, { flex: 1 }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={type.small}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  kpi: { flexGrow: 1, flexBasis: '45%', padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 2 },
  kpiValue: { color: colors.text, fontSize: 26, fontWeight: '800' },
  rangeRow: { flexDirection: 'row', gap: space.sm },
  range: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  rangeOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  rangeText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  chart: { height: 120, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  barWrap: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { backgroundColor: colors.accent, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 4 },
});
