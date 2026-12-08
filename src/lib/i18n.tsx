import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  CATEGORY_MAP,
  DIFFICULTY_LABELS,
  DIFFICULTY_LABELS_EN,
  type Achievement,
  type AppLanguage,
  type ClientQuestion,
  type Difficulty,
} from '../../shared/types';
import { trackEvent } from './analytics';

const LANG_STORAGE_KEY = 'mb_lang';

interface LanguageContextValue {
  lang: AppLanguage;
  isEn: boolean;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'he',
  isEn: false,
  setLang: () => {},
  toggleLang: () => {},
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  // Default is ALWAYS Hebrew ('he'), unless the player explicitly selected 'en'
  const [lang, setLangState] = useState<AppLanguage>(() => {
    try {
      return localStorage.getItem(LANG_STORAGE_KEY) === 'en' ? 'en' : 'he';
    } catch {
      return 'he';
    }
  });

  useEffect(() => {
    const isAdmin = window.location.pathname.startsWith('/admin');
    const effectiveLang: AppLanguage = isAdmin ? 'he' : lang;
    document.documentElement.setAttribute('lang', effectiveLang);
    document.documentElement.setAttribute('dir', effectiveLang === 'en' ? 'ltr' : 'rtl');
    document.title = effectiveLang === 'en' ? '100 a Day - Daily Trivia' : 'מאה ביום - טריוויה יומית';
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    trackEvent('language_changed', { language: next });
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLanguage = prev === 'he' ? 'en' : 'he';
      trackEvent('language_changed', { language: next });
      return next;
    });
  }, []);

  return (
    <LanguageContext.Provider value={{ lang, isEn: lang === 'en', setLang, toggleLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function getQuestionPrompt(q: ClientQuestion, lang: AppLanguage): string {
  return lang === 'en' && q.promptEn ? q.promptEn : q.prompt;
}

export function getQuestionOptions(q: ClientQuestion, lang: AppLanguage): [string, string, string, string] {
  if (lang === 'en' && q.optionsEn && q.optionsEn.length === 4) {
    return q.optionsEn;
  }
  return q.options;
}

export function getQuestionExplanation(q: ClientQuestion, lang: AppLanguage): string {
  if (lang === 'en' && q.explanationEn) return q.explanationEn;
  return q.explanation ?? '';
}

export function getQuestionSource(q: ClientQuestion, lang: AppLanguage): string {
  if (lang === 'en' && q.sourceNameEn) return q.sourceNameEn;
  return q.sourceName ?? '';
}

export function getCategoryLabel(categoryId: string, lang: AppLanguage, fallbackHe?: string): string {
  const cat = CATEGORY_MAP[categoryId];
  if (!cat) return fallbackHe ?? categoryId;
  return lang === 'en' ? cat.nameEn : cat.nameHe;
}

export function getDifficultyLabel(diff: Difficulty, lang: AppLanguage): string {
  return lang === 'en' ? DIFFICULTY_LABELS_EN[diff] : DIFFICULTY_LABELS[diff];
}

const AVATAR_LABELS_EN: Record<string, string> = {
  owl: 'Wise Owl',
  fox: 'Desert Fox',
  turtle: 'Sea Turtle',
  cat: 'Street Cat',
  hoopoe: 'Hoopoe',
  flamingo: 'Flamingo',
  hedgehog: 'Hedgehog',
  dolphin: 'Dolphin',
};

export function getAvatarLabel(avatarId: string, lang: AppLanguage, labelHe: string): string {
  return lang === 'en' ? (AVATAR_LABELS_EN[avatarId] ?? labelHe) : labelHe;
}

const ACHIEVEMENTS_EN: Record<string, { title: string; description: string }> = {
  first_round: {
    title: 'First Round',
    description: 'Complete your first 10 questions',
  },
  full_century: {
    title: 'Full Century',
    description: 'Complete all 100 questions of a single day',
  },
  streak_10: {
    title: '10 in a Row',
    description: 'Answer 10 questions right in a row',
  },
  streak_25: {
    title: 'Unstoppable',
    description: 'Answer 25 questions right in a row',
  },
  score_750: {
    title: 'Trivia Ace',
    description: 'Reach 750+ points in a single day',
  },
  days_7: {
    title: 'Week of Trivia',
    description: 'Play 7 days in a row',
  },
  perfect_1000: {
    title: 'Perfect 1,000',
    description: 'Answer all 100 questions right in one day',
  },
};

export function getAchievementCopy(a: Achievement, lang: AppLanguage): { title: string; description: string } {
  if (lang === 'en' && ACHIEVEMENTS_EN[a.id]) {
    return ACHIEVEMENTS_EN[a.id];
  }
  return { title: a.title, description: a.description };
}
