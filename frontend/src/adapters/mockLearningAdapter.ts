import {
  LearningError,
  isMasteryAvailable,
  starsForErrors,
  type AnswerEvaluation,
  type AttemptResult,
  type AttemptSnapshot,
  type CertificateView,
  type CourseDetail,
  type CourseSummary,
  type ExerciseOption,
  type ExercisePrompt,
  type ExerciseType,
  type GlossaryEntry,
  type LearningAdapter,
  type LearningNode,
  type SubmitAnswerInput,
} from '../domain/learning'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

interface InternalQuestion extends ExercisePrompt {
  correctOptionPublicId: string
  feedback: string
  legalReference: string
}

interface InternalNode {
  publicId: string
  kind: LearningNode['kind']
  order: number
  title: string
  description: string
  questions: InternalQuestion[]
}

interface InternalCourse {
  base: Omit<CourseSummary, 'progressState' | 'completedLevels' | 'progressPercent' | 'totalStars'>
  introduction: string
  levels: InternalNode[]
  mastery: InternalNode
  glossary: GlossaryEntry[]
}

interface StoredProgress {
  bestStarsByNode: Record<string, 3 | 4 | 5>
  latestResults: Record<string, AttemptResult>
  certificates: Record<string, CertificateView>
}

interface InternalAttempt {
  snapshot: AttemptSnapshot
  questions: InternalQuestion[]
}

interface Receipt<T> {
  request: string
  response: T
}

const PROGRESS_KEY = 'legalcode.mock.learning-progress.v1'

const uuid = (value: number) => `10000000-0000-4000-8000-${String(value).padStart(12, '0')}`

const truthOptions: ExerciseOption[] = [
  { publicId: uuid(9001), label: 'Verdadero' },
  { publicId: uuid(9002), label: 'Falso' },
]

const privacyCases = [
  ['El correo de una persona puede identificarla dentro de un servicio digital.', 'Verdadero', 'Un correo asociado a una persona es un dato personal.'],
  ['Una app puede reutilizar datos personales para cualquier finalidad sin informar al titular.', 'Falso', 'La finalidad debe informarse y limitar el tratamiento.'],
  ['El aviso de privacidad debe estar disponible antes de recabar datos.', 'Verdadero', 'La persona debe conocer el tratamiento antes de entregar sus datos.'],
  ['Eliminar el nombre siempre vuelve anónima cualquier base de datos.', 'Falso', 'Otros atributos pueden permitir la reidentificación.'],
  ['La ubicación precisa puede revelar hábitos de una persona.', 'Verdadero', 'La ubicación puede ser un dato personal de alto impacto.'],
  ['Aceptar términos equivale automáticamente a consentir cualquier tratamiento.', 'Falso', 'El consentimiento debe corresponder a finalidades informadas.'],
  ['Una persona puede solicitar acceso, rectificación, cancelación u oposición.', 'Verdadero', 'Los derechos ARCO permiten controlar el tratamiento.'],
  ['Una contraseña puede guardarse en texto plano si el sitio usa HTTPS.', 'Falso', 'HTTPS no sustituye la protección segura de credenciales almacenadas.'],
  ['La minimización consiste en solicitar solo los datos necesarios.', 'Verdadero', 'Deben evitarse datos excesivos para la finalidad declarada.'],
  ['Un encargado puede usar los datos para fines propios sin autorización.', 'Falso', 'El encargado actúa conforme a las instrucciones del responsable.'],
] as const

