// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createHttpLearningAdapter, SESSION_EXPIRED_EVENT } from './httpLearningAdapter'

afterEach(() => { document.cookie = 'csrftoken=; max-age=0' })

it.each([401, 403])('un %i avisa que la sesión venció en lecturas y escrituras', async (status) => {
  const aviso = vi.fn()
  window.addEventListener(SESSION_EXPIRED_EVENT, aviso)
  const adapter = createHttpLearningAdapter(vi.fn<typeof fetch>().mockImplementation(async () => new Response(null, { status })))

  await expect(adapter.listCourses()).rejects.toThrow('Tu sesión venció')
  document.cookie = 'csrftoken=abc'
  await expect(adapter.startAttempt({ coursePublicId: 'c', nodePublicId: 'n' }, { idempotencyKey: 'k' })).rejects.toThrow('Tu sesión venció')
  expect(aviso).toHaveBeenCalledTimes(2)
  window.removeEventListener(SESSION_EXPIRED_EVENT, aviso)
})

it('un error que no es de sesión no avisa y conserva su mensaje', async () => {
  const aviso = vi.fn()
  window.addEventListener(SESSION_EXPIRED_EVENT, aviso)
  const adapter = createHttpLearningAdapter(vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 })))
  await expect(adapter.listCourses()).rejects.toThrow('No pudimos consultar el curso.')
  expect(aviso).not.toHaveBeenCalled()
  window.removeEventListener(SESSION_EXPIRED_EVENT, aviso)
})
