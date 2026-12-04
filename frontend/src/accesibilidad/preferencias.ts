import { useSyncExternalStore } from 'react'

export type Tema = 'claro' | 'oscuro' | 'sistema'
export type TamanoTexto = 100 | 125 | 150 | 200

export interface Preferencias {
  tema: Tema
  texto: TamanoTexto
  espaciado: boolean
  movimiento: boolean
  daltonismo: boolean
  contraste: boolean
  enlaces: boolean
  voz: boolean
}

export const CLAVE = 'legalcode:accesibilidad'
export const predeterminadas: Preferencias = {
  tema: 'claro', texto: 100, espaciado: false, movimiento: false, daltonismo: false, contraste: false, enlaces: false, voz: false,
}

const temas: Tema[] = ['claro', 'oscuro', 'sistema']
const tamanos: TamanoTexto[] = [100, 125, 150, 200]

/** Lee lo guardado y descarta valores que no reconoce: localStorage lo puede editar cualquiera. */
export function leerPreferencias(): Preferencias {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Partial<Preferencias>
    const bool = (clave: keyof Preferencias) => typeof guardado[clave] === 'boolean' ? guardado[clave] as boolean : predeterminadas[clave] as boolean
    return {
      tema: temas.includes(guardado.tema as Tema) ? guardado.tema as Tema : predeterminadas.tema,
      texto: tamanos.includes(guardado.texto as TamanoTexto) ? guardado.texto as TamanoTexto : predeterminadas.texto,
      espaciado: bool('espaciado'),
      movimiento: bool('movimiento'),
      daltonismo: bool('daltonismo'),
      contraste: bool('contraste'),
      enlaces: bool('enlaces'),
      voz: bool('voz'),
    }
  } catch {
    return predeterminadas
  }
}

const sistemaOscuro = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true

/** Refleja las preferencias como atributos de <html>; el CSS hace el resto. */
export function aplicarPreferencias(preferencias: Preferencias, raiz: HTMLElement = document.documentElement) {
  const oscuro = preferencias.tema === 'oscuro' || (preferencias.tema === 'sistema' && sistemaOscuro())
  raiz.dataset.tema = oscuro ? 'oscuro' : 'claro'
  raiz.dataset.texto = String(preferencias.texto)
  const banderas: [keyof Preferencias, string, string][] = [
    ['espaciado', 'espaciado', 'amplio'],
    ['movimiento', 'movimiento', 'reducido'],
    ['daltonismo', 'daltonismo', 'formas'],
    ['contraste', 'contraste', 'alto'],
    ['enlaces', 'enlaces', 'subrayados'],
  ]
  for (const [clave, atributo, valor] of banderas) {
    if (preferencias[clave]) raiz.dataset[atributo] = valor
    else delete raiz.dataset[atributo]
  }
}

let actuales: Preferencias | null = null
const oyentes = new Set<() => void>()

function obtener() {
  actuales ??= leerPreferencias()
  return actuales
}

export function guardarPreferencias(cambios: Partial<Preferencias>) {
  actuales = { ...obtener(), ...cambios }
  try { localStorage.setItem(CLAVE, JSON.stringify(actuales)) } catch { /* sin almacenamiento: vale para esta visita */ }
  aplicarPreferencias(actuales)
  oyentes.forEach((oyente) => oyente())
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente)
  return () => { oyentes.delete(oyente) }
}

export function usePreferencias() {
  return useSyncExternalStore(suscribir, obtener, () => predeterminadas)
}

/** Aplica lo guardado al arrancar y sigue al sistema si el tema es «sistema». */
export function iniciarPreferencias() {
  aplicarPreferencias(obtener())
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => aplicarPreferencias(obtener()))
}

/** Solo para pruebas: olvida el estado en memoria. */
export function reiniciarPreferenciasParaPruebas() {
  actuales = null
}
