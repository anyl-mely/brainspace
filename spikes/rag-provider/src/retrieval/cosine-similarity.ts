export function vectorNorm(values: readonly number[]): number {
  if (values.length === 0 || !values.every(Number.isFinite)) {
    throw new Error('Invalid vector values.')
  }

  const norm = Math.hypot(...values)

  if (!Number.isFinite(norm) || norm === 0) {
    throw new Error('Invalid vector norm.')
  }

  return norm
}

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length) {
    throw new Error('Vector dimensions do not match.')
  }

  const leftNorm = vectorNorm(left)
  const rightNorm = vectorNorm(right)

  let similarity = 0

  for (let index = 0; index < left.length; index++) {
    const leftValue = left[index]
    const rightValue = right[index]

    if (leftValue === undefined || rightValue === undefined) {
      throw new Error('Invalid vector index.')
    }

    similarity += (leftValue / leftNorm) * (rightValue / rightNorm)
  }

  return Math.max(-1, Math.min(1, similarity))
}
