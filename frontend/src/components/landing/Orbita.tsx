import { useState, type CSSProperties } from 'react'
import { fileCheck, Glifo, scale, shieldCheck } from '../glifos'
import { LexAnimado } from '../LexAnimado'
import { leyes, type LeyCodigo } from './contenido'

const glifo: Record<LeyCodigo, typeof scale> = { LFPDPPP: shieldCheck, LFDA: scale, LFEA: fileCheck }
const codigos = Object.keys(leyes) as LeyCodigo[]

/**
 * Lex al centro y las tres leyes del piloto en órbita. La órbita nunca cruza a Lex (manual, p. 13).
 * Se mueve más de 5 s, así que tiene botón de pausa (WCAG 2.2.2); también se detiene al pasar el
 * puntero o el foco, y con movimiento reducido queda fija. Cada planeta lleva a su curso.
 */
export function Orbita({ alElegir }: { alElegir: (ley: LeyCodigo) => void }) {
  const [pausada, setPausada] = useState(false)
  return (
    <div className={`orbita${pausada ? ' orbita--pausada' : ''}`}>
      <svg className="orbita__anillos" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <circle cx="50" cy="50" r="42" />
        <circle cx="50" cy="50" r="31" />
      </svg>
      <div className="orbita__lex"><LexAnimado className="landing__lex" alt="Lex, el velociraptor guía de LegalCode, saluda" /></div>
      <ul className="orbita__planetas" aria-label="Leyes del piloto">
        {codigos.map((ley, i) => (
          <li key={ley} className={`planeta planeta--${ley.toLowerCase()}`} style={{ '--i': i } as CSSProperties}>
            <button type="button" onClick={() => alElegir(ley)} aria-label={`${ley}: ${leyes[ley].nombre}`}>
              <Glifo size={22}>{glifo[ley]}</Glifo>
              <span>{ley}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="orbita__pausa" onClick={() => setPausada(!pausada)}>
        {pausada ? 'Reanudar órbita' : 'Pausar órbita'}
      </button>
    </div>
  )
}
