import { useState, type FormEvent } from 'react'
import { AuthError, type AuthAdapter, type AuthSession } from '../domain/auth'
import { AuthShell } from '../components/AuthShell'
import { PasswordField } from '../components/PasswordField'

// Oculto por el momento. Para volver a mostrar «Continuar con Google», cambia este valor a true.
const SHOW_GOOGLE_LOGIN: boolean = false

interface LoginPageProps {
  adapter: AuthAdapter
  onAuthenticated: (session: AuthSession) => void
  googleError?: string
}

export function LoginPage({ adapter, onAuthenticated, googleError }: LoginPageProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      onAuthenticated(await adapter.login({ email, password }))
    } catch (reason) {
      setError(reason instanceof AuthError ? reason.message : 'No pudimos iniciar sesión. Intenta de nuevo.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthShell
      title="Vuelve a tu ruta"
      description="Continúa donde te quedaste y conserva tu mejor resultado."
    >
      <form id="auth-form" className="auth-form auth-form--short" onSubmit={submit}>
        <label>
          Correo electrónico
          <input autoComplete="email" name="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <PasswordField autoComplete="current-password" name="password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        <button className="forgot-link" disabled title="Se habilitará con el servicio de correo del backend" type="button">¿Olvidaste tu contraseña?</button>
        {(error || googleError) && <div className="form-error" role="alert">{error || googleError}</div>}
        <button className="primary-action" disabled={submitting} type="submit">
          {submitting ? 'Verificando…' : 'Iniciar sesión'}
        </button>
        {SHOW_GOOGLE_LOGIN && import.meta.env.VITE_LEGALCODE_IDENTITY === 'http' &&
          <a className="google-action" href="/api/v1/identity/google/">Continuar con Google</a>}
        <p className="auth-switch">¿Aún no tienes cuenta? <a href="#/registro">Regístrate</a></p>
      </form>
    </AuthShell>
  )
}
