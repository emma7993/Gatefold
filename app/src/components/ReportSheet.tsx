import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

export type ReportTarget = 'profile' | 'review' | 'comment' | 'collection';
const REASONS = ['spam', 'harassment', 'inappropriate', 'impersonation', 'other'] as const;

/** Bottom sheet with a list of actions ("•••"). */
export function ActionSheet({
  visible,
  onClose,
  actions,
}: {
  visible: boolean;
  onClose: () => void;
  actions: { label: string; icon: keyof typeof Ionicons.glyphMap; danger?: boolean; onPress: () => void; testID?: string }[];
}) {
  const { t } = useTranslation();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.cancel')} />
      <View style={styles.sheet}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            testID={a.testID}
            onPress={() => {
              onClose();
              a.onPress();
            }}
            style={styles.action}
            accessibilityRole="button"
          >
            <Ionicons name={a.icon} size={20} color={a.danger ? colors.danger : colors.text} />
            <Text style={[styles.actionText, a.danger && { color: colors.danger }]}>{a.label}</Text>
          </Pressable>
        ))}
        <Pressable onPress={onClose} style={[styles.action, { justifyContent: 'center' }]} accessibilityRole="button">
          <Text style={[styles.actionText, { color: colors.textMuted }]}>{t('common.cancel')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** "Reportar": reason + optional details → reports table (the team reviews them). */
export function ReportSheet({ target, onClose }: { target: { type: ReportTarget; id: string } | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<(typeof REASONS)[number] | null>(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setReason(null);
    setDetails('');
    setDone(false);
    setError(null);
    onClose();
  }

  async function send() {
    if (!target || !reason) return;
    setSending(true);
    setError(null);
    const { data: auth } = await supabase.auth.getUser();
    const text = [t(`report.reasons.${reason}`), details.trim()].filter(Boolean).join(' — ').slice(0, 1000);
    const { error: e } = await supabase.from('reports').insert({ reporter_id: auth.user?.id, target_type: target.type, target_id: target.id, reason: text });
    setSending(false);
    // Already reported (one open report per thing): treat as done.
    if (e && e.code !== '23505') return setError(friendlyError(e));
    setDone(true);
  }

  return (
    <Modal visible={Boolean(target)} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={t('common.cancel')} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.bottom} pointerEvents="box-none">
        <View style={[styles.sheet, styles.inFlow, { gap: space.md, padding: space.xl }]}>
          {done ? (
            <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
              <Ionicons name="shield-checkmark" size={36} color={colors.success} />
              <Text style={type.title}>{t('report.thanks')}</Text>
              <Text style={[type.small, { textAlign: 'center' }]}>{t('report.thanksBody')}</Text>
              <Button label={t('common.done')} onPress={close} />
            </View>
          ) : (
            <>
              <Text style={type.title}>{target ? t(`report.title.${target.type}`) : ''}</Text>
              <Text style={type.small}>{t('report.hint')}</Text>
              {REASONS.map((r) => (
                <Pressable key={r} testID={`report-${r}`} onPress={() => setReason(r)} style={[styles.reason, reason === r && styles.reasonOn]} accessibilityRole="radio" accessibilityState={{ selected: reason === r }}>
                  <Ionicons name={reason === r ? 'radio-button-on' : 'radio-button-off'} size={18} color={reason === r ? colors.accent : colors.textMuted} />
                  <Text style={styles.reasonText}>{t(`report.reasons.${r}`)}</Text>
                </Pressable>
              ))}
              <TextInput
                testID="report-details"
                value={details}
                onChangeText={setDetails}
                placeholder={t('report.details')}
                placeholderTextColor={colors.textFaint}
                multiline
                maxLength={800}
                style={styles.input}
              />
              {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
              <Button testID="report-send" label={t('report.send')} onPress={send} loading={sending} disabled={!reason} />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingVertical: space.sm, paddingBottom: space.xl, maxWidth: 640, alignSelf: 'center', width: '100%' },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  inFlow: { position: 'relative', maxHeight: '90%' },
  action: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingHorizontal: space.xl },
  actionText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  reasonOn: { borderColor: colors.accent },
  reasonText: { color: colors.text, fontSize: 15 },
  input: { minHeight: 70, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, color: colors.text, padding: space.md, fontSize: 15, textAlignVertical: 'top' },
});
