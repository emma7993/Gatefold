import { useTranslation } from 'react-i18next';

import { EmptyState, Field, Screen } from '@/components/ui';

// Album/user search: wired to the catalog-search Edge Function in the "Catálogo" block.
export default function Search() {
  const { t } = useTranslation();
  return (
    <Screen>
      <Field placeholder={t('search.placeholder')} editable={false} accessibilityHint={t('common.soon')} />
      <EmptyState title={t('common.soon')} />
    </Screen>
  );
}
