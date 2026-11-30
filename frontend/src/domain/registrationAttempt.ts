import type { RegistrationInput } from './auth'

function fingerprint(input: RegistrationInput): string {
  const acceptedPurposes = [...input.acceptedPurposes]
    .sort((a, b) => a.code.localeCompare(b.code))
  return JSON.stringify({ ...input, acceptedPurposes })
}

export function createRegistrationAttemptTracker(generateKey: () => string = () => crypto.randomUUID()) {
  let current: { fingerprint: string; key: string } | null = null

  return {
    keyFor(input: RegistrationInput) {
      const nextFingerprint = fingerprint(input)
      if (current?.fingerprint === nextFingerprint) return current.key
      current = { fingerprint: nextFingerprint, key: generateKey() }
      return current.key
    },
    clear() {
      current = null
    },
  }
}
