// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { LexExpresion, toLexExpression } from './LexExpresion'

afterEach(cleanup)

it('usa el Lex principal animado para el saludo', () => {
  render(<LexExpresion expression="GREETING" alt="Lex, guía de LegalCode" />)
  const svg = screen.getByRole('img', { name: 'Lex, guía de LegalCode' })
  expect(svg.getAttribute('data-testid')).toBe('lex-animado')
})

it.each([
  ['THINKING', 'pensando', ['pies', 'cuerpo', 'accesorio'], 2],
  ['COMPLIANT', 'conforme', ['pies', 'cuerpo', 'accesorio', 'mano'], 2],
  ['WARNING', 'advertencia', ['pies', 'cuerpo', 'accesorio', 'mano', 'alerta'], 2],
  ['IDLE', 'inactivo', ['pies', 'cuerpo', 'accesorio'], 0],
] as const)('arma la expresión %s con sus capas del manual y pies fijos', (expression, slug, layers, eyelids) => {
  render(<LexExpresion expression={expression} alt="Lex" />)
  const svg = screen.getByRole('img', { name: 'Lex' })
  expect(svg.getAttribute('class')).toContain(`lex-expresion--${slug}`)
  const hrefs = [...svg.querySelectorAll('image')].filter((image) => !image.closest('mask')).map((image) => image.getAttribute('href'))
  expect(hrefs).toEqual(layers.map((layer) => `/brand/lex/expresiones/lex-${slug}-${layer}.webp`))
  const floating = svg.querySelector('.lex-expresion__flota')
  expect(floating?.contains(svg.querySelector('.lex-expresion__pies'))).toBe(false)
  expect(svg.querySelectorAll('.lex-expresion__parpado')).toHaveLength(eyelids)
})

it('sin texto alternativo la figura es decorativa', () => {
  render(<LexExpresion expression="WARNING" />)
  expect(screen.getByTestId('lex-expresion').getAttribute('aria-hidden')).toBe('true')
})

it('traduce el código del backend y cae en saludo si no lo conoce', () => {
  expect(toLexExpression('THINKING')).toBe('THINKING')
  expect(toLexExpression('IDLE')).toBe('IDLE')
  expect(toLexExpression('OTRO')).toBe('GREETING')
  expect(toLexExpression(undefined)).toBe('GREETING')
})
