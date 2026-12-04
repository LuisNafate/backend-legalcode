import { useEffect, useState } from 'react'
import { createHttpAuthAdapter } from './adapters/httpAuthAdapter'
import { createHttpLearningAdapter, SESSION_EXPIRED_EVENT } from './adapters/httpLearningAdapter'
import { createMockAuthAdapter } from './adapters/mockAuthAdapter'
import { createMockLearningAdapter } from './adapters/mockLearningAdapter'
import type { AuthSession } from './domain/auth'
import { AdminAccountsPage } from './pages/AdminAccountsPage'
import { AdminContentPage } from './pages/AdminContentPage'
import { CertificatePage } from './pages/CertificatePage'
import { AuditPage } from './pages/AuditPage'
import { CourseCatalogPage } from './pages/CourseCatalogPage'
import { CoursePathPage } from './pages/CoursePathPage'
import { ExercisePage } from './pages/ExercisePage'
import { GlossaryPage } from './pages/GlossaryPage'
import { HomePage } from './pages/HomePage'
import { LandingPage } from './pages/LandingPage'
import { PasswordRecoveryPage } from './pages/PasswordRecoveryPage'
import { LoginPage } from './pages/LoginPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { ProfilePage } from './pages/ProfilePage'
import { RegisterPage } from './pages/RegisterPage'
import { ResultPage } from './pages/ResultPage'
import { VerifyEmailPage } from './pages/VerifyEmailPage'
import { CookiesPage } from './pages/CookiesPage'
import { LegalDocumentPage } from './pages/LegalDocumentPage'
import { EstadoPantalla } from './components/EstadoPantalla'
import { useRouteAnnouncement } from './routeTitle'

const useHttpIdentity = import.meta.env.VITE_LEGALCODE_IDENTITY === 'http'
const httpAuth = createHttpAuthAdapter()
const authAdapter = useHttpIdentity ? httpAuth : createMockAuthAdapter()
const learningAdapter = useHttpIdentity ? createHttpLearningAdapter() : createMockLearningAdapter()

