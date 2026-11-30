// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttpRegistrationAdapter } from '../adapters/httpAuthAdapter'
import { AGE_DECLARATION_TEXT, PRIMARY_PURPOSES_CONSENT_TEXT } from '../domain/privacyNoticeText'
import { RegisterPage } from './RegisterPage'

afterEach(cleanup)

const id = (block: string) => `50000000-0000-4000-8000-${block.padStart(12, '0')}`
const doc = (type: 'TERMS' | 'PRIVACY_NOTICE', version: string, block: string) => ({
  document_uuid: id(block), type, version, url: `https://example.test/${type}/${version}`,
  effective_from: '2026-10-20T06:00:00Z',
})
const purpose = (block: string, code: string, description: string, type: 'REQUIRED' | 'OPTIONAL') => ({
  purpose_uuid: id(block), code, description, type,
})

// Opciones con la forma de GET /api/v1/identity/registration-options/.
const current = {
  terms: doc('TERMS', '1.0', '1'),
  privacy_notice: doc('PRIVACY_NOTICE', '1.2', '2'),
  purposes: [
    purpose('101', 'ACCOUNT', 'Crear, autenticar y salvaguardar tu cuenta de usuario.', 'REQUIRED'),
    purpose('102', 'PLATFORM_ACCESS', 'Brindarte acceso al simulador, auditor normativo y Lex.', 'REQUIRED'),
    purpose('201', 'SURVEYS', 'Invitarte por correo a encuestas didácticas de satisfacción.', 'OPTIONAL'),
  ],
}
// Nuevo Aviso con finalidades nuevas (texto de ACCOUNT revisado).
const newNotice = {
  ...current,
  privacy_notice: doc('PRIVACY_NOTICE', '1.3', '3'),
  purposes: [
    purpose('301', 'ACCOUNT', 'Crear y proteger tu cuenta (texto revisado).', 'REQUIRED'),
    purpose('302', 'PLATFORM_ACCESS', 'Brindarte acceso al simulador, auditor normativo y Lex.', 'REQUIRED'),
    purpose('303', 'SURVEYS', 'Invitarte por correo a encuestas didácticas de satisfacción.', 'OPTIONAL'),
  ],
}
// Nuevos Términos con el mismo Aviso.
const newTerms = { ...current, terms: doc('TERMS', '1.1', '4') }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const notCurrent = (code: string) => json(422, { code, detail: 'La solicitud contiene información no vigente.' })

interface Sent { body: { terms_document_uuid: string; purposes: { purpose_uuid: string }[] }; key: string }

function backend(configs: Response[], registrations: Response[]) {
  const sent: Sent[] = []
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    if (String(input) === '/legal') return configs.shift() ?? json(500, {})
    const headers = init?.headers as Record<string, string>
    sent.push({ body: JSON.parse(String(init?.body)), key: headers['Idempotency-Key'] })
    return registrations.shift() ?? json(500, {})
  })
  const adapter = createHttpRegistrationAdapter({ registrationConfigUrl: '/legal', registrationUrl: '/register', fetchImpl })
  const configCalls = () => fetchImpl.mock.calls.filter(([url]) => String(url) === '/legal').length
  return { adapter, sent, configCalls }
}

const field = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement

async function fillEverything() {
  const user = userEvent.setup()
  await user.type(field('Nombre completo'), 'Ana López Pérez')
  await user.type(field('Correo electrónico'), 'ana@ejemplo.mx')
  await user.type(field(/^Contraseña/), 'una-clave-segura-larga')
  await user.click(field(AGE_DECLARATION_TEXT))
  await user.click(field('Aceptar Términos de uso'))
  await user.click(field(PRIMARY_PURPOSES_CONSENT_TEXT))
  await user.click(field('SURVEYS'))
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
  return user
}

