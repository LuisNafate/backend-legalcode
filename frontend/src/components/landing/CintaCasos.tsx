import { useRef, useState } from 'react'
import { casos, citasCinta } from './contenido'
import { LeyChip } from './piezas'

/**
 * Cinta curva de casos reales. Cada tarjeta se voltea para mostrar la respuesta y su artículo;
 * la cara oculta queda inerte para el teclado y los lectores de pantalla. La curvatura viene del
 * desplazamiento horizontal (CSS) y desaparece con movimiento reducido.
 */
export function CintaCasos() {
  const [volteadas, setVolteadas] = useState<Set<number>>(new Set())
  const pista = useRef<HTMLOListElement>(null)
  const voltear = (i: number) => setVolteadas((actual) => {
    const siguiente = new Set(actual)
    if (siguiente.has(i)) siguiente.delete(i)
    else siguiente.add(i)
    return siguiente
  })
  const mover = (direccion: 1 | -1) => {
    const nodo = pista.current
    nodo?.scrollBy({ left: direccion * nodo.clientWidth * .8, behavior: 'smooth' })
  }

  return (
    <div className="casos">
      <ol ref={pista} className="casos__pista" aria-label="Casos de los cursos" tabIndex={0}>
        {casos.map((item, i) => {
          const volteada = volteadas.has(i)
          return (
            <li key={item.caso} className={`caso${volteada ? ' caso--volteada' : ''}`}>
              <div className="caso__giro">
                <div className="caso__cara caso__frente" aria-hidden={volteada} inert={volteada}>
                  <LeyChip ley={item.ley} />
                  <p>{item.caso}</p>
                </div>
                <div className="caso__cara caso__reverso" aria-hidden={!volteada} inert={!volteada}>
                  <code>{item.articulo}</code>
                  <p>{item.respuesta}</p>
                </div>
              </div>
              <button type="button" className="caso__voltear" onClick={() => voltear(i)}>
                {volteada ? 'Ocultar la respuesta' : 'Ver la respuesta'} <span className="sr-only">del caso {i + 1}</span>
              </button>
            </li>
          )
        })}
      </ol>
      <div className="casos__controles">
        <button type="button" className="secondary-action" onClick={() => mover(-1)}>Anteriores</button>
        <button type="button" className="secondary-action" onClick={() => mover(1)}>Siguientes</button>
      </div>
    </div>
  )
}

/** Cinta de citas en movimiento continuo, con botón de pausa (WCAG 2.2.2). */
export function CintaCitas() {
  const [pausada, setPausada] = useState(false)
  return (
    <div className={`cinta on-dark${pausada ? ' cinta--pausada' : ''}`}>
      <div className="cinta__pista">
        <ul aria-label="Artículos que cubren los cursos">
          {citasCinta.map((cita) => <li key={cita}>{cita}</li>)}
        </ul>
        <ul aria-hidden="true">
          {citasCinta.map((cita) => <li key={cita}>{cita}</li>)}
        </ul>
      </div>
      <button type="button" className="cinta__pausa" onClick={() => setPausada(!pausada)}>
        {pausada ? 'Reanudar' : 'Pausar'}
      </button>
    </div>
  )
}
