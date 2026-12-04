// Contenido de la portada. Las citas salen de los reactivos publicados en los cursos del piloto
// (backend-legalcode/docs/content): cambiarlas aquí exige que sigan existiendo allá.
import type { LexExpression } from '../LexExpresion'

export type LeyCodigo = 'LFPDPPP' | 'LFDA' | 'LFEA'

export const leyes: Record<LeyCodigo, { nombre: string; resumen: string; temas: string[] }> = {
  LFPDPPP: {
    nombre: 'Ley Federal de Protección de Datos Personales en Posesión de los Particulares',
    resumen: 'Qué debe decir tu aviso de privacidad, cuándo mostrarlo y cómo proteger los datos que recaba tu app.',
    temas: ['Aviso integral y simplificado', 'Datos sensibles', 'Medidas de seguridad y vulneraciones'],
  },
  LFDA: {
    nombre: 'Ley Federal del Derecho de Autor',
    resumen: 'A quién pertenece el software que escribes, qué permite una licencia y cuándo necesitas autorización.',
    temas: ['Autoría del programa de cómputo', 'Software hecho para un empleador', 'Copias y adaptaciones'],
  },
  LFEA: {
    nombre: 'Ley de Firma Electrónica Avanzada',
    resumen: 'Dónde surte efectos la firma electrónica avanzada y cómo se protege la clave privada.',
    temas: ['Validez de la firma avanzada', 'Clave privada y datos de creación', 'Certificados y revocación'],
  },
}

export interface EjemploCodigo {
  ley: LeyCodigo
  archivo: string
  /** Líneas de código; cada token es [clase, texto]. */
  lineas: [string, string][][]
  articulo: string
  explicacion: string
}

export const ejemplos: EjemploCodigo[] = [
  {
    ley: 'LFPDPPP',
    archivo: 'registro-paciente.ts',
    lineas: [
      [['c', '// Ficha de la clínica']],
      [['k', 'const '], ['t', 'ficha = form.'], ['f', 'collect'], ['t', '({']],
      [['t', '  telefono, '], ['s', 'antecedentesMedicos']],
      [['t', '})']],
    ],
    articulo: 'Art. 15 LFPDPPP',
    explicacion: 'El aviso de privacidad debe señalar cuáles de esos datos son sensibles.',
  },
  {
    ley: 'LFDA',
    archivo: 'pagos.ts',
    lineas: [
      [['c', '// Escrito como parte de mis funciones']],
      [['k', 'export function '], ['f', 'cobrar'], ['t', '(pedido) {']],
      [['t', '  '], ['k', 'return '], ['t', 'pasarela.'], ['f', 'cargar'], ['t', '(pedido)']],
      [['t', '}']],
    ],
    articulo: 'Art. 103 LFDA',
    explicacion: 'Sin pacto distinto, los derechos patrimoniales del programa corresponden al empleador.',
  },
  {
    ley: 'LFEA',
    archivo: 'contrato.ts',
    lineas: [
      [['c', '// Firmar el contrato digital']],
      [['k', 'const '], ['t', 'firma = '], ['k', 'await '], ['f', 'firmar'], ['t', '(']],
      [['t', '  contrato, '], ['s', 'certificado']],
      [['t', ')']],
    ],
    articulo: 'Art. 7 LFEA',
    explicacion: 'La firma avanzada se usa en documentos electrónicos y mensajes de datos.',
  },
]

export interface PasoRecorrido {
  id: string
  titulo: string
  texto: string
  lex: LexExpression
}

export const pasos: PasoRecorrido[] = [
  { id: 'aprende', titulo: 'Aprende por niveles', texto: 'Cada curso es una ruta por una ley. Desbloqueas el siguiente nivel cuando dominas el anterior.', lex: 'GREETING' },
  { id: 'practica', titulo: 'Practica con casos reales', texto: 'Resuelves situaciones de proyectos de software. Cada respuesta cita el artículo que aplica.', lex: 'THINKING' },
  { id: 'audita', titulo: 'Audita tu proyecto', texto: 'El auditor revisa tu README y tus respuestas, y emite un dictamen: conforme, advertencia o incumplimiento.', lex: 'WARNING' },
  { id: 'constancia', titulo: 'Obtén tu constancia', texto: 'Al dominar el curso descargas una constancia con folio y código QR de verificación.', lex: 'COMPLIANT' },
]

