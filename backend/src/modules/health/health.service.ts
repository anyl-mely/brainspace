import { readServiceHealth } from './health.repository.js'

export function getHealth() {
  return readServiceHealth()
}
