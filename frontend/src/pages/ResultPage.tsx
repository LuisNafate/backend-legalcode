import { useEffect, useState } from 'react'
import type { AuthSession } from '../domain/auth'
import type { AttemptResult, LearningAdapter } from '../domain/learning'
import { ErrorBlock, LearningShell, LoadingBlock } from '../components/LearningShell'
import { LexExpresion } from '../components/LexExpresion'

interface ResultPageProps {
  session: AuthSession
  adapter: LearningAdapter
  coursePublicId: string
  nodePublicId: string
  onLogout: () => Promise<void>
  certificates?: boolean
}

export function ResultPage({ session, adapter, coursePublicId, nodePublicId, onLogout, certificates = true }: ResultPageProps) {
  const [result, setResult] = useState<AttemptResult | null | undefined>(undefined)
  const [error, setError] = useState(false)
  const showCertificate = certificates && result?.status === 'PASSED' && result.nodeKind === 'MASTERY'

  useEffect(() => {
    let active = true
    adapter.getLatestResult(coursePublicId, nodePublicId).then((value) => active && setResult(value))
      .catch(() => active && setError(true))
    return () => { active = false }
  }, [adapter, coursePublicId, nodePublicId])

  return (
    <LearningShell session={session} active="cursos" onLogout={onLogout}>
      {result === undefined && !error ? <LoadingBlock label="Calculando tu resultado" /> : null}
      {error ? <ErrorBlock message="No pudimos consultar tu resultado." onRetry={() => window.location.reload()} /> : null}
      {result === null ? <ErrorBlock message="No encontramos un resultado reciente para este nivel." onRetry={() => { window.location.hash = `/curso/${coursePublicId}` }} /> : null}
      {result ? (
        <section className={`result-page result-page--${result.status.toLowerCase()}`}>
          <div className="result-copy">
            <span>{result.status === 'PASSED' ? 'Nivel aprobado' : 'Intento finalizado'}</span>
            <h1>{result.status === 'PASSED' ? 'El fundamento ya forma parte de tu ruta.' : 'Te quedaste sin vidas.'}</h1>
            <p>{result.status === 'PASSED' ? 'Tu mejor marca se conserva aunque vuelvas a practicar.' : 'El intento se reinicia con tres vidas y desde el primer reactivo.'}</p>
          </div>
          <LexExpresion expression={result.status === 'PASSED' ? 'COMPLIANT' : 'WARNING'} alt={result.status === 'PASSED' ? 'Lex celebra el nivel aprobado' : 'Lex anima a volver a intentarlo'} />
          <div className="result-strip">
            <div><span>Aciertos</span><strong>{result.correctAnswers}/{result.totalQuestions}</strong></div>
            <div><span>Errores</span><strong>{result.errors}</strong></div>
            <div><span>Estrellas</span><strong aria-label={`${result.stars} estrellas`}>{result.stars || '—'}</strong></div>
            <div><span>Mejor marca</span><strong>{result.bestStars ?? '—'}</strong></div>
          </div>
          <div className="result-actions">
            <a className="primary-action button-link" href={showCertificate ? `#/curso/${coursePublicId}/constancia/${result.courseVersionPublicId}` : `#/curso/${coursePublicId}`}>{showCertificate ? 'Ver constancia' : 'Continuar la ruta'}</a>
            <a className="secondary-action button-link" href={`#/curso/${coursePublicId}/nivel/${nodePublicId}`}>Intentar de nuevo</a>
          </div>
        </section>
      ) : null}
    </LearningShell>
  )
}
