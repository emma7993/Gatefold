import { useTranslation } from 'react-i18next';

import { EmptyState, Screen } from '@/components/ui';

// "Registrar" sheet: wired to log_listen() in the "Diario" block.
export default function Log() {
  const { t } = useTranslation();
  return (
    <Screen>
      <EmptyState title={t('tabs.log')} body={t('common.soon')} />
    </Screen>
  );
}
