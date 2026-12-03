import { useEffect, useState, type ReactNode } from 'react'
import type { AuthSession } from '../domain/auth'
import { courseStateLabel, type CourseDetail, type CourseSummary, type LearningAdapter } from '../domain/learning'
import { ErrorBlock, LearningShell, LoadingBlock } from '../components/LearningShell'
import { LexExpresion, type LexExpression } from '../components/LexExpresion'
import { LexGuide } from '../components/LexGuide'
import type { Profile } from './ProfilePage'
import './HomePage.css'

interface HomePageProps {
  session: AuthSession
  adapter: LearningAdapter
  onLogout: () => Promise<void>
}

interface HomeData {
  courses: CourseSummary[]
  /** Curso destacado: en progreso, sin comenzar o, si ya se acreditaron todos, el primero. */
  featured?: CourseSummary
  /** Su ruta. Es null si no pudo consultarse; Inicio sigue mostrando el resumen. */
  detail: CourseDetail | null
}

interface NextStep {
  title: string
  meta: string
  action: string
  href: string
  lex: { expression: LexExpression; title: string; text: string }
}

async function loadHome(adapter: LearningAdapter): Promise<HomeData> {
  const courses = await adapter.listCourses()
  const featured = courses.find((course) => course.progressState === 'IN_PROGRESS')
    ?? courses.find((course) => course.progressState === 'NOT_STARTED')
    ?? courses[0]
  if (!featured || featured.progressState === 'MASTERED') return { courses, featured, detail: null }
  return { courses, featured, detail: await adapter.getCourse(featured.publicId).catch(() => null) }
}

function nextStep(course: CourseSummary, detail: CourseDetail | null): NextStep {
  const route = `#/curso/${course.publicId}`
  if (course.progressState === 'MASTERED') {
    return {
      title: course.title, meta: 'Maestría acreditada', action: 'Ver constancia', href: `${route}/constancia`,
      lex: { expression: 'COMPLIANT', title: '¡Buen trabajo!', text: 'Tu maestría está acreditada. Vuelve al glosario cuando quieras repasar.' },
    }
  }
  const level = detail?.levels.find((node) => node.status === 'AVAILABLE')
  const starting = course.progressState === 'NOT_STARTED'
  if (level) {
    return {
      title: level.title, meta: `Nivel ${level.order} · ${level.questionCount} reactivos`,
      action: starting ? 'Comenzar curso' : `Continuar con el nivel ${level.order}`,
      href: `${route}/nivel/${level.publicId}`,
      lex: starting
        ? { expression: 'GREETING', title: 'Empieza por lo esencial', text: 'Revisa el glosario antes de tu primer nivel. Cada término incluye su referencia legal.' }
        : { expression: 'THINKING', title: `Antes del nivel ${level.order}`, text: 'Repasa en el glosario los conceptos del curso y su referencia legal.' },
    }
  }
  if (detail?.mastery.status === 'AVAILABLE') {
    return {
      title: detail.mastery.title, meta: `Prueba final · ${detail.mastery.questionCount} reactivos`,
      action: 'Presentar examen de maestría', href: `${route}/nivel/${detail.mastery.publicId}`,
      lex: { expression: 'THINKING', title: 'Antes del examen', text: `Son ${detail.mastery.questionCount} reactivos. Repasa el glosario antes de comenzar.` },
    }
  }
  return {
    title: course.title, meta: courseStateLabel(course), action: 'Ver ruta', href: route,
    lex: { expression: 'GREETING', title: 'Antes de responder', text: 'Abre el glosario del curso. Los términos aparecen con su referencia legal.' },
  }
}

function courseLink(course: CourseSummary) {
  const route = `#/curso/${course.publicId}`
  if (course.progressState === 'MASTERED') return { label: 'Ver constancia', href: `${route}/constancia` }
  return { label: course.progressState === 'NOT_STARTED' ? 'Ver ruta' : 'Continuar', href: route }
}