function expectDataKeptAndConsentsCleared() {
  expect(field('Nombre completo').value).toBe('Ana López Pérez')
  expect(field('Correo electrónico').value).toBe('ana@ejemplo.mx')
  expect(field(/^Contraseña/).value).toBe('una-clave-segura-larga')
  expect(field(AGE_DECLARATION_TEXT).checked).toBe(true)
  expect(field('Aceptar Términos de uso').checked).toBe(false)
  expect(field(PRIMARY_PURPOSES_CONSENT_TEXT).checked).toBe(false)
  expect(field('SURVEYS').checked).toBe(false)
}

describe('RegisterPage con opciones que dejaron de estar vigentes', () => {
  it.each([
    ['PURPOSE_NOT_CURRENT', newNotice],
    ['TERMS_NOT_CURRENT', newTerms],
  ])('ante %s recarga las opciones, conserva los datos y pide reenviar a mano', async (code, updated) => {
    const { adapter, sent, configCalls } = backend(
      [json(200, current), json(200, updated)],
      [notCurrent(code), json(201, { account_uuid: id('999') })],
    )
    render(<RegisterPage adapter={adapter} />)
    await screen.findByLabelText('Nombre completo')
    const user = await fillEverything()

    expect((await screen.findByRole('alert')).textContent).toContain('se actualizaron')
    await waitFor(() => expect(configCalls()).toBe(2))
    await screen.findByLabelText('Nombre completo')
    expect(sent).toHaveLength(1) // No se reenvía automáticamente.
    expectDataKeptAndConsentsCleared()
    const covered = [...document.querySelectorAll('#primary-purposes-list li')].map((item) => item.textContent)
    expect(covered).toEqual(updated.purposes.filter((p) => p.type === 'REQUIRED').map((p) => p.description))

    await user.click(field('Aceptar Términos de uso'))
    await user.click(field(PRIMARY_PURPOSES_CONSENT_TEXT))
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    expect(await screen.findByRole('heading', { name: 'Revisa tu correo' })).toBeTruthy()
    expect(sent).toHaveLength(2)
    expect(sent[1].body.terms_document_uuid).toBe(updated.terms.document_uuid)
    expect(sent[1].body.purposes.map((p) => p.purpose_uuid))
      .toEqual(updated.purposes.filter((p) => p.type === 'REQUIRED').map((p) => p.purpose_uuid))
    expect(sent[1].key).not.toBe(sent[0].key) // El envío cambió: llave nueva.
  })

  it('si falla la recarga de opciones permite reintentar la consulta sin perder los datos', async () => {
    const { adapter, sent, configCalls } = backend(
      [json(200, current), json(503, { code: 'REGISTRATION_CONFIGURATION_INVALID', detail: 'Servicio legal no disponible.' }),
        json(200, newNotice)],
      [notCurrent('PURPOSE_NOT_CURRENT')],
    )
    render(<RegisterPage adapter={adapter} />)
    await screen.findByLabelText('Nombre completo')
    const user = await fillEverything()

    expect(await screen.findByText('Servicio legal no disponible.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))

    await screen.findByLabelText('Nombre completo')
    expect(configCalls()).toBe(3)
    expect(sent).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toContain('se actualizaron')
    expectDataKeptAndConsentsCleared()
  })

  it('reutiliza la llave si tras recargar el envío es idéntico', async () => {
    const { adapter, sent } = backend(
      [json(200, current), json(200, current)],
      [notCurrent('TERMS_NOT_CURRENT'), json(201, { account_uuid: id('999') })],
    )
    render(<RegisterPage adapter={adapter} />)
    await screen.findByLabelText('Nombre completo')
    const user = await fillEverything()
    await screen.findByRole('alert')
    await waitFor(() => expect(field('Aceptar Términos de uso')).toBeTruthy())

    await user.click(field('Aceptar Términos de uso'))
    await user.click(field(PRIMARY_PURPOSES_CONSENT_TEXT))
    await user.click(field('SURVEYS'))
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    await screen.findByRole('heading', { name: 'Revisa tu correo' })
    expect(sent).toHaveLength(2)
    expect(sent[1].body).toEqual(sent[0].body)
    expect(sent[1].key).toBe(sent[0].key)
  })
})
