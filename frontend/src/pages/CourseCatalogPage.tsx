import { useEffect, useState } from 'react'
import type { AuthSession } from '../domain/auth'
import type { CourseSummary, LearningAdapter } from '../domain/learning'
import { ErrorBlock, LearningShell, LoadingBlock } from '../components/LearningShell'

interface CourseCatalogPageProps {
  session: AuthSession
  adapter: LearningAdapter
  onLogout: () => Promise<void>
  simulated?: boolean
}

const stateLabel = (course: CourseSummary) => {
  if (course.progressState === 'MASTERED') return 'Maestría acreditada'
  if (course.progressState === 'IN_PROGRESS') return `${course.completedLevels} de ${course.totalLevels} niveles`
  return 'Listo para comenzar'
}

export function CourseCatalogPage({ session, adapter, onLogout, simulated = true }: CourseCatalogPageProps) {
  const [courses, setCourses] = useState<CourseSummary[] | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    setCourses(null)
    adapter.listCourses().then((value) => active && setCourses(value)).catch(() => active && setError('El catálogo no está disponible en este momento.'))
    return () => { active = false }
  }, [adapter, reload])

  return (
    <LearningShell session={session} active="cursos" onLogout={onLogout}>
      <section className="catalog-page">
        <header className="page-title-row">
          <div><h1>Cursos</h1><p>Tres rutas del piloto, cada una ligada a una versión publicada.</p></div>
          {simulated && <span>Contenido simulado</span>}
        </header>
        {error ? <ErrorBlock message={error} onRetry={() => { setError(''); setReload((value) => value + 1) }} /> : null}
        {!courses && !error && <LoadingBlock label="Cargando cursos" />}
        {courses?.length === 0 && <p>Todavía no hay cursos publicados.</p>}
        {!!courses?.length && (
          <div className="course-list">
            {courses.map((course) => (
              <article className={`course-card course-card--${course.accent}`} key={course.publicId}>
                <div className="course-card__code" aria-hidden="true">{course.legalCode}</div>
                <div className="course-card__body">
                  <div className="course-card__meta"><span>{stateLabel(course)}</span><small>Versión {course.activeVersion.versionNumber}</small></div>
                  <h2>{course.title}</h2>
                  <p>{course.description}</p>
                  <div className="course-card__progress">
                    <div aria-label={`${course.progressPercent}% de niveles completados`}><i style={{ width: `${course.progressPercent}%` }} /></div>
                    <span>{course.progressPercent}%</span>
                  </div>
                  <div className="course-card__footer">
                    <span aria-label={`${course.totalStars} estrellas`}>{course.totalStars} estrellas</span>
                    <a href={`#/curso/${course.publicId}`}>{course.progressState === 'NOT_STARTED' ? 'Ver ruta' : 'Continuar'}</a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </LearningShell>
  )
}
