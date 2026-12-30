import './trustedTypes'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { applyAccent } from './lib/accent'
import { isInstalled } from './lib/deviceName'
import { applyTextSize, watchTextSize } from './lib/textSize'
import { applyTheme, watchSystemTheme } from './lib/theme'
import { updateReady, watchForReload } from './lib/updates'

if (isInstalled()) document.documentElement.classList.add('standalone')

applyAccent()
applyTheme()
watchSystemTheme()
applyTextSize()
watchTextSize()
watchForReload()
registerSW({ immediate: true, onNeedReload: updateReady })

// iOS can leave the page scrolled after the keyboard closes, which pushes the
// layout up. Snap back once focus leaves a text field.
document.addEventListener('focusout', () => {
  setTimeout(() => {
    const el = document.activeElement
    if (!el || !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) window.scrollTo(0, 0)
  }, 50)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
