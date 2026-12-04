import { describe, expect, it, vi } from 'vitest'
import { createHttpRegistrationAdapter, servedLegalUrl } from './httpAuthAdapter'
import { MOCK_REGISTRATION_CONFIG } from './mockAuthAdapter'
import type { RegistrationInput } from '../domain/auth'

const input: RegistrationInput = {
  fullName: 'Ana López Pérez',
  email: 'ANA@EJEMPLO.MX',
  password: 'una-clave-segura',
  ageOfMajorityDeclared: true,
  termsDocumentPublicId: MOCK_REGISTRATION_CONFIG.terms.publicId,
  acceptedTermsVersion: MOCK_REGISTRATION_CONFIG.terms.version,
  acknowledgedPrivacyNoticeVersion: MOCK_REGISTRATION_CONFIG.privacyNotice.version,
  acceptedPurposes: MOCK_REGISTRATION_CONFIG.purposes
    .filter((purpose) => purpose.required)
    .map(({ publicId, code, version }) => ({ publicId, code, version })),
}

const accountUuid = '00000000-0000-4000-8000-000000000021'

describe('httpRegistrationAdapter', () => {
  it('carga la configuración legal', async () => {
    const terms = '00000000-0000-4000-8000-000000000001'
    const notice = '00000000-0000-4000-8000-000000000002'
    const purpose = '00000000-0000-4000-8000-000000000003'
    const document = { version: 'v2', effective_from: '2026-01-01T00:00:00Z', url: 'https://example.test/legal' }
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({
        terms: { ...document, document_uuid: terms, type: 'TERMS' },
        privacy_notice: { ...document, document_uuid: notice, type: 'PRIVACY_NOTICE' },
        purposes: [{ purpose_uuid: purpose, code: 'ACCOUNT', description: 'Administrar cuenta', type: 'REQUIRED' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ))
    const adapter = createHttpRegistrationAdapter({
      registrationConfigUrl: '/legal',
      registrationUrl: '/register',
      fetchImpl,
    })

    await expect(adapter.getRegistrationConfig()).resolves.toMatchObject({
      terms: { publicId: terms, kind: 'TERMS' },
      privacyNotice: { publicId: notice, kind: 'PRIVACY_NOTICE' },
      purposes: [{ publicId: purpose, required: true, version: 'v2' }],
    })
  })

  it('envía la llave de idempotencia y traduce el 201 a Revisa tu correo', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ account_uuid: accountUuid }), { status: 201 }),
    )
    const adapter = createHttpRegistrationAdapter({
      registrationConfigUrl: '/legal',
      registrationUrl: '/register',
      fetchImpl,
    })

    await expect(adapter.register(input, { idempotencyKey: 'same-request-key' })).resolves.toEqual({
      account_uuid: accountUuid,
    })
    expect(fetchImpl).toHaveBeenCalledWith('/register', expect.objectContaining({
      headers: expect.objectContaining({ 'Idempotency-Key': 'same-request-key' }),
      body: JSON.stringify({
        full_name: input.fullName, email: input.email, password: input.password,
        declares_legal_age: true, terms_document_uuid: input.termsDocumentPublicId,
        purposes: input.acceptedPurposes.map(({ publicId }) => ({ purpose_uuid: publicId, granted: true })),
      }),
    }))
  })

  it('marca errores temporales como reintentables', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }))
    const adapter = createHttpRegistrationAdapter({
      registrationConfigUrl: '/legal',
      registrationUrl: '/register',
      fetchImpl,
    })

    await expect(adapter.register(input, { idempotencyKey: 'same-request-key' })).rejects.toMatchObject({
      code: 'REGISTRATION_UNAVAILABLE',
      retryable: true,
    })
  })

  it.each([
    ['EMAIL_ALREADY_REGISTERED', 'EMAIL_IN_USE', false],
    ['IDEMPOTENCY_KEY_REUSED', 'IDEMPOTENCY_KEY_REUSED', false],
    ['IDEMPOTENCY_IN_PROGRESS', 'IDEMPOTENCY_IN_PROGRESS', true],
  ])('distingue el conflicto %s', async (code, expected, retryable) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code, detail: 'Conflicto' }), { status: 409 }),
    )
    const adapter = createHttpRegistrationAdapter({
      registrationConfigUrl: '/legal',
      registrationUrl: '/register',
      fetchImpl,
    })
    await expect(adapter.register(input, { idempotencyKey: 'same-request-key' })).rejects.toMatchObject({
      code: expected, retryable,
    })
  })

  it.each(['PURPOSE_NOT_CURRENT', 'TERMS_NOT_CURRENT'])(
    'pide recargar las opciones ante %s sin marcarlo como reintentable',
    async (code) => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ code, detail: 'Información no vigente.' }), { status: 422 }),
      )
      const adapter = createHttpRegistrationAdapter({
        registrationConfigUrl: '/legal',
        registrationUrl: '/register',
        fetchImpl,
      })
      await expect(adapter.register(input, { idempotencyKey: 'same-request-key' })).rejects.toMatchObject({
        code: 'REGISTRATION_OPTIONS_CHANGED', retryable: false,
      })
    },
  )
})

it('abre desde el sitio los PDF legales guardados como enlaces de GitHub', () => {
  expect(servedLegalUrl('https://raw.githubusercontent.com/LuisNafate/backend-legalcode/cc1e880/frontend/public/legal/aviso-privacidad-v1.2.pdf'))
    .toBe('/legal/aviso-privacidad-v1.2.pdf')
  expect(servedLegalUrl('https://legalcode.online/legal/otro.pdf')).toBe('https://legalcode.online/legal/otro.pdf')
  expect(servedLegalUrl('https://raw.githubusercontent.com/x/y/z/secreto.pdf')).toBe('https://raw.githubusercontent.com/x/y/z/secreto.pdf')
})
