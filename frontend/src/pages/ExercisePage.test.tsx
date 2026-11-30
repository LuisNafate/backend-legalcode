// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockLearningAdapter } from '../adapters/mockLearningAdapter'
import { ExercisePage } from './ExercisePage'

afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
})

it('reintenta el inicio y la respuesta con las llaves originales', async () => {
  const adapter = createMockLearningAdapter()
  const [course] = await adapter.listCourses()
  const detail = await adapter.getCourse(course.publicId)
  const start = vi.spyOn(adapter, 'startAttempt').mockRejectedValueOnce(new Error('Inicio interrumpido'))
  const answer = vi.spyOn(adapter, 'submitAnswer').mockRejectedValueOnce(new Error('Respuesta interrumpida'))
  render(<ExercisePage adapter={adapter} coursePublicId={course.publicId} nodePublicId={detail.levels[1].publicId} />)

  await screen.findByText('Inicio interrumpido')
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  await screen.findByRole('radiogroup')
  expect(start.mock.calls[0]).toEqual(start.mock.calls[1])

  fireEvent.click(screen.getAllByRole('radio')[0])
  fireEvent.click(screen.getByRole('button', { name: 'Comprobar respuesta' }))
  await screen.findByText('Respuesta interrumpida')
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  await waitFor(() => expect(answer).toHaveBeenCalledTimes(2))
  expect(answer.mock.calls[0]).toEqual(answer.mock.calls[1])
})
