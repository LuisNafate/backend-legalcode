// Atributos comunes de las figuras de Lex en SVG: se comportan como la <img> que reemplazan.
export type LexAlign = 'bottom' | 'bottom-right' | 'center'

export interface LexFigureProps {
  className?: string
  /** Texto alternativo. Sin él, la figura es decorativa y se oculta a lectores de pantalla. */
  alt?: string
  /** Equivale al object-position de la imagen anterior. */
  align?: LexAlign
}

const aspect: Record<LexAlign, string> = {
  bottom: 'xMidYMax meet',
  'bottom-right': 'xMaxYMax meet',
  center: 'xMidYMid meet',
}

export function figureAttributes({ alt, align = 'bottom' }: Pick<LexFigureProps, 'alt' | 'align'>) {
  return {
    preserveAspectRatio: aspect[align],
    focusable: 'false' as const,
    ...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true as const }),
  }
}
