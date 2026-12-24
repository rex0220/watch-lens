import { useCallback, useEffect, useState } from 'react';
import { isLanguage, type Language, languageFor, TEXTS } from '../../text';
import { recall, remember } from './settings';

/** 画面の言語（UI-04）。初めはブラウザーの言語に合わせ、選んだら覚える。 */
export function useLanguage(): readonly [Language, (language: Language) => void] {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = recall('language');
    return isLanguage(saved) ? saved : languageFor(navigator.language);
  });
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = TEXTS[language].title;
  }, [language]);
  const choose = useCallback((next: Language): void => {
    remember('language', next);
    setLanguage(next);
  }, []);
  return [language, choose];
}
