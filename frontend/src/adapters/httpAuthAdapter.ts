import {
  AuthError,
  type AuthAdapter,
  type AuthSession,
  type RegistrationAdapter,
  type RegistrationConfig,
  type RegistrationInput,
} from '../domain/auth'

interface HttpRegistrationAdapterOptions {
  registrationConfigUrl: string
  registrationUrl: string
  fetchImpl?: typeof fetch
  decodeConfig?: (payload: unknown) => RegistrationConfig
  encodeRegistration?: (input: RegistrationInput) => unknown
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function invalidConfig(): never {
  throw new AuthError('REGISTRATION_CONFIG_UNAVAILABLE', 'La configuración legal recibida no es válida.', true)
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidConfig()
  return value as Record<string, unknown>
}

function field(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) invalidConfig()
  return value
}

/**
 * La base de datos guarda los documentos legales como enlaces a raw.githubusercontent.com, que los
 * entrega como descarga (octet-stream) en lugar de mostrarlos. El sitio sirve los mismos archivos en
 * /legal/ como PDF, así que se abren ahí.
 * shortcut: depende de que el enlace apunte a frontend/public/legal; quitarlo al corregir la URL en BD.
 */
export function servedLegalUrl(url: string) {
  return url.match(/^https:\/\/raw\.githubusercontent\.com\/.+\/frontend\/public(\/legal\/[\w.-]+\.pdf)$/)?.[1] ?? url
}

function decodeConfigPayload(value: unknown): RegistrationConfig {
  const payload = record(value)
  function document(raw: unknown, kind: 'TERMS' | 'PRIVACY_NOTICE', title: string) {
    const doc = record(raw)
    const publicId = field(doc.document_uuid)
    const url = field(doc.url)
    const effectiveFrom = field(doc.effective_from)
    if (doc.type !== kind || !uuid.test(publicId) || !/^https?:\/\//i.test(url) ||
        Number.isNaN(Date.parse(effectiveFrom))) invalidConfig()
    return { publicId, kind, title, summary: '', version: field(doc.version), url: servedLegalUrl(url), effectiveFrom }
  }
  const terms = document(payload.terms, 'TERMS', 'Términos de uso')
  const privacyNotice = document(payload.privacy_notice, 'PRIVACY_NOTICE', 'Aviso de privacidad')
  if (!Array.isArray(payload.purposes)) invalidConfig()
  const purposes = payload.purposes.map((entry: unknown) => {
    const purpose = record(entry)
    const publicId = field(purpose.purpose_uuid)
    const code = field(purpose.code)
    if (!uuid.test(publicId) || !['REQUIRED', 'OPTIONAL'].includes(String(purpose.type))) invalidConfig()
    return {
      publicId, code, title: code, description: field(purpose.description),
      required: purpose.type === 'REQUIRED', version: privacyNotice.version,
    }
  })
  if (!purposes.some((purpose) => purpose.required)) invalidConfig()
  return { terms, privacyNotice, purposes }
}

function encodeRegistrationPayload(input: RegistrationInput) {
  if (!input.acknowledgedPrivacyNoticeVersion) {
    throw new AuthError('PRIVACY_NOTICE_REQUIRED', 'Confirma que leíste el Aviso de privacidad.')
  }
  return {
    full_name: input.fullName,
    email: input.email,
    password: input.password,
    declares_legal_age: input.ageOfMajorityDeclared,
    terms_document_uuid: input.termsDocumentPublicId,
    purposes: input.acceptedPurposes.map(({ publicId }) => ({ purpose_uuid: publicId, granted: true })),
  }
}

async function readError(response: Response, fallback: string) {
  try {
    const payload = await response.json() as { detail?: unknown; code?: unknown }
    return {
      detail: typeof payload?.detail === 'string' ? payload.detail : fallback,
      code: typeof payload?.code === 'string' ? payload.code : '',
    }
  } catch {
    // La respuesta puede no tener cuerpo JSON; se conserva el mensaje seguro.
    return { detail: fallback, code: '' }
  }
}

const canRetry = (status: number) => status === 408 || status === 429 || status >= 500

// Los Términos o las finalidades enviados ya no son los vigentes: el formulario debe recargar
// las opciones y pedir de nuevo las confirmaciones, no repetir el mismo envío. Aplica al
// registro por correo y al alta con Google.
function throwIfOptionsChanged(code: string, detail: string) {
  if (code === 'PURPOSE_NOT_CURRENT' || code === 'TERMS_NOT_CURRENT') {
    throw new AuthError('REGISTRATION_OPTIONS_CHANGED', detail)
  }
}

/**
 * Adaptador de registro preparado para OpenAPI. Las URLs y los mapeadores se
 * inyectan para no congelar rutas ni payloads antes de aprobar el contrato.
 */
