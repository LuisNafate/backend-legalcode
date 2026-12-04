import { useEffect, useState } from 'react'
import { fileCheck, Glifo } from '../glifos'
import { hallazgosDemo, readmeDemo } from './contenido'
import { EstadoPill, LeyChip, useMovimientoReducido } from './piezas'

const MS_ESCANEO = 2200
const MS_ENTRE_HALLAZGOS = 380

type Fase = 'espera' | 'escaneando' | 'listo'

/** Ejemplo ilustrativo del auditor: un README que se escanea y hallazgos que aparecen por ley. */
export function DemoAuditor() {
  const [fase, setFase] = useState<Fase>('espera')
  const [mostrados, setMostrados] = useState(0)
  const reducido = useMovimientoReducido()

  useEffect(() => {
    if (fase !== 'escaneando') return
    if (reducido) {
      setMostrados(hallazgosDemo.length)
      setFase('listo')
      return
    }
    // La fase cambia con el último hallazgo: cambiarla antes cancelaría los relojes pendientes.
    const ultimo = hallazgosDemo.length - 1
    const relojes = hallazgosDemo.map((_, i) => window.setTimeout(() => {
      setMostrados(i + 1)
      if (i === ultimo) setFase('listo')
    }, MS_ESCANEO + i * MS_ENTRE_HALLAZGOS))
    return () => relojes.forEach((reloj) => window.clearTimeout(reloj))
  }, [fase, reducido])

  const auditar = () => {
    if (fase === 'escaneando') return
    setMostrados(0)
    setFase('escaneando')
  }
  const visibles = hallazgosDemo.slice(0, mostrados)
  const marcadas = new Map(visibles.map((hallazgo) => [hallazgo.linea, hallazgo.estado]))

  return (
    <div className="demo-auditor">
      <div className={`readme readme--${fase}`}>
        <div className="readme__barra"><Glifo size={18}>{fileCheck}</Glifo> README.md</div>
        <ol className="readme__lineas" aria-label="README de ejemplo">
          {readmeDemo.map((linea, i) => (
            <li key={i} className={marcadas.has(i + 1) ? `readme__linea readme__linea--${marcadas.get(i + 1)?.toLowerCase()}` : 'readme__linea'}>
              <code>{linea || ' '}</code>
            </li>
          ))}
        </ol>
        {fase === 'escaneando' && mostrados === 0 && <span className="readme__escaner" aria-hidden="true" />}
      </div>

      <div className="dictamen">
        <h3>Dictamen de ejemplo</h3>
        <p className="dictamen__estado" role="status">
          {fase === 'espera' && 'Pulsa el botón para revisar el README.'}
          {fase === 'escaneando' && 'Revisando el README…'}
          {fase === 'listo' && `${hallazgosDemo.length} hallazgos encontrados.`}
        </p>
        <ol className="dictamen__hallazgos">
          {visibles.map((hallazgo) => (
            <li key={hallazgo.linea} className="hallazgo">
              <div className="hallazgo__cabeza">
                <EstadoPill estado={hallazgo.estado} />
                <LeyChip ley={hallazgo.ley} />
                <span className="hallazgo__linea">Línea {hallazgo.linea}</span>
              </div>
              <p>{hallazgo.texto}</p>
            </li>
          ))}
        </ol>
        <button className={fase === 'listo' ? 'secondary-action' : 'primary-action'} type="button" onClick={auditar} aria-disabled={fase === 'escaneando'}>
          {fase === 'listo' ? 'Revisar de nuevo' : 'Auditar README de ejemplo'}
        </button>
        <p className="dictamen__nota">Ejemplo ilustrativo. El auditor real combina tu README con un cuestionario sobre el proyecto.</p>
      </div>
    </div>
  )
}
