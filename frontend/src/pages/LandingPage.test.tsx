// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hallazgosDemo, reactivoDemo } from '../components/landing/contenido'
import { LandingPage } from './LandingPage'

function movimiento(reducido: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reducido && query.includes('reduce'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
}

beforeEach(() => movimiento(false))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('la demo marca la respuesta correcta, muestra la retroalimentación y permite reintentar', () => {
  render(<LandingPage />)
  const demo = screen.getByRole('group', { name: new RegExp(reactivoDemo.enunciado.slice(0, 20)) })
  const comprobar = screen.getByRole('button', { name: 'Comprobar respuesta' }) as HTMLButtonElement
  expect(comprobar.disabled).toBe(true)

  fireEvent.click(within(demo).getByLabelText(reactivoDemo.opciones[reactivoDemo.correcta]))
  fireEvent.click(comprobar)

  expect(screen.getByText('Respuesta correcta.')).toBeTruthy()
  expect(within(document.querySelector('.demo-ejercicio__lex') as HTMLElement).getByTestId('lex-expresion').getAttribute('data-expression')).toBe('COMPLIANT')
  const reintentar = screen.getByRole('button', { name: 'Intentar de nuevo' })
  expect(document.activeElement).toBe(reintentar)

  fireEvent.click(reintentar)
  fireEvent.click(within(demo).getByLabelText(reactivoDemo.opciones[0]))
  fireEvent.click(screen.getByRole('button', { name: 'Comprobar respuesta' }))
  expect(screen.getByText('Respuesta incorrecta.')).toBeTruthy()
  expect(screen.getByText(new RegExp(reactivoDemo.retroIncorrecta))).toBeTruthy()
})

it('el auditor escanea el README y muestra cada hallazgo con estado, ley y línea', () => {
  vi.useFakeTimers()
  render(<LandingPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Auditar README de ejemplo' }))
  expect(screen.getByText('Revisando el README…')).toBeTruthy()

  act(() => { vi.advanceTimersByTime(10_000) })
  expect(screen.getByText(`${hallazgosDemo.length} hallazgos encontrados.`)).toBeTruthy()
  for (const etiqueta of ['Conforme', 'Advertencia', 'Incumplimiento']) {
    expect(screen.getAllByText(etiqueta).length).toBeGreaterThan(0)
  }
  for (const hallazgo of hallazgosDemo) expect(screen.getByText(`Línea ${hallazgo.linea}`)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Revisar de nuevo' })).toBeTruthy()
})

it('con movimiento reducido el código y el dictamen aparecen completos al instante', () => {
  movimiento(true)
  render(<LandingPage />)
  const codigo = screen.getByRole('figure', { name: 'Ejemplo de código y el artículo que lo regula' })
  expect(within(codigo).getByText('Art. 15 LFPDPPP')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'LFDA' }))
  expect(within(codigo).getByText('Art. 103 LFDA')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'LFDA' }).getAttribute('aria-pressed')).toBe('true')

  fireEvent.click(screen.getByRole('button', { name: 'Auditar README de ejemplo' }))
  expect(screen.getByText(`${hallazgosDemo.length} hallazgos encontrados.`)).toBeTruthy()
})

it('los enlaces de secciones se desplazan sin cambiar la ruta del hash', () => {
  window.location.hash = ''
  render(<LandingPage />)
  const seccion = document.getElementById('pruebalo') as HTMLElement
  seccion.scrollIntoView = vi.fn()
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Secciones de la portada' })).getByRole('link', { name: 'Pruébalo' }))
  expect(seccion.scrollIntoView).toHaveBeenCalled()
  expect(document.activeElement).toBe(seccion)
  expect(window.location.hash).toBe('')
})

it('las tarjetas de casos se voltean y solo la cara visible queda disponible', () => {
  render(<LandingPage />)
  const caso = screen.getAllByRole('listitem').find((li) => li.className.startsWith('caso')) as HTMLElement
  const [frente, reverso] = caso.querySelectorAll<HTMLElement>('.caso__cara')
  expect(reverso.getAttribute('aria-hidden')).toBe('true')

  fireEvent.click(within(caso).getByRole('button', { name: 'Ver la respuesta del caso 1' }))
  expect(caso.className).toContain('caso--volteada')
  expect(frente.getAttribute('aria-hidden')).toBe('true')
  expect(reverso.getAttribute('aria-hidden')).toBe('false')
  expect(within(caso).getByRole('button', { name: 'Ocultar la respuesta del caso 1' })).toBeTruthy()
})

it('la órbita y la cinta se pueden pausar, y cada planeta lleva al curso de su ley', () => {
  render(<LandingPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Pausar órbita' }))
  expect(document.querySelector('.orbita')?.className).toContain('orbita--pausada')
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  expect(document.querySelector('.cinta')?.className).toContain('cinta--pausada')

  const tarjeta = document.getElementById('ley-lfda') as HTMLElement
  tarjeta.scrollIntoView = vi.fn()
  fireEvent.click(screen.getByRole('button', { name: /^LFDA: Ley Federal del Derecho de Autor/ }))
  expect(document.activeElement).toBe(tarjeta)
})
