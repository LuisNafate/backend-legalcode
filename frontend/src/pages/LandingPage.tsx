import type { MouseEvent } from 'react'
import { Brand } from '../components/Brand'
import { fileCheck, Glifo, scale, shieldCheck } from '../components/glifos'
import { Collage } from '../components/landing/Collage'
import { leyes, type LeyCodigo } from '../components/landing/contenido'
import { DemoAuditor } from '../components/landing/DemoAuditor'
import { DemoEjercicio } from '../components/landing/DemoEjercicio'
import { HeroCodigo } from '../components/landing/HeroCodigo'
import { PosterLex } from '../components/landing/PosterLex'
import { CintaCurva } from '../components/landing/CintaCurva'
import { LeyChip } from '../components/landing/piezas'
import { Recorrido } from '../components/landing/Recorrido'
import './LandingPage.css'

const glifoLey: Record<LeyCodigo, typeof scale> = { LFPDPPP: shieldCheck, LFDA: scale, LFEA: fileCheck }

const secciones = [
  { id: 'como-funciona', etiqueta: 'Cómo funciona' },
  { id: 'pruebalo', etiqueta: 'Pruébalo' },
  { id: 'auditor', etiqueta: 'Auditor' },
  { id: 'leyes', etiqueta: 'Leyes' },
]

/** Las rutas viven en el hash: los saltos internos se desplazan sin cambiarlo. */
function saltar(evento: MouseEvent<HTMLAnchorElement>, id: string) {
  evento.preventDefault()
  const destino = document.getElementById(id)
  if (!destino) return
  destino.scrollIntoView({ block: 'start' })
  destino.focus({ preventScroll: true })
}

export function LandingPage() {
  return (
    <div className="landing">
      <div className="landing__fondo" aria-hidden="true"><i /><i /><i /><i /></div>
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
          <div className="hero__panel">
          <div className="hero__texto">
            <p className="eyebrow">Ética y ley para quien escribe software</p>
            <h1 id="landing-title">Ética y ley, escritas en el idioma del código.</h1>
            <p className="hero__bajada">Aprende privacidad, derechos de autor y firma electrónica con casos de proyectos reales. Cada respuesta cita el artículo que aplica.</p>
            <div className="landing__actions">
              <a className="primary-action button-link" href="#/registro">Crear cuenta</a>
              <a className="secondary-action" href="#/acceso">Ya tengo una cuenta</a>
            </div>
            <ul className="hero__leyes" aria-label="Leyes del piloto">
              {(Object.keys(leyes) as LeyCodigo[]).map((ley) => <li key={ley}><LeyChip ley={ley} /></li>)}
            </ul>
          </div>
          <Collage />
          </div>
        </section>

        <CintaCurva />

        <section className="landing__seccion landing__seccion--compacta" aria-labelledby="titulo-codigo">
          <div className="landing__ancho codigo-seccion">
            <div>
              <p className="eyebrow">Del código a la ley</p>
              <h2 id="titulo-codigo">Cada línea que escribes ya tiene un artículo</h2>
              <p className="landing__intro">Elige una ley y mira qué dice sobre un fragmento de código cotidiano.</p>
            </div>
            <HeroCodigo />
          </div>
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
                <li key={codigo} className={`ley ley--${codigo.toLowerCase()}`}>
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

        <PosterLex despues="cierre" />

        <section id="cierre" tabIndex={-1} className="cierre on-dark" aria-labelledby="titulo-cierre">
          <div className="landing__ancho cierre__contenido">
            <h2 id="titulo-cierre">Tu código ya toma decisiones legales. Aprende a tomarlas bien.</h2>
            <a className="cierre__accion button-link" href="#/registro">Crear mi cuenta</a>
          </div>
        </section>
      </main>

      <footer className="pie">
        <div className="landing__ancho pie__contenido">
          <Brand />
          <ul className="pie__enlaces">
            <li><a href="#/terminos">Términos de uso</a></li>
            <li><a href="#/aviso-de-privacidad">Aviso de privacidad</a></li>
            <li><a href="#/cookies">Cookies</a></li>
          </ul>
          <p>Lex responde solo con contenido del curso y no da asesoría legal.</p>
          <p>Universidad Politécnica de Chiapas · 2026</p>
        </div>
      </footer>
    </div>
  )
}
