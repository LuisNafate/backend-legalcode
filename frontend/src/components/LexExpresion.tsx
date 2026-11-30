import { useId, type CSSProperties } from 'react'
import { LexAnimado } from './LexAnimado'
import { lexVariants, type LexLayer, type LexVariant } from './lexExpresiones'
import { figureAttributes, type LexFigureProps } from './lexFigura'
import './LexExpresion.css'

/** Códigos de lex_expression: las cinco expresiones del Manual de Identidad. */
export type LexExpression = 'GREETING' | LexVariant

const known = new Set<string>(['GREETING', ...Object.keys(lexVariants)])

/** Convierte el código que envía el backend; uno desconocido cae en Saludo. */
export function toLexExpression(code: string | null | undefined): LexExpression {
  return code && known.has(code) ? code as LexExpression : 'GREETING'
}

const origin = ([x, y]: [number, number]): CSSProperties => ({ transformOrigin: `${x}px ${y}px` })

/**
 * Lex animado en la expresión que corresponde a la pantalla. Saludo usa el dibujo principal;
 * Pensando, Conforme, Advertencia e Inactivo usan las imágenes del manual separadas en capas:
 * los pies quedan fijos, el cuerpo flota y el accesorio (burbuja, escudo, señal o «zZZ»)
 * y la mano tienen su propio gesto. Con prefers-reduced-motion se ve la imagen tal cual.
 */
export function LexExpresion({ expression, ...figure }: LexFigureProps & { expression: LexExpression }) {
  const maskId = `lex-ojos-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  if (expression === 'GREETING') return <LexAnimado {...figure} />

  const spec = lexVariants[expression]
  const [width, height] = spec.size
  const src = (layer: LexLayer | 'ojos') => `/brand/lex/expresiones/lex-${spec.slug}-${layer}.${layer === 'ojos' ? 'png' : 'webp'}`
  const layer = (name: LexLayer) => spec.layers.includes(name)
    ? <image className={`lex-expresion__${name}`} href={src(name)} width={width} height={height} />
    : null
  const follower = (name: 'accesorio' | 'mano' | 'alerta') => {
    const point = spec.origins[name]
    if (!spec.layers.includes(name) || !point) return null
    return (
      <g className={`lex-expresion__sigue-${name}`} style={origin(point)}>
        <image className={`lex-expresion__${name}`} style={origin(point)} href={src(name)} width={width} height={height} />
      </g>
    )
  }

  return (
    <svg
      {...figureAttributes(figure)}
      className={`lex-figura lex-expresion lex-expresion--${spec.slug} ${figure.className ?? ''}`.trim()}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      data-testid="lex-expresion"
      data-expression={expression}
    >
      {spec.eyes.length > 0 && (
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
            <image href={src('ojos')} width={width} height={height} />
          </mask>
        </defs>
      )}
      {layer('pies')}
      <g className="lex-expresion__flota" style={origin(spec.origins.cuerpo)}>
        <g className="lex-expresion__balanceo" style={origin(spec.origins.cuerpo)}>
          <g className="lex-expresion__respira" style={origin(spec.origins.cuerpo)}>
            {layer('cuerpo')}
            {spec.eyes.length > 0 && (
              <g mask={`url(#${maskId})`}>
                {spec.eyes.map((eye) => (
                  <g key={eye.lid} className="lex-expresion__parpado" style={{ '--lex-parpado': `-${spec.lidRise}px` } as CSSProperties}>
                    <path d={eye.lid} fill={eye.skin} />
                    <path d={eye.crease} fill="none" stroke="#2f5e22" strokeWidth="1.6" strokeLinecap="round" />
                    <path d={eye.edge} fill="none" stroke="#3d6a2b" strokeWidth="1.4" />
                  </g>
                ))}
              </g>
            )}
          </g>
          {follower('accesorio')}
          {follower('mano')}
          {follower('alerta')}
        </g>
      </g>
    </svg>
  )
}
