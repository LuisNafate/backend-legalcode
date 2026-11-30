// Generado a partir de las expresiones del Manual de Identidad (p. 12): capas, pivotes y párpados.
// Coordenadas en pixeles de cada imagen recortada.
export type LexVariant = 'THINKING' | 'COMPLIANT' | 'WARNING' | 'IDLE'
export type LexLayer = 'pies' | 'cuerpo' | 'accesorio' | 'mano' | 'alerta'

export interface LexVariantSpec {
  slug: string
  size: [number, number]
  layers: LexLayer[]
  origins: { cuerpo: [number, number]; accesorio: [number, number]; mano?: [number, number]; alerta?: [number, number] }
  eyes: { lid: string; edge: string; crease: string; skin: string }[]
  lidRise: number
}

export const lexVariants: Record<LexVariant, LexVariantSpec> = {
  THINKING: {
    slug: 'pensando',
    size: [184, 272],
    layers: ['pies', 'cuerpo', 'accesorio'],
    origins: { cuerpo: [62, 226], accesorio: [150, 29] },
    eyes: [
      { lid: 'M22 50 H50 V82 Q36 86 22 82Z', edge: 'M22 82 Q36 86 50 82', crease: 'M27 69.8 Q36 73.8 45 69.8', skin: '#799955' },
      { lid: 'M76 53 H104 V82 Q90 86 76 82Z', edge: 'M76 82 Q90 86 104 82', crease: 'M81 71.0 Q90 75.0 99 71.0', skin: '#799956' },
    ],
    lidRise: 38,
  },
  COMPLIANT: {
    slug: 'conforme',
    size: [259, 259],
    layers: ['pies', 'cuerpo', 'accesorio', 'mano'],
    origins: { cuerpo: [120, 213], accesorio: [217, 66], mano: [188, 144] },
    eyes: [
      { lid: 'M79 39 H105 V68 Q92 72 79 68Z', edge: 'M79 68 Q92 72 105 68', crease: 'M84 57.0 Q92 61.0 100 57.0', skin: '#769d54' },
      { lid: 'M133 39 H160 V68 Q146.5 72 133 68Z', edge: 'M133 68 Q146.5 72 160 68', crease: 'M138 57.0 Q146.5 61.0 155 57.0', skin: '#729b52' },
    ],
    lidRise: 35,
  },
  WARNING: {
    slug: 'advertencia',
    size: [251, 250],
    layers: ['pies', 'cuerpo', 'accesorio', 'mano', 'alerta'],
    origins: { cuerpo: [119, 204], accesorio: [209, 90], mano: [178, 115], alerta: [54, 32] },
    eyes: [
      { lid: 'M78 30 H104 V60 Q91 64 78 60Z', edge: 'M78 60 Q91 64 104 60', crease: 'M83 48.6 Q91 52.6 99 48.6', skin: '#749a51' },
      { lid: 'M131 30 H158 V63 Q144.5 67 131 63Z', edge: 'M131 63 Q144.5 67 158 63', crease: 'M136 50.4 Q144.5 54.4 153 50.4', skin: '#749653' },
    ],
    lidRise: 39,
  },
  IDLE: {
    slug: 'inactivo',
    size: [192, 258],
    layers: ['pies', 'cuerpo', 'accesorio'],
    origins: { cuerpo: [62, 211], accesorio: [129, 67] },
    eyes: [
    ],
    lidRise: 0,
  },
}
