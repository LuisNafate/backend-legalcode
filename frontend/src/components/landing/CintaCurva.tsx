import { useEffect, useId, useRef, useState } from 'react'
import { useMovimientoReducido } from './piezas'

// Curva del prompt aplanada para un divisor horizontal (viewBox 1600×300).
const CURVA = 'M-900 170 C-300 50 100 250 700 150 S1400 40 2100 140 S2900 230 3500 90'
const MENSAJE = 'ÉTICA Y LEY EN TU CÓDIGO.'
const HUECO = '      ' // seis espacios: lugar del sello entre repeticiones
const FRASE = MENSAJE + HUECO
const REPETICIONES = 14
const BASE = .9
const UNIDADES_POR_SEGUNDO = 60 // mitad de 120: el texto mide la mitad y conserva el ritmo visual

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const modulo = (n: number, m: number) => ((n % m) + m) % m

/**
 * Cinta que recorre una curva SVG. El texto va en un textPath y los sellos se colocan midiendo la
 * curva (posición y tangente). La velocidad sigue al scroll: bajar acelera, subir puede invertirla,
 * y sin scroll vuelve a la base. Se detiene fuera de pantalla, con la pestaña oculta o con un
 * diálogo abierto; tiene pausa y reinicio, y queda fija con movimiento reducido.
 */
export function CintaCurva() {
  const id = `curva-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const camino = useRef<SVGPathElement>(null)
  const texto = useRef<SVGTextPathElement>(null)
  const medidor = useRef<SVGTextElement>(null)
  const sellos = useRef<(SVGGElement | null)[]>([])
  const estado = useRef({ offset: 0, velocidad: BASE, pausada: false })
  const [pausada, setPausada] = useState(false)
  const reducido = useMovimientoReducido()

  useEffect(() => {
    const path = camino.current
    const textPath = texto.current
    const medida = medidor.current
    if (!path || !textPath || !medida || typeof path.getTotalLength !== 'function' || typeof medida.getSubStringLength !== 'function') return
    let periodo = 0
    let ranura = 0
    let total = 0
    let cuadro = 0
    let visible = true
    let anterior = 0
    let ultimoScroll = window.scrollY
    const s = estado.current

    const colocar = () => {
      const inicio = -periodo - modulo(s.offset, periodo)
      textPath.setAttribute('startOffset', String(inicio))
      sellos.current.forEach((sello, i) => {
        if (!sello) return
        const en = inicio + i * periodo + ranura
        if (en < 0 || en > total) { sello.style.display = 'none'; return }
        const punto = path.getPointAtLength(en)
        const atras = path.getPointAtLength(Math.max(0, en - 8))
        const adelante = path.getPointAtLength(Math.min(total, en + 8))
        const angulo = Math.atan2(adelante.y - atras.y, adelante.x - atras.x) * 180 / Math.PI
        sello.style.display = ''
        sello.setAttribute('transform', `translate(${punto.x} ${punto.y}) rotate(${angulo})`)
      })
    }

    const paso = (ahora: number) => {
      cuadro = 0
      const dt = Math.min(.1, anterior ? (ahora - anterior) / 1000 : 0)
      anterior = ahora
      const delta = window.scrollY - ultimoScroll
      ultimoScroll = window.scrollY
      if (!s.pausada && !document.querySelector('dialog[open]')) {
        const deseada = clamp(BASE + .5 * delta, -4, 5)
        const factor = Math.abs(deseada - BASE) > Math.abs(s.velocidad - BASE) ? .12 : .03
        s.velocidad += (deseada - s.velocidad) * (1 - (1 - factor) ** (dt * 60))
        s.offset += UNIDADES_POR_SEGUNDO * s.velocidad * dt
        colocar()
      }
      programar()
    }
    const programar = () => {
      if (!cuadro && visible && !document.hidden) cuadro = requestAnimationFrame(paso)
    }
    const detener = () => { cancelAnimationFrame(cuadro); cuadro = 0; anterior = 0 }

    const medir = () => {
      periodo = medida.getSubStringLength(0, FRASE.length)
      const prefijo = medida.getSubStringLength(0, MENSAJE.length)
      ranura = prefijo + (periodo - prefijo) / 2
      total = path.getTotalLength()
      colocar()
    }

    let activo = true
    document.fonts?.ready.then(() => {
      if (!activo) return
      medir()
      if (!reducido) programar()
    })
    if (reducido) return () => { activo = false }

    const observador = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entrada]) => {
      visible = entrada.isIntersecting
      if (visible) { ultimoScroll = window.scrollY; programar() } else detener()
    })
    observador?.observe(path.ownerSVGElement as SVGSVGElement)
    const alCambiarVisibilidad = () => { if (document.hidden) detener(); else programar() }
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    window.addEventListener('resize', medir, { passive: true })
    return () => {
      activo = false
      detener()
      observador?.disconnect()
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      window.removeEventListener('resize', medir)
    }
  }, [reducido])

  const alternar = () => {
    estado.current.pausada = !estado.current.pausada
    setPausada(estado.current.pausada)
  }
  const reiniciar = () => {
    estado.current.offset = 0
    estado.current.velocidad = BASE
    estado.current.pausada = false
    setPausada(false)
  }

  return (
    <section className="cinta-curva" aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} className="sr-only">{MENSAJE}</h2>
      <svg className="cinta-curva__svg" viewBox="0 0 1600 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <path ref={camino} id={id} d={CURVA} className="cinta-curva__banda" />
        <text ref={medidor} className="cinta-curva__texto cinta-curva__medidor">{FRASE}</text>
        <text className="cinta-curva__texto" dy="15">
          <textPath ref={texto} href={`#${id}`}>{FRASE.repeat(REPETICIONES)}</textPath>
        </text>
        {Array.from({ length: REPETICIONES }, (_, i) => (
          <g key={i} ref={(nodo) => { sellos.current[i] = nodo }} className="cinta-curva__sello" style={{ display: 'none' }}>
            <circle r="22" />
            <g transform="translate(-9 -9) scale(.75)">
              <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
              <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
              <path d="M7 21h10" /><path d="M12 3v18" /><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
            </g>
          </g>
        ))}
      </svg>
      {!reducido && (
        <div className="cinta-curva__controles">
          <button type="button" className="text-action" onClick={alternar}>{pausada ? 'Reanudar cinta' : 'Pausar cinta'}</button>
          <button type="button" className="text-action" onClick={reiniciar}>Reiniciar</button>
        </div>
      )}
    </section>
  )
}
