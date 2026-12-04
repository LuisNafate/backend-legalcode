import { Glifo, scale } from '../glifos'
import { LexAnimado } from '../LexAnimado'

/**
 * Collage del hero: formas geométricas con los colores del manual alrededor de Lex.
 * Lex va completo sobre su tarjeta blanca (manual, p. 13); las formas son decorativas.
 */
export function Collage() {
  return (
    <div className="collage">
      <span className="collage__forma collage__media-luna" aria-hidden="true" />
      <span className="collage__forma collage__sol" aria-hidden="true"><Glifo size={34}>{scale}</Glifo></span>
      <span className="collage__forma collage__pastilla" aria-hidden="true" />
      <div className="collage__lex">
        <LexAnimado className="landing__lex" alt="Lex, el velociraptor guía de LegalCode, saluda" />
        <span className="collage__burbuja" aria-hidden="true">Art. 15 LFPDPPP</span>
      </div>
      <span className="collage__forma collage__cuarto" aria-hidden="true" />
      <span className="collage__forma collage__estrella" aria-hidden="true" />
      <span className="collage__forma collage__anillo" aria-hidden="true" />
    </div>
  )
}
