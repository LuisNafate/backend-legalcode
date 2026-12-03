import { useEffect, useRef, useState } from 'react'
import { LearningShell } from '../components/LearningShell'
import type { AuthSession } from '../domain/auth'
import './AdminContentPage.css'

const url = '/api/v1/admin/content/'
const types = {
  MULTIPLE_CHOICE: 'Opción múltiple', TRUE_FALSE: 'Verdadero o falso',
  FILL_BLANK: 'Completar', MATCHING: 'Relacionar',
}
type Kind = keyof typeof types
type Course = { prepared?: boolean; publicId: string; title: string; sources: { publicId: string; article: string }[] }
type Issue = { line: string; field: string; message: string }
type Editor = {
  level: number; levelTitle: string; type: Kind; prompt: string; options: string; right: string;
  answer: string; correctFeedback: string; incorrectFeedback: string; sourcePublicId: string; difficulty: string;
}
const empty: Editor = {
  level: 0, levelTitle: '', type: 'TRUE_FALSE', prompt: '', options: '', right: '', answer: 'true',
  correctFeedback: '', incorrectFeedback: '', sourcePublicId: '', difficulty: 'BASIC',
}
type Draft = { key: string; editor: Editor }
const lines = (value: string) => value.split('\n').map((entry) => entry.trim()).filter(Boolean)

function exercise(editor: Editor) {
  const { right, ...row } = editor
  const left = lines(row.options)
  const type = row.type
  return {
    ...row,
    levelTitle: row.level ? row.levelTitle : '',
    options: type === 'TRUE_FALSE' ? [] : type === 'FILL_BLANK' ? row.options
      : type === 'MATCHING' ? { left, right: lines(right) } : left,
    answer: type === 'TRUE_FALSE' ? row.answer === 'true' : type === 'MULTIPLE_CHOICE' ? Number(row.answer)
      : type === 'FILL_BLANK' ? lines(row.answer) : lines(row.answer).map(Number),
  }
}

function saveFile(name: string, data: string) {
  const href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(href), 0)
}

function Preview({ editor }: { editor: Editor }) {
  const options = editor.type === 'TRUE_FALSE' ? ['Verdadero', 'Falso'] : lines(editor.options)
  return (
    <section className="admin-content-preview">
      <h2>Vista previa</h2>
      <h3>{editor.prompt || 'Escribe una pregunta'}</h3>
      {editor.type === 'FILL_BLANK' ? (
        <><p>{editor.options}</p><label>Respuesta<input disabled /></label></>
      ) : editor.type === 'MATCHING' ? (
        <fieldset disabled><legend>Relaciona los elementos</legend>
          {options.map((label, index) => <label key={index}>{label}
            <select defaultValue=""><option value="">Elige una relación</option>
              {lines(editor.right).map((value, position) => <option key={position}>{value}</option>)}
            </select>
          </label>)}
        </fieldset>
      ) : (
        <div className="answer-list" aria-label="Opciones">
          {options.map((label, index) => <button key={index} type="button" disabled>{label}</button>)}
        </div>
      )}
    </section>
  )
}

