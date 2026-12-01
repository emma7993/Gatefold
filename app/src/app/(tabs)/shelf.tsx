import { useTranslation } from 'react-i18next';

import { EmptyState, Screen } from '@/components/ui';

// Estante (physical collection): barcode scanner + editions in the "Estante" block.
export default function Shelf() {
  const { t } = useTranslation();
  return (
    <Screen>
      <EmptyState title={t('tabs.shelf')} body={t('shelf.emptyBody')} />
    </Screen>
  );
}
