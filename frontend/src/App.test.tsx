// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import App from './App'
import { SESSION_EXPIRED_EVENT } from './adapters/httpLearningAdapter'

afterEach(cleanup)

it('abre la portada pública y enlaza las rutas de acceso y registro', () => {
  window.location.hash = ''
  render(<App />)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Ética y ley/)
  expect(screen.getByRole('link', { name: 'Iniciar sesión' }).getAttribute('href')).toBe('#/acceso')
  expect(screen.getByRole('link', { name: 'Crear cuenta' }).getAttribute('href')).toBe('#/registro')
  expect(screen.getAllByTestId('lex-animado').some((lex) => lex.getAttribute('class')?.includes('landing__lex'))).toBe(true)
})


it('cuando la sesión vence manda a iniciar sesión', async () => {
  window.location.hash = '/cursos'
  render(<App />)
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  expect(window.location.hash).toBe('#/acceso')
})
