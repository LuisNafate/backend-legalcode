export interface RegistrationLegalDocument {
  publicId: string
  kind: 'TERMS' | 'PRIVACY_NOTICE'
  title: string
  version: string
  summary: string
  url: string
  effectiveFrom: string
}

export interface RegistrationPurpose {
  publicId: string
  code: string
  title: string
  description: string
  required: boolean
  version: string
}

export interface RegistrationConfig {
  terms: RegistrationLegalDocument
  privacyNotice: RegistrationLegalDocument
  purposes: RegistrationPurpose[]
}

export interface AcceptedPurpose {
  publicId: string
  code: string
  version: string
}

export interface RegistrationInput {
  fullName: string
  email: string
  password: string
  ageOfMajorityDeclared: boolean
  termsDocumentPublicId: string | null
  acceptedTermsVersion: string | null
  acknowledgedPrivacyNoticeVersion: string | null
  acceptedPurposes: AcceptedPurpose[]
}

export interface RegistrationRequestOptions {
  idempotencyKey: string
}

export interface RegistrationResult {
  account_uuid: string
}

export interface LoginInput {
  email: string
  password: string
}

export interface AuthUser {
  publicId: string
  fullName: string
  email: string
  role: 'USER' | 'ADMIN'
}

export interface AuthSession {
  user: AuthUser
  issuedAt: string
}

export type AuthErrorCode =
  | 'INPUT_INVALID'
  | 'AGE_DECLARATION_REQUIRED'
  | 'TERMS_REQUIRED'
  | 'PRIVACY_NOTICE_REQUIRED'
  | 'PURPOSES_REQUIRED'
  | 'EMAIL_IN_USE'
  | 'INVALID_CREDENTIALS'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_IN_PROGRESS'
  | 'REGISTRATION_CONFIG_UNAVAILABLE'
  | 'REGISTRATION_UNAVAILABLE'
  | 'REGISTRATION_OPTIONS_CHANGED'
  | 'SESSION_UNAVAILABLE'

export class AuthError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    message: string,
    public readonly retryable = false,
  ) {
    super(message)
    this.name = 'AuthError'
  }
}

export interface RegistrationAdapter {
  getRegistrationConfig(): Promise<RegistrationConfig>
  register(input: RegistrationInput, options: RegistrationRequestOptions): Promise<RegistrationResult>
}

export interface SessionAdapter {
  getSession(): Promise<AuthSession | null>
  login(input: LoginInput): Promise<AuthSession>
  logout(): Promise<void>
}

export interface AuthAdapter extends RegistrationAdapter, SessionAdapter {}
