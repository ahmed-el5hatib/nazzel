import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { arForStored, splitBi, stripIpcPrefix } from '../../../shared/i18n-error'

export type Lang = 'ar' | 'en'

/**
 * Two languages, written where the words are used.
 *
 * `t('عربي', 'English')` keeps a string and its translation side by side, so a
 * missing translation is impossible and nothing has to be looked up in a table
 * far from the sentence it belongs to. Arabic is the default; the choice is
 * remembered in the window.
 */
export type Translate = (ar: string, en: string) => string

interface I18n {
  lang: Lang
  setLang: (lang: Lang) => void
  t: Translate
}

const STORAGE_KEY = 'nazzel-lang'

const I18nContext = createContext<I18n>({
  lang: 'ar',
  setLang: () => {},
  t: (ar) => ar
})

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored === 'en' ? 'en' : 'ar'
  })

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    window.localStorage.setItem(STORAGE_KEY, next)
  }, [])

  useEffect(() => {
    // The layout stays left to right either way: the window is built around it,
    // and flipping it for Arabic would move every control.
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo<I18n>(
    () => ({ lang, setLang, t: (ar, en) => (lang === 'en' ? en : ar) }),
    [lang, setLang]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18n {
  return useContext(I18nContext)
}

/**
 * For a message that came from the main process: it may carry both languages,
 * and Electron may have wrapped it in its own prefix on the way here.
 */
export function localize(message: string, lang: Lang): string {
  const halves = splitBi(message)
  if (halves) return stripIpcPrefix(lang === 'en' ? halves.en : halves.ar)
  const plain = stripIpcPrefix(message)
  // A message stored before the engine wrote both halves is English only.
  // Rows keep their text across versions, so an old failure would read English
  // in an Arabic window for as long as it stays in the list.
  if (lang === 'ar' && !ARABIC.test(plain)) return arForStored(plain) ?? plain
  return plain
}

const ARABIC = /[\u0600-\u06FF]/