function GoogleRegistration({ onAuthenticated }: { onAuthenticated: (session: AuthSession) => void }) {
  const [profile, setProfile] = useState<{ email: string; fullName: string } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    httpAuth.getGoogleRegistration()
      .then((result) => { if (active) setProfile(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [])
  if (failed) return <EstadoPantalla tipo="error" titulo="El acceso de Google venció"><a className="primary-action button-link" href="#/acceso">Volver a acceso</a></EstadoPantalla>
  if (!profile) return <EstadoPantalla tipo="carga" titulo="Comprobando cuenta de Google…" />
  return <RegisterPage adapter={httpAuth} google={{
    ...profile, register: async (input, key) => onAuthenticated(await httpAuth.registerGoogle(input, key)),
  }} />
}

// Rutas que requieren sesión: sin ella llevan a iniciar sesión; cualquier otra desconocida es un 404.
const privateRoutes = new Set(['inicio', 'cursos', 'curso', 'auditor', 'privacidad', 'perfil', 'contenido', 'administracion'])
const publicRoutes = new Set(['acceso', 'registro', 'registro-google', 'recuperar', 'restablecer', 'verificar'])

function NotFound() {
  return (
    <EstadoPantalla tipo="error" titulo="No encontramos esta página" mensaje="Puede que el enlace esté incompleto o que la página ya no exista.">
      <a className="primary-action button-link" href="#/inicio">Ir al inicio</a>
      <a className="secondary-action" href="#/">Ir a la portada</a>
    </EstadoPantalla>
  )
}

function routeFromHash() {
  return window.location.hash.replace('#/', '') || 'portada'
}

export default function App() {
  const [route, setRoute] = useState(routeFromHash)
  const [session, setSession] = useState<AuthSession | null>(null)
  const [booting, setBooting] = useState(true)
  const [sessionError, setSessionError] = useState('')
  useRouteAnnouncement(route)

  useEffect(() => {
    const handleHashChange = () => setRoute(routeFromHash())
    window.addEventListener('hashchange', handleHashChange)
    let active = true
    authAdapter.getSession()
      .then((current) => { if (active) setSession(current) })
      .catch(() => { if (active) setSessionError('No pudimos consultar tu sesión. Vuelve a cargar la página.') })
      .finally(() => { if (active) setBooting(false) })
    // El adaptador de aprendizaje avisa cuando el servidor responde 401 o 403.
    const handleExpired = () => { setSession(null); window.location.hash = '/acceso' }
    window.addEventListener(SESSION_EXPIRED_EVENT, handleExpired)
    return () => {
      active = false
      window.removeEventListener('hashchange', handleHashChange)
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleExpired)
    }
  }, [])

  const authenticated = (nextSession: AuthSession) => {
    setSession(nextSession)
    window.location.hash = '/inicio'
  }

  const endSession = () => {
    setSession(null)
    window.location.hash = '/acceso'
  }

  // Si el servidor ya olvidó la sesión, el cierre falla; aun así se sale en pantalla.
  const logout = async () => {
    try { await authAdapter.logout() } catch { /* la sesión ya no existe en el servidor */ }
    endSession()
  }

  if (route === 'portada') return <LandingPage />
  if (route === 'cookies') return <CookiesPage />
  if (route === 'terminos') return <LegalDocumentPage key="terms" adapter={authAdapter} kind="terms" />
  if (route === 'aviso-de-privacidad') return <LegalDocumentPage key="privacy" adapter={authAdapter} kind="privacyNotice" />
  const [identityPath, search] = route.split('?')
  const segments = route.split('/').filter(Boolean)
  // Una ruta inexistente es 404 con o sin sesión: no hace falta esperar a consultarla.
  if (!privateRoutes.has(segments[0] ?? '') && !publicRoutes.has(identityPath)) return <NotFound />
  if (booting) return <EstadoPantalla tipo="carga" titulo="Preparando LegalCode…" />
  if (identityPath === 'recuperar' || identityPath === 'restablecer') {
    return <PasswordRecoveryPage key={route} confirm={identityPath === 'restablecer'} query={new URLSearchParams(search)} />
  }
  if (identityPath === 'verificar') {
    const token = new URLSearchParams(search).get('token') ?? ''
    return <VerifyEmailPage key={token} token={token} />
  }
  if (sessionError) {
    return (
      <EstadoPantalla tipo="error" titulo="No pudimos consultar tu sesión" mensaje="Revisa tu conexión y vuelve a cargar la página.">
        <button className="primary-action" type="button" onClick={() => window.location.reload()}>Volver a cargar</button>
      </EstadoPantalla>
    )
  }
  if (session) {
    if (useHttpIdentity && route === 'contenido' && session.user.role === 'ADMIN') {
      return <AdminContentPage session={session} onLogout={logout} />
    }
    if (useHttpIdentity && route === 'administracion' && session.user.role === 'ADMIN') {
      return <AdminAccountsPage session={session} onLogout={logout} />
    }
    if (useHttpIdentity && route === 'auditor') return <AuditPage session={session} onLogout={logout} />
    if (useHttpIdentity && route === 'privacidad') return <PrivacyPage session={session} onLogout={logout} />
    if (useHttpIdentity && route === 'perfil') return <ProfilePage session={session} onLogout={logout} />
    if (route === 'inicio') return <HomePage session={session} adapter={learningAdapter} onLogout={logout} />
    if (route === 'cursos') return <CourseCatalogPage session={session} adapter={learningAdapter} onLogout={logout} simulated={!useHttpIdentity} />
    if (segments[0] === 'curso' && segments[1]) {
      const coursePublicId = segments[1]
      if (segments[2] === 'glosario') return <GlossaryPage session={session} adapter={learningAdapter} coursePublicId={coursePublicId} onLogout={logout} />
      if (segments[2] === 'nivel' && segments[3]) return <ExercisePage key={`${coursePublicId}/${segments[3]}`} adapter={learningAdapter} coursePublicId={coursePublicId} nodePublicId={segments[3]} />
      if (segments[2] === 'resultado' && segments[3]) return <ResultPage key={`${coursePublicId}/${segments[3]}`} session={session} adapter={learningAdapter} coursePublicId={coursePublicId} nodePublicId={segments[3]} onLogout={logout} />
      if (segments[2] === 'constancia') return <CertificatePage key={`${coursePublicId}/${segments[3] ?? ''}`} session={session} adapter={learningAdapter} coursePublicId={coursePublicId} versionId={segments[3]} />
      return <CoursePathPage session={session} adapter={learningAdapter} coursePublicId={coursePublicId} onLogout={logout} />
    }
    return <HomePage session={session} adapter={learningAdapter} onLogout={logout} />
  }
  if (useHttpIdentity && identityPath === 'registro-google') return <GoogleRegistration onAuthenticated={authenticated} />
  if (identityPath === 'acceso') {
    const reason = new URLSearchParams(search).get('google')
    const googleError = {
      unavailable: 'El acceso con Google aún no está configurado.',
      error: 'No pudimos verificar el acceso con Google.',
      contact: 'Usa Gmail o Google Workspace para continuar con Google, o crea una cuenta con correo y contraseña.',
    }[reason ?? '']
    return <LoginPage adapter={authAdapter} onAuthenticated={authenticated} googleError={googleError} />
  }
  if (route === 'registro') return <RegisterPage adapter={authAdapter} />
  return <LoginPage adapter={authAdapter} onAuthenticated={authenticated} />
}
