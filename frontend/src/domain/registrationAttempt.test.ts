import { describe, expect, it } from 'vitest'
import type { RegistrationInput } from './auth'
import { createRegistrationAttemptTracker } from './registrationAttempt'

const input: RegistrationInput = {
  fullName: 'Ana López Pérez',
  email: 'ana@ejemplo.mx',
  password: 'una-clave-segura',
  ageOfMajorityDeclared: true,
  termsDocumentPublicId: 'terms-id',
  acceptedTermsVersion: 'terms-v1',
  acknowledgedPrivacyNoticeVersion: 'privacy-v1',
  acceptedPurposes: [{ publicId: 'account-id', code: 'ACCOUNT', version: 'purpose-v1' }],
}

describe('createRegistrationAttemptTracker', () => {
  it('conserva la llave para el mismo envío y genera otra si cambia', () => {
    let sequence = 0
    const tracker = createRegistrationAttemptTracker(() => `key-${++sequence}`)

    expect(tracker.keyFor(input)).toBe('key-1')
    expect(tracker.keyFor({ ...input })).toBe('key-1')
    expect(tracker.keyFor({ ...input, email: 'otra@ejemplo.mx' })).toBe('key-2')
  })

  it('no cambia la llave si las finalidades equivalentes llegan en otro orden', () => {
    const tracker = createRegistrationAttemptTracker(() => 'stable-key')
    const withTwoPurposes = {
      ...input,
      acceptedPurposes: [
        { publicId: 'progress-id', code: 'PROGRESS', version: 'v1' },
        { publicId: 'account-id', code: 'ACCOUNT', version: 'v1' },
      ],
    }

    expect(tracker.keyFor(withTwoPurposes)).toBe(tracker.keyFor({
      ...withTwoPurposes,
      acceptedPurposes: [...withTwoPurposes.acceptedPurposes].reverse(),
    }))
  })
})
