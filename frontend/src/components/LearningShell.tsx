import type { ReactNode } from 'react'
import type { AuthSession } from '../domain/auth'
import { Brand } from './Brand'

interface LearningShellProps {
  session: AuthSession
  active: 'inicio' | 'cursos' | 'auditor' | 'privacidad' | 'administracion' | 'perfil'
  onLogout: () => Promise<void>
  children: ReactNode
}

export function LearningShell({ session, active, onLogout, children }: LearningShellProps) {
  const initials = session.user.fullName.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const auditor = import.meta.env.VITE_LEGALCODE_IDENTITY === 'http'
    ? <a className={active === 'auditor' ? 'active' : ''} href="#/auditor">Auditor</a> : null
  return (
    <div className="learning-shell">
      <a className="skip-link" href="#main-content">Saltar al contenido</a>
      <header className="learning-header">
        <Brand href="#/inicio" />
        <nav aria-label="Navegación principal">
          <a className={active === 'inicio' ? 'active' : ''} href="#/inicio">Inicio</a>
          <a className={active === 'cursos' ? 'active' : ''} href="#/cursos">Cursos</a>
          {auditor}
        </nav>
        <div className="account-actions">
          {auditor && session.user.role === 'ADMIN' && <a className="text-action" href="#/administracion">Administración</a>}
          {auditor && session.user.role === 'ADMIN' && <a className="text-action" href="#/contenido">Contenido</a>}
          {auditor && <a className="text-action" href="#/privacidad">Privacidad</a>}
          {auditor
            ? <a className="account-avatar" href="#/perfil" aria-label={`Perfil de ${session.user.fullName}`}>{initials}</a>
            : <span className="account-avatar" aria-label={`Cuenta de ${session.user.fullName}`}>{initials}</span>}
          <button className="text-action" type="button" onClick={onLogout}>Salir</button>
        </div>
      </header>
      <main id="main-content" className="learning-main">{children}</main>
      <nav className="mobile-nav" aria-label="Navegación móvil">
        <a className={active === 'inicio' ? 'active' : ''} href="#/inicio">Inicio</a>
        <a className={active === 'cursos' ? 'active' : ''} href="#/cursos">Cursos</a>
        {auditor}
      </nav>
    </div>
  )
}

export function LoadingBlock({ label }: { label: string }) {
  return <div className="loading-block" role="status"><span />{label}</div>
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="error-block" role="alert">
      <p>{message}</p>
      <button type="button" onClick={onRetry}>Reintentar</button>
    </div>
  )
}
