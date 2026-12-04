import { useState } from 'react'

const CLAVE = 'legalcode:aviso-cookies'

function yaVisto() {
  try { return localStorage.getItem(CLAVE) === '1' } catch { return false }
}

/**
 * Aviso informativo, no un muro de consentimiento: LegalCode solo usa cookies necesarias.
 * Aparece una vez y no bloquea la página.
 */
export function AvisoCookies() {
  const [visible, setVisible] = useState(() => !yaVisto())
  if (!visible) return null
  const cerrar = () => {
    try { localStorage.setItem(CLAVE, '1') } catch { /* sin almacenamiento: vuelve a salir en la próxima visita */ }
    setVisible(false)
  }
  return (
    <section className="aviso-cookies" aria-label="Aviso de cookies">
      <p>Usamos solo cookies necesarias para mantener tu sesión y proteger los formularios. Sin publicidad ni análisis.</p>
      <div className="aviso-cookies__acciones">
        <a href="#/cookies">Más información</a>
        <button type="button" className="secondary-action" onClick={cerrar}>Entendido</button>
      </div>
    </section>
  )
}
