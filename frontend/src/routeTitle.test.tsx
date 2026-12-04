// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { routeTitle, useRouteAnnouncement } from './routeTitle'

afterEach(cleanup)

it('da un título distinto a cada vista e ignora la consulta del hash', () => {
  expect(routeTitle('portada')).toBe('Ética y ley para quien escribe software · LegalCode')
  expect(routeTitle('acceso?google=error')).toBe('Iniciar sesión · LegalCode')
  expect(routeTitle('curso/abc')).toBe('Ruta del curso · LegalCode')
  expect(routeTitle('curso/abc/nivel/xyz')).toBe('Ejercicio · LegalCode')
  expect(routeTitle('curso/abc/constancia')).toBe('Constancia · LegalCode')
  expect(routeTitle('desconocida')).toBe('LegalCode')
})

function Vista({ ruta }: { ruta: string }) {
  useRouteAnnouncement(ruta)
  return <main><h1>{ruta}</h1></main>
}

it('al cambiar de vista actualiza el título y lleva el foco al encabezado, salvo en la carga inicial', async () => {
  const { rerender } = render(<Vista ruta="portada" />)
  expect(document.title).toBe('Ética y ley para quien escribe software · LegalCode')
  expect(document.activeElement?.tagName).toBe('BODY')

  rerender(<Vista ruta="registro" />)
  expect(document.title).toBe('Crear cuenta · LegalCode')
  await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'))
  expect(document.activeElement?.textContent).toBe('registro')
})
