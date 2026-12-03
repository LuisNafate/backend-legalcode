// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PasswordRecoveryPage } from './PasswordRecoveryPage'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

it('solicita el enlace sin revelar si existe la cuenta', async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 202 }))
  vi.stubGlobal('fetch', send)
  render(<PasswordRecoveryPage confirm={false} query={new URLSearchParams()} />)
  fireEvent.change(screen.getByLabelText('Correo electrónico'), { target: { value: 'test@example.org' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
  expect(await screen.findByRole('status')).toBeTruthy()
  expect(send).toHaveBeenCalledWith('/api/v1/identity/password-reset/', expect.objectContaining({
    body: JSON.stringify({ email: 'test@example.org' }),
  }))
})

it('confirma la contraseña antes de enviarla y retira el token después del éxito', async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', send)
  const query = new URLSearchParams({ account: 'account-id', token: 'example-token' })
  window.history.replaceState(null, '', '#/restablecer?' + query)
  render(<PasswordRecoveryPage confirm query={query} />)
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'una-clave-larga' } })
  const repeat = screen.getByLabelText('Repite tu nueva contraseña')
  fireEvent.change(repeat, { target: { value: 'otra-clave-larga' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(send).not.toHaveBeenCalled()
  fireEvent.change(repeat, { target: { value: 'una-clave-larga' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
  expect(await screen.findByRole('status')).toBeTruthy()
  expect(window.location.hash).toBe('#/restablecer')
})
