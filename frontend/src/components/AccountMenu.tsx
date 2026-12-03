import { useEffect, useRef, useState } from 'react'
import type { AuthSession } from '../domain/auth'

type ShellRoute = 'inicio' | 'cursos' | 'auditor' | 'privacidad' | 'administracion' | 'perfil'

interface AccountMenuProps {
  session: AuthSession
  active: ShellRoute
  /** Las pantallas de perfil, privacidad y administración solo existen con la identidad por HTTP. */
  accountRoutes: boolean
  onLogout: () => Promise<void>
}

/**
 * El avatar abre un panel con las opciones de la cuenta. Antes todas estaban
 * sueltas en la barra y la fila se veía cargada.
 */
export function AccountMenu({ session, active, accountRoutes, onLogout }: AccountMenuProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const initials = session.user.fullName.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const admin = accountRoutes && session.user.role === 'ADMIN'

  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Administración y Contenido comparten la ruta activa, así que ninguna se marca.
  const item = (route: ShellRoute | null, href: string, label: string) => (
    <a
      className="account-menu__item"
      href={href}
      aria-current={active === route ? 'page' : undefined}
      onClick={() => setOpen(false)}
    >
      {label}
    </a>
  )

  return (
    <div className="account-menu" ref={root}>
      <button
        className="account-avatar"
        ref={trigger}
        type="button"
        aria-label={`Cuenta de ${session.user.fullName}`}
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls="account-menu-panel"
        onClick={() => setOpen((value) => !value)}
      >
        {initials}
      </button>
      {open && (
        <div className="account-menu__panel" id="account-menu-panel" aria-label="Opciones de la cuenta">
          <p className="account-menu__who">
            <strong>{session.user.fullName}</strong>
            <span>{session.user.email}</span>
          </p>
          {accountRoutes && (
            <div className="account-menu__group">
              {item('perfil', '#/perfil', 'Mi perfil')}
              {item('privacidad', '#/privacidad', 'Privacidad y datos personales')}
              {admin && item(null, '#/administracion', 'Administración')}
              {admin && item(null, '#/contenido', 'Contenido')}
            </div>
          )}
          <button
            className="account-menu__item account-menu__item--exit"
            type="button"
            onClick={() => {
              setOpen(false)
              void onLogout()
            }}
          >
            Salir
          </button>
        </div>
      )}
    </div>
  )
}
