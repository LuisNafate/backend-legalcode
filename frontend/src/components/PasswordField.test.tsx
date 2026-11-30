// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockAuthAdapter } from '../adapters/mockAuthAdapter'
import { LoginPage } from '../pages/LoginPage'
import { RegisterPage } from '../pages/RegisterPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it.each(['acceso', 'registro'])('muestra y oculta la contraseña en %s sin perderla ni enviar el formulario', async (form) => {
  const adapter = createMockAuthAdapter()
  const login = vi.spyOn(adapter, 'login')
  const register = vi.spyOn(adapter, 'register')
  const user = userEvent.setup()
  render(form === 'acceso'
    ? <LoginPage adapter={adapter} onAuthenticated={() => {}} />
    : <RegisterPage adapter={adapter} />)
  const field = await screen.findByLabelText<HTMLInputElement>('Contraseña')
  await user.type(field, 'clave-ficticia-123')
  expect(field.type).toBe('password')

  await user.click(screen.getByRole('button', { name: 'Mostrar contraseña' }))
  expect(field.type).toBe('text')
  expect(field.value).toBe('clave-ficticia-123')

  await user.click(screen.getByRole('button', { name: 'Ocultar contraseña' }))
  expect(field.type).toBe('password')
  expect(field.value).toBe('clave-ficticia-123')
  expect(login).not.toHaveBeenCalled()
  expect(register).not.toHaveBeenCalled()
})

it('oculta el acceso con Google también con el backend real', () => {
  vi.stubEnv('VITE_LEGALCODE_IDENTITY', 'http')
  render(<LoginPage adapter={createMockAuthAdapter()} onAuthenticated={() => {}} />)
  expect(screen.getByRole('button', { name: 'Iniciar sesión' })).not.toBeNull()
  expect(screen.queryByText(/Google/)).toBeNull()
})