export function AdminContentPage({ session, onLogout }: { session: AuthSession; onLogout: () => Promise<void> }) {
  const [courses, setCourses] = useState<Course[]>([])
  const [courseId, setCourseId] = useState('')
  const [draft, setDraft] = useState<Draft[]>([])
  const [editing, setEditing] = useState('')
  const [editor, setEditor] = useState<Editor>(empty)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [issues, setIssues] = useState<Issue[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const lastAttempt = useRef<{ body: string; key: string } | null>(null)
  const course = courses.find((item) => item.publicId === courseId)
  const poolSize = draft.filter(({ editor: value }) => value.level === 0).length
  const draftJSON = () => JSON.stringify(draft.map(({ editor: value }) => exercise(value)), null, 2)

  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error('No pudimos cargar los cursos.')
      return response.json() as Promise<Course[]>
    }).then(setCourses).catch((reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message)
    })
    return () => controller.abort()
  }, [])

  function update<K extends keyof Editor>(key: K, value: Editor[K]) {
    setEditor((previous) => ({ ...previous, [key]: value }))
  }

  function changeCourse(id: string) {
    if (draft.length && !window.confirm('¿Cambiar de curso y descartar el borrador actual?')) return
    setCourseId(id)
    setDraft([])
    setEditing('')
    setEditor(empty)
    setMessage('')
    setIssues([])
  }

  function moveRow(index: number, offset: number) {
    setDraft((previous) => {
      const next = [...previous]
      const target = index + offset
      if (target < 0 || target >= next.length) return previous
      next[index] = previous[target]
      next[target] = previous[index]
      return next
    })
  }

  async function publish(useFile: boolean) {
    if (!window.confirm('¿Publicar una nueva versión de este curso?')) return
    setBusy(true)
    setError('')
    setMessage('')
    setIssues([])
    try {
      const csrf = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)
      if (!csrf) throw new Error('Vuelve a iniciar sesión.')
      if (useFile && (!file || file.size > 450000 || !/\.(csv|json)$/i.test(file.name))) {
        throw new Error('Selecciona un archivo CSV o JSON de hasta 450 KB.')
      }
      const format = useFile && file?.name.toLowerCase().endsWith('.csv') ? 'CSV' : 'JSON'
      const body = JSON.stringify({ coursePublicId: courseId, format, content: useFile ? await file?.text() : draftJSON() })
      if (lastAttempt.current?.body !== body) lastAttempt.current = { body, key: crypto.randomUUID() }
      const response = await fetch(url, {
        method: 'POST', body, headers: {
          'Content-Type': 'application/json', 'X-CSRFToken': csrf, 'Idempotency-Key': lastAttempt.current.key,
        },
      })
      const result = await response.json()
      if (!response.ok) {
        if (Array.isArray(result.errors)) setIssues(result.errors)
        throw new Error(result.detail || result.content || result.level || 'El lote no pudo publicarse.')
      }
      setMessage(`Versión ${result.version} publicada con ${result.items} reactivos.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No pudimos publicar el curso.')
    } finally {
      setBusy(false)
    }
  }

  async function publishPrepared() {
    if (!course || !window.confirm(`¿Publicar la primera versión de ${course.title} para estudiantes?`)) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const csrf = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)
      if (!csrf) throw new Error('Vuelve a iniciar sesión.')
      const response = await fetch(`${url}${course.publicId}/prepared/`, {
        method: 'POST', headers: { 'X-CSRFToken': csrf, 'Idempotency-Key': course.publicId },
      })
      if (!response.ok) throw new Error('No se pudo publicar el curso preparado. Puedes reintentar.')
      const result = await response.json()
      setMessage(`Versión ${result.version} publicada.`)
      const list = await fetch(url)
      if (list.ok) setCourses(await list.json())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo publicar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <LearningShell session={session} active="administracion" onLogout={onLogout}>
      <h1>Editor de cursos</h1>
      <label>Curso<select value={courseId} disabled={busy} onChange={(event) => changeCourse(event.target.value)}>
        <option value="">Selecciona un curso</option>
        {courses.map((item) => <option key={item.publicId} value={item.publicId}>{item.title}</option>)}
      </select></label>
      {course?.prepared && <button type="button" disabled={busy} onClick={() => void publishPrepared()}>
        Publicar curso preparado
      </button>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {message && <p role="status">{message}</p>}
      {issues.length > 0 && <section aria-label="Errores del lote">
        <ul>{issues.map((issue, index) => <li key={index}>Fila {issue.line}, {issue.field}. {issue.message}</li>)}</ul>
        <button type="button" onClick={() => saveFile('errores-de-importacion.json', JSON.stringify(issues, null, 2))}>Descargar errores</button>
      </section>}
      {course && !course.sources.length && <p>El curso necesita una fuente legal publicada para editar o importar.</p>}
      {!!course?.sources.length && <>
        <p>Cada nivel requiere 10 reactivos. El banco debe incluir al menos 40 en total y 20 fuera de los niveles.</p>
        <div className="admin-content-layout">
          <form className="auth-form" onSubmit={(event) => {
            event.preventDefault()
            const next = { key: editing || crypto.randomUUID(), editor }
            setDraft((previous) => editing ? previous.map((row) => row.key === editing ? next : row) : [...previous, next])
            setEditing('')
            setEditor({ ...empty, level: editor.level, levelTitle: editor.levelTitle, sourcePublicId: editor.sourcePublicId })
          }}>
            <label>Nivel (0 para banco)<input type="number" min="0" max="20" required value={editor.level}
              onChange={(event) => update('level', Number(event.target.value))} /></label>
            {editor.level > 0 && <label>Título del nivel<input required maxLength={160} value={editor.levelTitle}
              onChange={(event) => update('levelTitle', event.target.value)} /></label>}
            <label>Tipo<select value={editor.type} onChange={(event) => {
              const type = event.target.value as Kind
              setEditor((previous) => ({ ...previous, type, options: '', right: '', answer: type === 'TRUE_FALSE' ? 'true' : '' }))
            }}>
              {Object.entries(types).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
            </select></label>
            <label>Dificultad<select value={editor.difficulty} onChange={(event) => update('difficulty', event.target.value)}>
              <option value="BASIC">Básica</option><option value="INTERMEDIATE">Intermedia</option><option value="ADVANCED">Avanzada</option>
            </select></label>
            <label>Pregunta<textarea required maxLength={2000} value={editor.prompt}
              onChange={(event) => update('prompt', event.target.value)} /></label>
            {editor.type !== 'TRUE_FALSE' && <label>
              {editor.type === 'FILL_BLANK' ? 'Frase con espacio por completar'
                : editor.type === 'MATCHING' ? 'Columna izquierda, un elemento por línea' : 'Opciones, una por línea'}
              <textarea required value={editor.options} onChange={(event) => update('options', event.target.value)} />
            </label>}
            {editor.type === 'MATCHING' && <label>Columna derecha, un elemento por línea
              <textarea required value={editor.right} onChange={(event) => update('right', event.target.value)} />
            </label>}
            {editor.type === 'TRUE_FALSE' ? <label>Respuesta correcta
              <select value={editor.answer} onChange={(event) => update('answer', event.target.value)}>
                <option value="true">Verdadero</option><option value="false">Falso</option>
              </select>
            </label> : <label>
              {editor.type === 'FILL_BLANK' ? 'Respuestas válidas, una por línea'
                : editor.type === 'MATCHING' ? 'Posición en la derecha desde 1, una por elemento izquierdo'
                  : 'Número de la opción correcta desde 1'}
              <textarea required value={editor.answer} onChange={(event) => update('answer', event.target.value)} />
            </label>}
            <label>Retroalimentación correcta<textarea required maxLength={2000} value={editor.correctFeedback}
              onChange={(event) => update('correctFeedback', event.target.value)} /></label>
            <label>Retroalimentación incorrecta<textarea required maxLength={2000} value={editor.incorrectFeedback}
              onChange={(event) => update('incorrectFeedback', event.target.value)} /></label>
            <label>Fuente legal<select required value={editor.sourcePublicId}
              onChange={(event) => update('sourcePublicId', event.target.value)}>
              <option value="">Selecciona un artículo</option>
              {course.sources.map((source) => <option key={source.publicId} value={source.publicId}>{source.article}</option>)}
            </select></label>
            <button className="primary-action" disabled={busy || (!editing && draft.length >= 200)}>
              {editing ? 'Guardar cambios' : 'Añadir al borrador'}
            </button>
          </form>
          <Preview editor={editor} />
        </div>
        {!!draft.length && <section>
          <h2>Borrador</h2><p>{draft.length} reactivos · {poolSize} fuera de niveles</p>
          <ol>{draft.map((row, index) => <li key={row.key}>{row.editor.prompt}
            <button type="button" disabled={busy} onClick={() => { setEditing(row.key); setEditor(row.editor) }}>Editar</button>
            <button type="button" disabled={busy || index === 0} onClick={() => moveRow(index, -1)}>Subir</button>
            <button type="button" disabled={busy || index === draft.length - 1} onClick={() => moveRow(index, 1)}>Bajar</button>
            <button type="button" disabled={busy || editing === row.key}
              onClick={() => setDraft((previous) => previous.filter((item) => item.key !== row.key))}>Quitar</button>
          </li>)}</ol>
          <button type="button" onClick={() => saveFile('ejercicios.json', draftJSON())}>Descargar borrador</button>
          <button type="button" disabled={busy || !!editing || draft.length < 40 || poolSize < 20}
            onClick={() => { void publish(false) }}>Publicar borrador</button>
        </section>}
        <section>
          <h2>Importar ejercicios</h2>
          <p>Usa los campos del borrador descargable. En CSV, escribe las columnas options y answer como JSON.</p>
          <label>Archivo CSV o JSON<input type="file" accept=".csv,.json" disabled={busy}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
          <button type="button" disabled={busy || !file} onClick={() => { void publish(true) }}>Validar y publicar archivo</button>
        </section>
      </>}
    </LearningShell>
  )
}
