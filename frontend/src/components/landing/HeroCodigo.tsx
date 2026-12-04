import { useEffect, useState } from 'react'
import { Glifo, scale } from '../glifos'
import { ejemplos } from './contenido'
import { LeyChip, useMovimientoReducido } from './piezas'

const MS_POR_CARACTER = 24

/**
 * Tarjeta de código que se escribe sola y termina en el artículo que la regula.
 * La persona elige el ejemplo; nada rota solo, así no hace falta un control de pausa (WCAG 2.2.2).
 * El texto animado se oculta a lectores de pantalla y se ofrece completo en una versión estática.
 */
export function HeroCodigo() {
  const [indice, setIndice] = useState(0)
  const reducido = useMovimientoReducido()
  const ejemplo = ejemplos[indice]
  const total = ejemplo.lineas.flat().reduce((suma, [, texto]) => suma + texto.length, 0)
  const [escritos, setEscritos] = useState(reducido ? total : 0)
  const visibles = reducido ? total : escritos
  const listo = visibles >= total

  useEffect(() => {
    if (reducido) return
    setEscritos(0)
    const reloj = window.setInterval(() => {
      setEscritos((actual) => {
        if (actual >= total) window.clearInterval(reloj)
        return Math.min(actual + 1, total)
      })
    }, MS_POR_CARACTER)
    return () => window.clearInterval(reloj)
  }, [indice, total, reducido])

  let restante = visibles
  const codigo = ejemplo.lineas.map((linea, numero) => (
    <span className="codigo__linea" key={numero}>
      {linea.map(([clase, texto], token) => {
        const parte = texto.slice(0, Math.max(restante, 0))
        restante -= texto.length
        return parte ? <span className={`tok-${clase}`} key={token}>{parte}</span> : null
      })}
      {'\n'}
    </span>
  ))

  return (
    <figure className="codigo on-dark" aria-labelledby="codigo-titulo">
      <figcaption id="codigo-titulo" className="sr-only">Ejemplo de código y el artículo que lo regula</figcaption>
      <div className="codigo__barra">
        <span className="codigo__puntos" aria-hidden="true"><i /><i /><i /></span>
        <span className="codigo__archivo">{ejemplo.archivo}</span>
      </div>
      <div className="codigo__leyes" role="group" aria-label="Elige una ley">
        {ejemplos.map((item, i) => (
          <button key={item.ley} type="button" aria-pressed={i === indice} onClick={() => setIndice(i)}>{item.ley}</button>
        ))}
      </div>
      <pre className="codigo__cuerpo" aria-hidden="true"><code>{codigo}{!listo && <span className="codigo__cursor" />}</code></pre>
      <p className="sr-only">
        {ejemplo.lineas.map((linea) => linea.map(([, texto]) => texto).join('')).join(' ')}
      </p>
      <div className={`codigo__cita${listo ? ' codigo__cita--visible' : ''}`} aria-live="polite">
        {listo && (
          <>
            <span className="codigo__cita-icono"><Glifo size={18}>{scale}</Glifo></span>
            <span>
              <strong>{ejemplo.articulo}</strong> <LeyChip ley={ejemplo.ley} />
              <span className="codigo__explicacion">{ejemplo.explicacion}</span>
            </span>
          </>
        )}
      </div>
    </figure>
  )
}
