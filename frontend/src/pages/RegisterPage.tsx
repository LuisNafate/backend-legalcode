import { useEffect, useRef, useState, type FormEvent } from 'react'
import type {
  AcceptedPurpose,
  RegistrationAdapter,
  RegistrationConfig,
  RegistrationInput,
} from '../domain/auth'
import { AuthError } from '../domain/auth'
import {
  AGE_DECLARATION_TEXT,
  PRIMARY_PURPOSES_CONSENT_TEXT,
  SIMPLIFIED_PRIVACY_NOTICE,
} from '../domain/privacyNoticeText'
import { createRegistrationAttemptTracker } from '../domain/registrationAttempt'
import { AuthShell } from '../components/AuthShell'
import { PasswordField } from '../components/PasswordField'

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
  const [showTermsInfo, setShowTermsInfo] = useState(false)
  const termsLink = useRef<HTMLAnchorElement>(null)
  // El resumen aparece más abajo en el formulario: se lleva a la vista y el foco pasa a su enlace.
  useEffect(() => {
    if (!showTermsInfo) return
    termsLink.current?.scrollIntoView?.({ block: 'center' })
    termsLink.current?.focus({ preventScroll: true })
  }, [showTermsInfo])
  const [optionsChanged, setOptionsChanged] = useState(false)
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

  // Casilla única del Aviso (p. 5): confirma la lectura del Aviso Integral y concede todas
  // las finalidades REQUIRED de la API. Las OPTIONAL conservan sus casillas propias.
  const togglePrimaryPurposes = (checked: boolean) => {
    if (!config) return
    const required = config.purposes.filter((purpose) => purpose.required)
    setForm((current) => ({
      ...current,
      acknowledgedPrivacyNoticeVersion: checked ? config.privacyNotice.version : null,
      acceptedPurposes: [
        ...current.acceptedPurposes.filter((accepted) =>
          !required.some((purpose) => purpose.publicId === accepted.publicId)),
        ...(checked ? required.map(({ publicId, code, version }) => ({ publicId, code, version })) : []),
      ],
    }))
  }

  const primaryPurposesAccepted = Boolean(config)
    && form.acknowledgedPrivacyNoticeVersion === config?.privacyNotice.version
    && (config?.purposes ?? []).filter((purpose) => purpose.required).every((purpose) =>
      form.acceptedPurposes.some((accepted) => accepted.publicId === purpose.publicId))

  const sendRegistration = async () => {
    if (!primaryPurposesAccepted) {
      setSubmitError({
        message: 'Debes consentir el tratamiento para las finalidades primarias necesarias.',
        retryable: false,
      })
      return
    }
    setSubmitError(null)
    setOptionsChanged(false)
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
      if (reason instanceof AuthError && reason.code === 'REGISTRATION_OPTIONS_CHANGED') {
        // Cambiaron los Términos o las finalidades vigentes: se recargan las opciones con el
        // mecanismo habitual y se piden de nuevo las aceptaciones y los consentimientos. Nombre,
        // correo, contraseña y declaración de mayoría de edad se conservan. No se reenvía nada:
        // la persona revisa y envía de nuevo, y la llave cambia si el envío cambia.
        setForm((current) => ({
          ...current,
          termsDocumentPublicId: null,
          acceptedTermsVersion: null,
          acknowledgedPrivacyNoticeVersion: null,
          acceptedPurposes: [],
        }))
        setShowTermsInfo(false)
        setOptionsChanged(true)
        setConfigAttempt((attempt) => attempt + 1)
        return
      }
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
        {optionsChanged ? (
          <div className="form-error" role="alert">
            <span>
              Los Términos o las finalidades se actualizaron. Revisa la información actualizada y vuelve
              a marcar tus confirmaciones antes de enviar. Conservamos los datos que escribiste.
            </span>
          </div>
        ) : null}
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
        {!google && <PasswordField
          help="Usa al menos 12 caracteres."
          autoComplete="new-password"
          name="password"
          minLength={12}
          maxLength={128}
          required
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
        />}

        <fieldset>
          <legend>Confirmaciones necesarias</legend>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.ageOfMajorityDeclared}
              onChange={(event) => setForm({ ...form, ageOfMajorityDeclared: event.target.checked })}
            />
            <span>{AGE_DECLARATION_TEXT}</span>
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
            <span>Acepto los <button className="inline-link" type="button" onClick={(event) => { event.preventDefault(); setShowTermsInfo(true) }}>{config.terms.title}</button> vigentes.</span>
          </label>
        </fieldset>

        {config.privacyNotice.version === '1.2' ? <aside className="legal-summary" aria-labelledby="simplified-notice-title">
          <div>
            <strong id="simplified-notice-title">{SIMPLIFIED_PRIVACY_NOTICE.title}</strong>
          </div>
          <p>{SIMPLIFIED_PRIVACY_NOTICE.body}</p>
          <p>
            {SIMPLIFIED_PRIVACY_NOTICE.integralNoticeLead}{' '}
            <a href={config.privacyNotice.url} target="_blank" rel="noopener noreferrer">
              {config.privacyNotice.url}
            </a>{' '}
            {SIMPLIFIED_PRIVACY_NOTICE.contactLead}{' '}
            <a href={`mailto:${SIMPLIFIED_PRIVACY_NOTICE.contactEmail}`}>
              {SIMPLIFIED_PRIVACY_NOTICE.contactEmail}
            </a>.
          </p>
        </aside> : (
          <aside className="legal-summary">
            <a href={config.privacyNotice.url} target="_blank" rel="noopener noreferrer">
              {config.privacyNotice.title} (versión {config.privacyNotice.version})
            </a>
          </aside>
        )}

        <fieldset>
          <legend>Finalidades primarias</legend>
          <label className="check-row">
            <input
              type="checkbox"
              aria-describedby="primary-purposes-list"
              checked={primaryPurposesAccepted}
              onChange={(event) => togglePrimaryPurposes(event.target.checked)}
            />
            <span>{PRIMARY_PURPOSES_CONSENT_TEXT}</span>
          </label>
          {requiredPurposes.length > 0 ? (
            <div className="fieldset-note" id="primary-purposes-list">
              Esta casilla cubre:
              <ul>
                {requiredPurposes.map((purpose) => (
                  <li key={purpose.publicId}>{purpose.description}</li>
                ))}
              </ul>
            </div>
          ) : null}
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

        {showTermsInfo ? (
          <aside className="legal-summary" aria-live="polite">
            <div>
              <strong>{config.terms.title}</strong>
              <button type="button" onClick={() => setShowTermsInfo(false)} aria-label="Cerrar información legal">Cerrar</button>
            </div>
            <p>
              Versión {config.terms.version}. {config.terms.summary}
            </p>
            <a ref={termsLink} href={config.terms.url} target="_blank" rel="noopener noreferrer">
              Leer los {config.terms.title} (PDF, se abre en otra pestaña)
            </a>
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
