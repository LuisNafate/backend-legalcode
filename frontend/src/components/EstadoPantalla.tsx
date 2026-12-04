import type { ReactNode } from 'react'
import { LexExpresion } from './LexExpresion'

interface EstadoPantallaProps {
  tipo: 'carga' | 'error'
  titulo: string
  mensaje?: string
  children?: ReactNode
}

/** Pantalla completa para cargar la app, errores y rutas inexistentes, con Lex (manual, p. 12). */
export function EstadoPantalla({ tipo, titulo, mensaje, children }: EstadoPantallaProps) {
  return (
    <main className={`estado-pantalla estado-pantalla--${tipo}`} role={tipo === 'carga' ? 'status' : undefined}>
      <div className="estado-pantalla__lex" aria-hidden="true">
        <LexExpresion expression={tipo === 'carga' ? 'THINKING' : 'WARNING'} />
      </div>
      <h1>{titulo}</h1>
      {mensaje && <p>{mensaje}</p>}
      {tipo === 'carga' && <span className="estado-pantalla__barra" aria-hidden="true" />}
      {children && <div className="estado-pantalla__acciones">{children}</div>}
    </main>
  )
}
