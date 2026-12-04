import { useEffect, useState } from 'react'
import { Brand } from '../components/Brand'
import { EstadoPantalla } from '../components/EstadoPantalla'
import type { RegistrationAdapter, RegistrationConfig } from '../domain/auth'

type Documento = RegistrationConfig['terms']
const fecha = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'America/Mexico_City' })

/**
 * Términos de uso o Aviso de privacidad dentro del sitio. La versión vigente la decide el backend
 * (las mismas opciones del registro); el PDF se muestra incrustado y siempre hay enlace para abrirlo,
 * porque algunos navegadores móviles no muestran PDF dentro de la página.
 */
export function LegalDocumentPage({ adapter, kind }: { adapter: RegistrationAdapter; kind: 'terms' | 'privacyNotice' }) {
  const [documento, setDocumento] = useState<Documento | null>(null)
  const [error, setError] = useState(false)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let activo = true
    setError(false)
    adapter.getRegistrationConfig()
      .then((config) => { if (activo) setDocumento(config[kind]) })
      .catch(() => { if (activo) setError(true) })
    return () => { activo = false }
  }, [adapter, kind, intento])

  if (error) {
    return (
      <EstadoPantalla tipo="error" titulo="No pudimos cargar el documento" mensaje="Revisa tu conexión e intenta de nuevo.">
        <button className="primary-action" type="button" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
        <a className="secondary-action" href="#/">Ir a la portada</a>
      </EstadoPantalla>
    )
  }
  if (!documento) return <EstadoPantalla tipo="carga" titulo="Cargando el documento…" />

  return (
    <div className="pagina-legal">
      <header className="pagina-legal__cabeza"><Brand /></header>
      <main className="pagina-legal__contenido">
        <h1>{documento.title}</h1>
        <p className="pagina-legal__meta">Versión {documento.version} · Vigente desde el {fecha.format(new Date(documento.effectiveFrom))}</p>
        <p className="pagina-legal__acciones">
          <a className="primary-action button-link" href={documento.url} target="_blank" rel="noopener noreferrer">Abrir el PDF en otra pestaña</a>
          <a className="secondary-action" href={documento.url} download>Descargar</a>
        </p>
        {/* Solo se incrusta un PDF; otra dirección se abre con los enlaces de arriba. */}
        {/\.pdf$/i.test(documento.url) && <iframe className="pagina-legal__visor" src={documento.url} title={`${documento.title}, versión ${documento.version}`} />}
        <ul className="pagina-legal__enlaces">
          <li><a href={kind === 'terms' ? '#/aviso-de-privacidad' : '#/terminos'}>{kind === 'terms' ? 'Aviso de privacidad' : 'Términos de uso'}</a></li>
          <li><a href="#/cookies">Cookies</a></li>
          <li><a href="#/">Volver a la portada</a></li>
        </ul>
      </main>
    </div>
  )
}
