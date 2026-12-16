import type { FlashcardRating } from '../../generated/prisma/client.js'

const minutes = { AGAIN: 10, HARD: 1440, GOOD: 4320, EASY: 10080 }

export function nextDueAt(reviewedAt: Date, rating: FlashcardRating) {
  return new Date(reviewedAt.getTime() + minutes[rating] * 60_000)
}
