/**
 * Textos literales del Aviso de Privacidad de LegalCode, sección 4 «Aviso de Privacidad
 * Simplificado para Registro» (p. 5). La URL del Aviso Integral no se fija aquí: el
 * formulario usa options.privacy_notice.url devuelto por la API.
 */
export const SIMPLIFIED_PRIVACY_NOTICE = {
  title: 'Aviso de Privacidad Simplificado',
  body:
    'El equipo de desarrollo de LegalCode (Universidad Politécnica de Chiapas), con domicilio en ' +
    'Libramiento Sur Poniente 883, Tuxtla Gutiérrez, Chiapas, tratará tu nombre, correo institucional, ' +
    'carrera, grupo y actividad en el simulador para crear tu cuenta, evaluar tu avance con tu docente ' +
    'titular y atender solicitudes ARCO. De forma opcional, para invitarte a encuestas didácticas de ' +
    'mejora y mostrar insignias a tu grupo. Puedes negarte a las finalidades opcionales desmarcando sus casillas.',
  integralNoticeLead: 'Consulta el aviso integral completo en',
  contactLead: 'o escribe a',
  contactEmail: 'legalcode.support@gmail.com',
} as const

export const AGE_DECLARATION_TEXT = 'Declaro bajo protesta de decir verdad ser mayor de 18 años.'

export const PRIMARY_PURPOSES_CONSENT_TEXT =
  'He leído el Aviso de Privacidad Integral y consiento el tratamiento para las finalidades primarias necesarias.'
