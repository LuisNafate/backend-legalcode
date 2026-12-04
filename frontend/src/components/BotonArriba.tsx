import { useEffect, useState } from 'react'

/** Aparece tras bajar más de una pantalla y medio; lleva al inicio y deja el foco en el título. */
export function BotonArriba() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let pendiente = 0
    const revisar = () => {
      pendiente = 0
      setVisible(window.scrollY > window.innerHeight * 1.5)
    }
    const alDesplazar = () => { if (!pendiente) pendiente = requestAnimationFrame(revisar) }
    window.addEventListener('scroll', alDesplazar, { passive: true })
    return () => { window.removeEventListener('scroll', alDesplazar); cancelAnimationFrame(pendiente) }
  }, [])
  if (!visible) return null
  const subir = () => {
    window.scrollTo({ top: 0 })
    const titulo = document.querySelector<HTMLElement>('h1')
    if (!titulo) return
    titulo.setAttribute('tabindex', '-1')
    titulo.focus({ preventScroll: true })
  }
  return <button type="button" className="boton-arriba" onClick={subir}>Volver arriba</button>
}