const authorCases = [
  ['El código fuente puede protegerse como obra.', 'Verdadero', 'El software puede recibir protección autoral.'],
  ['Publicar código en internet elimina automáticamente los derechos de autor.', 'Falso', 'La publicación no equivale a renunciar a la autoría.'],
  ['Una licencia define permisos y condiciones de uso.', 'Verdadero', 'La licencia comunica qué usos están autorizados.'],
  ['Copiar una biblioteca sin revisar su licencia siempre es válido.', 'Falso', 'Las obligaciones dependen de la licencia aplicable.'],
  ['La autoría y la titularidad pueden pertenecer a sujetos distintos.', 'Verdadero', 'El creador y quien posee derechos patrimoniales pueden diferir.'],
  ['Dar crédito sustituye cualquier permiso requerido.', 'Falso', 'La atribución no reemplaza el permiso o la licencia.'],
  ['Los avisos de copyright ayudan a conservar trazabilidad.', 'Verdadero', 'Documentar titularidad y licencia facilita el cumplimiento.'],
  ['Toda licencia de software libre impone exactamente las mismas condiciones.', 'Falso', 'Las licencias libres tienen obligaciones diferentes.'],
  ['Un repositorio debe conservar las licencias de sus dependencias.', 'Verdadero', 'El inventario de licencias permite verificar compatibilidad.'],
  ['Modificar una obra siempre elimina las obligaciones de su licencia.', 'Falso', 'Las condiciones pueden mantenerse sobre obras derivadas.'],
] as const

const signatureCases = [
  ['Una firma electrónica puede vincular datos con una persona firmante.', 'Verdadero', 'La firma permite atribuir la manifestación a su firmante.'],
  ['Todo mensaje de datos carece de efectos jurídicos por ser digital.', 'Falso', 'El formato electrónico no elimina por sí mismo los efectos jurídicos.'],
  ['La integridad ayuda a detectar cambios posteriores en un documento.', 'Verdadero', 'La integridad permite advertir alteraciones.'],
  ['Compartir la clave privada conserva la confiabilidad de la firma.', 'Falso', 'La clave de firma debe permanecer bajo control de su titular.'],
  ['La conservación debe permitir consultar el mensaje posteriormente.', 'Verdadero', 'La información debe mantenerse accesible para consulta ulterior.'],
  ['Una imagen pegada de una firma garantiza por sí sola autenticidad.', 'Falso', 'Una imagen no acredita necesariamente identidad e integridad.'],
  ['El sello de tiempo puede aportar evidencia temporal.', 'Verdadero', 'Permite relacionar un documento con un momento determinado.'],
  ['La verificación de certificados es innecesaria.', 'Falso', 'Debe comprobarse vigencia y cadena de confianza.'],
  ['El no repudio se apoya en evidencia de autoría e integridad.', 'Verdadero', 'La evidencia técnica fortalece la atribución del acto.'],
  ['Digitalizar un papel convierte automáticamente la firma en avanzada.', 'Falso', 'La firma avanzada exige propiedades técnicas y jurídicas adicionales.'],
] as const

function makeQuestions(
  start: number,
  cases: readonly (readonly [string, string, string])[],
  reference: string,
): InternalQuestion[] {
  return cases.map(([prompt, correctLabel, feedback], index) => ({
    publicId: uuid(start + index),
    type: 'TRUE_FALSE' as ExerciseType,
    prompt,
    guidance: 'Elige la opción que corresponda al caso.',
    options: truthOptions,
    correctOptionPublicId: truthOptions.find((option) => option.label === correctLabel)?.publicId ?? truthOptions[0].publicId,
    feedback,
    legalReference: reference,
  }))
}

function makeMasteryQuestions(start: number, reference: string): InternalQuestion[] {
  return Array.from({ length: 40 }, (_, index) => {
    const expectsTrue = index % 2 === 0
    return {
      publicId: uuid(start + index),
      type: 'MULTIPLE_CHOICE' as ExerciseType,
      prompt: expectsTrue
        ? `Caso ${index + 1}: el equipo documentó la finalidad y limitó los datos solicitados. ¿Es una práctica adecuada?`
        : `Caso ${index + 1}: el equipo cambió la finalidad sin informar a las personas. ¿Es una práctica adecuada?`,
      guidance: 'Aplica el principio jurídico al escenario del producto digital.',
      options: [
        { publicId: uuid(start + 100 + index * 2), label: 'Sí, cumple el principio aplicable' },
        { publicId: uuid(start + 101 + index * 2), label: 'No, debe corregirse antes de continuar' },
      ],
      correctOptionPublicId: uuid(start + (expectsTrue ? 100 : 101) + index * 2),
      feedback: expectsTrue
        ? 'La práctica limita el tratamiento a una finalidad conocida y necesaria.'
        : 'Cambiar la finalidad exige informar y, cuando corresponda, obtener una nueva base de legitimación.',
      legalReference: reference,
    }
  })
}

