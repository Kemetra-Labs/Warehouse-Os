import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/almarai/400.css'
import '@fontsource/almarai/700.css'
import '@fontsource/almarai/800.css'
import './ui/tokens.css'
import { App } from './app/App'
import { AskMode } from './training/AskMode'
import { currentMode, isTraining, keepToMode } from './training/mode'
import './training/training.css'

const container = document.getElementById('root')
if (!container) {
  throw new Error('Root element #root not found')
}

keepToMode()
// The frame around the screen and the word across the paper (training.css).
if (isTraining()) document.documentElement.dataset.training = 'true'

createRoot(container).render(
  <StrictMode>{currentMode() === 'ask' ? <AskMode /> : <App />}</StrictMode>,
)
