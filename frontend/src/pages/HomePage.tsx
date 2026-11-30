import { useEffect, useState } from 'react'
import type { AuthSession } from '../domain/auth'
import type { CourseSummary, LearningAdapter } from '../domain/learning'
import { ErrorBlock, LearningShell, LoadingBlock } from '../components/LearningShell'
import { LexExpresion } from '../components/LexExpresion'
import { LexGuide } from '../components/LexGuide'

interface HomePageProps {
  session: AuthSession
  adapter: LearningAdapter
  onLogout: () => Promise<void>
}

export function HomePage({ session, adapter, onLogout }: HomePageProps) {
  const [courses, setCourses] = useState<CourseSummary[] | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const firstName = session.user.fullName.split(' ')[0]

  useEffect(() => {
    let active = true
    adapter.listCourses().then((value) => active && setCourses(value)).catch(() => active && setError('No pudimos cargar tu avance.'))
    return () => { active = false }
  }, [adapter, reload])

  const current = courses?.find((course) => course.progressState === 'IN_PROGRESS') ?? courses?.[0]
  const totalStars = courses?.reduce((sum, course) => sum + course.totalStars, 0) ?? 0
  const completed = courses?.reduce((sum, course) => sum + course.completedLevels, 0) ?? 0

  return (
    <LearningShell session={session} active="inicio" onLogout={onLogout}>
      <section className="home-overview">
        <div className="home-greeting">
          <h1>{firstName}, tu siguiente decisión legal ya está lista.</h1>
          <p>Continúa una ruta corta, revisa el fundamento y conserva tu mejor resultado.</p>
          <LexGuide context="GLOBAL" coursePublicId={current?.publicId} />
        </div>
        {error ? <ErrorBlock message={error} onRetry={() => { setError(''); setReload((value) => value + 1) }} /> : null}
        {!courses && !error && <LoadingBlock label="Preparando tu ruta" />}
        {courses?.length === 0 && <p>Todavía no hay cursos publicados.</p>}
        {current && courses && (
          <>
            <div className="progress-strip" aria-label="Resumen de progreso">
              <div><span>Estrellas</span><strong>{totalStars}</strong><small>mejor marca acumulada</small></div>
              <div><span>Niveles aprobados</span><strong>{completed}</strong><small>de {courses.reduce((sum, course) => sum + course.totalLevels, 0)}</small></div>
              <div><span>Cursos disponibles</span><strong>{courses.length}</strong><small>fase piloto</small></div>
              <div><span>Constancias</span><strong>{courses.filter((course) => course.progressState === 'MASTERED').length}</strong><small>por versión aprobada</small></div>
            </div>
            <div className="home-grid">
              <section className="continue-panel">
                <div>
                  <span className="legal-code">{current?.legalCode}</span>
                  <h2>{current?.title}</h2>
                  <p>{current?.description}</p>
                </div>
                <div className="continue-progress">
                  <span>{current?.progressPercent}% de niveles</span>
                  <div aria-hidden="true"><i style={{ width: `${current?.progressPercent ?? 0}%` }} /></div>
                </div>
                <a className="primary-action button-link" href={`#/curso/${current?.publicId}`}>Continuar ruta</a>
              </section>
              <aside className="lex-note">
                <LexExpresion expression="GREETING" alt="Lex, guía de LegalCode" />
                <div><strong>Antes de responder</strong><p>Abre el glosario del curso. Los términos aparecen con su referencia legal.</p></div>
              </aside>
            </div>
          </>
        )}
      </section>
    </LearningShell>
  )
}
