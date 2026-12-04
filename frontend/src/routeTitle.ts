import { useEffect, useRef } from 'react'

const titles: Record<string, string> = {
  portada: 'Ética y ley para quien escribe software',
  acceso: 'Iniciar sesión',
  registro: 'Crear cuenta',
  'registro-google': 'Crear cuenta con Google',
  recuperar: 'Recuperar contraseña',
  restablecer: 'Nueva contraseña',
  verificar: 'Verificar correo',
  inicio: 'Inicio',
  cursos: 'Cursos',
  auditor: 'Auditor normativo',
  privacidad: 'Privacidad',
  perfil: 'Perfil',
  contenido: 'Contenido',
  administracion: 'Administración',
  cookies: 'Cookies y almacenamiento',
  terminos: 'Términos de uso',
  'aviso-de-privacidad': 'Aviso de privacidad',
}

const courseTitles: Record<string, string> = {
  glosario: 'Glosario',
  nivel: 'Ejercicio',
  resultado: 'Resultado',
  constancia: 'Constancia',
}

/** Título de la pestaña para una ruta del hash, sin la consulta. */
export function routeTitle(route: string): string {
  const [path] = route.split('?')
  const [first, , section] = path.split('/').filter(Boolean)
  const name = first === 'curso' ? courseTitles[section ?? ''] ?? 'Ruta del curso' : titles[first ?? 'portada']
  return name ? `${name} · LegalCode` : 'LegalCode'
}

/**
 * Al cambiar de vista actualiza el título y lleva el foco al h1, para que el lector de pantalla
 * anuncie la nueva pantalla (WCAG 2.4.2 y 2.4.3). En la carga inicial no mueve el foco.
 */
export function useRouteAnnouncement(route: string) {
  const first = useRef(true)
  useEffect(() => {
    document.title = routeTitle(route)
    if (first.current) {
      first.current = false
      return
    }
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('main h1, h1')
      if (!heading) return
      heading.setAttribute('tabindex', '-1')
      heading.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [route])
}
