import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './en';
import es from './es';

const deviceLanguage = getLocales()[0]?.languageCode ?? 'es';

i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: deviceLanguage === 'en' ? 'en' : 'es', // Spanish first: launch market is MX/LatAm
  fallbackLng: 'es',
  interpolation: { escapeValue: false },
});

export default i18n;
