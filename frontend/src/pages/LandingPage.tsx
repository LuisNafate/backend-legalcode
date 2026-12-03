import { Brand } from '../components/Brand'
import { LexAnimado } from '../components/LexAnimado'
import './LandingPage.css'

export function LandingPage() {
  return (
    <div className="landing">
      <header className="landing__header">
        <Brand />
        <nav aria-label="Acceso">
          <a className="text-action" href="#/acceso">Iniciar sesión</a>
        </nav>
      </header>
      <main className="landing__main">
        <section aria-labelledby="landing-title">
          <h1 id="landing-title">Ética y ley, escritas en el idioma del código.</h1>
          <p>Aprende sobre privacidad, derechos de autor y firma electrónica con ejercicios interactivos. Pon a prueba tus conocimientos al revisar un proyecto de software.</p>
          <div className="landing__actions">
            <a className="primary-action button-link" href="#/registro">Crear cuenta</a>
            <a className="secondary-action" href="#/acceso">Ya tengo una cuenta</a>
          </div>
        </section>
        <LexAnimado className="landing__lex" />
      </main>
    </div>
  )
}
