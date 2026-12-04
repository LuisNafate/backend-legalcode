// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BarraVoz } from './LeerEnVozAlta'
import { PanelAccesibilidad } from './PanelAccesibilidad'
import { aplicarPreferencias, CLAVE, guardarPreferencias, leerPreferencias, predeterminadas, reiniciarPreferenciasParaPruebas } from './preferencias'

function sistema(oscuro: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: oscuro && query.includes('dark'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
}

beforeEach(() => {
  localStorage.clear()
  reiniciarPreferenciasParaPruebas()
  sistema(false)
  for (const atributo of Object.keys(document.documentElement.dataset)) delete document.documentElement.dataset[atributo]
})
afterEach(cleanup)

it('descarta valores guardados que no reconoce', () => {
  localStorage.setItem(CLAVE, JSON.stringify({ tema: 'neón', texto: 300, voz: 'sí', daltonismo: true }))
  expect(leerPreferencias()).toEqual({ ...predeterminadas, daltonismo: true })
  localStorage.setItem(CLAVE, '{roto')
  expect(leerPreferencias()).toEqual(predeterminadas)
})

it('refleja las preferencias como atributos y sigue al sistema en el tema «sistema»', () => {
  const raiz = document.createElement('html')
  aplicarPreferencias({ ...predeterminadas, tema: 'oscuro', texto: 150, movimiento: true, contraste: true }, raiz)
  expect(raiz.dataset).toMatchObject({ tema: 'oscuro', texto: '150', movimiento: 'reducido', contraste: 'alto' })

  aplicarPreferencias({ ...predeterminadas, tema: 'sistema' }, raiz)
  expect(raiz.dataset.tema).toBe('claro')
  expect(raiz.dataset.movimiento).toBeUndefined()
  sistema(true)
  aplicarPreferencias({ ...predeterminadas, tema: 'sistema' }, raiz)
  expect(raiz.dataset.tema).toBe('oscuro')
})

it('el panel cambia el tema, lo guarda y se puede restablecer', () => {
  render(<PanelAccesibilidad />)
  fireEvent.click(screen.getByRole('button', { name: 'Accesibilidad' }))
  fireEvent.click(screen.getByLabelText('Oscuro'))
  expect(document.documentElement.dataset.tema).toBe('oscuro')
  expect(JSON.parse(localStorage.getItem(CLAVE) ?? '{}').tema).toBe('oscuro')

  fireEvent.click(screen.getByRole('switch', { name: 'Apoyo para daltonismo' }))
  expect(document.documentElement.dataset.daltonismo).toBe('formas')

  fireEvent.click(screen.getByRole('button', { name: 'Restablecer' }))
  expect(document.documentElement.dataset.tema).toBe('claro')
  expect(document.documentElement.dataset.daltonismo).toBeUndefined()
})

it('los botones de voz aparecen solo al activarlos y leen la pregunta o cada opción', () => {
  const speak = vi.fn()
  Object.assign(window, {
    speechSynthesis: { speak, cancel: vi.fn(), getVoices: () => [] },
    SpeechSynthesisUtterance: class { text: string; lang = ''; voice = null; onend = null; onerror = null; constructor(texto: string) { this.text = texto } },
  })
  render(<BarraVoz enunciado="¿Qué enlace debe ofrecer?" opciones={['Consola', 'Aviso integral']} />)
  expect(screen.queryByRole('group', { name: 'Escuchar en voz alta' })).toBeNull()

  act(() => guardarPreferencias({ voz: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Escuchar opción B' }))
  expect(speak.mock.calls[0][0].text).toBe('Opción B: Aviso integral')
  expect(speak.mock.calls[0][0].lang).toBe('es-MX')

  fireEvent.click(screen.getByRole('button', { name: 'Escuchar pregunta y opciones' }))
  expect(speak.mock.calls[1][0].text).toBe('¿Qué enlace debe ofrecer? Opción A: Consola. Opción B: Aviso integral.')
})