/** Íconos de Lucide definidos en el manual de identidad: trazo de 2 px que hereda el color. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <span className="home-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        {children}
      </svg>
    </span>
  )
}

const fileCheck = <><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="m9 15 2 2 4-4" /></>
const shieldCheck = <><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m9 12 2 2 4-4" /></>
const scale = <><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" /><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" /><path d="M7 21h10" /><path d="M12 3v18" /><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" /></>
const courseIcons: Record<CourseSummary['legalCode'], ReactNode> = { LFDA: scale, LFEA: fileCheck, LFPDPPP: shieldCheck }

function ProgressBar({ percent }: { percent: number }) {
  return <div className="home-bar" aria-hidden="true"><i style={{ width: `${percent}%` }} /></div>
}

function NextStepSection({ course, detail }: { course: CourseSummary; detail: CourseDetail | null }) {
  const step = nextStep(course, detail)
  const route = `#/curso/${course.publicId}`
  return (
    <div className="home-top">
      <section className="home-next" aria-labelledby="home-next-title">
        <h2 id="home-next-title">{course.progressState === 'MASTERED' ? 'Curso acreditado' : 'Tu siguiente paso'}</h2>
        <p className="home-next__course"><span className="legal-code">{course.legalCode}</span> {course.title}</p>
        <h3>{step.title}</h3>
        <p>{step.meta}</p>
        <div className="home-next__progress">
          <span>{course.completedLevels} de {course.totalLevels} niveles</span><span>{course.progressPercent}%</span>
          <ProgressBar percent={course.progressPercent} />
        </div>
        <div className="home-next__actions">
          <a className="primary-action button-link" href={step.href}>{step.action}</a>
          {step.href !== route && <a className="secondary-action" href={route}>{course.progressState === 'MASTERED' ? 'Repasar curso' : 'Ver ruta'}</a>}
        </div>
      </section>
      <aside className="home-lex" aria-label="Consejo de Lex">
        <div className="home-lex__tip">
          <LexExpresion expression={step.lex.expression} alt="Lex, guía de LegalCode" />
          <div>
            <strong>{step.lex.title}</strong>
            <p>{step.lex.text}</p>
            <a className="text-action" href={`${route}/glosario`}>Abrir glosario</a>
          </div>
        </div>
        <LexGuide context="GLOBAL" coursePublicId={course.publicId} />
      </aside>
    </div>
  )
}

function ProgressSection({ courses }: { courses: CourseSummary[] }) {
  const sum = (value: (course: CourseSummary) => number) => courses.reduce((total, course) => total + value(course), 0)
  const completed = sum((course) => course.completedLevels)
  const masteries = courses.filter((course) => course.progressState === 'MASTERED').length
  return (
    <section aria-labelledby="home-progress-title">
      <h2 id="home-progress-title">Tu avance</h2>
      {completed === 0 && masteries === 0
        ? <p className="home-empty">Completa tu primer nivel para ganar estrellas.</p>
        : <dl className="home-stats">
            <div><dt>Estrellas</dt><dd><strong>{sum((course) => course.totalStars)}</strong> mejor marca acumulada</dd></div>
            <div><dt>Niveles aprobados</dt><dd><strong>{completed}</strong> de {sum((course) => course.totalLevels)}</dd></div>
            <div><dt>Maestrías</dt><dd><strong>{masteries}</strong> de {courses.length}</dd></div>
          </dl>}
    </section>
  )
}

function CoursesSection({ courses }: { courses: CourseSummary[] }) {
  return (
    <section aria-labelledby="home-courses-title">
      <div className="home-heading">
        <h2 id="home-courses-title">Tus cursos</h2>
        <a className="text-action" href="#/cursos">Ver todos</a>
      </div>
      <ul className="home-courses">
        {courses.map((course) => {
          const link = courseLink(course)
          return (
            <li className={`home-course home-course--${course.accent}`} key={course.publicId}>
              <div className="home-course__top"><Icon>{courseIcons[course.legalCode]}</Icon><span>{course.legalCode}</span></div>
              <h3>{course.title}</h3>
              <p>{course.description}</p>
              <p className="home-course__progress"><span>{courseStateLabel(course)}</span><span>{course.progressPercent}%</span></p>
              <ProgressBar percent={course.progressPercent} />
              <a href={link.href} aria-label={`${link.label}: ${course.title}`}>{link.label} →</a>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Auditor y Perfil solo existen con el backend, igual que los logros. */
function MoreSections() {
  const [achievements, setAchievements] = useState<Profile['achievements']>([])

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/v1/profile/progress/', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json() as Promise<Profile>
      })
      .then((profile) => { if (!controller.signal.aborted) setAchievements(profile.achievements) })
      .catch(() => { /* Los logros son complementarios: si fallan, el resto de Inicio sigue disponible. */ })
    return () => controller.abort()
  }, [])

  return (
    <>
      <section aria-labelledby="home-more-title">
        <h2 id="home-more-title">También puedes</h2>
        <div className="home-links">
          <a href="#/auditor">
            <Icon>{fileCheck}</Icon>
            <span><strong>Auditar un proyecto</strong><small>Responde un cuestionario y descarga tu reporte en PDF.</small></span>
          </a>
          <a href="#/perfil">
            <Icon><path d="M12 3v18" /><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M3 9h18" /><path d="M3 15h18" /></Icon>
            <span><strong>Ver mi progreso</strong><small>Consulta tus niveles, maestrías y logros.</small></span>
          </a>
        </div>
      </section>
      {achievements.length > 0 && (
        <section aria-labelledby="home-achievements-title">
          <h2 id="home-achievements-title">Logros</h2>
          <ul className="home-achievements">
            {achievements.map((achievement) => (
              <li key={achievement.code}>
                <Icon>{shieldCheck}</Icon>
                <span><strong>{achievement.name}</strong><small>{achievement.description}</small></span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

export function HomePage({ session, adapter, onLogout }: HomePageProps) {
  const [data, setData] = useState<HomeData | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const connected = import.meta.env.VITE_LEGALCODE_IDENTITY === 'http'

  useEffect(() => {
    let active = true
    loadHome(adapter)
      .then((value) => { if (active) setData(value) })
      .catch(() => { if (active) setError('No pudimos cargar tu avance.') })
    return () => { active = false }
  }, [adapter, reload])

  const courses = data?.courses ?? []
  const allMastered = courses.length > 0 && courses.every((course) => course.progressState === 'MASTERED')

  return (
    <LearningShell session={session} active="inicio" onLogout={onLogout}>
      <div className="home">
        <header>
          <h1>Hola, {session.user.fullName.split(' ')[0]}</h1>
          <p>{allMastered
            ? '¡Completaste todos los cursos disponibles! Puedes repasarlos cuando quieras.'
            : 'Aquí verás qué sigue y cómo vas.'}</p>
        </header>
        {error ? <ErrorBlock message={error} onRetry={() => { setError(''); setReload((value) => value + 1) }} /> : null}
        {!data && !error && <LoadingBlock label="Preparando tu ruta" />}
        {data && courses.length === 0 && <p className="home-empty">Todavía no hay cursos publicados.</p>}
        {data?.featured && (
          <>
            <NextStepSection course={data.featured} detail={data.detail} />
            <ProgressSection courses={courses} />
            {courses.length > 1 && <CoursesSection courses={courses} />}
          </>
        )}
        {connected && <MoreSections />}
      </div>
    </LearningShell>
  )
}
