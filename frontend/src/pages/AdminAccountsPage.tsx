import { useEffect, useState } from 'react'
import { LearningShell, LoadingBlock } from '../components/LearningShell'
import type { AuthSession } from '../domain/auth'

type Account = { publicId: string; fullName: string; email: string; status: string }
const url = '/api/v1/admin/accounts/'
const statuses: Record<string, string> = {
  ACTIVE: 'Activa', INACTIVE: 'Inactiva', PENDING_DELETION: 'Pendiente de supresión',
}

export function AdminAccountsPage({ session, onLogout }: { session: AuthSession; onLogout: () => Promise<void> }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error('No pudimos cargar las cuentas.')
      return response.json() as Promise<Account[]>
    }).then(setAccounts).catch((reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message)
    })
    return () => controller.abort()
  }, [])

  async function deactivate(account: Account) {
    if (!window.confirm(`¿Desactivar la cuenta de ${account.fullName}?`)) return
    setPending(account.publicId)
    setError('')
    try {
      const csrf = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='))?.slice(10)
      if (!csrf) throw new Error('Vuelve a iniciar sesión.')
      const response = await fetch(`${url}${account.publicId}/deactivate/`, {
        method: 'POST', headers: { 'X-CSRFToken': csrf, 'Idempotency-Key': account.publicId },
      })
      if (!response.ok) throw new Error('No pudimos desactivar esta cuenta.')
      setAccounts((previous) => previous?.map((item) => item.publicId === account.publicId
        ? { ...item, status: 'INACTIVE' } : item) ?? null)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setPending('')
    }
  }

  return (
    <LearningShell session={session} active="administracion" onLogout={onLogout}>
      <h1>Administración de cuentas</h1>
      <p>Se muestran hasta 100 cuentas recientes.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      {!accounts && !error && <LoadingBlock label="Cargando cuentas…" />}
      {accounts?.length === 0 && <p>Aún no hay cuentas registradas.</p>}
      {accounts && accounts.length > 0 && (
        <ul>{accounts.map((account) => <li key={account.publicId}>
          <strong>{account.fullName}</strong>
          <p>{account.email} · {statuses[account.status] ?? account.status}</p>
          {account.status === 'ACTIVE' && account.publicId !== session.user.publicId && (
            <button type="button" className="text-action" disabled={!!pending} onClick={() => deactivate(account)}>
              {pending === account.publicId ? 'Desactivando…' : 'Desactivar'}
            </button>
          )}
        </li>)}</ul>
      )}
    </LearningShell>
  )
}
