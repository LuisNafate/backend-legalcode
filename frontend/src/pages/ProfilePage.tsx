import { useEffect, useState } from 'react'
import { LearningShell, LoadingBlock } from '../components/LearningShell'
import type { AuthSession } from '../domain/auth'

export type Profile = {
  levels: { course: string; version: number; publicId: string; title: string; stars: number }[]
  masteries: { course: string; version: number; publicId: string }[]
  achievements: { code: string; name: string; description: string }[]
}

export function ProfilePage({ session, onLogout }: { session: AuthSession; onLogout: () => Promise<void> }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/v1/profile/progress/', { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error()
      return response.json() as Promise<Profile>
    }).then(setProfile).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [])

  return (
    <LearningShell session={session} active="perfil" onLogout={onLogout}>
      <h1>{session.user.fullName}</h1>
      <h2>Mi progreso</h2>
      {error && <p role="alert">No pudimos cargar tu progreso.</p>}
      {!profile && !error && <LoadingBlock label="Cargando progreso…" />}
      {profile && <>
        <h3>Niveles aprobados</h3>
        {profile.levels.length ? <ul>{profile.levels.map((level) => <li key={level.publicId}>
          {level.course} · v{level.version} · {level.title} · {level.stars} de 5 estrellas
        </li>)}</ul> : <p>Aún no hay niveles aprobados.</p>}
        <h3>Maestrías</h3>
        {profile.masteries.length ? <ul>{profile.masteries.map((mastery) => <li key={mastery.publicId}>
          {mastery.course} · v{mastery.version}
        </li>)}</ul> : <p>Aún no hay maestrías.</p>}
        <h3>Logros</h3>
        {profile.achievements.length ? <ul>{profile.achievements.map((achievement) => <li key={achievement.code}>
          <strong>{achievement.name}</strong> · {achievement.description}
        </li>)}</ul> : <p>Aún no hay logros desbloqueados.</p>}
      </>}
    </LearningShell>
  )
}
