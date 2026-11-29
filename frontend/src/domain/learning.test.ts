import { describe, expect, it } from 'vitest'
import { isMasteryAvailable, starsForErrors } from './learning'

describe('reglas públicas de aprendizaje', () => {
  it.each([[0, 5], [1, 4], [2, 3], [3, 0]])('calcula %i errores como %i estrellas', (errors, stars) => {
    expect(starsForErrors(errors)).toBe(stars)
  })

  it('solo habilita maestría cuando todos los niveles regulares están aprobados', () => {
    expect(isMasteryAvailable([
      { kind: 'REGULAR', status: 'PASSED' },
      { kind: 'REGULAR', status: 'PASSED' },
    ])).toBe(true)
    expect(isMasteryAvailable([
      { kind: 'REGULAR', status: 'PASSED' },
      { kind: 'REGULAR', status: 'AVAILABLE' },
    ])).toBe(false)
  })
})
