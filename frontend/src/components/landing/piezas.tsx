import { useEffect, useState, type ReactNode } from 'react'
import { usePreferencias } from '../../accesibilidad/preferencias'
import { circleCheck, circleX, Glifo, triangleAlert } from '../glifos'
import type { EstadoDictamen, LeyCodigo } from './contenido'

/** Abreviatura de la ley con su punto de color (manual, p. 18): nunca solo color. */
export function LeyChip({ ley }: { ley: LeyCodigo }) {
  return <span className={`ley-chip ley-chip--${ley.toLowerCase()}`}><i aria-hidden="true" />{ley}</span>
}

const estados: Record<EstadoDictamen, { etiqueta: string; glifo: ReactNode; clase: string }> = {
  COMPLIANT: { etiqueta: 'Conforme', glifo: circleCheck, clase: 'conforme' },
  WARNING: { etiqueta: 'Advertencia', glifo: triangleAlert, clase: 'advertencia' },
  NON_COMPLIANT: { etiqueta: 'Incumplimiento', glifo: circleX, clase: 'incumplimiento' },
}

/** Estado del auditor (manual, p. 17): ícono y etiqueta, siempre. */
export function EstadoPill({ estado }: { estado: EstadoDictamen }) {
  const { etiqueta, glifo, clase } = estados[estado]
  return <span className={`estado-pill estado-pill--${clase}`}><Glifo size={16}>{glifo}</Glifo>{etiqueta}</span>
}

const consulta = () => typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

/** Respeta prefers-reduced-motion y la preferencia del panel, y reacciona si cambian con la página abierta. */
export function useMovimientoReducido() {
  const { movimiento } = usePreferencias()
  const [reducido, setReducido] = useState(() => consulta()?.matches ?? false)
  useEffect(() => {
    const query = consulta()
    if (!query) return
    const cambiar = () => setReducido(query.matches)
    query.addEventListener('change', cambiar)
    return () => query.removeEventListener('change', cambiar)
  }, [])
  return reducido || movimiento
}
