import { useState } from 'react'
import { AuthShell } from '../components/AuthShell'

type VerificationState = 'ready' | 'submitting' | 'verified' | 'invalid' | 'unavailable'

export function VerifyEmailPage({ token }: { token: string }) {
  const [state, setState] = useState<VerificationState>(token ? 'ready' : 'invalid')

  async function verify() {
    setState('submitting')
    try {
      const response = await fetch('/api/v1/identity/email-verifications/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      if (response.status === 204) {
        window.history.replaceState(null, '', '#/verificar')
        setState('verified')
      } else {
        setState(response.status === 400 ? 'invalid' : 'unavailable')
      }
    } catch {
      setState('unavailable')
    }
  }

  return (
    <AuthShell title="Verifica tu correo" description="Confirma que esta cuenta es tuya.">
      <section className="verification-state" aria-live="polite">
        {state === 'verified' && <strong>Tu correo ya está verificado.</strong>}
        {state === 'invalid' && <p>El enlace de verificación no es válido o ha vencido.</p>}
        {state === 'unavailable' && <p>El servicio de verificación no está disponible. Puedes volver a intentar.</p>}
        {['ready', 'submitting', 'unavailable'].includes(state) && (
          <button className="primary-action" disabled={state === 'submitting'} type="button" onClick={verify}>
            {state === 'submitting' ? 'Verificando…' : 'Confirmar correo'}
          </button>
        )}
        {state === 'verified' && <a className="primary-action" href="#/acceso">Ir al acceso</a>}
      </section>
    </AuthShell>
  )
}
