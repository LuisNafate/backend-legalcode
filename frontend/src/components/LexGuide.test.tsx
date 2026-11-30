// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LexGuide } from './LexGuide'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('carga la ayuda al abrirla y sigue una opción publicada del mismo contexto', async () => {
  vi.stubEnv('VITE_LEGALCODE_IDENTITY', 'http')
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({
      message: 'Lee el caso.', expression: 'GREETING', altText: 'Lex',
      options: [{ order: 1, label: 'Ver una sugerencia', targetNodePublicId: 'node-uuid' }],
    }))
    .mockResolvedValueOnce(Response.json({
      message: 'Identifica la decisión.', expression: 'THINKING', altText: 'Lex', options: [],
    }))
  vi.stubGlobal('fetch', fetch)
  render(<LexGuide context="LEVEL" />)
  expect(fetch).not.toHaveBeenCalled()

  const details = screen.getByText('Ayuda de Lex').parentElement as HTMLDetailsElement
  details.open = true
  fireEvent(details, new Event('toggle'))
  fireEvent.click(await screen.findByRole('button', { name: 'Ver una sugerencia' }))
  await screen.findByText('Identifica la decisión.')
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/lex/dialog/?context=LEVEL',
    '/api/v1/lex/dialog/?context=LEVEL&node=node-uuid',
  ])
})
