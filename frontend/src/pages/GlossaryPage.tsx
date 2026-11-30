import { useEffect, useMemo, useState } from 'react'
import type { AuthSession } from '../domain/auth'
import type { CourseDetail, GlossaryEntry, LearningAdapter } from '../domain/learning'
import { ErrorBlock, LearningShell, LoadingBlock } from '../components/LearningShell'
import { LexExpresion } from '../components/LexExpresion'
import { LexGuide } from '../components/LexGuide'

interface GlossaryPageProps {
  session: AuthSession
  adapter: LearningAdapter
  coursePublicId: string
  onLogout: () => Promise<void>
}

export function GlossaryPage({ session, adapter, coursePublicId, onLogout }: GlossaryPageProps) {
  const [course, setCourse] = useState<CourseDetail | null>(null)
  const [entries, setEntries] = useState<GlossaryEntry[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const linkedEntry = window.location.hash.split('/')[4]

  useEffect(() => {
    let active = true
    Promise.all([adapter.getCourse(coursePublicId), adapter.listGlossary(coursePublicId)])
      .then(([nextCourse, nextEntries]) => { if (active) { setCourse(nextCourse); setEntries(nextEntries) } })
      .catch(() => active && setError('No pudimos cargar el glosario de esta versión.'))
    return () => { active = false }
  }, [adapter, coursePublicId, reload])

  const filtered = useMemo(() => {
    if (linkedEntry) return (entries ?? []).filter((entry) => entry.publicId === linkedEntry)
    const normalized = query.trim().toLocaleLowerCase('es-MX')
    if (!normalized) return entries ?? []
    return (entries ?? []).filter((entry) => `${entry.term} ${entry.definition}`.toLocaleLowerCase('es-MX').includes(normalized))
  }, [entries, linkedEntry, query])

  return (
    <LearningShell session={session} active="cursos" onLogout={onLogout}>
      <a className="back-link" href={`#/curso/${coursePublicId}`}>Volver a la ruta</a>
      <section className="glossary-page">
        <header className="page-title-row"><div><h1>Glosario</h1><p>{course ? `${course.legalCode} · versión ${course.activeVersion.versionNumber}` : 'Conceptos esenciales del curso'}</p></div></header>
        {linkedEntry ? <a href={`#/curso/${coursePublicId}/glosario`}>Ver todos los conceptos</a> :
          <label className="glossary-search">Buscar un concepto<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ej. consentimiento" /></label>}
        {error ? <ErrorBlock message={error} onRetry={() => { setError(''); setReload((value) => value + 1) }} /> : null}
        {!entries && !error && <LoadingBlock label="Consultando términos" />}
        {entries && (
          <div className="glossary-layout">
            <div className="glossary-list" aria-live="polite">
              {filtered.map((entry) => (
                <article key={entry.publicId}><h2>{entry.term}</h2><p>{entry.definition}</p><code>{entry.legalReference}</code></article>
              ))}
              {filtered.length === 0 && <p className="empty-message">{linkedEntry
                ? 'Este concepto no está publicado en la versión vigente.'
                : `No hay términos que coincidan con “${query}”.`}</p>}
            </div>
            {import.meta.env.VITE_LEGALCODE_IDENTITY === 'http'
              ? <LexGuide context="GLOSSARY" coursePublicId={coursePublicId} />
              : <aside className="lex-note lex-note--vertical"><LexExpresion expression="THINKING" alt="Lex presenta una recomendación" /><div><strong>Consejo de Lex</strong><p>No memorices solo la palabra: úsala para decidir qué debe hacer una interfaz.</p></div></aside>}
          </div>
        )}
      </section>
    </LearningShell>
  )
}
