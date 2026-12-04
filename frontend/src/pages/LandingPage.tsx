import { Fragment, type CSSProperties, type MouseEvent } from 'react'
import { Brand } from '../components/Brand'
import { fileCheck, Glifo, scale, shieldCheck } from '../components/glifos'
import { leyes, type LeyCodigo } from '../components/landing/contenido'
import { DemoAuditor } from '../components/landing/DemoAuditor'
import { DemoEjercicio } from '../components/landing/DemoEjercicio'
import { HeroCodigo } from '../components/landing/HeroCodigo'
import { CintaCasos, CintaCitas } from '../components/landing/CintaCasos'
import { Orbita } from '../components/landing/Orbita'
import { LexExpresion } from '../components/LexExpresion'
import { LeyChip } from '../components/landing/piezas'
import { Recorrido } from '../components/landing/Recorrido'
import './LandingPage.css'

const glifoLey: Record<LeyCodigo, typeof scale> = { LFPDPPP: shieldCheck, LFDA: scale, LFEA: fileCheck }

const secciones = [
  { id: 'casos', etiqueta: 'Casos' },
  { id: 'como-funciona', etiqueta: 'Cómo funciona' },
  { id: 'pruebalo', etiqueta: 'Pruébalo' },
  { id: 'auditor', etiqueta: 'Auditor' },
]

const titular = 'Ética y ley, escritas en el idioma del código.'.split(' ')

function irA(id: string) {
  const destino = document.getElementById(id)
  if (!destino) return
  destino.scrollIntoView({ block: 'start' })
  destino.focus({ preventScroll: true })
}

/** Las rutas viven en el hash: los saltos internos se desplazan sin cambiarlo. */
function saltar(evento: MouseEvent<HTMLAnchorElement>, id: string) {
  evento.preventDefault()
  irA(id)
}

