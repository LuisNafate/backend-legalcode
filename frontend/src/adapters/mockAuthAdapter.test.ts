import { beforeEach, describe, expect, it } from 'vitest'
import { createMockAuthAdapter, MOCK_REGISTRATION_CONFIG } from './mockAuthAdapter'
import type { RegistrationInput } from '../domain/auth'

class MemoryStorage implements Storage {
  private data = new Map<string, string>()
  get length() { return this.data.size }
  clear() { this.data.clear() }
  getItem(key: string) { return this.data.get(key) ?? null }
  key(index: number) { return [...this.data.keys()][index] ?? null }
  removeItem(key: string) { this.data.delete(key) }
  setItem(key: string, value: string) { this.data.set(key, value) }
}

const validRegistration: RegistrationInput = {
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

describe('mockAuthAdapter', () => {
  let storage: MemoryStorage

  beforeEach(() => { storage = new MemoryStorage() })

  it('carga Términos y finalidades desde el adaptador', async () => {
    const config = await createMockAuthAdapter(storage).getRegistrationConfig()
    expect(config.terms.version).toBeTruthy()
    expect(config.purposes.filter((purpose) => purpose.required)).toHaveLength(2)
  })

  it.each([
    ['ageOfMajorityDeclared', false, 'AGE_DECLARATION_REQUIRED'],
    ['acceptedTermsVersion', null, 'TERMS_REQUIRED'],
    ['acknowledgedPrivacyNoticeVersion', null, 'PRIVACY_NOTICE_REQUIRED'],
    ['acceptedPurposes', [validRegistration.acceptedPurposes[0]], 'PURPOSES_REQUIRED'],
  ] as const)('rechaza registro sin evidencia requerida: %s', async (field, value, code) => {
    const adapter = createMockAuthAdapter(storage)
    await expect(adapter.register(
      { ...validRegistration, [field]: value },
      { idempotencyKey: crypto.randomUUID() },
    )).rejects.toMatchObject({ code })
  })

  it('registra, normaliza el correo y solicita verificación', async () => {
    const adapter = createMockAuthAdapter(storage)
    const result = await adapter.register(validRegistration, { idempotencyKey: 'register-1' })

    expect(result).toEqual({ account_uuid: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    expect(storage.getItem('legalcode.mock.accounts.v2')).toContain('ana@ejemplo.mx')
  })

  it('reutiliza el resultado cuando se reintenta la misma solicitud con la misma llave', async () => {
    const adapter = createMockAuthAdapter(storage)
    const first = await adapter.register(validRegistration, { idempotencyKey: 'stable-key' })
    const retried = await adapter.register(validRegistration, { idempotencyKey: 'stable-key' })

    expect(retried).toEqual(first)
    expect(JSON.parse(storage.getItem('legalcode.mock.accounts.v2') ?? '[]')).toHaveLength(1)
  })

  it('rechaza reutilizar una llave para un envío modificado', async () => {
    const adapter = createMockAuthAdapter(storage)
    await adapter.register(validRegistration, { idempotencyKey: 'stable-key' })
    await expect(adapter.register(
      { ...validRegistration, email: 'otra@ejemplo.mx' },
      { idempotencyKey: 'stable-key' },
    )).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' })
  })

  it('no conserva la contraseña en texto claro y permite iniciar sesión', async () => {
    const adapter = createMockAuthAdapter(storage)
    await adapter.register(validRegistration, { idempotencyKey: 'register-2' })

    expect(storage.getItem('legalcode.mock.accounts.v2')).not.toContain(validRegistration.password)
    const session = await adapter.login({ email: 'ana@ejemplo.mx', password: validRegistration.password })
    expect(session.user.publicId).toMatch(/^[0-9a-f-]{36}$/)
  })
})
