// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { AvisoCookies } from './components/AvisoCookies'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

it('una ruta inexistente muestra la página 404 con salidas', async () => {
  window.location.hash = '/no-existe'
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'No encontramos esta página' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Ir a la portada' }).getAttribute('href')).toBe('#/')
})

it('la página de cookies lista lo que se guarda en el navegador', () => {
  window.location.hash = '/cookies'
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Cookies y almacenamiento' })).toBeTruthy()
  expect(screen.getByRole('rowheader', { name: 'sessionid' })).toBeTruthy()
})

it('el aviso de cookies aparece una vez y no vuelve tras cerrarlo', () => {
  const { unmount } = render(<AvisoCookies />)
  fireEvent.click(screen.getByRole('button', { name: 'Entendido' }))
  expect(screen.queryByRole('region', { name: 'Aviso de cookies' })).toBeNull()
  unmount()
  render(<AvisoCookies />)
  expect(screen.queryByRole('region', { name: 'Aviso de cookies' })).toBeNull()
})

it('la página de Términos muestra la versión vigente y el PDF dentro del sitio', async () => {
  const { LegalDocumentPage } = await import('./pages/LegalDocumentPage')
  const { MOCK_REGISTRATION_CONFIG } = await import('./adapters/mockAuthAdapter')
  const config = { ...MOCK_REGISTRATION_CONFIG, terms: { ...MOCK_REGISTRATION_CONFIG.terms, url: '/legal/terminos-y-condiciones-v1.0.pdf' } }
  const adapter = { getRegistrationConfig: vi.fn().mockResolvedValue(config), register: vi.fn() }
  render(<LegalDocumentPage adapter={adapter} kind="terms" />)
  expect(await screen.findByRole('heading', { name: MOCK_REGISTRATION_CONFIG.terms.title })).toBeTruthy()
  expect(screen.getByText(new RegExp(`Versión ${MOCK_REGISTRATION_CONFIG.terms.version}`))).toBeTruthy()
  expect(screen.getByTitle(/versión/).getAttribute('src')).toBe('/legal/terminos-y-condiciones-v1.0.pdf')
  expect(screen.getByRole('link', { name: 'Abrir el PDF en otra pestaña' }).getAttribute('target')).toBe('_blank')
})

it('si el documento no carga, ofrece reintentar', async () => {
  const { LegalDocumentPage } = await import('./pages/LegalDocumentPage')
  const { MOCK_REGISTRATION_CONFIG } = await import('./adapters/mockAuthAdapter')
  const getRegistrationConfig = vi.fn().mockRejectedValueOnce(new Error('red')).mockResolvedValue(MOCK_REGISTRATION_CONFIG)
  render(<LegalDocumentPage adapter={{ getRegistrationConfig, register: vi.fn() }} kind="privacyNotice" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
  expect(await screen.findByRole('heading', { name: MOCK_REGISTRATION_CONFIG.privacyNotice.title })).toBeTruthy()
})
