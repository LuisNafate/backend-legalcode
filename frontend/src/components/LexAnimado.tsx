import { useId } from 'react'
import { figureAttributes, type LexFigureProps } from './lexFigura'
import './LexAnimado.css'

// Capas recortadas de /brand/lex-transparent.png (1149 × 1368) sin redibujar a Lex.
// En el dibujo el cuerpo no toca los pies: los pies quedan fijos y el cuerpo flota sobre ellos;
// el portapapeles y la mano siguen al cuerpo con un leve retraso, y la mano además saluda.
// Bajo el portapapeles, la capa del cuerpo lleva un relleno con los colores vecinos.
// Los párpados se recortan con una máscara hecha de los pixeles del ojo (blanco y pupila).
const WIDTH = 1149
const HEIGHT = 1368

const eyes = [
  {
    id: 'izq',
    lid: 'M339 205 L339 312 L358 340 L377 360 L396 373 L415 378 L434 375 L453 365 L472 347 L491 322 L491 205Z',
    edge: 'M339 312 L358 340 L377 360 L396 373 L415 378 L434 375 L453 365 L472 347 L491 322',
    crease: 'M377 338 L396 351 L415 356 L434 353 L453 343',
  },
  {
    id: 'der',
    lid: 'M627 205 L627 321 L646 347 L665 365 L684 375 L703 378 L722 373 L741 361 L760 340 L779 313 L779 205Z',
    edge: 'M627 321 L646 347 L665 365 L684 375 L703 378 L722 373 L741 361 L760 340 L779 313',
    crease: 'M665 343 L684 353 L703 356 L722 351 L741 339',
  },
]

export function LexAnimado({ className = '', alt, align }: LexFigureProps) {
  const maskId = `lex-ojos-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg
      {...figureAttributes({ alt, align })}
      className={`lex-figura lex-animado ${className}`.trim()}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width="440"
      height="524"
      data-testid="lex-animado"
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={WIDTH} height={HEIGHT}>
          <image href="/brand/lex/lex-ojos-mascara.png" width={WIDTH} height={HEIGHT} />
        </mask>
      </defs>
      <image href="/brand/lex/lex-pies.webp" width={WIDTH} height={HEIGHT} />
      <g className="lex-animado__flota">
        <g className="lex-animado__balanceo">
          <g className="lex-animado__respira">
            <image href="/brand/lex/lex-cuerpo.webp" width={WIDTH} height={HEIGHT} />
            <g mask={`url(#${maskId})`}>
              {eyes.map((eye) => (
                <g key={eye.id} className="lex-animado__parpado">
                  <path d={eye.lid} fill="#61ab37" />
                  <path d={eye.crease} fill="none" stroke="#2f6420" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
                  <path d={eye.edge} fill="none" stroke="#397829" strokeWidth="8" strokeLinejoin="round" />
                </g>
              ))}
            </g>
          </g>
          <g className="lex-animado__portapapeles-flota">
            <image className="lex-animado__portapapeles" href="/brand/lex/lex-portapapeles.webp" width={WIDTH} height={HEIGHT} />
          </g>
          <g className="lex-animado__mano-flota">
            <image className="lex-animado__mano" href="/brand/lex/lex-mano.webp" width={WIDTH} height={HEIGHT} />
          </g>
        </g>
      </g>
    </svg>
  )
}
