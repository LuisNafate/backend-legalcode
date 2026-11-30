import { beforeEach, describe, expect, it } from 'vitest'
import { createMockLearningAdapter } from './mockLearningAdapter'

class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

describe('adaptador simulado de aprendizaje', () => {
  let storage: Storage

  beforeEach(() => {
    storage = new MemoryStorage()
  })

  it('publica 10 reactivos por nivel, 20 por maestría y nunca expone la respuesta', async () => {
    const adapter = createMockLearningAdapter(storage)
    const [course] = await adapter.listCourses()
    const detail = await adapter.getCourse(course.publicId)
    expect(detail.levels.every((level) => level.questionCount === 10)).toBe(true)
    expect(detail.mastery.questionCount).toBe(20)

    const attempt = await adapter.startAttempt(
      { coursePublicId: course.publicId, nodePublicId: detail.levels[1].publicId },
      { idempotencyKey: crypto.randomUUID() },
    )
    expect(attempt.totalQuestions).toBe(10)
    expect(attempt.livesRemaining).toBe(3)
    expect(attempt.prompt).not.toHaveProperty('answer_spec')
    expect(attempt.prompt).not.toHaveProperty('correctOptionPublicId')
  })

  it('reutiliza una respuesta idempotente sin descontar dos vidas y falla a la tercera', async () => {
    const adapter = createMockLearningAdapter(storage)
    const [course] = await adapter.listCourses()
    const detail = await adapter.getCourse(course.publicId)
    const attempt = await adapter.startAttempt(
      { coursePublicId: course.publicId, nodePublicId: detail.levels[1].publicId },
      { idempotencyKey: 'start-once' },
    )
    const firstWrong = attempt.prompt.options[0]
    const firstInput = { attemptPublicId: attempt.publicId, questionPublicId: attempt.prompt.publicId, optionPublicId: firstWrong.publicId }
    const first = await adapter.submitAnswer(firstInput, { idempotencyKey: 'answer-once' })
    const repeated = await adapter.submitAnswer(firstInput, { idempotencyKey: 'answer-once' })
    expect(first.livesRemaining).toBe(2)
    expect(repeated.livesRemaining).toBe(2)

    const secondPrompt = first.nextPrompt!
    const second = await adapter.submitAnswer(
      { attemptPublicId: attempt.publicId, questionPublicId: secondPrompt.publicId, optionPublicId: secondPrompt.options[1].publicId },
      { idempotencyKey: 'answer-two' },
    )
    const thirdPrompt = second.nextPrompt!
    const third = await adapter.submitAnswer(
      { attemptPublicId: attempt.publicId, questionPublicId: thirdPrompt.publicId, optionPublicId: thirdPrompt.options[0].publicId },
      { idempotencyKey: 'answer-three' },
    )
    expect(third.status).toBe('FAILED')
    expect(third.livesRemaining).toBe(0)
    expect(third.result?.stars).toBe(0)
  })

  it('desbloquea maestría al aprobar todos los niveles y conserva la mejor marca', async () => {
    const adapter = createMockLearningAdapter(storage)
    const [course] = await adapter.listCourses()
    let detail = await adapter.getCourse(course.publicId)
    expect(detail.levels[0].bestStars).toBe(5)
    expect(detail.mastery.status).toBe('LOCKED')

    const level = detail.levels[1]
    const attempt = await adapter.startAttempt(
      { coursePublicId: course.publicId, nodePublicId: level.publicId },
      { idempotencyKey: 'unlock-start' },
    )
    let prompt = attempt.prompt
    let evaluation = null
    for (let index = 0; index < 10; index += 1) {
      const correctIndex = index % 2 === 0 ? 1 : 0
      evaluation = await adapter.submitAnswer(
        { attemptPublicId: attempt.publicId, questionPublicId: prompt.publicId, optionPublicId: prompt.options[correctIndex].publicId },
        { idempotencyKey: `unlock-${index}` },
      )
      if (evaluation.nextPrompt) prompt = evaluation.nextPrompt
    }
    expect(evaluation?.result?.stars).toBe(5)
    detail = await adapter.getCourse(course.publicId)
    expect(detail.mastery.status).toBe('AVAILABLE')

    const replay = await adapter.startAttempt(
      { coursePublicId: course.publicId, nodePublicId: detail.levels[0].publicId },
      { idempotencyKey: 'replay-start' },
    )
    let replayPrompt = replay.prompt
    for (let index = 0; index < 10; index += 1) {
      const correctIndex = index % 2
      const chosen = index === 0 ? replayPrompt.options[1].publicId : replayPrompt.options[correctIndex].publicId
      const answer = await adapter.submitAnswer(
        { attemptPublicId: replay.publicId, questionPublicId: replayPrompt.publicId, optionPublicId: chosen },
        { idempotencyKey: `replay-${index}` },
      )
      if (answer.nextPrompt) replayPrompt = answer.nextPrompt
    }
    detail = await adapter.getCourse(course.publicId)
    expect(detail.levels[0].bestStars).toBe(5)
  })
})