export function createHttpRegistrationAdapter({
  registrationConfigUrl,
  registrationUrl,
  fetchImpl = fetch,
  decodeConfig = decodeConfigPayload,
  encodeRegistration = encodeRegistrationPayload,
}: HttpRegistrationAdapterOptions): RegistrationAdapter {
  return {
    async getRegistrationConfig() {
      const response = await fetchImpl(registrationConfigUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      })
      if (!response.ok) {
        throw new AuthError(
          'REGISTRATION_CONFIG_UNAVAILABLE',
          (await readError(response, 'No pudimos cargar los Términos y finalidades.')).detail,
          canRetry(response.status),
        )
      }
      return decodeConfig(await response.json().catch(invalidConfig))
    },

    async register(input, { idempotencyKey }) {
      const response = await fetchImpl(registrationUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(encodeRegistration(input)),
      })
      if (response.status === 201) {
        const result = await response.json().catch(() => null) as { account_uuid?: unknown } | null
        if (typeof result?.account_uuid !== 'string' || !uuid.test(result.account_uuid)) {
          throw new AuthError('REGISTRATION_UNAVAILABLE', 'No pudimos confirmar el registro.', true)
        }
        return { account_uuid: result.account_uuid }
      }
      const { code, detail } = await readError(response, 'No pudimos crear tu cuenta. Intenta de nuevo.')
      if (code === 'EMAIL_ALREADY_REGISTERED') throw new AuthError('EMAIL_IN_USE', detail)
      if (code === 'IDEMPOTENCY_KEY_REUSED') throw new AuthError('IDEMPOTENCY_KEY_REUSED', detail)
      if (code === 'IDEMPOTENCY_IN_PROGRESS') {
        throw new AuthError('IDEMPOTENCY_IN_PROGRESS', detail, true)
      }
      throwIfOptionsChanged(code, detail)
      throw new AuthError(
        'REGISTRATION_UNAVAILABLE',
        detail,
        canRetry(response.status),
      )
    },
  }
}

const identityUrl = '/api/v1/identity'

export function createHttpAuthAdapter(fetchImpl: typeof fetch = fetch) {
  const sessionUrl = `${identityUrl}/session/`
  const registration = createHttpRegistrationAdapter({
    registrationConfigUrl: `${identityUrl}/registration-options/`,
    registrationUrl: `${identityUrl}/registrations/`,
    fetchImpl,
  })
  const invalidSession = () => new AuthError('SESSION_UNAVAILABLE', 'No pudimos comprobar tu sesión.', true)
  const csrf = () => document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)

  async function readSession(response: Response): Promise<AuthSession> {
    const session = await response.json().catch(() => null) as Partial<AuthSession> | null
    const user = session?.user
    if (!user || typeof user.publicId !== 'string' || !uuid.test(user.publicId) ||
        typeof user.fullName !== 'string' || typeof user.email !== 'string' ||
        !['USER', 'ADMIN'].includes(user.role) || typeof session?.issuedAt !== 'string') {
      throw invalidSession()
    }
    return { user, issuedAt: session.issuedAt }
  }

  async function getSession() {
    const response = await fetchImpl(sessionUrl, { cache: 'no-store', credentials: 'same-origin' })
    if (response.status === 204) return null
    if (!response.ok) throw invalidSession()
    return readSession(response)
  }

  async function csrfHeader() {
    if (!csrf()) await getSession()
    const token = csrf()
    if (!token) throw invalidSession()
    return { 'X-CSRFToken': token }
  }

  return {
    ...registration,
    getSession,
    async getGoogleRegistration(): Promise<{ email: string; fullName: string }> {
      const response = await fetchImpl(`${identityUrl}/google/registration/`, { cache: 'no-store' })
      if (!response.ok) {
        throw new AuthError('REGISTRATION_UNAVAILABLE', 'El acceso de Google venció. Vuelve a iniciarlo.')
      }
      return response.json()
    },
    async registerGoogle(input: RegistrationInput, idempotencyKey: string) {
      const { full_name, declares_legal_age, terms_document_uuid, purposes } = encodeRegistrationPayload(input)
      const response = await fetchImpl(`${identityUrl}/google/registration/`, {
        method: 'POST',
        headers: { ...await csrfHeader(), 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ full_name, declares_legal_age, terms_document_uuid, purposes }),
      })
      if (!response.ok) {
        const { code, detail } = await readError(response, 'No pudimos crear tu cuenta de Google.')
        throwIfOptionsChanged(code, detail)
        throw new AuthError('REGISTRATION_UNAVAILABLE', detail, canRetry(response.status))
      }
      return readSession(response)
    },
    async login(input: Parameters<AuthAdapter['login']>[0]) {
      const response = await fetchImpl(sessionUrl, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...await csrfHeader(),
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(input),
      })
      if (!response.ok) {
        const { detail } = await readError(response, 'No pudimos iniciar sesión.')
        throw new AuthError(response.status === 401 ? 'INVALID_CREDENTIALS' : 'SESSION_UNAVAILABLE',
          detail, canRetry(response.status))
      }
      return readSession(response)
    },
    async logout() {
      const response = await fetchImpl(sessionUrl, {
        method: 'DELETE', credentials: 'same-origin', headers: await csrfHeader(),
      })
      if (!response.ok) throw invalidSession()
    },
  }
}
