import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { LanguageProvider } from './lib/i18n'
import './styles.css'

// Applied before the first render so a stored dark choice never flashes light first.
const storedTheme = window.localStorage.getItem('nazzel-theme')
document.documentElement.dataset.theme =
  storedTheme === 'dark' ? 'dark' : storedTheme === 'light' ? 'light' : 'light'

createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>
)
