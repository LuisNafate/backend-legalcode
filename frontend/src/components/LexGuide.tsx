import { useEffect, useState } from 'react'
import { LexExpresion, toLexExpression } from './LexExpresion'

type Context = 'GLOBAL' | 'LEVEL' | 'MASTERY' | 'AUDITOR' | 'GLOSSARY'
type Dialog = {
  message: string
  expression: string
  altText: string
  options: {
    order: number
    label: string
    targetNodePublicId: string | null
    glossaryEntryPublicId: string | null
  }[]
}

export function LexGuide({ context, coursePublicId }: { context: Context; coursePublicId?: string }) {
  const [started, setStarted] = useState(false)
  const [selection, setSelection] = useState<{ node: string }>({ node: '' })
  const [result, setResult] = useState<{ dialog: Dialog | null; error?: string } | null>(null)
  const enabled = import.meta.env.VITE_LEGALCODE_IDENTITY === 'http'

  useEffect(() => {
    if (!enabled || !started) return
    const controller = new AbortController()
    const query = new URLSearchParams({ context })
    if (selection.node) query.set('node', selection.node)
    fetch(`/api/v1/lex/dialog/?${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (response.status === 204) return null
        if (!response.ok) throw new Error('No pudimos consultar la guía de Lex.')
        return await response.json() as Dialog
      })
      .then((dialog) => { if (!controller.signal.aborted) setResult({ dialog }) })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ dialog: null, error: 'No pudimos consultar la guía de Lex.' })
        }
      })
    return () => controller.abort()
  }, [enabled, started, context, selection])

  function choose(node: string) {
    setResult(null)
    setSelection({ node })
  }

  if (!enabled) return null
  const dialog = result?.dialog
  return (
    <details className="lex-guide" onToggle={(event) => { if (event.currentTarget.open) setStarted(true) }}>
      <summary>Ayuda de Lex</summary>
      {started && <div aria-live="polite">
        {!result && <p>Consultando la guía…</p>}
        {result?.error && (
          <p>{result.error} <button type="button" className="text-action" onClick={() => choose(selection.node)}>Reintentar</button></p>
        )}
        {result && !result.error && !dialog && <p>No hay ayuda publicada para esta sección.</p>}
        {dialog && <aside className="lex-note" data-expression={dialog.expression}>
          <LexExpresion expression={toLexExpression(dialog.expression)} alt={dialog.altText} />
          <div>
            <p>{dialog.message}</p>
            {dialog.options.map((option) => {
              const target = option.targetNodePublicId
              const entry = option.glossaryEntryPublicId
              if (target) return (
                <button key={option.order} type="button" className="text-action" onClick={() => choose(target)}>{option.label}</button>
              )
              if (coursePublicId && entry) return (
                <a key={option.order} href={`#/curso/${coursePublicId}/glosario/${entry}`}>{option.label}</a>
              )
              return null
            })}
            {selection.node && <button type="button" className="text-action" onClick={() => choose('')}>Volver al inicio de la guía</button>}
          </div>
        </aside>}
      </div>}
    </details>
  )
}
