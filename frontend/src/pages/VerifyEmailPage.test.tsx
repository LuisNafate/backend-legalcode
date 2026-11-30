// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VerifyEmailPage } from './VerifyEmailPage'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('VerifyEmailPage', () => {
  it('waits for user confirmation and removes the token from the address after verification', async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', request)
    window.history.replaceState(null, '', '#/verificar?token=signed-token')
    render(<VerifyEmailPage token="signed-token" />)
    expect(request).not.toHaveBeenCalled()
    expect(screen.queryByText('signed-token')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar correo' }))
    expect(await screen.findByText('Tu correo ya está verificado.')).toBeTruthy()
    expect(request).toHaveBeenCalledWith('/api/v1/identity/email-verifications/', expect.objectContaining({
      method: 'POST', body: '{"token":"signed-token"}',
    }))
    expect(window.location.hash).toBe('#/verificar')
  })

  it('allows retry after a network error and treats 400 as an invalid link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 400 })))
    render(<VerifyEmailPage token="signed-token" />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar correo' }))
    expect(await screen.findByText(/Puedes volver a intentar/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar correo' }))
    expect(await screen.findByText(/no es válido o ha vencido/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirmar correo' })).toBeNull()
  })
})
