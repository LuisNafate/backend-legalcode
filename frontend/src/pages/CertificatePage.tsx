import { useEffect, useRef, useState } from 'react'
import type { AuthSession } from '../domain/auth'
import type { CertificateView, LearningAdapter } from '../domain/learning'
import { ErrorBlock, LoadingBlock } from '../components/LearningShell'
import './CertificatePage.css'

interface CertificatePageProps {
  session: AuthSession
  adapter: LearningAdapter
  coursePublicId: string
  versionId?: string
}

export function CertificatePage({ session, adapter, coursePublicId, versionId }: CertificatePageProps) {
  const [certificate, setCertificate] = useState<CertificateView | null | undefined>(undefined)
  const [pdfError, setPdfError] = useState(false)
  const [error, setError] = useState(false)
  const qrImage = useRef<HTMLImageElement>(null)
  const lexImage = useRef<HTMLImageElement>(null)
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

  const issuedAt = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Mexico_City' }).format(new Date(certificate.issuedAt))

  const verificationUrl = certificate.downloadUrl
    ? `/api/v1/certificates/${encodeURIComponent(certificate.publicId)}/verification/`
    : undefined

  async function savePdf() {
    setPdfError(false)
    try {
      await Promise.all([
        document.fonts?.ready,
        lexImage.current?.decode().catch(() => undefined),
        qrImage.current?.decode(),
      ])
      window.print()
    } catch {
      setPdfError(true)
    }
  }

  return (
    <div className="certificate-page">
      <header className="certificate-toolbar">
        <a className="secondary-action certificate-back" href={`#/curso/${coursePublicId}`}>Volver a la ruta</a>
        <button className="primary-action certificate-download" type="button" onClick={savePdf}>Guardar PDF</button>
      </header>
      {pdfError && <p className="cert-print-error" role="alert">No se cargó el código QR. Recarga la constancia y vuelve a intentarlo.</p>}

      <main className="certificate-sheet">
        <div className="cert-shape cert-shape--brand" aria-hidden="true" />
        <div className="cert-shape cert-shape--sun" aria-hidden="true" />
        <div className="cert-shape cert-shape--lime" aria-hidden="true" />

        <svg className="cert-dots" aria-hidden="true" viewBox="0 0 120 96" fill="#c5d1ca">
          {[6, 30, 54, 78].flatMap((y) => [6, 30, 54, 78, 102].map((x) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="3" />
          )))}
        </svg>
        <svg className="cert-chevrons" aria-hidden="true" viewBox="0 0 64 20" fill="#0a9652">
          <path d="M0 10 18 0v20z" /><path d="M22 10 40 0v20z" /><path d="M44 10 62 0v20z" />
        </svg>

        <img ref={lexImage} className="cert-lex" src="/brand/lex-transparent.png" alt="Lex, la mascota de LegalCode, con su portapapeles" />

        <p className="cert-badge">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" />
          </svg>
          Ruta completada
        </p>

        <div className="cert-rail" aria-hidden="true">
          <span>N.º DE CONSTANCIA · {certificate.folio}</span>
        </div>
        <div className="cert-ring cert-ring--sun" aria-hidden="true" />
        <div className="cert-ring cert-ring--brand" aria-hidden="true" />

        {verificationUrl && certificate.verificationQr && (
          <a className="cert-print-qr" href={verificationUrl}>
            <img ref={qrImage} src={certificate.verificationQr} alt="Código QR para verificar esta constancia" />
          </a>
        )}

        <div className="cert-body">
          <div className="cert-brand">
            <img className="cert-brand__mark" src="/brand/legalcode-icon.png" alt="" />
            <span className="cert-brand__name">LegalCode</span>
          </div>

          <h1 className="cert-title">Constancia</h1>
          <p className="cert-subtitle">de maestría</p>

          <p className="cert-label">Se otorga a</p>
          <p className="cert-holder">{certificate.holderName}</p>
          <span className="cert-rule" aria-hidden="true" />

          <p className="cert-label cert-label--plain">Por aprobar la ruta y el examen final de</p>
          <p className="cert-course">{certificate.courseTitle}</p>
          <p className="cert-legal">{certificate.legalCode}</p>

          <dl className="cert-meta">
            <div>
              <dt>Versión</dt>
              <dd>{certificate.courseVersionNumber}</dd>
            </div>
            <div>
              <dt>Fecha de emisión</dt>
              <dd>{issuedAt}</dd>
            </div>
            <div>
              <dt>Folio</dt>
              <dd className="cert-mono">
                {verificationUrl ? <a className="cert-folio-link" href={verificationUrl}>{certificate.folio}</a> : certificate.folio}
              </dd>
            </div>
            {certificate.verificationHashPreview && (
              <div className="cert-verify">
                <dt>Verificación</dt>
                <dd className="cert-mono">{certificate.verificationHashPreview}</dd>
              </div>
            )}
          </dl>
        </div>
      </main>
    </div>
  )
}
