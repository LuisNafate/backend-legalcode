import { useRef, type ReactNode } from 'react'
import { guardarPreferencias, predeterminadas, usePreferencias, type Preferencias, type TamanoTexto, type Tema } from './preferencias'
import './PanelAccesibilidad.css'

const temas: [Tema, string][] = [['claro', 'Claro'], ['oscuro', 'Oscuro'], ['sistema', 'Como el sistema']]
const tamanos: TamanoTexto[] = [100, 125, 150, 200]
const interruptores: [keyof Preferencias, string, string][] = [
  ['voz', 'Leer en voz alta', 'Muestra botones para escuchar cada pregunta y cada opción.'],
  ['daltonismo', 'Apoyo para daltonismo', 'Añade formas y tramas a los colores de leyes y estados.'],
  ['movimiento', 'Reducir movimiento', 'Detiene las animaciones, incluida la de Lex.'],
  ['contraste', 'Alto contraste', 'Oscurece textos secundarios y bordes.'],
  ['enlaces', 'Subrayar enlaces', 'Subraya todos los enlaces.'],
  ['espaciado', 'Espaciado amplio', 'Aumenta el interlineado y el espacio entre letras y palabras.'],
]

/** Botón fijo en todas las pantallas que abre las preferencias de accesibilidad en un diálogo modal. */
export function PanelAccesibilidad() {
  const dialogo = useRef<HTMLDialogElement>(null)
  const preferencias = usePreferencias()

  const abrir = () => {
    const nodo = dialogo.current
    if (!nodo) return
    if (typeof nodo.showModal === 'function') nodo.showModal()
    else nodo.setAttribute('open', '')
  }
  const cerrar = () => {
    const nodo = dialogo.current
    if (!nodo) return
    if (typeof nodo.close === 'function') nodo.close()
    else nodo.removeAttribute('open')
  }

  return (
    <>
      <button type="button" className="a11y-disparador" onClick={abrir} aria-haspopup="dialog">Accesibilidad</button>
      <dialog ref={dialogo} className="a11y-panel" aria-labelledby="a11y-titulo"
        onClick={(evento) => { if (evento.target === dialogo.current) cerrar() }}>
        <div className="a11y-panel__contenido">
          <header className="a11y-panel__cabeza">
            <h2 id="a11y-titulo">Accesibilidad</h2>
            <button type="button" className="text-action" onClick={cerrar}>Cerrar</button>
          </header>

          <Grupo titulo="Tema">
            {temas.map(([valor, etiqueta]) => (
              <label key={valor} className="a11y-opcion">
                <input type="radio" name="a11y-tema" checked={preferencias.tema === valor} onChange={() => guardarPreferencias({ tema: valor })} />
                {etiqueta}
              </label>
            ))}
          </Grupo>

          <Grupo titulo="Tamaño del texto">
            {tamanos.map((valor) => (
              <label key={valor} className="a11y-opcion">
                <input type="radio" name="a11y-texto" checked={preferencias.texto === valor} onChange={() => guardarPreferencias({ texto: valor })} />
                {valor} %
              </label>
            ))}
          </Grupo>

          <ul className="a11y-interruptores">
            {interruptores.map(([clave, etiqueta, ayuda]) => (
              <li key={clave}>
                <label className="a11y-interruptor">
                  <input type="checkbox" role="switch" checked={preferencias[clave] as boolean}
                    aria-describedby={`a11y-ayuda-${clave}`}
                    onChange={(evento) => guardarPreferencias({ [clave]: evento.target.checked })} />
                  <span>{etiqueta}</span>
                </label>
                <p id={`a11y-ayuda-${clave}`}>{ayuda}</p>
              </li>
            ))}
          </ul>

          <button type="button" className="secondary-action" onClick={() => guardarPreferencias(predeterminadas)}>Restablecer</button>
        </div>
      </dialog>
    </>
  )
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="a11y-grupo">
      <legend>{titulo}</legend>
      <div className="a11y-grupo__opciones">{children}</div>
    </fieldset>
  )
}
