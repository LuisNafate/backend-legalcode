// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpAuthAdapter } from '../adapters/httpAuthAdapter'
import { AGE_DECLARATION_TEXT, PRIMARY_PURPOSES_CONSENT_TEXT } from '../domain/privacyNoticeText'
import { RegisterPage } from './RegisterPage'

afterEach(cleanup)
beforeEach(() => { document.cookie = 'csrftoken=token-de-prueba' })

const id = (block: string) => `60000000-0000-4000-8000-${block.padStart(12, '0')}`
const doc = (type: 'TERMS' | 'PRIVACY_NOTICE', version: string, block: string) => ({
  document_uuid: id(block), type, version, url: `https://example.test/${type}/${version}`,
  effective_from: '2026-10-20T06:00:00Z',
})
const purpose = (block: string, code: string, description: string, type: 'REQUIRED' | 'OPTIONAL') => ({
  purpose_uuid: id(block), code, description, type,
})
const current = {
  terms: doc('TERMS', '1.0', '1'),
  privacy_notice: doc('PRIVACY_NOTICE', '1.2', '2'),
  purposes: [
    purpose('101', 'ACCOUNT', 'Crear, autenticar y salvaguardar tu cuenta de usuario.', 'REQUIRED'),
    purpose('201', 'SURVEYS', 'Invitarte por correo a encuestas didácticas de satisfacción.', 'OPTIONAL'),
  ],
}
const newNotice = {
  ...current,
  privacy_notice: doc('PRIVACY_NOTICE', '1.3', '3'),
  purposes: [
    purpose('301', 'ACCOUNT', 'Crear y proteger tu cuenta (texto revisado).', 'REQUIRED'),
    purpose('302', 'SURVEYS', 'Invitarte por correo a encuestas didácticas de satisfacción.', 'OPTIONAL'),
  ],
}
const newTerms = { ...current, terms: doc('TERMS', '1.1', '4') }
const session = {
  user: { publicId: id('999'), fullName: 'Ana Google', email: 'ana.google@gmail.com', role: 'USER' },
  issuedAt: '2026-11-29T12:00:00Z',
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

interface Sent { body: { terms_document_uuid: string; purposes: { purpose_uuid: string }[] }; key: string }

function backend(configs: Response[], googleResponses: Response[]) {
  const sent: Sent[] = []
  const calls: string[] = []
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.endsWith('/registration-options/')) return configs.shift() ?? json(500, {})
    if (url.endsWith('/google/registration/') && init?.method === 'POST') {
      const headers = init.headers as Record<string, string>
      sent.push({ body: JSON.parse(String(init.body)), key: headers['Idempotency-Key'] })
      return googleResponses.shift() ?? json(500, {})
    }
    return json(404, {})
  })
  return { httpAuth: createHttpAuthAdapter(fetchImpl), sent, calls }
}

const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement

describe('alta con Google cuando las opciones dejaron de estar vigentes', () => {
  it.each([
    ['PURPOSE_NOT_CURRENT', newNotice],
    ['TERMS_NOT_CURRENT', newTerms],
  ])('ante %s recarga las opciones y permite reenviar sin reiniciar Google', async (code, updated) => {
    const { httpAuth, sent, calls } = backend(
      [json(200, current), json(200, updated)],
      [json(422, { code, detail: 'La solicitud contiene información no vigente.' }), json(201, session)],
    )
    const onAuthenticated = vi.fn()
    render(<RegisterPage adapter={httpAuth} google={{
      email: 'ana.google@gmail.com', fullName: 'Ana Google',
      register: async (input, key) => onAuthenticated(await httpAuth.registerGoogle(input, key)),
    }} />)
    await screen.findByLabelText('Nombre completo')
    const user = userEvent.setup()
    await user.click(box(AGE_DECLARATION_TEXT))
    await user.click(box('Aceptar Términos de uso'))
    await user.click(box(PRIMARY_PURPOSES_CONSENT_TEXT))
    await user.click(box('SURVEYS'))
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    // El primer envío no crea la cuenta ni abre sesión, y las opciones se recargan.
    expect((await screen.findByRole('alert')).textContent).toContain('se actualizaron')
    await waitFor(() => expect(calls.filter((c) => c.endsWith('/registration-options/'))).toHaveLength(2))
    await screen.findByLabelText('Nombre completo')
    expect(onAuthenticated).not.toHaveBeenCalled()
    expect(sent).toHaveLength(1)
    expect(box('Nombre completo').value).toBe('Ana Google')
    expect(box('Correo electrónico').value).toBe('ana.google@gmail.com')
    expect(box(AGE_DECLARATION_TEXT).checked).toBe(true)
    expect(box('Aceptar Términos de uso').checked).toBe(false)
    expect(box(PRIMARY_PURPOSES_CONSENT_TEXT).checked).toBe(false)
    expect(box('SURVEYS').checked).toBe(false)

    // Reenvío manual con las opciones nuevas, en la misma autorización de Google.
    await user.click(box('Aceptar Términos de uso'))
    await user.click(box(PRIMARY_PURPOSES_CONSENT_TEXT))
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith(session))
    expect(sent).toHaveLength(2)
    expect(sent[1].body.terms_document_uuid).toBe(updated.terms.document_uuid)
    expect(sent[1].body.purposes.map((p) => p.purpose_uuid))
      .toEqual(updated.purposes.filter((p) => p.type === 'REQUIRED').map((p) => p.purpose_uuid))
    expect(sent[1].key).not.toBe(sent[0].key)
    expect(calls.some((c) => c.endsWith('/identity/google/'))).toBe(false) // Sin reiniciar Google.
  })

  it('traduce los códigos de opciones no vigentes en registerGoogle', async () => {
    for (const code of ['PURPOSE_NOT_CURRENT', 'TERMS_NOT_CURRENT']) {
      const { httpAuth } = backend([], [json(422, { code, detail: 'No vigente.' })])
      await expect(httpAuth.registerGoogle({
        fullName: 'Ana Google', email: 'ana.google@gmail.com', password: '', ageOfMajorityDeclared: true,
        termsDocumentPublicId: id('1'), acceptedTermsVersion: '1.0', acknowledgedPrivacyNoticeVersion: '1.2',
        acceptedPurposes: [{ publicId: id('101'), code: 'ACCOUNT', version: '1.2' }],
      }, 'llave-de-prueba-0001')).rejects.toMatchObject({ code: 'REGISTRATION_OPTIONS_CHANGED', retryable: false })
    }
  })
})
