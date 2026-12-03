import { useEffect, useState } from 'react'
import type { AuthSession } from '../domain/auth'
import type { CourseDetail, LearningAdapter, LearningNode } from '../domain/learning'
import { ErrorBlock, LearningShell, LoadingBlock } from '../components/LearningShell'
import { LexExpresion } from '../components/LexExpresion'

interface CoursePathPageProps {
  session: AuthSession
  adapter: LearningAdapter
  coursePublicId: string
  onLogout: () => Promise<void>
  certificates?: boolean
}

function nodeAction(course: CourseDetail, node: LearningNode, certificates: boolean) {
  if (node.status === 'LOCKED') return null
  if (certificates && node.kind === 'MASTERY' && node.status === 'PASSED') return `#/curso/${course.publicId}/constancia`
  return `#/curso/${course.publicId}/nivel/${node.publicId}`
}

function NodeCard({ course, node, certificates }: { course: CourseDetail; node: LearningNode; certificates: boolean }) {
  const href = nodeAction(course, node, certificates)
  const showCertificate = certificates && node.kind === 'MASTERY' && node.status === 'PASSED'
  return (
    <article className={`path-node path-node--${node.status.toLowerCase()} path-node--${node.kind.toLowerCase()}`}>
      <div className="path-node__number" aria-hidden="true">{node.kind === 'MASTERY' ? 'M' : node.order}</div>
      <div className="path-node__copy">
        <span>{node.kind === 'MASTERY' ? 'Prueba final' : `Nivel ${node.order}`} · {node.questionCount} reactivos</span>
        <h3>{node.title}</h3>
        <p>{node.description}</p>
        {node.bestStars ? <strong>{node.bestStars} de 5 estrellas</strong> : null}
      </div>
      {href ? <a href={href}>{showCertificate ? 'Ver constancia' : node.status === 'PASSED' ? 'Repetir' : 'Comenzar'}</a> : <span className="locked-label">Bloqueado</span>}
    </article>
  )
}

export function CoursePathPage({ session, adapter, coursePublicId, onLogout, certificates = true }: CoursePathPageProps) {
  const [course, setCourse] = useState<CourseDetail | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    adapter.getCourse(coursePublicId).then((value) => active && setCourse(value)).catch(() => active && setError('No pudimos cargar esta ruta.'))
    return () => { active = false }
  }, [adapter, coursePublicId, reload])

  return (
    <LearningShell session={session} active="cursos" onLogout={onLogout}>
      <a className="back-link" href="#/cursos">Volver al catálogo</a>
      {error ? <ErrorBlock message={error} onRetry={() => { setError(''); setReload((value) => value + 1) }} /> : null}
      {!course ? <LoadingBlock label="Trazando la ruta" /> : (
        <section className="course-path-page">
          <header className="course-path-header">
            <div><span className="legal-code">{course.legalCode} · versión {course.activeVersion.versionNumber}</span><h1>{course.title}</h1><p>{course.introduction}</p></div>
            <div className="course-path-progress"><strong>{course.progressPercent}%</strong><span>{course.completedLevels} de {course.totalLevels} niveles</span><div><i style={{ width: `${course.progressPercent}%` }} /></div></div>
          </header>
          <div className="path-layout">
            <aside className="glossary-callout">
              <LexExpresion expression="THINKING" alt="Lex consulta el glosario" />
              <div><h2>Glosario previo</h2><p>Repasa los conceptos esenciales y su fundamento antes de iniciar.</p><a className="text-action" href={`#/curso/${course.publicId}/glosario`}>Abrir glosario</a></div>
            </aside>
            <section className="learning-path" aria-label="Niveles del curso">
              {course.levels.map((node) => <NodeCard key={node.publicId} course={course} node={node} certificates={certificates} />)}
              <NodeCard course={course} node={course.mastery} certificates={certificates} />
            </section>
          </div>
        </section>
      )}
    </LearningShell>
  )
}
