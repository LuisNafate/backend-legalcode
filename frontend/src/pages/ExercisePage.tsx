import { useEffect, useRef, useState } from 'react'
import type { LearningAdapter, AttemptSnapshot, AnswerEvaluation } from '../domain/learning'
import { BarraVoz } from '../accesibilidad/LeerEnVozAlta'
import { ErrorBlock, LoadingBlock } from '../components/LearningShell'
import { Brand } from '../components/Brand'
import { LexExpresion } from '../components/LexExpresion'
import { LexGuide } from '../components/LexGuide'

interface ExercisePageProps {
  adapter: LearningAdapter
  coursePublicId: string
  nodePublicId: string
}

export function ExercisePage({ adapter, coursePublicId, nodePublicId }: ExercisePageProps) {
  const [attempt, setAttempt] = useState<AttemptSnapshot | null>(null)
  const [selected, setSelected] = useState('')
  const [pairs, setPairs] = useState<Record<string, string>>({})
  const [evaluation, setEvaluation] = useState<AnswerEvaluation | null>(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [startRetry, setStartRetry] = useState(0)
  const startKey = useRef(crypto.randomUUID())
  const answerKey = useRef(crypto.randomUUID())
  const isText = attempt?.prompt.type === 'FILL_BLANK'
  const isMatching = attempt?.prompt.type === 'MATCHING'
  const canSubmit = isMatching
    ? Object.values(pairs).filter(Boolean).length === attempt?.prompt.left?.length
      && new Set(Object.values(pairs)).size === attempt?.prompt.left?.length
    : Boolean(selected.trim())

  useEffect(() => {
    let active = true
    adapter.startAttempt({ coursePublicId, nodePublicId }, { idempotencyKey: startKey.current })
      .then((value) => active && setAttempt(value))
      .catch((cause: Error) => active && setError(cause.message || 'No pudimos iniciar el intento.'))
    return () => { active = false }
  }, [adapter, coursePublicId, nodePublicId, startRetry])

  const submit = async () => {
    if (!attempt || !canSubmit || submitting) return
    setSubmitted(true)
    setSubmitting(true)
    setError('')
    try {
      const value = await adapter.submitAnswer({
        attemptPublicId: attempt.publicId,
        questionPublicId: attempt.prompt.publicId,
        ...(isMatching ? { pairs } : isText ? { answerText: selected } : { optionPublicId: selected }),
      }, { idempotencyKey: answerKey.current })
      setEvaluation(value)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos comprobar tu respuesta.')
    } finally {
      setSubmitting(false)
    }
  }

  const continueFlow = () => {
    if (!attempt || !evaluation) return
    if (evaluation.result) {
      window.location.hash = `/curso/${coursePublicId}/resultado/${nodePublicId}`
      return
    }
    if (evaluation.nextPrompt && evaluation.nextQuestionNumber) {
      setAttempt({
        ...attempt,
        prompt: evaluation.nextPrompt,
        questionNumber: evaluation.nextQuestionNumber,
        livesRemaining: evaluation.livesRemaining,
        errors: attempt.errors + (evaluation.correct ? 0 : 1),
      })
      setSelected('')
      setPairs({})
      setEvaluation(null)
      answerKey.current = crypto.randomUUID()
      setSubmitted(false)
    }
  }

  const retry = () => {
    if (attempt) {
      void submit()
    } else {
      setError('')
      setStartRetry((count) => count + 1)
    }
  }

  if (!attempt && !error) return <div className="exercise-loading"><LoadingBlock label="Preparando 3 vidas y el primer reactivo" /></div>
  if (!attempt) return <div className="exercise-loading"><ErrorBlock message={error} onRetry={retry} /><a href={`#/curso/${coursePublicId}`}>Volver a la ruta</a></div>

  const progress = ((attempt.questionNumber - 1) / attempt.totalQuestions) * 100
  return (
    <div className="exercise-page">
      <header className="exercise-topbar">
        <Brand compact href={`#/curso/${coursePublicId}`} />
        <div className="exercise-progress" aria-label={`Reactivo ${attempt.questionNumber} de ${attempt.totalQuestions}`}><i style={{ width: `${progress}%` }} /></div>
        <strong>{attempt.livesRemaining} vidas</strong>
        <a href={`#/curso/${coursePublicId}`} aria-label="Salir del intento">Salir</a>
      </header>
      <main className="exercise-content">
        <div className="question-meta"><span>{attempt.nodeKind === 'MASTERY' ? 'Examen final' : 'Nivel'}</span><span>Reactivo {attempt.questionNumber} de {attempt.totalQuestions}</span></div>
        <h1>{attempt.prompt.prompt}</h1>
        <p>{attempt.prompt.guidance}</p>
        {!isMatching && <BarraVoz enunciado={attempt.prompt.prompt} opciones={isText ? [] : attempt.prompt.options.map((option) => option.label)} />}
        <LexGuide context={attempt.nodeKind === 'MASTERY' ? 'MASTERY' : 'LEVEL'} coursePublicId={coursePublicId} />
        {isText && (
          <label>Respuesta<input value={selected} maxLength={1000} disabled={submitted}
            onChange={(event) => setSelected(event.target.value)} /></label>
        )}
        {isMatching && (
          <fieldset disabled={submitted}><legend>Relaciona los elementos</legend>
            {attempt.prompt.left?.map((option) => (
              <label key={option.publicId}>{option.label}
                <select value={pairs[option.publicId] ?? ''}
                  onChange={(event) => setPairs({ ...pairs, [option.publicId]: event.target.value })}>
                  <option value="">Elige una relación</option>
                  {attempt.prompt.right?.map((right) => (
                    <option key={right.publicId} value={right.publicId}>{right.label}</option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        )}
        {!isText && !isMatching && <div className="answer-list" role="radiogroup" aria-label="Opciones de respuesta">
          {attempt.prompt.options.map((option, index) => (
            <button
              key={option.publicId}
              type="button"
              role="radio"
              aria-checked={selected === option.publicId}
              className={selected === option.publicId ? 'selected' : ''}
              onClick={() => !evaluation && setSelected(option.publicId)}
              disabled={submitted}
            >
              <span>{String.fromCharCode(65 + index)}</span>{option.label}
            </button>
          ))}
        </div>}
        {error ? <ErrorBlock message={error} onRetry={retry} /> : null}
        <button className="primary-action exercise-submit" type="button" disabled={!canSubmit || submitting || Boolean(evaluation)} onClick={submit}>{submitting ? 'Comprobando…' : 'Comprobar respuesta'}</button>
      </main>
      {evaluation ? (
        <section className={`feedback-drawer feedback-drawer--${evaluation.correct ? 'correct' : 'wrong'}`} aria-live="assertive">
          <LexExpresion expression={evaluation.correct ? 'COMPLIANT' : 'WARNING'} align="center" alt={evaluation.correct ? 'Lex celebra el acierto' : 'Lex explica la corrección'} />
          <div><strong>{evaluation.correct ? 'Correcto' : 'Revisemos este punto'}</strong><p>{evaluation.feedback}</p><code>{evaluation.legalReference}</code></div>
          <button type="button" onClick={continueFlow}>{evaluation.result ? 'Ver resultado' : 'Continuar'}</button>
        </section>
      ) : null}
    </div>
  )
}
