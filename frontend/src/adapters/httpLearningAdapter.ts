import { LearningError, type AnswerEvaluation, type AttemptResult, type AttemptSnapshot, type CertificateView, type CourseDetail, type CourseSummary, type GlossaryEntry, type LearningAdapter } from '../domain/learning'

export const SESSION_EXPIRED_EVENT = 'legalcode:sesion-vencida'

/** 401 o 403: la sesión venció. Avisa a la app para mandar a iniciar sesión, en vez de un error genérico. */
function throwIfSessionExpired(response: Response) {
  if (response.status !== 401 && response.status !== 403) return
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  throw new LearningError('UNAVAILABLE', 'Tu sesión venció. Vuelve a iniciar sesión.')
}

export function createHttpLearningAdapter(fetchImpl: typeof fetch = fetch): LearningAdapter {
  async function get<T>(url: string): Promise<T> {
    const response = await fetchImpl(url, { credentials: 'same-origin', cache: 'no-store' })
    throwIfSessionExpired(response)
    if (!response.ok) throw new LearningError('UNAVAILABLE', 'No pudimos consultar el curso.')
    if (response.status === 204) return null as T
    return response.json() as Promise<T>
  }
  async function post<T>(url: string, payload: unknown, key: string): Promise<T> {
    const csrf = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)
    if (!csrf) throw new LearningError('UNAVAILABLE', 'Vuelve a iniciar sesión.')
    const response = await fetchImpl(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf, 'Idempotency-Key': key },
      body: JSON.stringify(payload),
    })
    throwIfSessionExpired(response)
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { detail?: unknown } | null
      throw new LearningError('UNAVAILABLE', typeof error?.detail === 'string'
        ? error.detail : 'No pudimos guardar el intento.', response.status >= 500)
    }
    if (response.status === 204) return null as T
    return response.json() as Promise<T>
  }
  return {
    listCourses: () => get<CourseSummary[]>('/api/v1/courses/'),
    getCourse: (coursePublicId) => get<CourseDetail>(`/api/v1/courses/${encodeURIComponent(coursePublicId)}/`),
    listGlossary: (coursePublicId) => get<GlossaryEntry[]>(`/api/v1/courses/${encodeURIComponent(coursePublicId)}/glossary/`),
    startAttempt: (input, { idempotencyKey }) =>
      post<AttemptSnapshot>('/api/v1/learning/attempts/', input, idempotencyKey),
    submitAnswer: ({ attemptPublicId, ...input }, { idempotencyKey }) =>
      post<AnswerEvaluation>(`/api/v1/learning/attempts/${encodeURIComponent(attemptPublicId)}/answers/`, input, idempotencyKey),
    getLatestResult: (courseId, nodeId) =>
      get<AttemptResult | null>(`/api/v1/courses/${encodeURIComponent(courseId)}/nodes/${encodeURIComponent(nodeId)}/result/`),
    async getCertificate(courseId, _holderName, versionId) {
      const version = versionId ?? (await get<CourseDetail>(`/api/v1/courses/${encodeURIComponent(courseId)}/`)).activeVersion.publicId
      return post<CertificateView | null>(`/api/v1/course-versions/${encodeURIComponent(version)}/certificate/`, {}, version)
    },
  }
}
