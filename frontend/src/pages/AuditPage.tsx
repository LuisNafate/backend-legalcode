import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { AuthSession } from '../domain/auth'
import { LearningShell } from '../components/LearningShell'
import { LexGuide } from '../components/LexGuide'

const kinds = { WEB: 'Web', MOBILE: 'Móvil', BACKEND: 'Backend', DATABASE: 'Base de datos' }
const labels = { COMPLIANT: 'Conforme', WARNING: 'Advertencia', NON_COMPLIANT: 'Incumplimiento' }
const readmeLabels: Record<string, string> = {
  LICENSE_SECTION: 'Sección de licencia', PRIVACY_SECTION: 'Sección de privacidad',
  SECURITY_SECTION: 'Sección de seguridad', HTTPS_LINK: 'Enlace HTTPS',
}
type Kind = keyof typeof kinds
type Status = keyof typeof labels
type Answers = Record<string, string>
type Question = {
  publicId: string
  text: string
  options: { publicId: string; label: string }[]
  showIf: { questionPublicId: string; optionPublicId: string }[]
}
type Template = { publicId: string; questions: Question[] }
type AuditRun = {
  publicId: string; projectPublicId: string; projectName: string; projectType: Kind
  folio: string; status: Status; score: number; completedAt: string
}
type AuditResult = AuditRun & {
  findings: { status: Status; observation: string; recommendation: string; sources: { label: string; url: string }[] }[]
  downloadUrl: string
  readmeSignals: string[]
}

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1/audit/${path}`, { ...options, credentials: 'same-origin' })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw new Error(typeof payload.detail === 'string' ? payload.detail : 'No pudimos cargar el auditor.')
  }
  return response.json()
}

export function AuditPage({ session, onLogout }: { session: AuthSession; onLogout: () => Promise<void> }) {
  const [history, setHistory] = useState<AuditRun[]>([])
  const [kind, setKind] = useState<Kind>('WEB')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [readme, setReadme] = useState('')
  const [projectId, setProjectId] = useState('')
  const [template, setTemplate] = useState<Template | null>(null)
  const [answers, setAnswers] = useState<Answers>({})
  const [result, setResult] = useState<AuditResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const receipt = useRef<{ fingerprint: string; key: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    api<AuditRun[]>('runs/', { signal: controller.signal }).then(setHistory)
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [])
  const applicable: Question[] = []
  const confirmed: Answers = {}
  for (const question of template?.questions ?? []) {
    if (question.showIf.every((rule) => confirmed[rule.questionPublicId] === rule.optionPublicId)) {
      applicable.push(question)
      if (answers[question.publicId]) confirmed[question.publicId] = answers[question.publicId]
    }
  }

  async function begin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      setTemplate(await api<Template>(`templates/${kind}/`))
      setAnswers({})
      setResult(null)
      receipt.current = null
    } catch (reason) {
      setError((reason as Error).message)
    } finally { setBusy(false) }
  }

  async function finish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!template || applicable.length !== Object.keys(confirmed).length) return
    setBusy(true)
    setError('')
    try {
      const csrf = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)
      if (!csrf) throw new Error('Vuelve a iniciar sesión.')
      const fingerprint = JSON.stringify({
        ...(projectId ? { projectPublicId: projectId } : { projectName: name, description }),
        projectType: kind, templatePublicId: template.publicId, answers: confirmed,
        ...(readme.trim() ? { readme } : {}),
      })
      if (receipt.current?.fingerprint !== fingerprint) {
        receipt.current = { fingerprint, key: crypto.randomUUID() }
      }
      const next = await api<AuditResult>('runs/', {
        method: 'POST', body: fingerprint,
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf, 'Idempotency-Key': receipt.current.key },
      })
      setResult(next)
      setTemplate(null)
      setReadme('')
      receipt.current = null
      setHistory((previous) => [next, ...previous.filter((run) => run.publicId !== next.publicId)])
    } catch (reason) {
      setError((reason as Error).message)
    } finally { setBusy(false) }
  }

  async function show(run: AuditRun) {
    setError('')
    try { setResult(await api<AuditResult>(`runs/${run.publicId}/`)) }
    catch (reason) { setError((reason as Error).message) }
  }

  const projects = [...new Map(history.map((run) => [run.projectPublicId, run])).values()]
  return (
    <LearningShell session={session} active="auditor" onLogout={onLogout}>
      <h1>Auditor normativo</h1>
      <LexGuide context="AUDITOR" />
      {error && <p role="alert" className="form-error">{error}</p>}
      {template ? (
        <form className="auth-form" onSubmit={finish}>
          {applicable.map((question) => (
            <label key={question.publicId}>{question.text}
              <select required value={answers[question.publicId] ?? ''}
                onChange={(event) => setAnswers({ ...answers, [question.publicId]: event.target.value })}>
                <option value="">Selecciona una opción</option>
                {question.options.map((opt) => <option key={opt.publicId} value={opt.publicId}>{opt.label}</option>)}
              </select>
            </label>
          ))}
          <button className="primary-action" disabled={busy}>Obtener dictamen</button>
          <button type="button" onClick={() => setTemplate(null)} disabled={busy}>Volver al proyecto</button>
        </form>
      ) : (
        <form className="auth-form" onSubmit={begin}>
          <label>Proyecto
            <select value={projectId} onChange={(event) => {
              const id = event.target.value
              setProjectId(id)
              setKind(projects.find((project) => project.projectPublicId === id)?.projectType ?? 'WEB')
            }}>
              <option value="">Nuevo proyecto</option>
              {projects.map((project) => <option key={project.projectPublicId} value={project.projectPublicId}>{project.projectName}</option>)}
            </select>
          </label>
          {!projectId && <>
            <label>Nombre<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label>Descripción<textarea maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
          </>}
          <label>Tipología<select disabled={Boolean(projectId)} value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
            {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>README (opcional)
            <textarea maxLength={20000} value={readme} onChange={(event) => setReadme(event.target.value)} />
          </label>
          <button className="primary-action" disabled={busy}>Iniciar auditoría</button>
        </form>
      )}
      {result && <section aria-live="polite">
        <h2>{result.projectName} · {labels[result.status]}</h2>
        <p>{result.score}% de cumplimiento · {result.folio}</p>
        <a href={result.downloadUrl}>Descargar reporte PDF</a>
        {result.readmeSignals.length > 0 && <p>
          Señales del README · {result.readmeSignals.map((signal) => readmeLabels[signal]).join(', ')}
        </p>}
        {result.findings.map((finding, index) => <article key={index}>
          <h3>{labels[finding.status]}</h3><p>{finding.observation}</p><p>{finding.recommendation}</p>
          {finding.sources.map((source) => <p key={source.label}>{source.label}</p>)}
        </article>)}
      </section>}
      <section>
        <h2>Historial</h2>
        {history.length ? <ul>{history.map((run) => <li key={run.publicId}>
          <button type="button" onClick={() => void show(run)}>{run.projectName} · {run.folio}</button>
        </li>)}</ul> : <p>Todavía no hay auditorías.</p>}
      </section>
    </LearningShell>
  )
}