export function LandingPage() {
  return (
    <div className="landing">
      <a className="skip-link" href="#contenido" onClick={(evento) => saltar(evento, 'contenido')}>Saltar al contenido</a>
      <header className="landing__header">
        <div className="landing__ancho landing__barra">
          <Brand />
          <nav aria-label="Secciones de la portada" className="landing__nav">
            {secciones.map((seccion) => (
              <a key={seccion.id} href={`#${seccion.id}`} onClick={(evento) => saltar(evento, seccion.id)}>{seccion.etiqueta}</a>
            ))}
          </nav>
          <nav aria-label="Acceso">
            <a className="text-action" href="#/acceso">Iniciar sesión</a>
          </nav>
        </div>
      </header>

      <main id="contenido" tabIndex={-1}>
        <section className="landing__ancho hero" aria-labelledby="landing-title">
          <div className="hero__texto">
            <p className="eyebrow">Ética y ley para quien escribe software</p>
            <h1 id="landing-title" className="titular">{titular.map((palabra, i) => (
              <Fragment key={i}>
                <span className={palabra === 'código.' ? 'titular__codigo' : undefined} style={{ '--i': i } as CSSProperties}>{palabra}</span>{' '}
              </Fragment>
            ))}</h1>
            <p className="hero__bajada">Aprende privacidad, derechos de autor y firma electrónica con casos de proyectos reales. Cada respuesta cita el artículo que aplica.</p>
            <div className="landing__actions">
              <a className="primary-action button-link" href="#/registro">Crear cuenta</a>
              <a className="secondary-action" href="#/acceso">Ya tengo una cuenta</a>
            </div>
          </div>
          <Orbita alElegir={(ley) => irA(`ley-${ley.toLowerCase()}`)} />
        </section>

        <CintaCitas />

        <section className="landing__seccion" aria-labelledby="titulo-codigo">
          <div className="landing__ancho codigo-seccion">
            <div>
              <p className="eyebrow">Del código a la ley</p>
              <h2 id="titulo-codigo">Cada línea que escribes ya tiene un artículo</h2>
              <p className="landing__intro">Elige una ley y mira qué dice sobre un fragmento de código cotidiano.</p>
            </div>
            <HeroCodigo />
          </div>
        </section>

        <section id="casos" className="landing__seccion landing__seccion--suave" tabIndex={-1} aria-labelledby="titulo-casos">
          <div className="landing__ancho">
            <p className="eyebrow">Casos de los cursos</p>
            <h2 id="titulo-casos">¿Qué harías tú?</h2>
            <p className="landing__intro">Piensa tu respuesta y voltea la tarjeta para ver lo que dice la ley.</p>
          </div>
          <CintaCasos />
        </section>

        <section id="como-funciona" className="landing__seccion" tabIndex={-1} aria-labelledby="titulo-recorrido">
          <div className="landing__ancho">
            <p className="eyebrow">Cómo funciona</p>
            <h2 id="titulo-recorrido">De la primera duda a tu constancia</h2>
            <Recorrido />
          </div>
        </section>

        <section id="pruebalo" className="landing__seccion landing__seccion--suave" tabIndex={-1} aria-labelledby="titulo-demo">
          <div className="landing__ancho">
            <p className="eyebrow">Pruébalo sin cuenta</p>
            <h2 id="titulo-demo">Resuelve un reactivo del curso</h2>
            <p className="landing__intro">Es una pregunta real del nivel 1 de protección de datos personales.</p>
            <DemoEjercicio />
          </div>
        </section>

        <section id="auditor" className="landing__seccion" tabIndex={-1} aria-labelledby="titulo-auditor">
          <div className="landing__ancho">
            <p className="eyebrow">Auditor normativo</p>
            <h2 id="titulo-auditor">Lex revisa tu proyecto</h2>
            <p className="landing__intro">Cada hallazgo indica la ley, el estado y la línea donde aparece.</p>
            <DemoAuditor />
          </div>
        </section>

        <section id="leyes" className="landing__seccion landing__seccion--suave" tabIndex={-1} aria-labelledby="titulo-leyes">
          <div className="landing__ancho">
            <p className="eyebrow">Cursos del piloto</p>
            <h2 id="titulo-leyes">Tres leyes que tocan tu código</h2>
            <ul className="leyes">
              {(Object.entries(leyes) as [LeyCodigo, typeof leyes[LeyCodigo]][]).map(([codigo, ley]) => (
                <li key={codigo} id={`ley-${codigo.toLowerCase()}`} tabIndex={-1} className={`ley ley--${codigo.toLowerCase()}`}>
                  <span className="ley__icono"><Glifo size={24}>{glifoLey[codigo]}</Glifo></span>
                  <LeyChip ley={codigo} />
                  <h3>{ley.nombre}</h3>
                  <p>{ley.resumen}</p>
                  <ul>{ley.temas.map((tema) => <li key={tema}>{tema}</li>)}</ul>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="cierre on-dark" aria-labelledby="titulo-cierre">
          <div className="landing__ancho cierre__contenido">
            <div>
              <h2 id="titulo-cierre">Tu código ya toma decisiones legales. Aprende a tomarlas bien.</h2>
              <a className="cierre__accion button-link" href="#/registro">Crear mi cuenta</a>
            </div>
            <div className="cierre__lex" aria-hidden="true"><LexExpresion expression="COMPLIANT" /></div>
          </div>
        </section>
      </main>

      <footer className="pie">
        <div className="landing__ancho pie__contenido">
          <Brand />
          <ul className="pie__enlaces">
            <li><a href="/legal/terminos-y-condiciones-v1.0.pdf">Términos y condiciones (PDF)</a></li>
            <li><a href="/legal/aviso-privacidad-v1.2.pdf">Aviso de privacidad (PDF)</a></li>
          </ul>
          <p>Lex responde solo con contenido del curso y no da asesoría legal.</p>
          <p>Universidad Politécnica de Chiapas · 2026</p>
        </div>
      </footer>
    </div>
  )
}
