import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BarraVoz } from '../../accesibilidad/LeerEnVozAlta'
import { circleCheck, circleX, Glifo } from '../glifos'
import { LexExpresion } from '../LexExpresion'
import { reactivoDemo as reactivo } from './contenido'
import { LeyChip } from './piezas'

/**
 * Un reactivo real del curso, resuelto en la portada sin cuenta. Es solo una muestra:
 * en los cursos la evaluación la hace el backend y el navegador nunca recibe la respuesta.
 */
export function DemoEjercicio() {
  const [elegida, setElegida] = useState<number | null>(null)
  const [enviada, setEnviada] = useState<number | null>(null)
  const acerto = enviada === reactivo.correcta
  const reintentar = useRef<HTMLButtonElement>(null)
  // El botón de comprobar desaparece al responder: el foco pasa a la siguiente acción.
  useEffect(() => { if (enviada !== null) reintentar.current?.focus() }, [enviada])

  const comprobar = (evento: FormEvent) => {
    evento.preventDefault()
    if (elegida !== null) setEnviada(elegida)
  }
  const reiniciar = () => { setElegida(null); setEnviada(null) }

  return (
    <div className="demo-ejercicio">
      <form className="demo-ejercicio__tarjeta" onSubmit={comprobar}>
        <fieldset disabled={enviada !== null}>
          <legend>
            <span className="demo-ejercicio__meta"><LeyChip ley={reactivo.ley} /> Nivel 1 · Avisos de privacidad</span>
            {reactivo.enunciado}
          </legend>
          {reactivo.opciones.map((opcion, i) => {
            const estado = enviada === null ? '' : i === reactivo.correcta ? ' opcion--correcta' : i === enviada ? ' opcion--incorrecta' : ''
            return (
              <label key={opcion} className={`opcion${estado}`}>
                <input type="radio" name="demo-opcion" checked={elegida === i} onChange={() => setElegida(i)} />
                <span>{opcion}</span>
                {estado && <Glifo size={18}>{i === reactivo.correcta ? circleCheck : circleX}</Glifo>}
              </label>
            )
          })}
        </fieldset>
        <BarraVoz enunciado={reactivo.enunciado} opciones={reactivo.opciones} />
        <div role="status" className="demo-ejercicio__retro">
          {enviada !== null && (
            <p className={acerto ? 'retro retro--correcta' : 'retro retro--incorrecta'}>
              <strong>{acerto ? 'Respuesta correcta.' : 'Respuesta incorrecta.'}</strong>{' '}
              {acerto ? reactivo.retroCorrecta : reactivo.retroIncorrecta}
            </p>
          )}
        </div>
        {enviada === null
          ? <button className="primary-action" type="submit" disabled={elegida === null}>Comprobar respuesta</button>
          : (
            <div className="demo-ejercicio__acciones">
              <button ref={reintentar} className="secondary-action" type="button" onClick={reiniciar}>Intentar de nuevo</button>
              <a className="primary-action button-link" href="#/registro">Seguir con el curso</a>
            </div>
          )}
      </form>
      <div className="demo-ejercicio__lex" aria-hidden="true">
        <LexExpresion expression={enviada === null ? 'THINKING' : acerto ? 'COMPLIANT' : 'WARNING'} />
      </div>
    </div>
  )
}
