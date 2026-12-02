import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import hi from './hi.json';

const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('mrrokesh.locale') : null;

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    hi: { translation: hi },
  },
  lng: stored === 'hi' ? 'hi' : 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export function setLocale(locale: 'en' | 'hi') {
  localStorage.setItem('mrrokesh.locale', locale);
  void i18n.changeLanguage(locale);
}

export default i18n;
