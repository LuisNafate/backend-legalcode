// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockLearningAdapter } from '../adapters/mockLearningAdapter'
import type { CourseDetail, CourseSummary, LearningAdapter, LearningNodeStatus } from '../domain/learning'
import { HomePage } from './HomePage'

const session = {
  user: { publicId: 'u1', fullName: 'Valeria Ejemplo Ruiz', email: 'valeria@example.test', role: 'USER' as const },
  issuedAt: '2026-11-30T12:00:00Z',
}

beforeEach(() => vi.stubEnv('VITE_LEGALCODE_IDENTITY', 'mock'))
afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function course(id: string, progressState: CourseSummary['progressState'], completedLevels = 0): CourseSummary {
  return {
    publicId: id, legalCode: 'LFDA', title: `Curso ${id}`, description: '', accent: 'coral',
    activeVersion: { publicId: `${id}-v1`, versionNumber: 1 }, progressState, completedLevels, totalLevels: 2,
    progressPercent: completedLevels * 50, totalStars: completedLevels * 4,
  }
}

function detail(summary: CourseSummary, statuses: LearningNodeStatus[]): CourseDetail {
  const [first, second, mastery] = statuses
  const node = { description: '', bestStars: null }
  return {
    ...summary, introduction: '',
    levels: [first, second].map((status, index) => ({
      ...node, publicId: `n${index + 1}`, kind: 'REGULAR', order: index + 1, title: `Tema ${index + 1}`, questionCount: 10, status,
    })),
    mastery: { ...node, publicId: 'm1', kind: 'MASTERY', order: 3, title: 'Examen de maestría', questionCount: 20, status: mastery },
  }
}

function adapterWith(courses: CourseSummary[], getCourse: LearningAdapter['getCourse']): LearningAdapter {
  return { ...createMockLearningAdapter(), listCourses: async () => courses, getCourse }
}

const show = (adapter: LearningAdapter) => render(<HomePage session={session} adapter={adapter} onLogout={async () => {}} />)
const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href')

it.each<[string, CourseSummary, LearningNodeStatus[], string, string]>([
  ['sin comenzar', course('a', 'NOT_STARTED'), ['AVAILABLE', 'LOCKED', 'LOCKED'], 'Comenzar curso', '#/curso/a/nivel/n1'],
  ['iniciado con 0 %', course('a', 'IN_PROGRESS'), ['AVAILABLE', 'LOCKED', 'LOCKED'], 'Continuar con el nivel 1', '#/curso/a/nivel/n1'],
  ['con un nivel aprobado', course('a', 'IN_PROGRESS', 1), ['PASSED', 'AVAILABLE', 'LOCKED'], 'Continuar con el nivel 2', '#/curso/a/nivel/n2'],
  ['con todos los niveles', course('a', 'IN_PROGRESS', 2), ['PASSED', 'PASSED', 'AVAILABLE'], 'Presentar examen de maestría', '#/curso/a/nivel/m1'],
  ['sin un paso disponible', course('a', 'IN_PROGRESS', 2), ['PASSED', 'PASSED', 'LOCKED'], 'Ver ruta', '#/curso/a'],
])('lleva al siguiente paso de un curso %s', async (_case, summary, statuses, action, target) => {
  show(adapterWith([summary], async () => detail(summary, statuses)))
  await screen.findByRole('heading', { name: 'Tu siguiente paso' })
  expect(href(action)).toBe(target)
  expect(href('Abrir glosario')).toBe('#/curso/a/glosario')
  // Con un solo curso no se repite la sección de cursos.
  expect(screen.queryByRole('heading', { name: 'Tus cursos' })).toBeNull()
})

it('prefiere el curso en progreso y después uno sin comenzar antes que uno acreditado', async () => {
  const getCourse = vi.fn(async (id: string) => detail(course(id, 'NOT_STARTED'), ['AVAILABLE', 'LOCKED', 'LOCKED']))
  const mastered = course('a', 'MASTERED', 2)
  show(adapterWith([mastered, course('b', 'NOT_STARTED')], getCourse))
  expect((await screen.findByRole('link', { name: 'Comenzar curso' })).getAttribute('href')).toBe('#/curso/b/nivel/n1')
  expect(href('Ver constancia: Curso a')).toBe('#/curso/a/constancia')

  cleanup()
  getCourse.mockClear()
  show(adapterWith([mastered, course('b', 'NOT_STARTED'), course('c', 'IN_PROGRESS', 1)], getCourse))
  await screen.findByRole('heading', { name: 'Tu siguiente paso' })
  expect(getCourse.mock.calls.map(([id]) => id)).toEqual(['c'])
})

