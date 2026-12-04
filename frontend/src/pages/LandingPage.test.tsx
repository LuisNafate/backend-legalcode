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
  expect(screen.getByTestId('lex-expresion').getAttribute('data-expression')).toBe('COMPLIANT')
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

it('con movimiento reducido el póster queda en su estado final y la cinta quieta', () => {
  movimiento(true)
  render(<LandingPage />)
  const marco = document.querySelector('.poster__marco') as HTMLElement
  expect(marco.style.getPropertyValue('--t')).toBe('1')
  expect(marco.style.getPropertyValue('--trazo')).toBe('0')
  expect(document.querySelector('.poster')?.className).toContain('poster--estatico')
  expect((screen.getByRole('button', { name: 'Pausar la cinta decorativa' }) as HTMLButtonElement).disabled).toBe(true)
})

it('el póster se puede saltar y la cinta se pausa al pulsarla', () => {
  render(<LandingPage />)
  const destino = document.getElementById('cierre') as HTMLElement
  destino.scrollIntoView = vi.fn()
  fireEvent.click(screen.getByRole('link', { name: 'Saltar la animación' }))
  expect(document.activeElement).toBe(destino)

  fireEvent.click(screen.getByRole('button', { name: 'Pausar la cinta decorativa' }))
  fireEvent.click(screen.getByRole('button', { name: 'Reanudar la cinta decorativa' }))
  expect(screen.getByRole('button', { name: 'Pausar la cinta decorativa' })).toBeTruthy()
})
