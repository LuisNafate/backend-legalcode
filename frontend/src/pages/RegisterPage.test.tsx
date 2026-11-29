// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthError, type RegistrationAdapter } from '../domain/auth'
import { MOCK_REGISTRATION_CONFIG } from '../adapters/mockAuthAdapter'
import { RegisterPage } from './RegisterPage'

afterEach(cleanup)

async function completeForm() {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Nombre completo'), 'Ana López Pérez')
  await user.type(screen.getByLabelText('Correo electrónico'), 'ana@ejemplo.mx')
  await user.type(screen.getByLabelText(/^Contraseña/), 'una-clave-segura')
  await user.click(screen.getByLabelText('Declaro que soy mayor de 18 años.'))
  await user.click(screen.getByLabelText('Aceptar Términos de uso'))
  await user.click(screen.getByLabelText('Confirmar Aviso de privacidad'))
  await user.click(screen.getByLabelText('Cuenta y seguridad'))
  await user.click(screen.getByLabelText('Progreso de aprendizaje'))
  return user
}

describe('RegisterPage', () => {
  it('muestra un error de configuración y permite cargarla de nuevo', async () => {
    const adapter: RegistrationAdapter = {
      getRegistrationConfig: vi.fn()
        .mockRejectedValueOnce(new AuthError('REGISTRATION_CONFIG_UNAVAILABLE', 'Servicio legal no disponible.', true))
        .mockResolvedValueOnce(MOCK_REGISTRATION_CONFIG),
      register: vi.fn(),
    }
    render(<RegisterPage adapter={adapter} />)

    expect(await screen.findByText('Servicio legal no disponible.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByLabelText('Nombre completo')).toBeTruthy()
    expect(adapter.getRegistrationConfig).toHaveBeenCalledTimes(2)
  })

  it('muestra el error, reintenta con la misma llave y confirma el 201', async () => {
    const register = vi.fn<RegistrationAdapter['register']>()
      .mockRejectedValueOnce(new AuthError('REGISTRATION_UNAVAILABLE', 'Intenta nuevamente.', true))
      .mockResolvedValueOnce({ account_uuid: '00000000-0000-4000-8000-000000000001' })
    const adapter: RegistrationAdapter = {
      getRegistrationConfig: vi.fn().mockResolvedValue(MOCK_REGISTRATION_CONFIG),
      register,
    }
    render(<RegisterPage adapter={adapter} />)
    await screen.findByLabelText('Nombre completo')
    const user = await completeForm()

    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    expect(await screen.findByText('Intenta nuevamente.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Reintentar el mismo envío' }))

    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(register.mock.calls[0][0].termsDocumentPublicId).toBe(MOCK_REGISTRATION_CONFIG.terms.publicId)
    expect(register.mock.calls[0][0].acceptedPurposes).toEqual(expect.arrayContaining(
      MOCK_REGISTRATION_CONFIG.purposes.filter((purpose) => purpose.required)
        .map((purpose) => expect.objectContaining({ publicId: purpose.publicId })),
    ))
    expect(register.mock.calls[1][1].idempotencyKey).toBe(register.mock.calls[0][1].idempotencyKey)
    expect(await screen.findByRole('heading', { name: 'Revisa tu correo' })).toBeTruthy()
    expect(screen.getByText('ana@ejemplo.mx')).toBeTruthy()
  })
})
