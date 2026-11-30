import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LearningShell } from '../components/LearningShell'
import type { AuthSession } from '../domain/auth'

const url = '/api/v1/privacy/requests/'
const adminUrl = '/api/v1/admin/privacy/requests/'
const kinds = {
  ACCESS: 'Acceso', RECTIFY: 'Rectificación', CANCEL: 'Cancelación',
  OPPOSE: 'Oposición', REVOKE_CONSENT: 'Revocación del consentimiento',
}
const statuses: Record<string, string> = {
  RECEIVED: 'Recibida', VERIFYING: 'En verificación', RESPONDED: 'Respondida',
  BLOCKED: 'En bloqueo', EXECUTING: 'En ejecución', COMPLETED: 'Completada', REJECTED: 'Rechazada',
}
type PrivacyRequest = {
  publicId: string; folio: string; kind: keyof typeof kinds; status: string
  dueDate: string; resolution: string | null
}
type AdminPrivacyRequest = PrivacyRequest & {
  accountId: string; fullName: string; detail: string; extended: boolean; effectiveDate: string | null
  purposes: { publicId: string; version: string; description: string }[]
}

const actions = {
  VERIFY: 'Iniciar verificación', EXTEND: 'Ampliar plazo', RESPOND: 'Responder',
  REJECT: 'Rechazar', COMPLETE: 'Completar',
}
type Action = keyof typeof actions

function availableActions(request: AdminPrivacyRequest): Action[] {
  if (request.status === 'RECEIVED') return ['VERIFY']
  if (request.status === 'VERIFYING') return request.extended
    ? ['RESPOND', 'REJECT'] : ['RESPOND', 'EXTEND', 'REJECT']
  if (request.status === 'RESPONDED' && request.kind !== 'CANCEL') return ['COMPLETE']
  return []
}

function ReviewRequest({ request, onChanged }: { request: AdminPrivacyRequest; onChanged: () => void }) {
  const choices = availableActions(request)
  const [action, setAction] = useState<Action>(choices[0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef<{ payload: string; key: string } | null>(null)
  const needsName = action === 'COMPLETE' && request.kind === 'RECTIFY'
  const needsPurpose = action === 'COMPLETE' && ['REVOKE_CONSENT', 'OPPOSE'].includes(request.kind)
  const unavailable = needsPurpose && request.purposes.length === 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const fields = new FormData(event.currentTarget)
    const body = JSON.stringify({ action, ...Object.fromEntries(fields) })
    if (attempt.current?.payload !== body) attempt.current = { payload: body, key: crypto.randomUUID() }
    try {
      const csrf = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)
      if (!csrf) throw new Error('Vuelve a iniciar sesión.')
      const response = await fetch(`${adminUrl}${request.publicId}/`, {
        method: 'POST', body,
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf, 'Idempotency-Key': attempt.current.key },
      })
      if (!response.ok) {
        const message: { detail?: string } = await response.json().catch(() => ({}))
        throw new Error(message.detail ?? 'No pudimos actualizar la solicitud.')
      }
      onChanged()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!choices.length) return <p>Sin acciones disponibles en este estado.</p>
  return (
    <form className="auth-form" onSubmit={submit}>
      <label>Acción<select value={action} onChange={(event) => setAction(event.target.value as Action)}>
        {choices.map((value) => <option key={value} value={value}>{actions[value]}</option>)}
      </select></label>
      {action !== 'VERIFY' && <label>Mensaje para el titular<textarea name="resolution" required maxLength={2000} /></label>}
      {needsName && <label>Nombre rectificado<input name="fullName" required maxLength={150} /></label>}
      {needsPurpose && (
        <label>Finalidad opcional<select name="purposeId" defaultValue="" required disabled={unavailable}>
          <option value="" disabled>Selecciona una finalidad</option>
          {request.purposes.map((purpose) => <option key={purpose.publicId} value={purpose.publicId}>
            {purpose.description} · Aviso {purpose.version}
          </option>)}
        </select></label>
      )}
      {unavailable && <p>No hay finalidades opcionales autorizadas para revocar.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-action" disabled={busy || unavailable}>{actions[action]}</button>
    </form>
  )
}

function PrivacyQueue({ ownerId }: { ownerId: string }) {
  const [requests, setRequests] = useState<AdminPrivacyRequest[] | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch(adminUrl, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error('No pudimos cargar las solicitudes para revisión.')
      return response.json() as Promise<AdminPrivacyRequest[]>
    }).then(setRequests).catch((reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message)
    })
    return () => controller.abort()
  }, [revision])

  return (
    <section aria-label="Gestión de privacidad">
      <h2>Solicitudes para revisión</h2>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!requests && !error && <p role="status">Cargando solicitudes…</p>}
      {requests?.length === 0 && <p>La cola de revisión está vacía.</p>}
      {requests?.map((request) => <details key={request.publicId}>
        <summary>{request.folio} · {kinds[request.kind]} · {statuses[request.status]}</summary>
        <p>{request.fullName} · Fecha límite {request.dueDate}</p>
        {request.effectiveDate && <p>Fecha de ejecución {request.effectiveDate}</p>}
        <p>{request.detail}</p>
        {request.resolution && <p>{request.resolution}</p>}
        {request.accountId === ownerId ? <p>Otro administrador debe revisar esta solicitud.</p> : (
          <ReviewRequest key={`${request.publicId}:${request.status}:${request.extended}`} request={request}
            onChanged={() => { setError(''); setRevision((previous) => previous + 1) }} />
        )}
      </details>)}
    </section>
  )
}

