import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Button, EmptyState, Screen } from '@/components/ui';

// Feed: wired to get_feed() in the "Social" block.
export default function Home() {
  const { t } = useTranslation();
  return (
    <Screen>
      <EmptyState
        title={t('home.emptyTitle')}
        body={t('home.emptyBody')}
        action={<Button variant="secondary" label={t('tabs.search')} onPress={() => router.push('/search')} />}
      />
    </Screen>
  );
}
