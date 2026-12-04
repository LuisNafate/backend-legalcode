import { useEffect, useRef } from 'react'
import { useMovimientoReducido } from './piezas'

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const suavizar = (p: number) => (p < .5 ? 2 * p * p : 1 - ((-2 * p + 2) ** 2) / 2)

/**
 * Lex a pantalla completa que se encoge hasta un póster centrado mientras se hace scroll.
 * El progreso sale del recorrido de la sección (sin animación por tiempo) y se invierte al subir.
 * Lex no se recorta ni se cubre: el trazo pasa por los márgenes del póster (manual, p. 13).
 */
export function PosterLex({ despues }: { despues: string }) {
  const pista = useRef<HTMLDivElement>(null)
  const marco = useRef<HTMLDivElement>(null)
  const reducido = useMovimientoReducido()

  useEffect(() => {
    const runway = pista.current
    const frame = marco.current
    if (!runway || !frame) return
    const pintar = (p: number) => {
      const t = suavizar(p)
      frame.style.setProperty('--t', String(t))
      frame.style.setProperty('--banda', `${(p - .5) * frame.clientWidth * .4}px`)
      frame.style.setProperty('--trazo', String(1 - clamp01((p - .45) / .5)))
      frame.style.setProperty('--trazo-opacidad', String(clamp01((p - .4) / .2)))
    }
    if (reducido) {
      pintar(1)
      return
    }
    let pendiente = 0
    const medir = () => {
      pendiente = 0
      const recorrido = runway.offsetHeight - frame.clientHeight
      pintar(recorrido > 0 ? clamp01(-runway.getBoundingClientRect().top / recorrido) : 1)
    }
    const programar = () => { if (!pendiente) pendiente = requestAnimationFrame(medir) }
    window.addEventListener('scroll', programar, { passive: true })
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(programar)
    observador?.observe(runway)
    document.fonts?.ready.then(programar)
    medir()
    return () => {
      window.removeEventListener('scroll', programar)
      observador?.disconnect()
      cancelAnimationFrame(pendiente)
    }
  }, [reducido])

  return (
    <section className={`poster${reducido ? ' poster--estatico' : ''}`} aria-labelledby="poster-titulo">
      <a className="poster__saltar" href={`#${despues}`} onClick={(evento) => {
        evento.preventDefault()
        const destino = document.getElementById(despues)
        destino?.scrollIntoView({ block: 'start' })
        destino?.focus({ preventScroll: true })
      }}>Saltar la animación</a>
      <h2 id="poster-titulo" className="sr-only">Ética y ley, escritas en código</h2>
      <div ref={pista} className="poster__pista">
        <div ref={marco} className="poster__marco">
          <div className="poster__bandas" aria-hidden="true">
            <p className="poster__banda poster__banda--display">Ética y ley · Ética y ley · Ética y ley · Ética y ley</p>
            <p className="poster__banda poster__banda--mono">escritas en código · escritas en código · escritas en código</p>
          </div>
          <div className="poster__imagen">
            <img src="/brand/lex-transparent.png" alt="Lex, el velociraptor guía de LegalCode, con su portapapeles" width="1149" height="1368" />
          </div>
          <svg className="poster__trazo" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <path pathLength={1} d="M86 8 C 93 6, 99 14, 97 24 C 95 34, 88 36, 90 46 C 92 56, 99 58, 97 70 C 95 80, 89 78, 91 87 C 93 94, 97 95, 99 91" />
          </svg>
        </div>
      </div>
    </section>
  )
}
