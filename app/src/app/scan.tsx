import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button, Screen } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Status = 'idle' | 'looking' | 'notFound' | 'error';

export default function Scan() {
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const [status, setStatus] = useState<Status>('idle');
  const [manual, setManual] = useState('');
  const busy = useRef(false);

  async function lookup(raw: string) {
    const code = raw.replace(/\D/g, '');
    if (busy.current || code.length < 8) return;
    busy.current = true;
    setStatus('looking');
    const { data, error } = await supabase.functions.invoke<{ id: string; release_id: string | null; format: string | null }>('catalog-barcode', {
      body: { code },
    });
    if (error || !data?.id) {
      const httpStatus = (error as { context?: { status?: number } } | null)?.context?.status;
      setStatus(httpStatus === 404 ? 'notFound' : 'error');
      // allow another scan after a moment
      setTimeout(() => (busy.current = false), 1500);
      return;
    }
    router.replace({
      pathname: '/add-to-collection',
      params: { albumId: data.id, ...(data.release_id ? { releaseId: data.release_id } : {}), ...(data.format ? { format: data.format } : {}) },
    });
  }

  function onScanned(result: BarcodeScanningResult) {
    lookup(result.data);
  }

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: t('scan.title') }} />
      <Text style={type.small}>{t('scan.hint')}</Text>

      <View style={styles.cameraBox}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'upc_a', 'ean8', 'upc_e'] }}
            onBarcodeScanned={status === 'looking' ? undefined : onScanned}
          />
        ) : (
          <View style={styles.permission}>
            <Text style={[type.small, { textAlign: 'center' }]}>{t('scan.permission')}</Text>
            <Button label={t('scan.allow')} onPress={requestPermission} />
          </View>
        )}
        {/* aiming guide */}
        {permission?.granted ? <View pointerEvents="none" style={styles.guide} /> : null}
        {status === 'looking' ? (
          <View style={[StyleSheet.absoluteFill, styles.overlay]}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[type.body, { marginTop: space.sm }]}>{t('scan.looking')}</Text>
          </View>
        ) : null}
      </View>

      {status === 'notFound' ? (
        <View style={{ gap: space.sm }}>
          <Text style={[type.small, { color: colors.star }]}>{t('scan.notFound')}</Text>
          <Button variant="secondary" label={t('tabs.search')} onPress={() => router.replace('/search')} />
        </View>
      ) : null}
      {status === 'error' ? <Text style={[type.small, { color: colors.danger }]}>{t('scan.error')}</Text> : null}

      <Text style={type.label}>{t('scan.manual')}</Text>
      <View style={styles.manualRow}>
        <TextInput
          testID="barcode-input"
          value={manual}
          onChangeText={(v) => setManual(v.replace(/\D/g, '').slice(0, 14))}
          placeholder={t('scan.manualPlaceholder')}
          placeholderTextColor={colors.textFaint}
          keyboardType="number-pad"
          style={[styles.manualInput, { outlineStyle: 'none' } as object]}
          onSubmitEditing={() => lookup(manual)}
          returnKeyType="search"
        />
        <Button testID="barcode-search" label={t('scan.search')} onPress={() => lookup(manual)} disabled={manual.length < 8} loading={status === 'looking'} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cameraBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.inner,
    borderWidth: 1,
    borderColor: colors.innerLine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permission: { padding: space.xl, gap: space.lg, alignItems: 'stretch', width: '100%' },
  guide: { position: 'absolute', width: '76%', height: '34%', borderWidth: 2, borderColor: colors.accent, borderRadius: radius.md },
  overlay: { backgroundColor: 'rgba(11,11,12,0.75)', alignItems: 'center', justifyContent: 'center' },
  manualRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  manualInput: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.lg,
    color: colors.text,
    fontSize: 18,
    letterSpacing: 1,
  },
});
