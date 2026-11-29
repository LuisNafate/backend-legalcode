import { useEffect, useState } from 'react'
import type { AuthSession } from '../domain/auth'
import type { CertificateView, LearningAdapter } from '../domain/learning'
import { Brand } from '../components/Brand'
import { ErrorBlock, LoadingBlock } from '../components/LearningShell'

interface CertificatePageProps {
  session: AuthSession
  adapter: LearningAdapter
  coursePublicId: string
  versionId?: string
}

export function CertificatePage({ session, adapter, coursePublicId, versionId }: CertificatePageProps) {
  const [certificate, setCertificate] = useState<CertificateView | null | undefined>(undefined)
  const [error, setError] = useState(false)
  const [loadingAttempt, setLoadingAttempt] = useState(0)

  useEffect(() => {
    let active = true
    adapter.getCertificate(coursePublicId, session.user.fullName, versionId)
      .then((value) => active && setCertificate(value))
      .catch(() => active && setError(true))
    return () => { active = false }
  }, [adapter, coursePublicId, session.user.fullName, versionId, loadingAttempt])

  if (error) return <div className="certificate-loading"><ErrorBlock
    message="No pudimos preparar tu constancia."
    onRetry={() => { setError(false); setLoadingAttempt((count) => count + 1) }}
  /></div>
  if (certificate === undefined) return <div className="certificate-loading"><LoadingBlock label="Preparando la constancia" /></div>
  if (!certificate) return <div className="certificate-loading"><ErrorBlock message="La constancia se habilita al aprobar el examen de maestría." onRetry={() => { window.location.hash = `/curso/${coursePublicId}` }} /></div>

  const issuedAt = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'America/Mexico_City' }).format(new Date(certificate.issuedAt))
  return (
    <div className="certificate-page">
      <header className="certificate-toolbar">
        <a href={`#/curso/${coursePublicId}`}>Volver a la ruta</a>
        {certificate.downloadUrl
          ? <a href={certificate.downloadUrl}>Descargar PDF</a>
          : <button type="button" onClick={() => window.print()}>Imprimir o guardar PDF</button>}
      </header>
      <main className="certificate-sheet">
        <div className="certificate-brand"><Brand href="#/inicio" /><span>Constancia de maestría</span></div>
        <div className="certificate-copy">
          <p>LegalCode hace constar que</p>
          <h1>{certificate.holderName}</h1>
          <p>aprobó la ruta y el examen final de</p>
          <h2>{certificate.courseTitle}</h2>
          <strong>{certificate.legalCode} · versión {certificate.courseVersionNumber}</strong>
        </div>
        <div className="certificate-seal" aria-label="Constancia válida"><span>LC</span><strong>Válida</strong></div>
        <footer>
          <div><span>Fecha de emisión</span><strong>{issuedAt}</strong></div>
          <div><span>Folio</span><strong>{certificate.folio}</strong></div>
          {certificate.verificationHashPreview && <div><span>Verificación</span><strong>{certificate.verificationHashPreview}</strong></div>}
        </footer>
      </main>
    </div>
  )
}
