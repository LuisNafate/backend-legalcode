// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthError, type RegistrationAdapter } from '../domain/auth'
import { MOCK_REGISTRATION_CONFIG as baseConfig } from '../adapters/mockAuthAdapter'
import {
  AGE_DECLARATION_TEXT,
  PRIMARY_PURPOSES_CONSENT_TEXT,
  SIMPLIFIED_PRIVACY_NOTICE,
} from '../domain/privacyNoticeText'
import { RegisterPage } from './RegisterPage'

afterEach(cleanup)

const MOCK_REGISTRATION_CONFIG = {
  ...baseConfig,
  privacyNotice: { ...baseConfig.privacyNotice, version: '1.2' },
}

const requiredPurposes = MOCK_REGISTRATION_CONFIG.purposes.filter((purpose) => purpose.required)
const optionalPurposes = MOCK_REGISTRATION_CONFIG.purposes.filter((purpose) => !purpose.required)

function adapterWith(register = vi.fn<RegistrationAdapter['register']>()
  .mockResolvedValue({ account_uuid: '00000000-0000-4000-8000-000000000001' })) {
  const adapter: RegistrationAdapter = {
    getRegistrationConfig: vi.fn().mockResolvedValue(MOCK_REGISTRATION_CONFIG),
    register,
  }
  return { adapter, register }
}

async function completeBasics() {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Nombre completo'), 'Ana López Pérez')
  await user.type(screen.getByLabelText('Correo electrónico'), 'ana@ejemplo.mx')
  await user.type(screen.getByLabelText(/^Contraseña/), 'una-clave-segura')
  await user.click(screen.getByLabelText(AGE_DECLARATION_TEXT))
  await user.click(screen.getByLabelText('Aceptar Términos de uso'))
  return user
}

async function completeForm() {
  const user = await completeBasics()
  await user.click(screen.getByLabelText(PRIMARY_PURPOSES_CONSENT_TEXT))
  return user
}

describe('RegisterPage', () => {
  it('al abrir los Términos muestra el enlace al documento y le pasa el foco', async () => {
    render(<RegisterPage adapter={adapterWith().adapter} />)
    fireEvent.click(await screen.findByRole('button', { name: MOCK_REGISTRATION_CONFIG.terms.title }))
    const enlace = screen.getByRole('link', { name: /Leer los Términos de uso/ })
    expect(enlace.getAttribute('href')).toBe(MOCK_REGISTRATION_CONFIG.terms.url)
    expect(enlace.getAttribute('target')).toBe('_blank')
    expect(document.activeElement).toBe(enlace)
  })

  it('muestra el aviso vigente cuando el servidor publica una versión distinta', async () => {
    const olderNotice = { ...baseConfig.privacyNotice, version: '1.0' }
    const adapter: RegistrationAdapter = {
      getRegistrationConfig: vi.fn().mockResolvedValue({ ...baseConfig, privacyNotice: olderNotice }),
      register: vi.fn(),
    }
    render(<RegisterPage adapter={adapter} />)

    const notice = await screen.findByRole('link', { name: /versión 1.0/ })
    expect(notice.getAttribute('href')).toBe(olderNotice.url)
    expect(screen.queryByText(SIMPLIFIED_PRIVACY_NOTICE.body)).toBeNull()
  })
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

  it('muestra el Aviso Simplificado antes del envío con enlace al Aviso Integral', async () => {
    render(<RegisterPage adapter={adapterWith().adapter} />)
    await screen.findByLabelText('Nombre completo')

    expect(screen.getByText(SIMPLIFIED_PRIVACY_NOTICE.body)).toBeTruthy()
    const link = screen.getByRole('link', { name: MOCK_REGISTRATION_CONFIG.privacyNotice.url })
    expect(link.getAttribute('href')).toBe(MOCK_REGISTRATION_CONFIG.privacyNotice.url)
    const notice = screen.getByText(SIMPLIFIED_PRIVACY_NOTICE.title).closest('aside')!
    const submit = screen.getByRole('button', { name: 'Crear cuenta' })
    expect(notice.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('usa una sola casilla desmarcada para las finalidades primarias y lista las que cubre', async () => {
    render(<RegisterPage adapter={adapterWith().adapter} />)
    await screen.findByLabelText('Nombre completo')

    expect((screen.getByLabelText(PRIMARY_PURPOSES_CONSENT_TEXT) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByLabelText(AGE_DECLARATION_TEXT) as HTMLInputElement).checked).toBe(false)
    const covered = screen.getByText('Esta casilla cubre:').querySelectorAll('li')
    expect([...covered].map((item) => item.textContent)).toEqual(requiredPurposes.map((p) => p.description))
    for (const purpose of requiredPurposes) {
      expect(screen.queryByLabelText(purpose.title)).toBeNull()
    }
    expect(screen.queryByLabelText('Confirmar Aviso de privacidad')).toBeNull()
    for (const purpose of optionalPurposes) {
      expect((screen.getByLabelText(purpose.title) as HTMLInputElement).checked).toBe(false)
    }
  })

  it('bloquea el envío si la casilla de finalidades primarias está desmarcada', async () => {
    const { adapter, register } = adapterWith()
    render(<RegisterPage adapter={adapter} />)
    await screen.findByLabelText('Nombre completo')
    const user = await completeBasics()

    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    expect(register).not.toHaveBeenCalled()
    expect((await screen.findByRole('alert')).textContent).toContain('finalidades primarias')
  })

  it('envía todas las primarias y ninguna opcional cuando solo se marca la casilla única', async () => {
    const { adapter, register } = adapterWith()
    render(<RegisterPage adapter={adapter} />)
    await screen.findByLabelText('Nombre completo')
    const user = await completeForm()

    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const input = register.mock.calls[0][0]
    expect(input.acknowledgedPrivacyNoticeVersion).toBe(MOCK_REGISTRATION_CONFIG.privacyNotice.version)
    expect(input.acceptedPurposes.map((purpose) => purpose.publicId).sort())
      .toEqual(requiredPurposes.map((purpose) => purpose.publicId).sort())
  })

  it('mantiene independientes las finalidades opcionales', async () => {
    const { adapter, register } = adapterWith()
    render(<RegisterPage adapter={adapter} />)
    await screen.findByLabelText('Nombre completo')
    const user = await completeForm()
    await user.click(screen.getByLabelText(optionalPurposes[0].title))
    await user.click(screen.getByLabelText(PRIMARY_PURPOSES_CONSENT_TEXT))
    await user.click(screen.getByLabelText(PRIMARY_PURPOSES_CONSENT_TEXT))

    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0][0].acceptedPurposes.map((purpose) => purpose.publicId).sort())
      .toEqual([...requiredPurposes, optionalPurposes[0]].map((purpose) => purpose.publicId).sort())
  })
})
