import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { localDate } from '@/lib/albums';
import { colors, radius, space, type } from '@/theme';

/** "2026-12-08" → "08/12/2026" */
export function isoToDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** "08/12/2026" → "2026-12-08", or null when it isn't a real date. */
export function displayToIso(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Keeps only digits and puts the slashes in as you type: 0812 → 08/12/ */
export function maskDate(text: string, previous: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  const deleting = text.length < previous.length;
  let out = digits.slice(0, 2);
  if (digits.length > 2) out += '/' + digits.slice(2, 4);
  if (digits.length > 4) out += '/' + digits.slice(4);
  // Typing: add the slash right after DD and MM so the next digit lands in place.
  if (!deleting && (digits.length === 2 || digits.length === 4)) out += '/';
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/**
 * Date input written as DD/MM/AAAA (slashes added automatically) with a
 * calendar button. `value`/`onChange` use ISO dates ("" while incomplete).
 */
export function DateField({
  value,
  onChange,
  label,
  allowFuture = false,
  testID,
}: {
  value: string;
  onChange: (iso: string) => void;
  label?: string;
  allowFuture?: boolean;
  testID?: string;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(isoToDisplay(value));
  const [open, setOpen] = useState(false);

  // Follow changes made from outside (e.g. the calendar or a prefill).
  useEffect(() => {
    if (value && displayToIso(text) !== value) setText(isoToDisplay(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const iso = displayToIso(text);
  const future = Boolean(iso && !allowFuture && iso > localDate(0));
  const invalid = text.length === 10 && (!iso || future);

  function type_(next: string) {
    const masked = maskDate(next, text);
    setText(masked);
    const parsed = displayToIso(masked);
    onChange(parsed && (allowFuture || parsed <= localDate(0)) ? parsed : '');
  }

  return (
    <View style={{ gap: space.xs }}>
      {label ? <Text style={type.label}>{label}</Text> : null}
      <View style={[styles.box, invalid && { borderColor: colors.danger }]}>
        <TextInput
          testID={testID}
          value={text}
          onChangeText={type_}
          placeholder={t('date.placeholder')}
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.accent}
          keyboardType="number-pad"
          inputMode="numeric"
          maxLength={10}
          style={styles.input}
          accessibilityLabel={label ?? t('date.placeholder')}
        />
        <Pressable
          testID={testID ? `${testID}-calendar` : undefined}
          onPress={() => setOpen(true)}
          hitSlop={8}
          style={styles.calButton}
          accessibilityRole="button"
          accessibilityLabel={t('date.openCalendar')}
        >
          <Ionicons name="calendar-outline" size={20} color={colors.accent} />
        </Pressable>
      </View>
      {invalid ? <Text style={[type.small, { color: colors.danger }]}>{future ? t('date.future') : t('date.invalid')}</Text> : null}
      <CalendarModal
        visible={open}
        value={iso ?? (value || localDate(0))}
        allowFuture={allowFuture}
        onClose={() => setOpen(false)}
        onPick={(d) => {
          setText(isoToDisplay(d));
          onChange(d);
          setOpen(false);
        }}
      />
    </View>
  );
}

function CalendarModal({
  visible,
  value,
  allowFuture,
  onClose,
  onPick,
}: {
  visible: boolean;
  value: string;
  allowFuture: boolean;
  onClose: () => void;
  onPick: (iso: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [y0, m0] = value.split('-').map(Number);
  const [year, setYear] = useState(y0);
  const [month, setMonth] = useState(m0 - 1);
  const today = localDate(0);

  useEffect(() => {
    if (!visible) return;
    const [y, m] = value.split('-').map(Number);
    setYear(y);
    setMonth(m - 1);
  }, [visible, value]);

  const title = useMemo(() => {
    const s = new Date(year, month, 1).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }, [year, month, i18n.language]);

  // Week starts on Monday. 2024-01-01 was a Monday.
  const weekdays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(i18n.language, { weekday: 'narrow' }).toUpperCase()),
    [i18n.language],
  );

  const cells = useMemo(() => {
    const first = (new Date(year, month, 1).getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    return [...Array<number | null>(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  }, [year, month]);

  function shift(delta: number) {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  }
  const next = new Date(year, month + 1, 1);
  const nextDisabled = !allowFuture && isoOf(next.getFullYear(), next.getMonth(), 1) > today;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('date.close')}>
        <Pressable style={styles.sheet} onPress={() => {}} testID="calendar">
          <View style={styles.header}>
            <Pressable onPress={() => shift(-12)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('date.prevYear')}>
              <Ionicons name="play-back" size={16} color={colors.textMuted} />
            </Pressable>
            <Pressable testID="calendar-prev" onPress={() => shift(-1)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('date.prevMonth')}>
              <Ionicons name="chevron-back" size={22} color={colors.text} />
            </Pressable>
            <Text style={styles.title} testID="calendar-title">
              {title}
            </Text>
            <Pressable testID="calendar-next" onPress={() => !nextDisabled && shift(1)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('date.nextMonth')} accessibilityState={{ disabled: nextDisabled }}>
              <Ionicons name="chevron-forward" size={22} color={nextDisabled ? colors.textFaint : colors.text} />
            </Pressable>
            <Pressable onPress={() => shift(12)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('date.nextYear')}>
              <Ionicons name="play-forward" size={16} color={colors.textMuted} />
            </Pressable>
          </View>
          <View style={styles.grid}>
            {weekdays.map((w, i) => (
              <Text key={`w${i}`} style={styles.weekday}>
                {w}
              </Text>
            ))}
            {cells.map((d, i) => {
              if (d === null) return <View key={`e${i}`} style={styles.cell} />;
              const iso = isoOf(year, month, d);
              const disabled = !allowFuture && iso > today;
              const selected = iso === value;
              const isToday = iso === today;
              return (
                <Pressable
                  key={iso}
                  testID={`day-${iso}`}
                  disabled={disabled}
                  onPress={() => onPick(iso)}
                  style={styles.cell}
                  accessibilityRole="button"
                  accessibilityState={{ disabled, selected }}
                >
                  <View style={[styles.day, selected && styles.daySelected, isToday && !selected && styles.dayToday]}>
                    <Text style={[styles.dayText, disabled && { color: colors.textFaint }, selected && { color: colors.accentText, fontWeight: '700' }]}>{d}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.footer}>
            <Pressable onPress={() => onPick(today)} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>{t('log.today')}</Text>
            </Pressable>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.link, { color: colors.textMuted }]}>{t('date.close')}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingLeft: space.md,
  },
  input: { flex: 1, color: colors.text, fontSize: 17, paddingVertical: space.md, letterSpacing: 1, fontVariant: ['tabular-nums'] },
  calButton: { paddingHorizontal: space.md, paddingVertical: space.md },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  sheet: { width: '100%', maxWidth: 360, backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 17, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', color: colors.textMuted, fontSize: 12, fontWeight: '600', paddingBottom: space.xs },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  daySelected: { backgroundColor: colors.accent },
  dayToday: { borderWidth: 1, borderColor: colors.accent },
  dayText: { color: colors.text, fontSize: 15 },
  footer: { flexDirection: 'row', justifyContent: 'space-between' },
  link: { color: colors.accent, fontWeight: '600', fontSize: 15 },
});
