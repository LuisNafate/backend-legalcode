import { Brand } from '../components/Brand'

// Lo que guarda LegalCode en el navegador. Si el backend agrega cookies, se listan aquí.
const elementos = [
  { nombre: 'sessionid', tipo: 'Cookie necesaria', para: 'Mantener tu sesión iniciada. Solo la lee el servidor (HttpOnly).', dura: 'Hasta cerrar sesión o dos semanas sin actividad' },
  { nombre: 'csrftoken', tipo: 'Cookie necesaria', para: 'Proteger los formularios contra envíos falsificados.', dura: 'Un año' },
  { nombre: 'legalcode:accesibilidad', tipo: 'Almacenamiento local', para: 'Recordar tus preferencias de tema, tamaño de texto y accesibilidad.', dura: 'Hasta que las restablezcas o borres los datos del sitio' },
  { nombre: 'legalcode:aviso-cookies', tipo: 'Almacenamiento local', para: 'Recordar que ya viste este aviso.', dura: 'Hasta que borres los datos del sitio' },
]

export function CookiesPage() {
  return (
    <div className="pagina-legal">
      <header className="pagina-legal__cabeza"><Brand /></header>
      <main className="pagina-legal__contenido">
        <h1>Cookies y almacenamiento</h1>
        <p>LegalCode solo usa lo necesario para que la plataforma funcione. No usamos cookies de publicidad, de análisis ni de terceros, así que no hace falta que las aceptes.</p>
        <div className="pagina-legal__tabla">
          <table>
            <caption className="sr-only">Cookies y datos que guarda LegalCode en tu navegador</caption>
            <thead><tr><th scope="col">Nombre</th><th scope="col">Tipo</th><th scope="col">Para qué sirve</th><th scope="col">Duración</th></tr></thead>
            <tbody>
              {elementos.map((item) => (
                <tr key={item.nombre}><th scope="row"><code>{item.nombre}</code></th><td>{item.tipo}</td><td>{item.para}</td><td>{item.dura}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>Puedes borrarlas desde la configuración de tu navegador; si borras <code>sessionid</code> tendrás que volver a iniciar sesión.</p>
        <ul className="pagina-legal__enlaces">
          <li><a href="#/aviso-de-privacidad">Aviso de privacidad</a></li>
          <li><a href="#/terminos">Términos de uso</a></li>
          <li><a href="#/">Volver a la portada</a></li>
        </ul>
      </main>
    </div>
  )
}
