import type { ReactNode } from 'react'
import { Brand } from './Brand'
import { LexExpresion } from './LexExpresion'

interface AuthShellProps {
  children: ReactNode
  title: string
  description: string
}

export function AuthShell({ children, title, description }: AuthShellProps) {
  return (
    <div className="auth-shell">
      <a className="skip-link" href="#auth-form">Saltar al formulario</a>
      <aside className="auth-story" aria-label="Presentación de LegalCode">
        <Brand />
        <div className="auth-story__copy">
          <p className="auth-story__statement">La ley también se aprende practicando.</p>
          <p>Casos breves, retroalimentación jurídica y una ruta clara para programar responsablemente.</p>
        </div>
        <LexExpresion expression="GREETING" align="bottom-right" alt="Lex, dinosaurio verde con boina, lentes y portapapeles" />
      </aside>
      <main className="auth-main">
        <div className="auth-main__brand"><Brand /></div>
        <header className="auth-heading">
          <h1>{title}</h1>
          <p>{description}</p>
        </header>
        {children}
      </main>
    </div>
  )
}
