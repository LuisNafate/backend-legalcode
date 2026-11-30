// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { LexAnimado } from './LexAnimado'

afterEach(cleanup)

it('arma a Lex con pies fijos y cuerpo, portapapeles, mano y párpados flotando, como imagen decorativa', () => {
  render(<LexAnimado className="landing__lex" />)
  const svg = screen.getByTestId('lex-animado')

  expect(svg.getAttribute('aria-hidden')).toBe('true')
  expect(svg.getAttribute('class')).toBe('lex-figura lex-animado landing__lex')
  expect(svg.getAttribute('viewBox')).toBe('0 0 1149 1368')
  const layers = [...svg.querySelectorAll('image')].filter((image) => !image.closest('mask')).map((image) => image.getAttribute('href'))
  expect(layers).toEqual([
    '/brand/lex/lex-pies.webp', '/brand/lex/lex-cuerpo.webp', '/brand/lex/lex-portapapeles.webp', '/brand/lex/lex-mano.webp',
  ])
  const floating = svg.querySelector('.lex-animado__flota')
  expect(floating?.contains(svg.querySelector('image[href$="lex-pies.webp"]'))).toBe(false)
  expect(floating?.querySelector('.lex-animado__respira image[href$="lex-cuerpo.webp"]')).not.toBeNull()
  expect(floating?.querySelector('.lex-animado__portapapeles-flota .lex-animado__portapapeles')).not.toBeNull()
  expect(floating?.querySelector('.lex-animado__mano-flota .lex-animado__mano')).not.toBeNull()
  expect(floating?.querySelectorAll('.lex-animado__respira .lex-animado__parpado')).toHaveLength(2)
  expect(svg.querySelector('mask image')?.getAttribute('href')).toBe('/brand/lex/lex-ojos-mascara.png')
})
