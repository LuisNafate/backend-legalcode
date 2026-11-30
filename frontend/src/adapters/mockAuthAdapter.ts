import {
  AuthError,
  type AuthAdapter,
  type AuthSession,
  type AuthUser,
  type LoginInput,
  type RegistrationConfig,
  type RegistrationInput,
  type RegistrationResult,
} from '../domain/auth'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

interface MockAccount {
  user: AuthUser
  passwordDigest: string
  registrationEvidence: Omit<RegistrationInput, 'password'>
}

interface MockReceipt {
  requestDigest: string
  result: RegistrationResult
}

const ACCOUNTS_KEY = 'legalcode.mock.accounts.v2'
const SESSION_KEY = 'legalcode.mock.session.v1'
const RECEIPTS_KEY = 'legalcode.mock.registration-receipts.v1'

export const MOCK_REGISTRATION_CONFIG: RegistrationConfig = {
  terms: {
    publicId: '20000000-0000-4000-8000-000000000001',
    kind: 'TERMS',
    title: 'Términos de uso',
    version: '2026-11-10',
    summary: 'Regulan el uso educativo de la cuenta, el acceso personal y la conducta dentro de LegalCode.',
    url: '/legal/terminos',
    effectiveFrom: '2026-11-10T00:00:00Z',
  },
  privacyNotice: {
    publicId: '20000000-0000-4000-8000-000000000002',
    kind: 'PRIVACY_NOTICE',
    title: 'Aviso de privacidad',
    version: '2026-11-10',
    summary: 'Explica qué datos se usarán para operar la cuenta y conservar el avance.',
    url: '/legal/privacidad',
    effectiveFrom: '2026-11-10T00:00:00Z',
  },
  purposes: [
    {
      publicId: '20000000-0000-4000-8000-000000000101',
      code: 'ACCOUNT_AND_SECURITY',
      title: 'Cuenta y seguridad',
      description: 'Crear mi cuenta, autenticarme y proteger el acceso.',
      required: true,
      version: '2026-11-10',
    },
    {
      publicId: '20000000-0000-4000-8000-000000000102',
      code: 'LEARNING_PROGRESS',
      title: 'Progreso de aprendizaje',
      description: 'Guardar mi progreso, resultados y constancias.',
      required: true,
      version: '2026-11-10',
    },
    {
      publicId: '20000000-0000-4000-8000-000000000103',
      code: 'PRODUCT_UPDATES',
      title: 'Novedades educativas',
      description: 'Recibir novedades educativas de LegalCode. Puedo retirarlo después.',
      required: false,
      version: '2026-11-10',
    },
  ],
}

const normalizeEmail = (email: string) => email.trim().toLocaleLowerCase('es-MX')

async function digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function parseStored<T>(storage: StorageLike, key: string, fallback: T): T {
  const raw = storage.getItem(key)
  if (!raw) return fallback

  try {
    return JSON.parse(raw) as T
  } catch {
    storage.removeItem(key)
    return fallback
  }
}

function assertRegistrationEvidence(input: RegistrationInput, config: RegistrationConfig): void {
  const email = normalizeEmail(input.email)
  if (input.fullName.trim().length < 3 || !email.includes('@') || input.password.length < 12) {
    throw new AuthError('INPUT_INVALID', 'Revisa tu nombre, correo y contraseña.')
  }
  if (!input.ageOfMajorityDeclared) {
    throw new AuthError('AGE_DECLARATION_REQUIRED', 'Debes declarar que eres mayor de edad.')
  }
  if (input.acceptedTermsVersion !== config.terms.version || input.termsDocumentPublicId !== config.terms.publicId) {
    throw new AuthError('TERMS_REQUIRED', 'Debes aceptar los Términos vigentes.')
  }
  if (input.acknowledgedPrivacyNoticeVersion !== config.privacyNotice.version) {
    throw new AuthError('PRIVACY_NOTICE_REQUIRED', 'Debes confirmar que leíste el Aviso de privacidad.')
  }
  const hasAllPurposes = config.purposes
    .filter((purpose) => purpose.required)
    .every((purpose) => input.acceptedPurposes.some(
      (accepted) => accepted.publicId === purpose.publicId && accepted.code === purpose.code && accepted.version === purpose.version,
    ))
  if (!hasAllPurposes) {
    throw new AuthError('PURPOSES_REQUIRED', 'Debes aceptar las finalidades necesarias para usar la plataforma.')
  }
}

async function registrationDigest(input: RegistrationInput): Promise<string> {
  const passwordDigest = await digest(input.password)
  return digest(JSON.stringify({ ...input, password: passwordDigest }))
}

export function createMockAuthAdapter(storage: StorageLike = window.sessionStorage): AuthAdapter {
  return {
    async getRegistrationConfig() {
      return structuredClone(MOCK_REGISTRATION_CONFIG)
    },

    async getSession() {
      return parseStored<AuthSession | null>(storage, SESSION_KEY, null)
    },

    async register(input, options) {
      if (!options.idempotencyKey) {
        throw new AuthError('INPUT_INVALID', 'Falta la llave de idempotencia del registro.')
      }
      assertRegistrationEvidence(input, MOCK_REGISTRATION_CONFIG)

      const requestDigest = await registrationDigest(input)
      const receipts = parseStored<Record<string, MockReceipt>>(storage, RECEIPTS_KEY, {})
      const previous = receipts[options.idempotencyKey]
      if (previous) {
        if (previous.requestDigest !== requestDigest) {
          throw new AuthError('IDEMPOTENCY_KEY_REUSED', 'Este envío cambió; vuelve a intentarlo como una solicitud nueva.')
        }
        return previous.result
      }

      const email = normalizeEmail(input.email)
      const accounts = parseStored<MockAccount[]>(storage, ACCOUNTS_KEY, [])
      if (accounts.some((account) => account.user.email === email)) {
        throw new AuthError('EMAIL_IN_USE', 'Ya existe una cuenta con este correo.')
      }

      const user: AuthUser = {
        publicId: crypto.randomUUID(),
        fullName: input.fullName.trim(),
        email,
        role: 'USER',
      }
      const { password: _password, ...registrationEvidence } = input
      const account: MockAccount = {
        user,
        passwordDigest: await digest(input.password),
        registrationEvidence: { ...registrationEvidence, email },
      }
      storage.setItem(ACCOUNTS_KEY, JSON.stringify([...accounts, account]))

      const result: RegistrationResult = { account_uuid: user.publicId }
      receipts[options.idempotencyKey] = { requestDigest, result }
      storage.setItem(RECEIPTS_KEY, JSON.stringify(receipts))
      return result
    },

    async login(input: LoginInput) {
      const email = normalizeEmail(input.email)
      const passwordDigest = await digest(input.password)
      const account = parseStored<MockAccount[]>(storage, ACCOUNTS_KEY, []).find(
        (candidate) => candidate.user.email === email && candidate.passwordDigest === passwordDigest,
      )
      if (!account) {
        throw new AuthError('INVALID_CREDENTIALS', 'El correo o la contraseña no coinciden.')
      }
      const session = { user: account.user, issuedAt: new Date().toISOString() }
      storage.setItem(SESSION_KEY, JSON.stringify(session))
      return session
    },

    async logout() {
      storage.removeItem(SESSION_KEY)
    },
  }
}