// Reactivo del nivel 1 de LFPDPPP («Una pantalla móvil presenta el aviso simplificado»).
export const reactivoDemo = {
  ley: 'LFPDPPP' as LeyCodigo,
  enunciado: 'Una pantalla móvil presenta el aviso simplificado. ¿Qué enlace debe ofrecer?',
  opciones: ['Acceso a la consola interna', 'Acceso al expediente de otro cliente', 'Acceso al aviso integral'],
  correcta: 2,
  retroCorrecta: 'El momento y el formato del aviso dependen del canal de recolección. El aviso simplificado remite al integral.',
  retroIncorrecta: 'Consulta el artículo 16. El aviso simplificado remite al aviso integral.',
}

export type EstadoDictamen = 'COMPLIANT' | 'WARNING' | 'NON_COMPLIANT'

export const readmeDemo = [
  '# Agenda Clínica',
  'App para agendar citas médicas.',
  '',
  '## Instalación',
  'npm install && npm run dev',
  '',
  '## Privacidad',
  'Aviso integral: https://agenda.example/aviso',
  '',
  '## Créditos',
  'Calendario adaptado de otro proyecto.',
]

export const hallazgosDemo: { estado: EstadoDictamen; ley: LeyCodigo; linea: number; texto: string }[] = [
  { estado: 'COMPLIANT', ley: 'LFPDPPP', linea: 8, texto: 'Incluye una sección de privacidad con enlace HTTPS al aviso integral.' },
  { estado: 'WARNING', ley: 'LFPDPPP', linea: 2, texto: 'Trata datos de salud, pero no describe medidas de seguridad. Revisa el artículo 18.' },
  { estado: 'NON_COMPLIANT', ley: 'LFDA', linea: 11, texto: 'Adapta un programa ajeno sin indicar la autorización del titular. Revisa el artículo 106.' },
]

// Casos para la cinta curva: reactivos publicados, con la respuesta correcta y su artículo.
export const casos: { ley: LeyCodigo; caso: string; respuesta: string; articulo: string }[] = [
  { ley: 'LFPDPPP', caso: 'Una clínica pide antecedentes médicos y teléfono en la misma ficha. ¿Qué debe hacer explícito en el aviso?', respuesta: 'Cuáles de los datos son sensibles.', articulo: 'Art. 15 LFPDPPP' },
  { ley: 'LFDA', caso: 'Una empleada desarrolla software como parte de sus funciones. Sin pacto distinto, ¿de quién son los derechos patrimoniales?', respuesta: 'Del empleador.', articulo: 'Art. 103 LFDA' },
  { ley: 'LFEA', caso: 'Una técnica de soporte pide que un usuario le envíe el archivo de su clave privada. ¿Qué debe proteger el usuario?', respuesta: 'Su clave privada y sus datos de creación de firma.', articulo: 'Art. 22 LFEA' },
  { ley: 'LFPDPPP', caso: 'Una filtración compromete significativamente a clientes identificables. ¿Quién debe recibir aviso inmediato?', respuesta: 'Las personas titulares afectadas.', articulo: 'Art. 19 LFPDPPP' },
  { ley: 'LFDA', caso: 'Alguien quiere adaptar un programa de cómputo ajeno. ¿Qué facultad del titular entra en juego?', respuesta: 'Autorizar o prohibir la adaptación.', articulo: 'Art. 106 LFDA' },
  { ley: 'LFEA', caso: 'El certificado de Luis expiró ayer. ¿Qué requisito le falta para firmar hoy?', respuesta: 'Un certificado digital vigente.', articulo: 'Art. 9 LFEA' },
]

export const citasCinta = ['Art. 14 LFPDPPP', 'Art. 15 LFPDPPP', 'Art. 16 LFPDPPP', 'Art. 18 LFPDPPP', 'Art. 19 LFPDPPP', 'Art. 103 LFDA', 'Art. 105 LFDA', 'Art. 106 LFDA', 'Art. 7 LFEA', 'Art. 9 LFEA', 'Art. 21 LFEA', 'Art. 22 LFEA']
