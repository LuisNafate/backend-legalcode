import { useEffect, useState } from 'react'
import { usePreferencias } from './preferencias'

const disponible = () => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

/** Lee un texto con la voz del navegador en español. No envía nada a servicios externos. */
export function leer(texto: string, alTerminar?: () => void) {
  if (!disponible()) return
  const voz = window.speechSynthesis
  voz.cancel()
  const enunciado = new SpeechSynthesisUtterance(texto)
  enunciado.lang = 'es-MX'
  enunciado.voice = voz.getVoices().find((v) => v.lang === 'es-MX') ?? voz.getVoices().find((v) => v.lang.startsWith('es')) ?? null
  if (alTerminar) enunciado.onend = enunciado.onerror = alTerminar
  voz.speak(enunciado)
}

interface BarraVozProps {
  enunciado: string
  opciones: string[]
}

/**
 * Botones para escuchar la pregunta completa o cada opción por separado. Solo aparecen si la
 * persona los activó en el panel de accesibilidad y el navegador tiene síntesis de voz. Van fuera
 * del grupo de opciones para no alterar su nombre accesible.
 */
export function BarraVoz({ enunciado, opciones }: BarraVozProps) {
  const { voz } = usePreferencias()
  const [leyendo, setLeyendo] = useState<number | null>(null)
  useEffect(() => () => { if (disponible()) window.speechSynthesis.cancel() }, [])
  if (!voz || !disponible()) return null

  const letra = (i: number) => String.fromCharCode(65 + i)
  const completo = `${enunciado} ${opciones.map((opcion, i) => `Opción ${letra(i)}: ${opcion}.`).join(' ')}`
  const alternar = (indice: number, texto: string) => {
    if (leyendo === indice) {
      window.speechSynthesis.cancel()
      setLeyendo(null)
      return
    }
    setLeyendo(indice)
    leer(texto, () => setLeyendo(null))
  }

  return (
    <div className="barra-voz" role="group" aria-label="Escuchar en voz alta">
      <button type="button" className="barra-voz__boton" aria-pressed={leyendo === -1} onClick={() => alternar(-1, completo)}>
        {leyendo === -1 ? 'Detener' : 'Escuchar pregunta y opciones'}
      </button>
      {opciones.map((opcion, i) => (
        <button key={opcion} type="button" className="barra-voz__boton" aria-pressed={leyendo === i}
          aria-label={leyendo === i ? `Detener opción ${letra(i)}` : `Escuchar opción ${letra(i)}`}
          onClick={() => alternar(i, `Opción ${letra(i)}: ${opcion}`)}>
          {leyendo === i ? 'Detener' : `Opción ${letra(i)}`}
        </button>
      ))}
    </div>
  )
}
