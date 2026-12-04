import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { PanelAccesibilidad } from './accesibilidad/PanelAccesibilidad'
import { iniciarPreferencias } from './accesibilidad/preferencias'
import { AvisoCookies } from './components/AvisoCookies'
import { BotonArriba } from './components/BotonArriba'
import './styles.css'

iniciarPreferencias()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <PanelAccesibilidad />
    <BotonArriba />
    <AvisoCookies />
  </StrictMode>,
)
