import { randomUUID } from 'node:crypto'
import { it, expect } from 'vitest'
import {
  historyQuery,
  grade,
  selections,
  snapshot,
  submitInput,
} from '../src/modules/quiz/attempt.schemas.js'
const question = {
  questionKey: randomUUID(),
  prompt: 'Một',
  options: ['A', 'B', 'C', 'D'],
  correctIndex: 2,
  explanation: 'C',
  topic: { id: randomUUID(), label: 'Đếm' },
}
const source = { version: 1, title: 'Quiz', difficulty: 'BEGINNER', questions: [question] }
it('validates normalized keys, membership and frozen data', () => {
  const { questionKey } = question
  const answer = { questionKey, selectedIndex: null }
  expect(() => snapshot({ ...source, version: 2 })).toThrow()
  expect(() =>
    snapshot({ ...source, questions: [question, { ...question, prompt: 'Hai' }] }),
  ).toThrow()
  expect(() =>
    submitInput.parse({ answers: [answer, { ...answer, questionKey: questionKey.toUpperCase() }] }),
  ).toThrow()
  expect(() =>
    selections(snapshot(source), { answers: [{ ...answer, questionKey: randomUUID() }] }),
  ).toThrow()
})
it('keeps full precision including unanswered questions', () => {
  const questions = ['Một', 'Hai', 'Ba'].map((prompt) => ({
    ...question,
    prompt,
    questionKey: randomUUID(),
  }))
  const data = snapshot({ ...source, questions })
  const input = {
    answers: questions.slice(0, 2).map(({ questionKey }) => ({ questionKey, selectedIndex: 2 })),
  }
  const graded = grade(data, selections(data, input))
  expect(graded.score).toBe((2 / 3) * 100)
  expect(graded.answers[2]).toMatchObject({ selectedIndex: null, isCorrect: false })
})

it('accepts only bounded pagination for the private history', () => {
  expect(historyQuery.parse({})).toEqual({ page: 1, limit: 20 })
  expect(historyQuery.parse({ page: '100000', limit: '100' })).toEqual({ page: 100000, limit: 100 })
  for (const query of [
    { search: 'x' },
    { page: '-1' },
    { page: '2.1' },
    { limit: '101' },
    { userId: randomUUID() },
  ])
    expect(historyQuery.safeParse(query).success).toBe(false)
})