const courses: InternalCourse[] = [
  {
    base: {
      publicId: uuid(1), legalCode: 'LFPDPPP', title: 'Protección de datos personales',
      description: 'Diseña productos que informan, minimizan y protegen los datos de las personas.',
      activeVersion: { publicId: uuid(101), versionNumber: 1, publishedAt: '2026-11-20T18:00:00Z' },
      totalLevels: 2, accent: 'green',
    },
    introduction: 'Primero reconoce qué es un dato personal; después decide cómo informar y solicitarlo dentro de una interfaz.',
    levels: [
      { publicId: uuid(1001), kind: 'REGULAR', order: 1, title: 'Datos personales', description: 'Identifica datos, titulares y riesgos.', questions: makeQuestions(1100, privacyCases, 'LFPDPPP, principios de información y proporcionalidad') },
      { publicId: uuid(1002), kind: 'REGULAR', order: 2, title: 'Aviso y consentimiento', description: 'Aplica finalidades y consentimiento en productos digitales.', questions: makeQuestions(1200, [...privacyCases].reverse(), 'LFPDPPP, artículos 15 y 16') },
    ],
    mastery: { publicId: uuid(1099), kind: 'MASTERY', order: 3, title: 'Examen de maestría', description: 'Integra privacidad, seguridad y derechos ARCO.', questions: makeMasteryQuestions(1300, 'LFPDPPP y lineamientos aplicables') },
    glossary: [
      { publicId: uuid(5001), term: 'Dato personal', definition: 'Información concerniente a una persona identificada o identificable.', legalReference: 'LFPDPPP, artículo 3' },
      { publicId: uuid(5002), term: 'Titular', definition: 'La persona física a quien corresponden los datos personales.', legalReference: 'LFPDPPP, artículo 3' },
      { publicId: uuid(5003), term: 'Finalidad', definition: 'Propósito informado para el cual se tratarán los datos.', legalReference: 'LFPDPPP, artículos 15 y 16' },
      { publicId: uuid(5004), term: 'Derechos ARCO', definition: 'Acceso, rectificación, cancelación y oposición al tratamiento.', legalReference: 'LFPDPPP, capítulo IV' },
    ],
  },
  {
    base: {
      publicId: uuid(2), legalCode: 'LFDA', title: 'Derecho de autor y software',
      description: 'Protege código, reconoce autoría y usa dependencias con licencias compatibles.',
      activeVersion: { publicId: uuid(102), versionNumber: 1, publishedAt: '2026-11-22T18:00:00Z' },
      totalLevels: 2, accent: 'coral',
    },
    introduction: 'Aprende a distinguir autoría, titularidad y licencias antes de publicar o reutilizar código.',
    levels: [
      { publicId: uuid(2001), kind: 'REGULAR', order: 1, title: 'Código como obra', description: 'Reconoce la protección del software.', questions: makeQuestions(2100, authorCases, 'LFDA, programas de computación') },
      { publicId: uuid(2002), kind: 'REGULAR', order: 2, title: 'Licencias y dependencias', description: 'Documenta permisos y obligaciones.', questions: makeQuestions(2200, [...authorCases].reverse(), 'LFDA y licencia aplicable') },
    ],
    mastery: { publicId: uuid(2099), kind: 'MASTERY', order: 3, title: 'Examen de maestría', description: 'Resuelve decisiones de autoría y licenciamiento.', questions: makeMasteryQuestions(2300, 'LFDA, programas de computación') },
    glossary: [
      { publicId: uuid(5101), term: 'Autoría', definition: 'Reconocimiento de la persona que crea la obra.', legalReference: 'LFDA' },
      { publicId: uuid(5102), term: 'Titularidad', definition: 'Facultad para ejercer los derechos patrimoniales.', legalReference: 'LFDA' },
      { publicId: uuid(5103), term: 'Licencia', definition: 'Permiso que fija usos y condiciones de una obra.', legalReference: 'LFDA y licencia aplicable' },
    ],
  },
  {
    base: {
      publicId: uuid(3), legalCode: 'LFEA', title: 'Firma electrónica avanzada',
      description: 'Comprende identidad digital, integridad y evidencia en mensajes de datos.',
      activeVersion: { publicId: uuid(103), versionNumber: 1, publishedAt: '2026-11-24T18:00:00Z' },
      totalLevels: 2, accent: 'sun',
    },
    introduction: 'Explora cómo la identidad, la integridad y el control de claves sostienen una firma confiable.',
    levels: [
      { publicId: uuid(3001), kind: 'REGULAR', order: 1, title: 'Identidad e integridad', description: 'Distingue las propiedades de la firma.', questions: makeQuestions(3100, signatureCases, 'LFEA') },
      { publicId: uuid(3002), kind: 'REGULAR', order: 2, title: 'Evidencia digital', description: 'Valida certificados y mensajes de datos.', questions: makeQuestions(3200, [...signatureCases].reverse(), 'LFEA') },
    ],
    mastery: { publicId: uuid(3099), kind: 'MASTERY', order: 3, title: 'Examen de maestría', description: 'Integra firma, certificados y conservación.', questions: makeMasteryQuestions(3300, 'LFEA') },
    glossary: [
      { publicId: uuid(5201), term: 'Integridad', definition: 'Cualidad que permite detectar alteraciones posteriores.', legalReference: 'LFEA' },
      { publicId: uuid(5202), term: 'Certificado digital', definition: 'Documento electrónico que vincula una identidad con datos de verificación.', legalReference: 'LFEA' },
      { publicId: uuid(5203), term: 'No repudio', definition: 'Evidencia que dificulta negar la autoría de un acto firmado.', legalReference: 'LFEA' },
    ],
  },
]