it('felicita y permite repasar cuando todos los cursos están acreditados', async () => {
  const getCourse = vi.fn()
  show(adapterWith([course('a', 'MASTERED', 2)], getCourse))
  await screen.findByText(/Completaste todos los cursos/)
  expect(screen.getByRole('heading', { name: 'Curso acreditado' })).not.toBeNull()
  expect(href('Ver constancia')).toBe('#/curso/a/constancia')
  expect(href('Repasar curso')).toBe('#/curso/a')
  expect(getCourse).not.toHaveBeenCalled()
})

it('suma el avance real y, si no hay, invita a completar el primer nivel', async () => {
  const none = course('a', 'NOT_STARTED')
  show(adapterWith([none], async () => detail(none, ['AVAILABLE', 'LOCKED', 'LOCKED'])))
  await screen.findByText('Completa tu primer nivel para ganar estrellas.')

  cleanup()
  const some = course('b', 'IN_PROGRESS', 1)
  show(adapterWith([course('a', 'MASTERED', 2), some], async () => detail(some, ['PASSED', 'AVAILABLE', 'LOCKED'])))
  const stats = within((await screen.findByRole('heading', { name: 'Tu avance' })).parentElement!)
  expect(stats.getByText('Estrellas').nextSibling?.textContent).toBe('12 mejor marca acumulada')
  expect(stats.getByText('Niveles aprobados').nextSibling?.textContent).toBe('3 de 4')
  expect(stats.getByText('Maestrías').nextSibling?.textContent).toBe('1 de 2')
})

it('conserva el resumen y enlaza la ruta si no puede consultar los niveles', async () => {
  show(adapterWith([course('a', 'IN_PROGRESS', 1)], async () => { throw new Error('sin ruta') }))
  expect((await screen.findByRole('link', { name: 'Ver ruta' })).getAttribute('href')).toBe('#/curso/a')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('permite reintentar los cursos y muestra el catálogo vacío', async () => {
  const listCourses = vi.fn().mockRejectedValueOnce(new Error('sin conexión')).mockResolvedValueOnce([])
  show({ ...createMockLearningAdapter(), listCourses })
  fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
  await screen.findByText('Todavía no hay cursos publicados.')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('oculta auditor, perfil y logros en el modo de demostración', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  show(createMockLearningAdapter())
  await screen.findByRole('heading', { name: 'Tus cursos' })
  expect(screen.queryByRole('heading', { name: 'También puedes' })).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

it('con el backend enlaza auditor y perfil y muestra los logros obtenidos', async () => {
  vi.stubEnv('VITE_LEGALCODE_IDENTITY', 'http')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    levels: [], masteries: [], achievements: [{ code: 'FIRST', name: 'Primeros pasos', description: 'Completar un nivel' }],
  })))
  show(createMockLearningAdapter())
  await screen.findByRole('heading', { name: 'Logros' })
  expect(screen.getByText('Primeros pasos')).not.toBeNull()
  expect(screen.getByRole('link', { name: /Auditar un proyecto/ }).getAttribute('href')).toBe('#/auditor')
  expect(screen.getByRole('link', { name: /Ver mi progreso/ }).getAttribute('href')).toBe('#/perfil')
})

it('sigue disponible si los logros fallan', async () => {
  vi.stubEnv('VITE_LEGALCODE_IDENTITY', 'http')
  const fetch = vi.fn(async () => new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  show(createMockLearningAdapter())
  await screen.findByRole('heading', { name: 'Tu siguiente paso' })
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  expect(screen.getByRole('heading', { name: 'También puedes' })).not.toBeNull()
  expect(screen.queryByRole('heading', { name: 'Logros' })).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})
