import { useEffect, useRef, useState } from 'react'
import { circleCheck, Glifo } from '../glifos'
import { LexExpresion } from '../LexExpresion'
import { pasos, type PasoRecorrido } from './contenido'
import { EstadoPill } from './piezas'

/**
 * Recorrido de cuatro pasos. En escritorio el panel de la izquierda queda fijo y cambia con el
 * paso que está a media pantalla; en móvil cada paso lleva su propia ilustración. Las
 * ilustraciones repiten lo que dice el texto, por eso se ocultan a lectores de pantalla.
 */
export function Recorrido() {
  const [activo, setActivo] = useState(0)
  const refs = useRef<(HTMLLIElement | null)[]>([])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entradas) => {
      for (const entrada of entradas) {
        if (entrada.isIntersecting) setActivo(Number((entrada.target as HTMLElement).dataset.paso))
      }
    }, { rootMargin: '-45% 0px -45% 0px' })
    refs.current.forEach((nodo) => nodo && observer.observe(nodo))
    return () => observer.disconnect()
  }, [])

  return (
    <div className="recorrido">
      <div className="recorrido__panel" aria-hidden="true">
        <Escena paso={pasos[activo]} />
      </div>
      <ol className="recorrido__pasos">
        {pasos.map((paso, i) => (
          <li
            key={paso.id}
            ref={(nodo) => { refs.current[i] = nodo }}
            data-paso={i}
            className={`recorrido__paso${i === activo ? ' recorrido__paso--activo' : ''}`}
          >
            <span className="recorrido__numero" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
            <h3>{paso.titulo}</h3>
            <p>{paso.texto}</p>
            <div className="recorrido__mini" aria-hidden="true"><Ilustracion id={paso.id} /></div>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Escena({ paso }: { paso: PasoRecorrido }) {
  return (
    <div className="escena" key={paso.id}>
      <div className="escena__lex"><LexExpresion expression={paso.lex} align="bottom" /></div>
      <div className="escena__tarjeta"><Ilustracion id={paso.id} /></div>
    </div>
  )
}

function Ilustracion({ id }: { id: string }) {
  if (id === 'aprende') {
    const nodos = [['Dominado', 'hecho'], ['Dominado', 'hecho'], ['Disponible', 'abierto'], ['Bloqueado', 'cerrado']]
    return (
      <ol className="ilus-ruta">
        {nodos.map(([etiqueta, estado], i) => (
          <li key={i} className={`ilus-ruta__nodo ilus-ruta__nodo--${estado}`}>
            <span>{estado === 'hecho' ? <Glifo size={16}>{circleCheck}</Glifo> : i + 1}</span>Nivel {i + 1} · {etiqueta}
          </li>
        ))}
      </ol>
    )
  }
  if (id === 'practica') {
    return (
      <div className="ilus-pregunta">
        <p>¿Cuándo se da a conocer el aviso de privacidad?</p>
        <span className="ilus-pregunta__opcion ilus-pregunta__opcion--elegida">En el momento de obtener los datos</span>
        <span className="ilus-pregunta__opcion">Solo cuando termine el contrato</span>
        <code>Art. 16 LFPDPPP</code>
      </div>
    )
  }
  if (id === 'audita') {
    return (
      <div className="ilus-estados">
        <EstadoPill estado="COMPLIANT" />
        <EstadoPill estado="WARNING" />
        <EstadoPill estado="NON_COMPLIANT" />
      </div>
    )
  }
  return (
    <div className="ilus-constancia">
      <strong>Constancia de dominio</strong>
      <span>Protección de datos personales</span>
      <code>Folio RCN-2026-014</code>
      <i className="ilus-constancia__qr" />
    </div>
  )
}
