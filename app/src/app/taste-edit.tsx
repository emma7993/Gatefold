import { router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { TasteQuiz } from '@/components/TasteQuiz';

// The questionnaire for people who already have an account (Inicio, Ajustes).
export default function TasteEdit() {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ title: t('taste.edit') }} />
      <TasteQuiz onDone={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </>
  );
}