export function PrivacyPage({ session, onLogout }: { session: AuthSession; onLogout: () => Promise<void> }) {
  const [kind, setKind] = useState<keyof typeof kinds>('ACCESS')
  const [detail, setDetail] = useState('')
  const [requests, setRequests] = useState<PrivacyRequest[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const attempt = useRef<{ payload: string; key: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error('No pudimos cargar tus solicitudes.')
      return response.json() as Promise<PrivacyRequest[]>
    }).then(setRequests).catch((reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message)
    })
    return () => controller.abort()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const body = JSON.stringify({ kind, detail })
    if (attempt.current?.payload !== body) attempt.current = { payload: body, key: crypto.randomUUID() }
    try {
      const csrf = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)
      if (!csrf) throw new Error('Vuelve a iniciar sesión.')
      const response = await fetch(url, {
        method: 'POST', body,
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf, 'Idempotency-Key': attempt.current.key },
      })
      if (!response.ok) throw new Error('No pudimos registrar tu solicitud.')
      const next: PrivacyRequest = await response.json()
      setRequests((previous) => [next, ...previous.filter((item) => item.publicId !== next.publicId)])
      setDetail('')
      attempt.current = null
    } catch (reason) {
      setError((reason as Error).message)
    } finally { setBusy(false) }
  }

  return (
    <LearningShell session={session} active="privacidad" onLogout={onLogout}>
      <h1>Privacidad</h1>
      <p>Presenta una solicitud y consulta su folio, estado y fecha límite.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <form className="auth-form" onSubmit={submit}>
        <label>Tipo de solicitud<select value={kind} onChange={(event) => setKind(event.target.value as keyof typeof kinds)}>
          {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Detalle<textarea required maxLength={2000} value={detail} onChange={(event) => setDetail(event.target.value)} /></label>
        <button className="primary-action" disabled={busy}>Registrar solicitud</button>
      </form>
      <section aria-live="polite">
        <h2>Mis solicitudes</h2>
        {requests.length ? <ul>{requests.map((request) => <li key={request.publicId}>
          <strong>{request.folio} · {kinds[request.kind]}</strong>
          <p>{statuses[request.status]} · Fecha límite {request.dueDate}</p>
          {request.resolution && <p>{request.resolution}</p>}
          {request.kind === 'ACCESS' && request.status === 'COMPLETED' &&
            <a href={`${url}${request.publicId}/export/`}>Descargar mis datos</a>}
        </li>)}</ul> : <p>Aún no hay solicitudes registradas.</p>}
      </section>
      {session.user.role === 'ADMIN' && <PrivacyQueue ownerId={session.user.publicId} />}
    </LearningShell>
  )
}
