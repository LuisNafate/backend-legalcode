import { useEffect, useRef, useState, type FormEvent } from 'react'
import type {
  AcceptedPurpose,
  RegistrationAdapter,
  RegistrationConfig,
  RegistrationInput,
} from '../domain/auth'
import { AuthError } from '../domain/auth'
import { createRegistrationAttemptTracker } from '../domain/registrationAttempt'
import { AuthShell } from '../components/AuthShell'

interface RegisterPageProps {
  adapter: RegistrationAdapter
  google?: { email: string; fullName: string; register: (input: RegistrationInput, key: string) => Promise<void> }
}

const initialForm: RegistrationInput = {
  fullName: '',
  email: '',
  password: '',
  ageOfMajorityDeclared: false,
  termsDocumentPublicId: null,
  acceptedTermsVersion: null,
  acknowledgedPrivacyNoticeVersion: null,
  acceptedPurposes: [],
}

interface VisibleError {
  message: string
  retryable: boolean
}

export function RegisterPage({ adapter, google }: RegisterPageProps) {
  const [form, setForm] = useState<RegistrationInput>(() => ({
    ...initialForm, email: google?.email ?? '', fullName: google?.fullName ?? '',
  }))
  const [config, setConfig] = useState<RegistrationConfig | null>(null)
  const [configError, setConfigError] = useState('')
  const [configAttempt, setConfigAttempt] = useState(0)
  const [submitError, setSubmitError] = useState<VisibleError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [legalInfo, setLegalInfo] = useState<'terms' | 'privacy' | null>(null)
  const attemptTracker = useRef(createRegistrationAttemptTracker())

  useEffect(() => {
    let active = true
    setConfig(null)
    setConfigError('')
    adapter.getRegistrationConfig()
      .then((nextConfig) => {
        if (active) setConfig(nextConfig)
      })
      .catch((reason: unknown) => {
        if (!active) return
        setConfigError(reason instanceof AuthError
          ? reason.message
          : 'No pudimos cargar los Términos y finalidades.')
      })
    return () => { active = false }
  }, [adapter, configAttempt])

  const togglePurpose = ({ publicId, code, version }: AcceptedPurpose, checked: boolean) => {
    setForm((current) => ({
      ...current,
      acceptedPurposes: checked
        ? [...current.acceptedPurposes.filter((item) => item.publicId !== publicId), { publicId, code, version }]
        : current.acceptedPurposes.filter((item) => item.publicId !== publicId),
    }))
  }

  const sendRegistration = async () => {
    setSubmitError(null)
    setSubmitting(true)
    try {
      const idempotencyKey = attemptTracker.current.keyFor(form)
      if (google) {
        await google.register(form, idempotencyKey)
        return
      }
      await adapter.register(form, { idempotencyKey })
      setSubmittedEmail(form.email.trim().toLowerCase())
    } catch (reason) {
      setSubmitError(reason instanceof AuthError
        ? { message: reason.message, retryable: reason.retryable }
        : { message: 'No pudimos crear tu cuenta. Intenta de nuevo.', retryable: true })
    } finally {
      setSubmitting(false)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await sendRegistration()
  }

  if (submittedEmail) {
    return (
      <AuthShell title="Revisa tu correo" description="Tu cuenta fue recibida correctamente.">
        <section className="verification-state" aria-live="polite">
          <strong>Las instrucciones de verificación se enviarán a</strong>
          <p>{submittedEmail}</p>
          <span>Abre el enlace del mensaje para verificar tu cuenta y después inicia sesión.</span>
          <a className="primary-action" href="#/acceso">Ir a iniciar sesión</a>
        </section>
      </AuthShell>
    )
  }

  if (!config) {
    return (
      <AuthShell title="Crea tu cuenta" description="Primero cargaremos la información legal vigente.">
        <section className="async-state" aria-live="polite" role={configError ? 'alert' : 'status'}>
          {configError ? (
            <>
              <strong>No pudimos preparar el registro</strong>
              <p>{configError}</p>
              <button className="primary-action" type="button" onClick={() => setConfigAttempt((attempt) => attempt + 1)}>
                Reintentar
              </button>
            </>
          ) : <p>Cargando Términos y finalidades…</p>}
        </section>
      </AuthShell>
    )
  }

  const requiredPurposes = config.purposes.filter((purpose) => purpose.required)
  const optionalPurposes = config.purposes.filter((purpose) => !purpose.required)

  return (
    <AuthShell
      title="Crea tu cuenta"
      description="Guarda tu avance, estrellas y futuras constancias en un solo lugar."
    >
      <form id="auth-form" className="auth-form" onSubmit={submit}>
        <label>
          Nombre completo
          <input
            autoComplete="name"
            name="name"
            required
            minLength={3}
            value={form.fullName}
            onChange={(event) => setForm({ ...form, fullName: event.target.value })}
          />
        </label>
        <label>
          Correo electrónico
          <input
            autoComplete="email"
            name="email"
            type="email"
            required
            readOnly={Boolean(google)}
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
        </label>
        {!google && <label>
          Contraseña
          <input
            aria-describedby="password-help"
            autoComplete="new-password"
            name="password"
            type="password"
            minLength={12}
            maxLength={128}
            required
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
          <span className="field-help" id="password-help">Usa al menos 12 caracteres.</span>
        </label>}

        <fieldset>
          <legend>Confirmaciones necesarias</legend>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.ageOfMajorityDeclared}
              onChange={(event) => setForm({ ...form, ageOfMajorityDeclared: event.target.checked })}
            />
            <span>Declaro que soy mayor de 18 años.</span>
          </label>
          <label className="check-row">
            <input
              aria-label={`Aceptar ${config.terms.title}`}
              type="checkbox"
              checked={form.termsDocumentPublicId === config.terms.publicId}
              onChange={(event) => setForm({
                ...form,
                termsDocumentPublicId: event.target.checked ? config.terms.publicId : null,
                acceptedTermsVersion: event.target.checked ? config.terms.version : null,
              })}
            />
            <span>Acepto los <button className="inline-link" type="button" onClick={(event) => { event.preventDefault(); setLegalInfo('terms') }}>{config.terms.title}</button> vigentes.</span>
          </label>
          <label className="check-row">
            <input
              aria-label={`Confirmar ${config.privacyNotice.title}`}
              type="checkbox"
              checked={form.acknowledgedPrivacyNoticeVersion === config.privacyNotice.version}
              onChange={(event) => setForm({
                ...form,
                acknowledgedPrivacyNoticeVersion: event.target.checked ? config.privacyNotice.version : null,
              })}
            />
            <span>Confirmo que leí el <button className="inline-link" type="button" onClick={(event) => { event.preventDefault(); setLegalInfo('privacy') }}>{config.privacyNotice.title}</button>.</span>
          </label>
        </fieldset>

        <fieldset>
          <legend>Finalidades necesarias</legend>
          <p className="fieldset-note">Sin estas finalidades no podemos crear ni operar tu cuenta.</p>
          {requiredPurposes.map((purpose) => (
            <label className="check-row" key={purpose.code}>
              <input
                aria-label={purpose.title}
                type="checkbox"
                checked={form.acceptedPurposes.some((accepted) => accepted.publicId === purpose.publicId)}
                onChange={(event) => togglePurpose(purpose, event.target.checked)}
              />
              <span><strong>{purpose.title}.</strong> {purpose.description}</span>
            </label>
          ))}
        </fieldset>

        {optionalPurposes.length > 0 ? (
          <fieldset className="optional-consent">
            <legend>Opcional</legend>
            {optionalPurposes.map((purpose) => (
              <label className="check-row" key={purpose.code}>
                <input
                  aria-label={purpose.title}
                  type="checkbox"
                  checked={form.acceptedPurposes.some((accepted) => accepted.publicId === purpose.publicId)}
                  onChange={(event) => togglePurpose(purpose, event.target.checked)}
                />
                <span><strong>{purpose.title}.</strong> {purpose.description}</span>
              </label>
            ))}
          </fieldset>
        ) : null}

        {legalInfo ? (
          <aside className="legal-summary" aria-live="polite">
            <div>
              <strong>{legalInfo === 'terms' ? config.terms.title : config.privacyNotice.title}</strong>
              <button type="button" onClick={() => setLegalInfo(null)} aria-label="Cerrar información legal">Cerrar</button>
            </div>
            <p>
              Versión {legalInfo === 'terms' ? config.terms.version : config.privacyNotice.version}.{' '}
              {legalInfo === 'terms' ? config.terms.summary : config.privacyNotice.summary}
            </p>
          </aside>
        ) : null}

        {submitError ? (
          <div className="form-error" role="alert">
            <span>{submitError.message}</span>
            {submitError.retryable ? (
              <button type="button" disabled={submitting} onClick={sendRegistration}>Reintentar el mismo envío</button>
            ) : null}
          </div>
        ) : null}
        <button className="primary-action" disabled={submitting} type="submit">
          {submitting ? 'Creando cuenta…' : 'Crear cuenta'}
        </button>
        <p className="auth-switch">¿Ya tienes cuenta? <a href="#/acceso">Inicia sesión</a></p>
      </form>
    </AuthShell>
  )
}
