export type CourseProgressState = 'NOT_STARTED' | 'IN_PROGRESS' | 'MASTERED'
export type LearningNodeStatus = 'LOCKED' | 'AVAILABLE' | 'PASSED'
export type AttemptStatus = 'IN_PROGRESS' | 'PASSED' | 'FAILED'
export type ExerciseType = 'TRUE_FALSE' | 'MULTIPLE_CHOICE' | 'COMPLETE' | 'FILL_BLANK' | 'MATCHING'

export interface PublishedCourseVersion {
  publicId: string
  versionNumber: number
  publishedAt?: string
}

export interface CourseSummary {
  publicId: string
  legalCode: 'LFPDPPP' | 'LFDA' | 'LFEA'
  title: string
  description: string
  activeVersion: PublishedCourseVersion
  progressState: CourseProgressState
  completedLevels: number
  totalLevels: number
  progressPercent: number
  totalStars: number
  accent: 'green' | 'coral' | 'sun'
}

export interface LearningNode {
  publicId: string
  kind: 'REGULAR' | 'MASTERY'
  order: number
  title: string
  description: string
  questionCount: 10 | 20
  status: LearningNodeStatus
  bestStars: 3 | 4 | 5 | null
}

export interface CourseDetail extends CourseSummary {
  introduction: string
  levels: LearningNode[]
  mastery: LearningNode
}

export interface GlossaryEntry {
  publicId: string
  term: string
  definition: string
  legalReference: string
}

export interface ExerciseOption {
  publicId: string
  label: string
}

/** Deliberadamente no contiene answer_spec ni la opción correcta. */
export interface ExercisePrompt {
  publicId: string
  type: ExerciseType
  prompt: string
  guidance: string
  options: ExerciseOption[]
  left?: ExerciseOption[]
  right?: ExerciseOption[]
}

export interface AttemptSnapshot {
  publicId: string
  coursePublicId: string
  courseVersionPublicId: string
  nodePublicId: string
  nodeKind: LearningNode['kind']
  status: AttemptStatus
  questionNumber: number
  totalQuestions: 10 | 20
  livesRemaining: number
  errors: number
  prompt: ExercisePrompt
}

export interface AttemptResult {
  attemptPublicId: string
  coursePublicId: string
  courseVersionPublicId: string
  nodePublicId: string
  nodeKind: LearningNode['kind']
  status: Extract<AttemptStatus, 'PASSED' | 'FAILED'>
  correctAnswers: number
  totalQuestions: 10 | 20
  errors: number
  stars: 0 | 3 | 4 | 5
  bestStars: 3 | 4 | 5 | null
}

export interface AnswerEvaluation {
  correct: boolean
  feedback: string
  legalReference: string
  livesRemaining: number
  status: AttemptStatus
  nextQuestionNumber: number | null
  nextPrompt: ExercisePrompt | null
  result: AttemptResult | null
}

export interface CertificateView {
  publicId: string
  folio: string
  status: 'VALID'
  holderName: string
  courseTitle: string
  legalCode: string
  courseVersionPublicId: string
  courseVersionNumber: number
  issuedAt: string
  verificationHashPreview?: string
  verificationQr?: string
  downloadUrl?: string
}

export interface StartAttemptInput {
  coursePublicId: string
  nodePublicId: string
}

export interface SubmitAnswerInput {
  attemptPublicId: string
  questionPublicId: string
  optionPublicId?: string
  answerText?: string
  pairs?: Record<string, string>
}

export interface IdempotentRequestOptions {
  idempotencyKey: string
}

export interface LearningAdapter {
  listCourses(): Promise<CourseSummary[]>
  getCourse(coursePublicId: string): Promise<CourseDetail>
  listGlossary(coursePublicId: string): Promise<GlossaryEntry[]>
  startAttempt(input: StartAttemptInput, options: IdempotentRequestOptions): Promise<AttemptSnapshot>
  submitAnswer(input: SubmitAnswerInput, options: IdempotentRequestOptions): Promise<AnswerEvaluation>
  getLatestResult(coursePublicId: string, nodePublicId: string): Promise<AttemptResult | null>
  getCertificate(coursePublicId: string, holderName: string, versionId?: string): Promise<CertificateView | null>
}

export function courseStateLabel(course: CourseSummary) {
  if (course.progressState === 'MASTERED') return 'Maestría acreditada'
  if (course.progressState === 'IN_PROGRESS') return `${course.completedLevels} de ${course.totalLevels} niveles`
  return 'Listo para comenzar'
}

export function starsForErrors(errors: number): 0 | 3 | 4 | 5 {
  if (errors === 0) return 5
  if (errors === 1) return 4
  if (errors === 2) return 3
  return 0
}

export function isMasteryAvailable(levels: Pick<LearningNode, 'kind' | 'status'>[]): boolean {
  const regularLevels = levels.filter((level) => level.kind === 'REGULAR')
  return regularLevels.length > 0 && regularLevels.every((level) => level.status === 'PASSED')
}

export class LearningError extends Error {
  constructor(
    public readonly code: 'NOT_FOUND' | 'LOCKED' | 'ATTEMPT_FINISHED' | 'INVALID_ANSWER' | 'UNAVAILABLE',
    message: string,
    public readonly retryable = false,
  ) {
    super(message)
    this.name = 'LearningError'
  }
}