function parseProgress(storage: StorageLike): StoredProgress {
  const fallback: StoredProgress = {
    bestStarsByNode: { [uuid(1001)]: 5 },
    latestResults: {},
    certificates: {},
  }
  const raw = storage.getItem(PROGRESS_KEY)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as StoredProgress
  } catch {
    storage.removeItem(PROGRESS_KEY)
    return fallback
  }
}

const publicPrompt = ({ correctOptionPublicId: _answer, feedback: _feedback, legalReference: _reference, ...prompt }: InternalQuestion): ExercisePrompt => structuredClone(prompt)

export function createMockLearningAdapter(storage: StorageLike = window.sessionStorage): LearningAdapter {
  let progress = parseProgress(storage)
  const attempts = new Map<string, InternalAttempt>()
  const startReceipts = new Map<string, Receipt<AttemptSnapshot>>()
  const answerReceipts = new Map<string, Receipt<AnswerEvaluation>>()

  const save = () => storage.setItem(PROGRESS_KEY, JSON.stringify(progress))
  const findCourse = (publicId: string) => {
    const course = courses.find((candidate) => candidate.base.publicId === publicId)
    if (!course) throw new LearningError('NOT_FOUND', 'No encontramos ese curso.')
    return course
  }
  const nodeStatus = (course: InternalCourse, node: InternalNode): LearningNode['status'] => {
    if (progress.bestStarsByNode[node.publicId]) return 'PASSED'
    if (node.kind === 'MASTERY') {
      return course.levels.every((level) => progress.bestStarsByNode[level.publicId]) ? 'AVAILABLE' : 'LOCKED'
    }
    const previous = course.levels.find((level) => level.order === node.order - 1)
    return !previous || progress.bestStarsByNode[previous.publicId] ? 'AVAILABLE' : 'LOCKED'
  }
  const publicNode = (course: InternalCourse, node: InternalNode): LearningNode => ({
    publicId: node.publicId,
    kind: node.kind,
    order: node.order,
    title: node.title,
    description: node.description,
    questionCount: node.kind === 'MASTERY' ? 20 : 10,
    status: nodeStatus(course, node),
    bestStars: progress.bestStarsByNode[node.publicId] ?? null,
  })
  const summary = (course: InternalCourse): CourseSummary => {
    const completedLevels = course.levels.filter((level) => progress.bestStarsByNode[level.publicId]).length
    const masteryPassed = Boolean(progress.bestStarsByNode[course.mastery.publicId])
    return {
      ...structuredClone(course.base),
      progressState: masteryPassed ? 'MASTERED' : completedLevels > 0 ? 'IN_PROGRESS' : 'NOT_STARTED',
      completedLevels,
      progressPercent: Math.round((completedLevels / course.levels.length) * 100),
      totalStars: [...course.levels, course.mastery].reduce((total, node) => total + (progress.bestStarsByNode[node.publicId] ?? 0), 0),
    }
  }
  const resultKey = (coursePublicId: string, nodePublicId: string) => `${coursePublicId}:${nodePublicId}`

  return {
    async listCourses() {
      return courses.map(summary)
    },

    async getCourse(coursePublicId) {
      const course = findCourse(coursePublicId)
      const levels = course.levels.map((node) => publicNode(course, node))
      const mastery = publicNode(course, course.mastery)
      if (mastery.status === 'AVAILABLE' && !isMasteryAvailable(levels)) {
        throw new LearningError('UNAVAILABLE', 'El progreso simulado no es consistente.')
      }
      return { ...summary(course), introduction: course.introduction, levels, mastery } as CourseDetail
    },

    async listGlossary(coursePublicId) {
      return structuredClone(findCourse(coursePublicId).glossary)
    },

    async startAttempt(input, options) {
      if (!options.idempotencyKey) throw new LearningError('INVALID_ANSWER', 'Falta la llave de idempotencia.')
      const request = JSON.stringify(input)
      const previous = startReceipts.get(options.idempotencyKey)
      if (previous) {
        if (previous.request !== request) throw new LearningError('INVALID_ANSWER', 'La llave ya corresponde a otro intento.')
        return structuredClone(previous.response)
      }
      const course = findCourse(input.coursePublicId)
      const node = [...course.levels, course.mastery].find((candidate) => candidate.publicId === input.nodePublicId)
      if (!node) throw new LearningError('NOT_FOUND', 'No encontramos ese nivel.')
      if (nodeStatus(course, node) === 'LOCKED') throw new LearningError('LOCKED', 'Completa los niveles anteriores para continuar.')
      const questionCount = node.kind === 'MASTERY' ? 20 : 10
      const questions = node.questions.slice(0, questionCount)
      const snapshot: AttemptSnapshot = {
        publicId: crypto.randomUUID(), coursePublicId: course.base.publicId,
        courseVersionPublicId: course.base.activeVersion.publicId,
        nodePublicId: node.publicId, nodeKind: node.kind, status: 'IN_PROGRESS',
        questionNumber: 1, totalQuestions: questionCount, livesRemaining: 3, errors: 0,
        prompt: publicPrompt(questions[0]),
      }
      attempts.set(snapshot.publicId, { snapshot, questions })
      startReceipts.set(options.idempotencyKey, { request, response: snapshot })
      return structuredClone(snapshot)
    },

    async submitAnswer(input: SubmitAnswerInput, options) {
      if (!options.idempotencyKey) throw new LearningError('INVALID_ANSWER', 'Falta la llave de idempotencia.')
      const request = JSON.stringify(input)
      const previous = answerReceipts.get(options.idempotencyKey)
      if (previous) {
        if (previous.request !== request) throw new LearningError('INVALID_ANSWER', 'La llave ya corresponde a otra respuesta.')
        return structuredClone(previous.response)
      }
      const attempt = attempts.get(input.attemptPublicId)
      if (!attempt) throw new LearningError('NOT_FOUND', 'El intento ya no está disponible; inicia uno nuevo.')
      if (attempt.snapshot.status !== 'IN_PROGRESS') throw new LearningError('ATTEMPT_FINISHED', 'Este intento ya terminó.')
      const index = attempt.snapshot.questionNumber - 1
      const question = attempt.questions[index]
      if (question.publicId !== input.questionPublicId || !question.options.some((option) => option.publicId === input.optionPublicId)) {
        throw new LearningError('INVALID_ANSWER', 'La respuesta no corresponde al reactivo actual.')
      }
      const correct = question.correctOptionPublicId === input.optionPublicId
      if (!correct) {
        attempt.snapshot.errors += 1
        attempt.snapshot.livesRemaining -= 1
      }
      const hasMoreQuestions = attempt.snapshot.questionNumber < attempt.snapshot.totalQuestions
      let result: AttemptResult | null = null
      if (attempt.snapshot.livesRemaining === 0 || !hasMoreQuestions) {
        attempt.snapshot.status = attempt.snapshot.livesRemaining === 0 ? 'FAILED' : 'PASSED'
        const stars = attempt.snapshot.status === 'PASSED' ? starsForErrors(attempt.snapshot.errors) : 0
        const previousBest = progress.bestStarsByNode[attempt.snapshot.nodePublicId] ?? null
        const bestStars = stars > 0 ? Math.max(previousBest ?? 0, stars) as 3 | 4 | 5 : previousBest
        if (stars > 0) progress.bestStarsByNode[attempt.snapshot.nodePublicId] = bestStars as 3 | 4 | 5
        result = {
          attemptPublicId: attempt.snapshot.publicId,
          coursePublicId: attempt.snapshot.coursePublicId,
          courseVersionPublicId: attempt.snapshot.courseVersionPublicId,
          nodePublicId: attempt.snapshot.nodePublicId,
          nodeKind: attempt.snapshot.nodeKind,
          status: attempt.snapshot.status,
          correctAnswers: attempt.snapshot.totalQuestions - attempt.snapshot.errors,
          totalQuestions: attempt.snapshot.totalQuestions,
          errors: attempt.snapshot.errors,
          stars,
          bestStars: bestStars ?? null,
        }
        progress.latestResults[resultKey(result.coursePublicId, result.nodePublicId)] = result
        save()
      } else {
        attempt.snapshot.questionNumber += 1
        attempt.snapshot.prompt = publicPrompt(attempt.questions[index + 1])
      }
      const response: AnswerEvaluation = {
        correct,
        feedback: correct ? 'Bien aplicado. Identificaste el principio que gobierna este caso.' : question.feedback,
        legalReference: question.legalReference,
        livesRemaining: attempt.snapshot.livesRemaining,
        status: attempt.snapshot.status,
        nextQuestionNumber: attempt.snapshot.status === 'IN_PROGRESS' ? attempt.snapshot.questionNumber : null,
        nextPrompt: attempt.snapshot.status === 'IN_PROGRESS' ? attempt.snapshot.prompt : null,
        result,
      }
      answerReceipts.set(options.idempotencyKey, { request, response })
      return structuredClone(response)
    },

    async getLatestResult(coursePublicId, nodePublicId) {
      return structuredClone(progress.latestResults[resultKey(coursePublicId, nodePublicId)] ?? null)
    },

    async getCertificate(coursePublicId, holderName) {
      const course = findCourse(coursePublicId)
      if (!progress.bestStarsByNode[course.mastery.publicId]) return null
      const stored = progress.certificates[coursePublicId]
      if (stored) return structuredClone(stored)
      const certificate: CertificateView = {
        publicId: crypto.randomUUID(),
        folio: `LC-${course.base.legalCode}-2026-001`, status: 'VALID', holderName,
        courseTitle: course.base.title, legalCode: course.base.legalCode,
        courseVersionPublicId: course.base.activeVersion.publicId,
        courseVersionNumber: course.base.activeVersion.versionNumber,
        issuedAt: new Date().toISOString(),
        verificationHashPreview: '8f3a…c921',
      }
      progress.certificates[coursePublicId] = certificate
      save()
      return structuredClone(certificate)
    },
  }
}
