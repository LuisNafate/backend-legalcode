import { useState, type FormEvent } from 'react'
import { AuthShell } from '../components/AuthShell'
import { PasswordField } from '../components/PasswordField'

export function PasswordRecoveryPage({ confirm, query }: { confirm: boolean; query: URLSearchParams }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const invalid = confirm && (!query.get('token') || !query.get('account'))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const password = fields.get('password')
    if (confirm && password !== fields.get('repeat')) {
      setError('Las contraseñas deben coincidir.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/v1/identity/password-reset/' + (confirm ? 'confirm/' : ''), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(confirm ? {account: query.get('account'), token: query.get('token'), password}
          : {email: fields.get('email')}),
      })
      if (response.status === (confirm ? 204 : 202)) {
        if (confirm) window.history.replaceState(null, '', '#/restablecer')
        setDone(true)
      } else if (response.status === 429) setError('Has hecho varios intentos. Vuelve a intentarlo más tarde.')
      else if (confirm && response.status === 400) setError('El enlace venció o ya se utilizó. Solicita uno nuevo.')
      else setError('No se pudo completar la solicitud. Inténtalo de nuevo.')
    } catch {
      setError('Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }
  return <AuthShell title={confirm ? 'Elige una nueva contraseña' : 'Recupera tu contraseña'}
    description={confirm ? 'Usa entre 12 y 128 caracteres.' : 'Escribe el correo que usas para entrar a LegalCode.'}>
    {done ? <p role="status">{confirm ? 'Tu contraseña se actualizó. Ya puedes iniciar sesión.'
      : 'Si tu cuenta tiene contraseña, recibirás un enlace en tu correo. Revisa también el correo no deseado.'}</p>
      : invalid ? <p role="alert">El enlace está incompleto.</p>
      : <form className="auth-form auth-form--short" onSubmit={submit}>
        {confirm ? <>
          <PasswordField name="password" autoComplete="new-password" minLength={12} maxLength={128} required />
          <label>Repite tu nueva contraseña<input type="password" name="repeat" autoComplete="new-password" required /></label>
        </> : <label>Correo electrónico<input type="email" name="email" autoComplete="email" maxLength={254} required /></label>}
        {error && <p role="alert">{error}</p>}
        <button className="primary-action" disabled={busy}>{busy ? 'Procesando…' : confirm ? 'Guardar contraseña' : 'Enviar enlace'}</button>
      </form>}
    {confirm && !done && <p><a className="text-action" href="#/recuperar">Solicitar otro enlace</a></p>}
    <a className="secondary-action" href="#/acceso">Volver al acceso</a>
  </AuthShell>
}
